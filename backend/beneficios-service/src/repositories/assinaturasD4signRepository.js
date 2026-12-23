// ============================================================
// Assinatura eletrônica da ficha de adesão pela D4Sign (2026-12-23).
//
// O usuário pede o envio na tela Suporte à Adesão; o navegador monta a ficha (o
// mesmo HTML da impressão), o servidor gera o PDF e grava na fila. A fila manda à
// D4Sign uma etapa por vez, respeitando o limite de chamadas por hora. Quando todos
// assinam, a D4Sign avisa (webhook) e o PDF assinado entra nos documentos do
// cooperado ("Ficha de adesão assinada (D4Sign)").
//
// A CONFIRMAR com a ATESA: quem assina pela cooperativa (D4SIGN_SIGNATARIOS_EMPRESA),
// se o cooperado assina só pelo e-mail (hoje) ou com SMS/WhatsApp, e se outros
// documentos (folha de apontamento, contratos) também vão para assinatura.
// ============================================================
import { pool } from '../config/database.js';
import { configD4sign, segredoConfere, hmacConfere, ErroD4sign } from '../../../shared/src/d4sign.js';
import { htmlParaPdf } from '../../../shared/src/pdfDeHtml.js';
import {
  executarEtapa, tratarFalha, interpretarAviso, ETAPAS_ATIVAS, ROTULO_ETAPA,
} from '../../../shared/src/d4signFluxo.js';
import { inserirDocumento, registrarAuditoria, criarAlerta } from './beneficiosRepository.js';

// O histórico (ra_auditoria.acao) só aceita criacao/edicao/...: as mudanças de etapa entram como 'edicao',
// com a etapa anterior e a nova em valor_anterior/valor_novo.
export const TIPO_DOC_FICHA_ASSINADA = 'ficha_adesao_assinada';
const EMAIL_VALIDO = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function erro(status, mensagem) {
  return Object.assign(new Error(mensagem), { status });
}

