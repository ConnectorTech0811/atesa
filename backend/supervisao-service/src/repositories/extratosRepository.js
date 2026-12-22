// ── Extratos bancários (OFX) e conciliação ──────────────────────────────────
// Resposta do Caio (2026-12-22): "OFX para todos os bancos" para conciliar o saldo das contas, além da
// conciliação dos pagamentos. Cada lançamento do extrato é guardado uma vez por conta (FITID) — extratos
// com períodos sobrepostos não duplicam. A conciliação liga o lançamento a um recebimento (entrada),
// a um lote de pagamento de cooperados ou a uma conta a pagar (saída), ou registra uma justificativa
// (ex.: tarifa). O sistema só SUGERE quando há um único candidato com mesmo valor e data até 3 dias;
// quem concilia é o usuário.
import { pool } from '../config/database.js';
import { r2, erro, texto, emTransacao, garantirEstruturaFinanceira, garantirEstruturaPagamentos, auditarFin, decodificarArquivo, salvarDocumento } from './financeiroComum.js';
import { lerOfx, sugerirConciliacao } from './extratoOfx.js';

let pronto = null;
function garantirEstruturaExtratos() {
  if (!pronto) {
    pronto = (async () => {
      await garantirEstruturaFinanceira();
      await garantirEstruturaPagamentos();
      await pool.query(`CREATE TABLE IF NOT EXISTS financeiro_extratos (
        id INT AUTO_INCREMENT PRIMARY KEY,
        banco_codigo VARCHAR(3) NULL,
        agencia VARCHAR(20) NULL,
        conta VARCHAR(30) NULL,
        nome_arquivo VARCHAR(255) NOT NULL,
        sha256 CHAR(64) NOT NULL,
        documento_id INT NULL,
        data_inicio DATE NULL,
        data_fim DATE NULL,
        saldo_final DECIMAL(14,2) NULL,
        saldo_data DATE NULL,
        total_lancamentos INT NOT NULL DEFAULT 0,
        novos_lancamentos INT NOT NULL DEFAULT 0,
        importado_por_id INT NULL,
        importado_por_nome VARCHAR(150) NULL,
        importado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uk_finext_sha (sha256)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
      await pool.query(`CREATE TABLE IF NOT EXISTS financeiro_extrato_lancamentos (
        id INT AUTO_INCREMENT PRIMARY KEY,
        extrato_id INT NOT NULL,
        banco_codigo VARCHAR(3) NULL,
        agencia VARCHAR(20) NULL,
        conta VARCHAR(30) NULL,
        fitid VARCHAR(120) NOT NULL,
        data DATE NOT NULL,
        tipo ENUM('credito','debito') NOT NULL,
        valor DECIMAL(14,2) NOT NULL,
        documento VARCHAR(60) NULL,
        descricao VARCHAR(300) NULL,
        trntype VARCHAR(20) NULL,
        conciliado TINYINT(1) NOT NULL DEFAULT 0,
        conciliacao_tipo ENUM('recebimento','lote','conta_pagar','manual') NULL,
        conciliacao_ref_id INT NULL,
        conciliacao_obs TEXT NULL,
        conciliado_por_nome VARCHAR(150) NULL,
        conciliado_em DATETIME NULL,
        UNIQUE KEY uk_finextl_fitid (banco_codigo, agencia, conta, fitid),
        INDEX idx_finextl_data (data),
        INDEX idx_finextl_ref (conciliacao_tipo, conciliacao_ref_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    })().catch((err) => { pronto = null; throw err; });
  }
  return pronto;
}

// ── Importação ──────────────────────────────────────────────────────────────
export async function importarExtrato(dados, usuario) {
  await garantirEstruturaExtratos();
  const arquivo = decodificarArquivo(dados, ['ofx']);
  const [[existe]] = await pool.query(`SELECT id, importado_por_nome, importado_em FROM financeiro_extratos WHERE sha256 = ?`, [arquivo.sha256]);
  if (existe) throw erro(409, `Este extrato já foi importado (#${existe.id}, por ${existe.importado_por_nome ?? '—'} em ${String(existe.importado_em).slice(0, 16)}).`);
  const ofx = lerOfx(arquivo.buffer);
  if (!ofx.ok) throw erro(400, 'Extrato OFX inválido.', { detalhes: ofx.erros.slice(0, 50) });
  const { banco_codigo: banco, agencia, conta } = ofx.conta;
  return emTransacao(async (conn) => {
    const [res] = await conn.query(
      `INSERT INTO financeiro_extratos (banco_codigo, agencia, conta, nome_arquivo, sha256, data_inicio, data_fim, saldo_final, saldo_data,
                                        total_lancamentos, importado_por_id, importado_por_nome)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [banco, agencia, conta, arquivo.nome, arquivo.sha256, ofx.periodo.inicio, ofx.periodo.fim, ofx.saldo.valor, ofx.saldo.data,
        ofx.lancamentos.length, usuario.id ?? null, usuario.nome ?? null]
    );
    const docId = await salvarDocumento(conn, { entidade: 'extrato', entidadeId: res.insertId, tipo: 'ofx', arquivo }, usuario);
    let novos = 0;
    for (const l of ofx.lancamentos) {
      const [r] = await conn.query(
        `INSERT IGNORE INTO financeiro_extrato_lancamentos (extrato_id, banco_codigo, agencia, conta, fitid, data, tipo, valor, documento, descricao, trntype)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [res.insertId, banco, agencia, conta, l.fitid, l.data, l.tipo, l.valor, l.documento, l.descricao, l.trntype]
      );
      novos += r.affectedRows;
    }
    await conn.query(`UPDATE financeiro_extratos SET documento_id = ?, novos_lancamentos = ? WHERE id = ?`, [docId, novos, res.insertId]);
    await auditarFin(conn, usuario, {
      entidade: 'extrato', entidadeId: res.insertId, acao: 'importacao',
      novo: { arquivo: arquivo.nome, banco, agencia, conta, lancamentos: ofx.lancamentos.length, novos, saldo: ofx.saldo.valor },
    });
    return { ok: true, id: res.insertId, lancamentos: ofx.lancamentos.length, novos, repetidos: ofx.lancamentos.length - novos };
  });
}

export async function listarExtratos() {
  await garantirEstruturaExtratos();
  const [rows] = await pool.query(`SELECT * FROM financeiro_extratos ORDER BY importado_em DESC, id DESC LIMIT 200`);
  return rows;
}

// ── Candidatos à conciliação ────────────────────────────────────────────────
async function candidatos(conn, ini, fim) {
  const [rec] = await conn.query(
    `SELECT r.id, r.valor, COALESCE(r.data_credito, r.data_pagamento) AS data, CONCAT(COALESCE(c.codigo, r.identificador, ''), ' · ', COALESCE(e.nome_empresa, r.pagador_nome, '')) AS descricao
       FROM financeiro_recebimentos r LEFT JOIN faturamento_cobrancas c ON c.id = r.cobranca_id LEFT JOIN empresas e ON e.id = c.empresa_id
      WHERE r.situacao = 'ativo' AND COALESCE(r.data_credito, r.data_pagamento) BETWEEN ? AND ?
        AND NOT EXISTS (SELECT 1 FROM financeiro_extrato_lancamentos x WHERE x.conciliacao_tipo = 'recebimento' AND x.conciliacao_ref_id = r.id)`,
    [ini, fim]
  );
  const [lotes] = await conn.query(
    `SELECT l.id, l.valor_total AS valor, COALESCE(l.data_pagamento, DATE(l.enviado_em)) AS data, CONCAT(COALESCE(l.codigo, ''), ' · lote de pagamento') AS descricao
       FROM pagamento_lotes l
      WHERE l.situacao <> 'cancelado' AND COALESCE(l.data_pagamento, DATE(l.enviado_em)) BETWEEN ? AND ?
        AND NOT EXISTS (SELECT 1 FROM financeiro_extrato_lancamentos x WHERE x.conciliacao_tipo = 'lote' AND x.conciliacao_ref_id = l.id)`,
    [ini, fim]
  );
  const [contas] = await conn.query(
    `SELECT cp.id, cp.valor_pago AS valor, cp.data_pagamento AS data, CONCAT(COALESCE(cp.codigo, ''), ' · ', f.nome, ' · ', cp.descricao) AS descricao
       FROM contas_pagar cp JOIN fornecedores f ON f.id = cp.fornecedor_id
      WHERE cp.situacao = 'paga' AND cp.data_pagamento BETWEEN ? AND ?
        AND NOT EXISTS (SELECT 1 FROM financeiro_extrato_lancamentos x WHERE x.conciliacao_tipo = 'conta_pagar' AND x.conciliacao_ref_id = cp.id)`,
    [ini, fim]
  );
  const iso = (d) => (d ? String(d).slice(0, 10) : null);
  return [
    ...rec.map((c) => ({ tipo: 'recebimento', id: c.id, valor: r2(c.valor), data: iso(c.data), descricao: c.descricao, sentido: 'entrada' })),
    ...lotes.map((c) => ({ tipo: 'lote', id: c.id, valor: r2(c.valor), data: iso(c.data), descricao: c.descricao, sentido: 'saida' })),
    ...contas.map((c) => ({ tipo: 'conta_pagar', id: c.id, valor: r2(c.valor), data: iso(c.data), descricao: c.descricao, sentido: 'saida' })),
  ];
}

const somaDias = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** Lançamentos do extrato (por conta e período) com a sugestão de conciliação dos pendentes. */
export async function listarLancamentosExtrato({ extratoId, conta, dataInicio, dataFim, pendentes } = {}) {
  await garantirEstruturaExtratos();
  let sql = `SELECT * FROM financeiro_extrato_lancamentos WHERE 1=1`;
  const p = [];
  if (extratoId) { sql += ' AND extrato_id = ?'; p.push(Number(extratoId)); }
  if (conta) { sql += ' AND conta = ?'; p.push(String(conta)); }
  if (dataInicio) { sql += ' AND data >= ?'; p.push(dataInicio); }
  if (dataFim) { sql += ' AND data <= ?'; p.push(dataFim); }
  if (pendentes === 'true' || pendentes === true) sql += ' AND conciliado = 0';
  sql += ' ORDER BY data, id LIMIT 2000';
  const [rows] = await pool.query(sql, p);
  const abertos = rows.filter((r) => !r.conciliado);
  if (abertos.length) {
    const datas = abertos.map((r) => String(r.data).slice(0, 10)).sort();
    const cands = await candidatos(pool, somaDias(datas[0], -3), somaDias(datas[datas.length - 1], 3));
    for (const r of abertos) {
      r.sugestao = sugerirConciliacao({ tipo: r.tipo, valor: Number(r.valor), data: String(r.data).slice(0, 10) }, cands);
    }
  }
  return rows;
}

/** Candidatos para conciliar um lançamento manualmente (mesmo sentido, valor e data até 10 dias). */
export async function candidatosDoLancamento(id) {
  await garantirEstruturaExtratos();
  const [[l]] = await pool.query(`SELECT * FROM financeiro_extrato_lancamentos WHERE id = ?`, [Number(id)]);
  if (!l) throw erro(404, 'Lançamento não encontrado.');
  const d = String(l.data).slice(0, 10);
  const sentido = l.tipo === 'credito' ? 'entrada' : 'saida';
  const lista = (await candidatos(pool, somaDias(d, -10), somaDias(d, 10))).filter((c) => c.sentido === sentido);
  return lista.sort((a, b) => Math.abs(a.valor - l.valor) - Math.abs(b.valor - l.valor)).slice(0, 50);
}

const TIPOS = ['recebimento', 'lote', 'conta_pagar', 'manual'];

export async function conciliarLancamento(id, { tipo, refId, observacao } = {}, usuario) {
  await garantirEstruturaExtratos();
  if (!TIPOS.includes(tipo)) throw erro(400, 'Tipo de conciliação inválido.');
  const obs = texto(observacao, 2000);
  if (tipo === 'manual' && !obs) throw erro(400, 'Informe a justificativa (ex.: tarifa bancária, transferência entre contas).');
  return emTransacao(async (conn) => {
    const [[l]] = await conn.query(`SELECT * FROM financeiro_extrato_lancamentos WHERE id = ? FOR UPDATE`, [Number(id)]);
    if (!l) throw erro(404, 'Lançamento não encontrado.');
    if (l.conciliado) throw erro(409, 'Lançamento já conciliado; desfaça antes de conciliar de novo.');
    let ref = null;
    if (tipo !== 'manual') {
      ref = Number(refId);
      if (!ref) throw erro(400, 'Escolha o recebimento, lote ou conta a pagar.');
      const d = String(l.data).slice(0, 10);
      const c = (await candidatos(conn, somaDias(d, -60), somaDias(d, 60))).find((x) => x.tipo === tipo && x.id === ref);
      if (!c) throw erro(409, 'Item não encontrado, fora do período ou já conciliado com outro lançamento.');
      if (c.sentido !== (l.tipo === 'credito' ? 'entrada' : 'saida')) throw erro(409, 'Entrada do extrato só concilia com recebimento; saída, com lote ou conta a pagar.');
      if (r2(c.valor) !== r2(l.valor) && !obs) throw erro(409, `Valores diferentes (extrato R$ ${r2(l.valor).toFixed(2)}, sistema R$ ${r2(c.valor).toFixed(2)}): informe uma observação para conciliar.`);
    }
    await conn.query(
      `UPDATE financeiro_extrato_lancamentos SET conciliado = 1, conciliacao_tipo = ?, conciliacao_ref_id = ?, conciliacao_obs = ?, conciliado_por_nome = ?, conciliado_em = NOW() WHERE id = ?`,
      [tipo, ref, obs, usuario.nome ?? null, l.id]
    );
    await auditarFin(conn, usuario, { entidade: 'extrato_lancamento', entidadeId: l.id, acao: 'conciliacao', novo: { tipo, ref, valor: r2(l.valor) }, motivo: obs });
    return { ok: true };
  });
}

export async function desfazerConciliacao(id, { motivo } = {}, usuario) {
  await garantirEstruturaExtratos();
  const mot = texto(motivo, 2000);
  if (!mot) throw erro(400, 'Informe o motivo.');
  return emTransacao(async (conn) => {
    const [[l]] = await conn.query(`SELECT * FROM financeiro_extrato_lancamentos WHERE id = ? FOR UPDATE`, [Number(id)]);
    if (!l) throw erro(404, 'Lançamento não encontrado.');
    if (!l.conciliado) throw erro(409, 'Lançamento não está conciliado.');
    await conn.query(
      `UPDATE financeiro_extrato_lancamentos SET conciliado = 0, conciliacao_tipo = NULL, conciliacao_ref_id = NULL, conciliacao_obs = NULL, conciliado_por_nome = NULL, conciliado_em = NULL WHERE id = ?`, [l.id]
    );
    await auditarFin(conn, usuario, { entidade: 'extrato_lancamento', entidadeId: l.id, acao: 'conciliacao_desfeita', anterior: { tipo: l.conciliacao_tipo, ref: l.conciliacao_ref_id }, motivo: mot });
    return { ok: true };
  });
}

/** Confirma de uma vez as sugestões únicas (mesmo valor e data até 3 dias) dos lançamentos pendentes do extrato. */
export async function confirmarSugestoes(extratoId, usuario) {
  const linhas = (await listarLancamentosExtrato({ extratoId, pendentes: true })).filter((l) => l.sugestao);
  const usados = new Set();
  let feitas = 0;
  for (const l of linhas) {
    const k = `${l.sugestao.tipo}:${l.sugestao.id}`;
    if (usados.has(k)) continue;
    usados.add(k);
    await conciliarLancamento(l.id, { tipo: l.sugestao.tipo, refId: l.sugestao.id }, usuario);
    feitas++;
  }
  return { ok: true, conciliados: feitas };
}

export { garantirEstruturaExtratos };