let estruturaPronta = null;
export function garantirEstruturaAssinaturas() {
  if (!estruturaPronta) {
    estruturaPronta = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS assinaturas_eletronicas (
        id INT AUTO_INCREMENT PRIMARY KEY,
        candidato_id INT NOT NULL,
        documento VARCHAR(40) NOT NULL,
        etapa VARCHAR(30) NOT NULL,
        d4sign_uuid VARCHAR(80) NULL,
        situacao VARCHAR(255) NULL,
        nome_arquivo VARCHAR(200) NULL,
        mensagem VARCHAR(500) NULL,
        pdf_original LONGBLOB NULL,
        signatarios_json TEXT NULL,
        assinados_json TEXT NULL,
        tentativas INT NOT NULL DEFAULT 0,
        ultimo_erro TEXT NULL,
        etapa_falhou VARCHAR(30) NULL,
        proxima_tentativa_em DATETIME NULL,
        ultima_consulta_em DATETIME NULL,
        documento_assinado_id INT NULL,
        criado_por_id INT NULL,
        criado_por_nome VARCHAR(150) NULL,
        criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        atualizado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        enviado_em DATETIME NULL,
        concluido_em DATETIME NULL,
        cancelado_em DATETIME NULL,
        cancelado_por_nome VARCHAR(150) NULL,
        motivo_cancelamento VARCHAR(500) NULL,
        UNIQUE KEY uk_d4sign_uuid (d4sign_uuid),
        KEY idx_candidato (candidato_id),
        KEY idx_fila (etapa, proxima_tentativa_em)
      )`);
      await pool.query(`CREATE TABLE IF NOT EXISTS d4sign_chamadas (
        id INT AUTO_INCREMENT PRIMARY KEY,
        feita_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        etapa VARCHAR(30) NULL,
        KEY idx_feita (feita_em)
      )`);
    })().catch((e) => { estruturaPronta = null; throw e; });
  }
  return estruturaPronta;
}

const COLUNAS_LISTA = `id, candidato_id, documento, etapa, d4sign_uuid, situacao, nome_arquivo, signatarios_json, assinados_json,
  tentativas, ultimo_erro, proxima_tentativa_em, documento_assinado_id, criado_por_nome, criado_em, enviado_em,
  concluido_em, cancelado_em, cancelado_por_nome, motivo_cancelamento`;

function formatar(r) {
  const parse = (s) => { try { return JSON.parse(s || '[]'); } catch { return []; } };
  return {
    ...r,
    signatarios: parse(r.signatarios_json),
    assinados: parse(r.assinados_json),
    rotulo: ROTULO_ETAPA[r.etapa] || r.etapa,
    signatarios_json: undefined,
    assinados_json: undefined,
  };
}

export function situacaoD4sign() {
  const cfg = configD4sign();
  return {
    ativo: cfg.ativo,
    ambiente: cfg.ambiente,
    avisoAutomatico: Boolean(cfg.webhookUrl),
    signatariosEmpresa: cfg.signatariosEmpresa.length,
    limiteHora: cfg.limiteHora,
  };
}

export async function listarAssinaturas(candidatoId) {
  await garantirEstruturaAssinaturas();
  const [rows] = await pool.query(
    `SELECT ${COLUNAS_LISTA} FROM assinaturas_eletronicas WHERE candidato_id = ? ORDER BY id DESC LIMIT 20`,
    [candidatoId]
  );
  return rows.map(formatar);
}

export async function buscarAssinatura(id, { comPdf = false } = {}) {
  await garantirEstruturaAssinaturas();
  const [rows] = await pool.query(
    `SELECT ${COLUNAS_LISTA}${comPdf ? ', pdf_original' : ''} FROM assinaturas_eletronicas WHERE id = ?`,
    [id]
  );
  return rows[0] || null;
}

/** Pede a assinatura da ficha de adesão. `html` = a ficha montada pelo navegador. */
export async function solicitarAssinaturaFicha(candidatoId, html, usuario) {
  const cfg = configD4sign();
  if (!cfg.ativo) throw erro(409, 'A assinatura eletrônica (D4Sign) ainda não está configurada nesta cooperativa.');
  if (!html || typeof html !== 'string' || html.length < 500) throw erro(400, 'A ficha de adesão não foi enviada.');
  if (html.length > 45 * 1024 * 1024) throw erro(413, 'A ficha ficou grande demais para envio (anexos muito pesados).');
  await garantirEstruturaAssinaturas();

  const [[cand]] = await pool.query('SELECT id, nome, email FROM ra_candidatos WHERE id = ?', [candidatoId]);
  if (!cand) throw erro(404, 'Cooperado não encontrado.');
  const email = String(cand.email || '').trim().toLowerCase();
  if (!EMAIL_VALIDO.test(email)) throw erro(409, 'O cooperado não tem e-mail válido no cadastro. Corrija o e-mail antes de enviar para assinatura.');

  const [[prop]] = await pool.query('SELECT status_adesao FROM ra_proposta_adesao WHERE candidato_id = ?', [candidatoId]);
  if (!prop || !['adesao_preenchida', 'homologado_100'].includes(prop.status_adesao)) {
    throw erro(409, 'A ficha de adesão só pode ir para assinatura depois que o cooperado concluir o preenchimento.');
  }

  const [[ativa]] = await pool.query(
    `SELECT id FROM assinaturas_eletronicas WHERE candidato_id = ? AND documento = 'ficha_adesao'
      AND etapa NOT IN ('concluido', 'cancelado', 'erro') LIMIT 1`,
    [candidatoId]
  );
  if (ativa) throw erro(409, 'Já existe uma ficha deste cooperado em andamento na D4Sign. Cancele a anterior para enviar de novo.');

  const pdf = await htmlParaPdf(html);
  const signatarios = [...new Set([email, ...cfg.signatariosEmpresa])];
  const nomeLimpo = String(cand.nome || 'cooperado').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 80);
  const marca = process.env.MARCA_NOME || 'ATESA';
  const [r] = await pool.query(
    `INSERT INTO assinaturas_eletronicas
      (candidato_id, documento, etapa, nome_arquivo, mensagem, pdf_original, signatarios_json, assinados_json, criado_por_id, criado_por_nome, proxima_tentativa_em)
     VALUES (?, 'ficha_adesao', 'enviar_pdf', ?, ?, ?, ?, '[]', ?, ?, NOW())`,
    [
      candidatoId,
      `Ficha_de_adesao_${nomeLimpo}.pdf`,
      `${marca}: ficha de adesão de ${cand.nome} para assinatura eletrônica.`,
      pdf,
      JSON.stringify(signatarios),
      usuario?.id || null,
      usuario?.nome || null,
    ]
  );
  await registrarAuditoria({
    candidatoId, tabela: 'assinaturas_eletronicas', campo: 'etapa', acao: 'criacao', valorNovo: 'enviar_pdf',
    observacao: `Ficha de adesão enviada para assinatura eletrônica (D4Sign, ${cfg.ambiente}). Assinam: ${signatarios.join(', ')}.`,
    usuarioId: usuario?.id, usuarioNome: usuario?.nome,
  });
  dispararFila();
  return formatar((await buscarAssinatura(r.insertId)));
}

export async function cancelarAssinatura(id, motivo, usuario) {
  const reg = await buscarAssinatura(id);
  if (!reg) throw erro(404, 'Envio não encontrado.');
  if (['concluido', 'cancelado'].includes(reg.etapa)) throw erro(409, 'Este envio já foi concluído ou cancelado.');
  const texto = String(motivo || '').trim();
  if (texto.length < 5) throw erro(400, 'Informe o motivo do cancelamento.');
  // Sem documento na D4Sign (ainda na fila ou com erro antes do envio): cancela direto
  const etapa = reg.d4sign_uuid ? 'cancelar' : 'cancelado';
  await pool.query(
    `UPDATE assinaturas_eletronicas SET etapa = ?, tentativas = 0, proxima_tentativa_em = NOW(),
       motivo_cancelamento = ?, cancelado_por_nome = ?, cancelado_em = IF(? = 'cancelado', NOW(), cancelado_em)
     WHERE id = ?`,
    [etapa, texto.slice(0, 500), usuario?.nome || null, etapa, id]
  );
  await registrarAuditoria({
    candidatoId: reg.candidato_id, tabela: 'assinaturas_eletronicas', campo: 'etapa', acao: 'edicao',
    valorAnterior: reg.etapa, valorNovo: etapa, observacao: `Assinatura eletrônica cancelada: ${texto}`,
    usuarioId: usuario?.id, usuarioNome: usuario?.nome,
  });
  dispararFila();
  return formatar(await buscarAssinatura(id));
}

/** Envio parado com erro: volta para a etapa em que parou. */
export async function tentarNovamente(id, usuario) {
  const reg = await buscarAssinatura(id);
  if (!reg) throw erro(404, 'Envio não encontrado.');
  if (reg.etapa !== 'erro') throw erro(409, 'Só envios com erro podem ser tentados de novo.');
  const [[ult]] = await pool.query('SELECT etapa_falhou FROM assinaturas_eletronicas WHERE id = ?', [id]);
  const etapa = ETAPAS_ATIVAS.includes(ult?.etapa_falhou) ? ult.etapa_falhou : (reg.d4sign_uuid ? 'consultar' : 'enviar_pdf');
  await pool.query(
    'UPDATE assinaturas_eletronicas SET etapa = ?, tentativas = 0, proxima_tentativa_em = NOW() WHERE id = ?',
    [etapa, id]
  );
  await registrarAuditoria({
    candidatoId: reg.candidato_id, tabela: 'assinaturas_eletronicas', campo: 'etapa', acao: 'edicao',
    valorAnterior: 'erro', valorNovo: etapa, observacao: 'Nova tentativa de envio à D4Sign.', usuarioId: usuario?.id, usuarioNome: usuario?.nome,
  });
  dispararFila();
  return formatar(await buscarAssinatura(id));
}

// ── Aviso da D4Sign (webhook) ────────────────────────────────────────────────

export async function receberAviso(segredo, corpo, cabecalhos = {}) {
  const cfg = configD4sign();
  if (!cfg.ativo || !segredoConfere(cfg, segredo)) throw erro(404, 'Recurso não encontrado.');
  const uuid = String(corpo?.uuid || '').trim();
  if (!uuid) throw erro(400, 'Aviso sem documento.');
  if (!hmacConfere(cfg, uuid, cabecalhos['content-hmac'])) throw erro(401, 'Assinatura do aviso não confere.');
  await garantirEstruturaAssinaturas();
  const [[reg]] = await pool.query(
    'SELECT id, candidato_id, etapa, assinados_json FROM assinaturas_eletronicas WHERE d4sign_uuid = ?',
    [uuid]
  );
  if (!reg) return { ignorado: true };
  const mud = interpretarAviso(reg, corpo || {});
  if (!mud) return { ignorado: true };
  if (mud.assinadoPor) {
    let lista = [];
    try { lista = JSON.parse(reg.assinados_json || '[]'); } catch { lista = []; }
    lista.push({ email: mud.assinadoPor, em: new Date().toISOString() });
    await pool.query('UPDATE assinaturas_eletronicas SET assinados_json = ? WHERE id = ?', [JSON.stringify(lista), reg.id]);
  }
  if (mud.ultimo_erro) {
    await pool.query('UPDATE assinaturas_eletronicas SET ultimo_erro = ? WHERE id = ?', [mud.ultimo_erro, reg.id]);
    await criarAlerta(reg.candidato_id, 'assinatura_eletronica', `⚠️ ${mud.ultimo_erro}`);
  }
  if (mud.etapa) {
    await pool.query(
      'UPDATE assinaturas_eletronicas SET etapa = ?, tentativas = 0, proxima_tentativa_em = NOW() WHERE id = ?',
      [mud.etapa, reg.id]
    );
    dispararFila();
  }
  return { ok: true };
}

// ── Fila ─────────────────────────────────────────────────────────────────────

async function chamadasNaUltimaHora() {
  const [[r]] = await pool.query('SELECT COUNT(*) AS n FROM d4sign_chamadas WHERE feita_em > NOW() - INTERVAL 1 HOUR');
  return Number(r.n) || 0;
}

async function baixarArquivo(url) {
  const resp = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!resp.ok) throw new ErroD4sign(`Falha ao baixar o documento assinado (${resp.status}).`, { temporario: true });
  return Buffer.from(await resp.arrayBuffer());
}

async function proximoDaFila(usadas, limite) {
  const [rows] = await pool.query(
    `SELECT * FROM assinaturas_eletronicas
      WHERE etapa IN (?) AND (proxima_tentativa_em IS NULL OR proxima_tentativa_em <= NOW())
      ORDER BY (etapa = 'cancelar') DESC, proxima_tentativa_em, id LIMIT 1`,
    [ETAPAS_ATIVAS]
  );
  if (rows[0]) return rows[0];
  // Sem aviso automático (ou aviso perdido): consulta a situação de quem aguarda há mais de 1 h,
  // no máximo a cada 12 h, e só usando metade do limite, para não atrasar envios novos.
  if (usadas >= Math.floor(limite / 2)) return null;
  const [espera] = await pool.query(
    `SELECT * FROM assinaturas_eletronicas
      WHERE etapa = 'aguardando' AND enviado_em < NOW() - INTERVAL 1 HOUR
        AND (ultima_consulta_em IS NULL OR ultima_consulta_em < NOW() - INTERVAL 12 HOUR)
      ORDER BY ultima_consulta_em IS NOT NULL, ultima_consulta_em, id LIMIT 1`
  );
  return espera[0] ? { ...espera[0], etapa: 'consultar', _consulta: true } : null;
}

async function gravarResultado(reg, res) {
  const sets = ['etapa = ?', 'tentativas = 0', 'ultimo_erro = NULL'];
  const vals = [res.etapa];
  sets.push('proxima_tentativa_em = ' + (res.esperarSeg ? 'NOW() + INTERVAL ? SECOND' : 'NOW()'));
  if (res.esperarSeg) vals.push(res.esperarSeg);
  if (res.d4sign_uuid) { sets.push('d4sign_uuid = ?'); vals.push(res.d4sign_uuid); }
  if (res.statusD4sign) sets.push('ultima_consulta_em = NOW()');
  const situacao = res.situacao || res.statusD4sign?.statusNome;
  if (situacao) { sets.push('situacao = ?'); vals.push(String(situacao).slice(0, 255)); }
  if (res.etapa === 'aguardando' && reg.etapa === 'enviar_assinatura') sets.push('enviado_em = NOW()');
  if (res.etapa === 'cancelado') sets.push('cancelado_em = COALESCE(cancelado_em, NOW())');

  if (res.documentoAssinado) {
    const { docId } = await inserirDocumento({
      candidatoId: reg.candidato_id,
      tipo: TIPO_DOC_FICHA_ASSINADA,
      nomeOriginal: String(reg.nome_arquivo || 'Ficha_de_adesao.pdf').replace(/\.pdf$/i, '_assinada.pdf'),
      nomeArquivo: `${Date.now()}_d4sign_${reg.id}.pdf`,
      mimeType: 'application/pdf',
      tamanhoBytes: res.documentoAssinado.length,
      conteudoBlob: res.documentoAssinado,
      enviadoPorNome: 'D4Sign (assinatura eletrônica)',
    });
    sets.push('documento_assinado_id = ?', 'concluido_em = NOW()');
    vals.push(docId);
    await registrarAuditoria({
      candidatoId: reg.candidato_id, tabela: 'assinaturas_eletronicas', campo: 'etapa', acao: 'edicao',
      valorAnterior: reg.etapa, valorNovo: 'concluido', observacao: 'Ficha de adesão assinada por todos na D4Sign; PDF assinado salvo nos documentos.',
      usuarioNome: 'D4Sign',
    });
    await criarAlerta(reg.candidato_id, 'assinatura_eletronica', '✅ Ficha de adesão assinada eletronicamente (D4Sign). O PDF assinado está nos documentos do cooperado.');
  }
  if (res.etapa === 'cancelado') {
    await registrarAuditoria({
      candidatoId: reg.candidato_id, tabela: 'assinaturas_eletronicas', campo: 'etapa', acao: 'edicao',
      valorAnterior: reg.etapa, valorNovo: 'cancelado', observacao: res.situacao || reg.motivo_cancelamento || 'Cancelado na D4Sign.', usuarioNome: 'D4Sign',
    });
  }
  vals.push(reg.id);
  await pool.query(`UPDATE assinaturas_eletronicas SET ${sets.join(', ')} WHERE id = ?`, vals);
}

async function gravarFalha(reg, e) {
  if (reg._consulta) {
    // Consulta de rotina que falhou: só adia a próxima
    await pool.query('UPDATE assinaturas_eletronicas SET ultima_consulta_em = NOW() WHERE id = ?', [reg.id]);
    return;
  }
  const f = tratarFalha(reg, e);
  const vals = [f.etapa, f.tentativas, f.ultimo_erro];
  let sql = 'UPDATE assinaturas_eletronicas SET etapa = ?, tentativas = ?, ultimo_erro = ?';
  if (f.esperarSeg) { sql += ', proxima_tentativa_em = NOW() + INTERVAL ? SECOND'; vals.push(f.esperarSeg); }
  if (f.etapa === 'erro') { sql += ', etapa_falhou = ?'; vals.push(reg.etapa); }
  vals.push(reg.id);
  await pool.query(`${sql} WHERE id = ?`, vals);
  if (f.etapa === 'erro') {
    await registrarAuditoria({
      candidatoId: reg.candidato_id, tabela: 'assinaturas_eletronicas', campo: 'etapa', acao: 'edicao',
      valorAnterior: reg.etapa, valorNovo: 'erro', observacao: `Envio à D4Sign parou: ${f.ultimo_erro}`, usuarioNome: 'D4Sign',
    });
    await criarAlerta(reg.candidato_id, 'assinatura_eletronica', `⚠️ O envio da ficha de adesão à D4Sign parou com erro: ${f.ultimo_erro}`);
  }
}

let rodando = false;
let pedidoDuranteExecucao = false;

/** Processa a fila enquanto houver chamadas disponíveis na hora. */
export async function processarFila(deps = {}) {
  const cfg = configD4sign();
  if (!cfg.ativo) return { processados: 0 };
  if (rodando) { pedidoDuranteExecucao = true; return { processados: 0, ocupado: true }; }
  rodando = true;
  let processados = 0;
  try {
    await garantirEstruturaAssinaturas();
    for (let i = 0; i < 50; i++) {
      const usadas = await chamadasNaUltimaHora();
      if (usadas >= cfg.limiteHora) break;
      const reg = await proximoDaFila(usadas, cfg.limiteHora);
      if (!reg) break;
      const semChamada = reg.etapa === 'cancelar' && !reg.d4sign_uuid;
      if (!semChamada) await pool.query('INSERT INTO d4sign_chamadas (etapa) VALUES (?)', [reg.etapa]);
      try {
        const res = await executarEtapa(reg, cfg, { baixarArquivo, ...deps });
        await gravarResultado(reg, res);
      } catch (e) {
        console.error(`[d4sign] envio ${reg.id} etapa ${reg.etapa}:`, e?.message || e);
        await gravarFalha(reg, e);
      }
      processados++;
    }
    await pool.query('DELETE FROM d4sign_chamadas WHERE feita_em < NOW() - INTERVAL 2 DAY');
  } finally {
    rodando = false;
  }
  if (pedidoDuranteExecucao) { pedidoDuranteExecucao = false; dispararFila(); }
  return { processados };
}

export function dispararFila() {
  setImmediate(() => { processarFila().catch((e) => console.error('[d4sign] fila:', e?.message || e)); });
}

let relogio = null;
/** Servidor da OCI: confere a fila a cada minuto (envios novos, novas tentativas e consultas). */
export function iniciarFilaD4sign(intervaloMs = 60000) {
  if (relogio || !configD4sign().ativo) return false;
  relogio = setInterval(dispararFila, intervaloMs);
  relogio.unref?.();
  dispararFila();
  console.log(`[d4sign] fila ligada (${configD4sign().ambiente})`);
  return true;
}
