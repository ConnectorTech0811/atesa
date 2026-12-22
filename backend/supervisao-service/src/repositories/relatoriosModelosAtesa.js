// ── Relatórios nos modelos enviados pela ATESA (Caio, 2026-12-22) ───────────
// Colunas, ordem e nomes iguais aos modelos: Contas a Pagar, Contas a Receber, Pagamentos Cooperados,
// Mapa de Notas, Relatório IR por Conta Repasse, Relação Geral de Repasse e Fluxo Financeiro.
// Coluna sem informação no sistema sai em branco e é listada no aviso do relatório (não inventamos valor).
// Mesmo formato dos demais relatórios (relatoriosFinanceirosRepository.js): tela e .xlsx genéricos.
import { pool } from '../config/database.js';
import { r2 } from './financeiroComum.js';
import { RUBRICAS_REPASSE, RUBRICA_RATEIO, RUBRICA_INSS, RUBRICA_IRRF } from './pagamentosCooperadosRepository.js';
import { garantirEstruturaExtratos } from './extratosRepository.js';

export const RELATORIOS_MODELO = {
  modelo_contas_pagar: 'Contas a Pagar – Pagos, a Vencer e Vencidos',
  modelo_contas_receber: 'Contas a Receber – Recebidos, a Vencer e Vencidos',
  modelo_pagamentos_cooperados: 'Pagamentos Cooperados (via arquivo e manual)',
  modelo_mapa_notas: 'Mapa (Notas Emitidas e Canceladas)',
  modelo_ir: 'Relatório por Conta Repasse e Período – IR',
  modelo_relacao_repasse: 'Relação Geral de Repasse',
  modelo_fluxo_financeiro: 'Fluxo Financeiro',
};

const iso = (d) => (d ? String(d).slice(0, 10) : null);
const soma = (linhas, k) => r2(linhas.reduce((s, l) => s + (Number(l[k]) || 0), 0));
const hoje = () => new Date().toISOString().slice(0, 10);
const cooperativa = () => process.env.MARCA_NOME || String(process.env.COOPERATIVA || 'ATESA').toUpperCase();
const so = (v) => String(v ?? '').replace(/\D/g, '');
const cnpjOuCpf = (doc) => { const d = so(doc); return { cnpj: d.length === 14 ? d : null, cpf: d.length === 11 ? d : null }; };
const json = (v, padrao) => { try { return v ? JSON.parse(v) : padrao; } catch { return padrao; } };
const col = (chave, titulo, tipo = 'texto') => ({ chave, titulo, tipo });
const semDados = (nomes) => `Sem informação no sistema (coluna em branco): ${nomes.join(', ')}.`;

/** Itens conciliados com o extrato: Set de "tipo:id". Sem extratos importados, vazio. */
async function conciliados() {
  try {
    await garantirEstruturaExtratos();
    const [rows] = await pool.query(`SELECT conciliacao_tipo t, conciliacao_ref_id id FROM financeiro_extrato_lancamentos WHERE conciliado = 1 AND conciliacao_ref_id IS NOT NULL`);
    return new Set(rows.map((r) => `${r.t}:${r.id}`));
  } catch {
    return new Set();
  }
}

/** Separa em Pagos/Recebidos, A vencer e Vencidos. */
function tresSecoes(linhas, colunas, quitado, rotuloQuitado, chaveValor, chaveQuitado) {
  const h = hoje();
  const grupos = [
    [rotuloQuitado, linhas.filter(quitado)],
    ['A vencer', linhas.filter((l) => !quitado(l) && l.data_venc >= h)],
    ['Vencidos', linhas.filter((l) => !quitado(l) && l.data_venc < h)],
  ];
  return grupos.map(([titulo, ls]) => ({ titulo, colunas, linhas: ls, totais: { [chaveValor]: soma(ls, chaveValor), [chaveQuitado]: soma(ls, chaveQuitado) } }));
}

// ── Contas a Pagar ──────────────────────────────────────────────────────────
const COLS_PAGAR = [
  col('cooperativa', 'Cooperativa'), col('nome_comercial', 'NomeComercial'), col('razao_social', 'Razão Social'), col('cnpj', 'CNPJ'), col('cpf', 'CPF'),
  col('meio_pag', 'Meio Pag'), col('tipo_doc', 'Tipo Doc'), col('data_doc', 'Data Doc', 'data'), col('numero', 'Numero'), col('parcela', 'Parcela'),
  col('data_venc', 'Data Venc', 'data'), col('valor_doc', 'Valor Doc', 'moeda'), col('ir', 'IR', 'moeda'), col('inss', 'INSS', 'moeda'), col('pis', 'PIS', 'moeda'),
  col('cofins', 'COFINS', 'moeda'), col('csll', 'CSLL', 'moeda'), col('iss', 'ISS', 'moeda'), col('multa_juros', 'Multa/Juros', 'moeda'), col('desconto', 'Desconto', 'moeda'),
  col('tarifas', 'Tarifas', 'moeda'), col('valor_pag', 'ValorPag', 'moeda'), col('conta_cooperativa', 'Conta Cooperativa'), col('classif_fin', 'Classif.Fin.'),
  col('ccusto', 'ccusto_denominacao'), col('historico', 'Histórico'), col('complemento', 'Complemento'), col('data_baixa', 'DataBaixa', 'data'), col('conc_extrato', 'Conc.Extrato'),
  col('cep', 'CEP'), col('cidade', 'Cidade'), col('uf', 'UF'), col('bairro', 'Bairro'), col('logradouro', 'Logradouro'), col('numero_compl', 'Numero e Complemento'),
];
const MEIO = { boleto: 'Boleto', pix: 'PIX', transferencia: 'Transferência', debito_automatico: 'Débito automático', dinheiro: 'Dinheiro', deposito: 'Depósito', outro: 'Outro' };
const TIPO_DOC = { nfe: 'NF-e', nfse: 'NFS-e', boleto: 'Boleto', recibo: 'Recibo', fatura: 'Fatura', outro: 'Outro' };

export async function modeloContasPagar({ ini, fim }) {
  const conc = await conciliados();
  const [rows] = await pool.query(
    `SELECT cp.*, f.nome AS fornecedor, f.documento, cat.nome AS categoria
       FROM contas_pagar cp JOIN fornecedores f ON f.id = cp.fornecedor_id JOIN contas_pagar_categorias cat ON cat.id = cp.categoria_id
      WHERE cp.vencimento BETWEEN ? AND ? AND cp.situacao NOT IN ('rejeitada','cancelada') ORDER BY cp.vencimento, cp.id`, [ini, fim]
  );
  const linhas = rows.map((c) => ({
    cooperativa: cooperativa(), nome_comercial: c.fornecedor, razao_social: c.fornecedor, ...cnpjOuCpf(c.documento),
    meio_pag: MEIO[c.forma_pagamento] ?? c.forma_pagamento, tipo_doc: TIPO_DOC[c.documento_tipo] ?? c.documento_tipo, data_doc: iso(c.documento_emissao),
    numero: c.documento_numero, parcela: null, data_venc: iso(c.vencimento), valor_doc: r2(c.valor), ir: null, inss: null, pis: null, cofins: null, csll: null, iss: null,
    multa_juros: r2(Number(c.juros) + Number(c.multa)), desconto: r2(c.desconto), tarifas: null, valor_pag: c.valor_pago === null ? null : r2(c.valor_pago),
    conta_cooperativa: null, classif_fin: c.categoria, ccusto: null, historico: `${c.codigo ?? ''} ${c.descricao}`.trim(), complemento: c.observacao,
    data_baixa: iso(c.data_pagamento), conc_extrato: c.situacao === 'paga' ? (conc.has(`conta_pagar:${c.id}`) ? 'Sim' : 'Não') : null,
    cep: null, cidade: null, uf: null, bairro: null, logradouro: null, numero_compl: null, situacao: c.situacao,
  }));
  return {
    titulo: RELATORIOS_MODELO.modelo_contas_pagar,
    filtros: { dataInicio: ini, dataFim: fim },
    resumo: [
      { rotulo: 'Pagos', valor: soma(linhas.filter((l) => l.situacao === 'paga'), 'valor_pag'), tipo: 'moeda' },
      { rotulo: 'A vencer', valor: soma(linhas.filter((l) => l.situacao !== 'paga' && l.data_venc >= hoje()), 'valor_doc'), tipo: 'moeda' },
      { rotulo: 'Vencidos', valor: soma(linhas.filter((l) => l.situacao !== 'paga' && l.data_venc < hoje()), 'valor_doc'), tipo: 'moeda' },
    ],
    divergencias: [],
    secoes: tresSecoes(linhas, COLS_PAGAR, (l) => l.situacao === 'paga', 'Pagos', 'valor_doc', 'valor_pag'),
    avisos: ['Período pela data de vencimento.', semDados(['Parcela', 'IR', 'INSS', 'PIS', 'COFINS', 'CSLL', 'ISS', 'Tarifas', 'Conta Cooperativa', 'ccusto_denominacao', 'endereço do fornecedor'])],
  };
}

// ── Contas a Receber ────────────────────────────────────────────────────────
const COLS_RECEBER = [
  col('cooperativa', 'Cooperativa'), col('nome_comercial', 'Nome Comercial'), col('razao_social', 'Razão Social'), col('cnpj', 'CNPJ'), col('cpf', 'CPF'),
  col('meio_pag', 'Meio Pag'), col('tipo_doc', 'Tipo Doc'), col('data_doc', 'Data Doc', 'data'), col('numero', 'Numero'), col('parcela', 'Parcela'),
  col('data_venc', 'Data Venc', 'data'), col('dt_repasse', 'Dt.Repasse', 'data'), col('valor_doc', 'Valor Doc', 'moeda'), col('ir', 'IR', 'moeda'), col('inss', 'INSS', 'moeda'),
  col('pis', 'PIS', 'moeda'), col('cofins', 'COFINS', 'moeda'), col('csll', 'CSLL', 'moeda'), col('iss', 'ISS', 'moeda'), col('multa_juros', 'Multa/Juros', 'moeda'),
  col('desconto', 'Desconto', 'moeda'), col('tarifas', 'Tarifas', 'moeda'), col('valor_rec', 'ValorRec', 'moeda'), col('conta_cooperativa', 'Conta Cooperativa'),
  col('classif_fin', 'Classif.Fin.'), col('ccusto', 'ccusto_denominacao'), col('historico', 'Histórico'), col('complemento', 'Complemento'), col('data_baixa', 'DataBaixa', 'data'),
  col('conc_extrato', 'Conc.Extrato'), col('cep', 'CEP'), col('cidade', 'Cidade'), col('uf', 'UF'), col('bairro', 'Bairro'), col('logradouro', 'Logradouro'), col('numero_compl', 'Numero e Complemento'),
];

/** Data do último pagamento a cooperado (pago) ligado a cada processo. */
async function repassePorProcesso() {
  const [pags] = await pool.query(`SELECT data_pagamento, processos_vinculados FROM cooperado_pagamentos WHERE situacao = 'pago' AND data_pagamento IS NOT NULL`).catch(() => [[]]);
  const m = new Map();
  for (const p of pags) for (const v of json(p.processos_vinculados, [])) {
    const d = iso(p.data_pagamento);
    if (!m.has(v.id) || m.get(v.id) < d) m.set(v.id, d);
  }
  return m;
}

export async function modeloContasReceber({ ini, fim }) {
  const conc = await conciliados();
  const repasse = await repassePorProcesso();
  const [rows] = await pool.query(
    `SELECT c.*, e.nome_empresa, e.cnpj, e.cpf, e.cep, e.cidade, e.uf, e.bairro, e.rua, e.numero AS end_numero, e.complemento AS end_compl,
            p.codigo AS processo_codigo, p.competencia, p.centro_custo,
            n.numero AS nota_numero, n.data_emissao, n.valor_irrf, n.valor_inss, n.valor_pis, n.valor_cofins, n.valor_csll, n.valor_iss, n.iss_retido
       FROM faturamento_cobrancas c JOIN empresas e ON e.id = c.empresa_id JOIN faturamento_processos p ON p.id = c.processo_id
       LEFT JOIN faturamento_notas n ON n.id = c.nota_id
      WHERE c.vencimento BETWEEN ? AND ? AND c.status <> 'cancelada' ORDER BY c.vencimento, c.id`, [ini, fim]
  );
  const ids = rows.map((r) => r.id);
  const [recs] = ids.length ? await pool.query(
    `SELECT id, cobranca_id, valor, juros, multa, desconto, data_pagamento FROM financeiro_recebimentos WHERE situacao = 'ativo' AND cobranca_id IN (?)`, [ids]
  ) : [[]];
  const porCob = new Map();
  for (const r of recs) { if (!porCob.has(r.cobranca_id)) porCob.set(r.cobranca_id, []); porCob.get(r.cobranca_id).push(r); }
  const FORMA = { boleto: 'Boleto', pix: 'PIX', transferencia: 'Transferência', deposito: 'Depósito', outro: 'Outro' };
  const linhas = rows.map((c) => {
    const rs = porCob.get(c.id) || [];
    const datas = rs.map((r) => iso(r.data_pagamento)).sort();
    return {
      cooperativa: cooperativa(), nome_comercial: c.nome_empresa, razao_social: c.nome_empresa, cnpj: so(c.cnpj) || null, cpf: so(c.cpf) || null,
      meio_pag: FORMA[c.forma] ?? c.forma, tipo_doc: c.nota_numero ? 'NFS-e' : 'Cobrança', data_doc: iso(c.data_emissao), numero: c.nota_numero || c.codigo, parcela: null,
      data_venc: iso(c.vencimento), dt_repasse: repasse.get(c.processo_id) ?? null, valor_doc: r2(c.valor),
      ir: c.nota_numero ? r2(c.valor_irrf) : null, inss: c.nota_numero ? r2(c.valor_inss) : null, pis: c.nota_numero ? r2(c.valor_pis) : null,
      cofins: c.nota_numero ? r2(c.valor_cofins) : null, csll: c.nota_numero ? r2(c.valor_csll) : null, iss: c.nota_numero ? (Number(c.iss_retido) ? r2(c.valor_iss) : 0) : null,
      multa_juros: r2(rs.reduce((s, r) => s + Number(r.juros) + Number(r.multa || 0), 0)), desconto: r2(rs.reduce((s, r) => s + Number(r.desconto), 0)), tarifas: null,
      valor_rec: rs.length ? r2(rs.reduce((s, r) => s + Number(r.valor), 0)) : null, conta_cooperativa: c.banco_codigo ? `Banco ${c.banco_codigo}` : null,
      classif_fin: null, ccusto: c.centro_custo, historico: `${c.codigo} · ${c.processo_codigo} · ${String(c.competencia).split('-').reverse().join('/')}`, complemento: c.observacao,
      data_baixa: datas[datas.length - 1] ?? null, conc_extrato: rs.length ? (rs.some((r) => conc.has(`recebimento:${r.id}`)) ? 'Sim' : 'Não') : null,
      cep: c.cep, cidade: c.cidade, uf: c.uf, bairro: c.bairro, logradouro: c.rua, numero_compl: [c.end_numero, c.end_compl].filter(Boolean).join(' ') || null, status: c.status,
    };
  });
  const quitado = (l) => ['paga', 'divergente'].includes(l.status);
  return {
    titulo: RELATORIOS_MODELO.modelo_contas_receber,
    filtros: { dataInicio: ini, dataFim: fim },
    resumo: [
      { rotulo: 'Recebidos', valor: soma(linhas.filter(quitado), 'valor_rec'), tipo: 'moeda' },
      { rotulo: 'A vencer', valor: soma(linhas.filter((l) => !quitado(l) && l.data_venc >= hoje()), 'valor_doc'), tipo: 'moeda' },
      { rotulo: 'Vencidos', valor: soma(linhas.filter((l) => !quitado(l) && l.data_venc < hoje()), 'valor_doc'), tipo: 'moeda' },
    ],
    divergencias: [],
    secoes: tresSecoes(linhas, COLS_RECEBER, quitado, 'Recebidos', 'valor_doc', 'valor_rec'),
    avisos: ['Período pela data de vencimento. Retenções (IR, INSS, PIS, COFINS, CSLL, ISS) como registradas na nota fiscal. Dt.Repasse: último pagamento a cooperado ligado ao processo.',
      semDados(['Parcela', 'Tarifas', 'Classif.Fin.'])],
  };
}

// ── Pagamentos Cooperados ───────────────────────────────────────────────────
const COLS_PAG_COOP = [
  col('cooperativa', 'Cooperativa'), col('contrato', 'Contrato'), col('razao_social', 'Razão Social'), col('cnpj', 'CNPJ'), col('processo', 'Processo'),
  col('data_ref', 'DataRef', 'competencia'), col('numero_nf', 'NumeroNF'), col('obs_processo', 'ObservacaoProcesso'), col('matricula', 'Matricula'), col('nome', 'Nome'),
  col('cpf', 'Cpf'), col('banco', 'Banco'), col('agencia', 'Agência'), col('conta', 'Conta'), col('dig', 'Dig'), col('meio_pag', 'Meio Pag.'), col('tipo_pag', 'Tipo Pag.'),
  col('valor_pag', 'Valor Pag.', 'moeda'), col('conta_cooperativa', 'Conta Cooperativa'), col('classif_fin', 'Classif.Fin.'), col('historico', 'Histórico'),
  col('data_baixa', 'DataBaixa', 'data'), col('conc_extrato', 'Conc.Extrato'),
];

export async function modeloPagamentosCooperados({ ini, fim }) {
  const conc = await conciliados();
  const [rows] = await pool.query(
    `SELECT p.*, c.nome, c.cpf, c.matricula,
            (SELECT CONCAT(l.id, '|', COALESCE(l.codigo, ''), '|', l.modalidade, '|', COALESCE(l.banco_codigo, '')) FROM pagamento_lote_itens i JOIN pagamento_lotes l ON l.id = i.lote_id
              WHERE i.pagamento_id = p.id AND i.situacao <> 'removido' ORDER BY i.id DESC LIMIT 1) AS lote
       FROM cooperado_pagamentos p JOIN ra_candidatos c ON c.id = p.candidato_id
      WHERE p.competencia BETWEEN ? AND ? AND p.situacao = 'pago' ORDER BY p.competencia, c.nome`, [ini, fim]
  );
  const idsProc = [...new Set(rows.flatMap((p) => json(p.processos_vinculados, []).map((v) => v.id)))];
  const procs = new Map();
  if (idsProc.length) {
    const [ps] = await pool.query(
      `SELECT p.id, p.codigo, p.observacao, e.nome_empresa, e.cnpj,
              (SELECT GROUP_CONCAT(n.numero ORDER BY n.id SEPARATOR ', ') FROM faturamento_notas n WHERE n.processo_id = p.id AND n.status = 'emitida') AS notas
         FROM faturamento_processos p JOIN empresas e ON e.id = p.empresa_id WHERE p.id IN (?)`, [idsProc]
    );
    for (const p of ps) procs.set(p.id, p);
  }
  const MOD = { credito_conta: 'Crédito em conta', ted: 'TED', pix: 'PIX' };
  const linhas = rows.map((p) => {
    const ps = json(p.processos_vinculados, []).map((v) => procs.get(v.id)).filter(Boolean);
    const db = json(p.dados_bancarios, {}) || {};
    const [loteId, loteCod, modalidade, bancoLote] = String(p.lote || '').split('|');
    const juntar = (k) => [...new Set(ps.map((x) => x[k]).filter(Boolean))].join(', ') || null;
    return {
      cooperativa: cooperativa(), contrato: null, razao_social: juntar('nome_empresa'), cnpj: juntar('cnpj'), processo: juntar('codigo'), data_ref: p.competencia,
      numero_nf: juntar('notas'), obs_processo: juntar('observacao'), matricula: p.matricula, nome: p.nome, cpf: so(p.cpf) || null,
      banco: db.codigo_banco ?? null, agencia: db.agencia ?? null, conta: db.conta ?? null, dig: db.digito ?? null,
      meio_pag: p.lote ? `Arquivo (${MOD[modalidade] ?? modalidade})` : 'Manual', tipo_pag: p.tipo === 'adiantamento' ? 'Adiantamento' : 'Repasse',
      valor_pag: r2(p.valor_liquido), conta_cooperativa: bancoLote ? `Banco ${bancoLote}` : null, classif_fin: null,
      historico: [p.codigo, loteCod].filter(Boolean).join(' · '), data_baixa: iso(p.data_pagamento),
      conc_extrato: loteId ? (conc.has(`lote:${Number(loteId)}`) ? 'Sim' : 'Não') : null,
    };
  });
  return {
    titulo: RELATORIOS_MODELO.modelo_pagamentos_cooperados,
    filtros: { competenciaInicio: ini, competenciaFim: fim },
    resumo: [
      { rotulo: 'Pagamentos', valor: linhas.length, tipo: 'numero' },
      { rotulo: 'Via arquivo', valor: soma(linhas.filter((l) => l.meio_pag !== 'Manual'), 'valor_pag'), tipo: 'moeda' },
      { rotulo: 'Manual', valor: soma(linhas.filter((l) => l.meio_pag === 'Manual'), 'valor_pag'), tipo: 'moeda' },
    ],
    divergencias: [],
    secoes: [{ titulo: 'Pagamentos Cooperados', colunas: COLS_PAG_COOP, linhas, totais: { valor_pag: soma(linhas, 'valor_pag') } }],
    avisos: ['Só pagamentos confirmados como pagos, pela competência. Conc.Extrato: lote conciliado com o extrato OFX.', semDados(['Contrato', 'Classif.Fin.'])],
  };
}

// ── Mapa (Notas Emitidas e Canceladas) ──────────────────────────────────────
const CAMPOS_FAT = [
  ['prod', 'PROD', (v) => v.remuneracao + v.periculosidade + v.hora_excedente + v.hora_excedente_100], ['adicnot', 'ADICNOT', (v) => v.ad_noturno],
  ['insalubr', 'INSALUBR', (v) => v.insalubridade], ['dar', 'DAR', (v) => v.prov_dar], ['dsr', 'DSR', (v) => v.dsr_folga],
  ['ajcusto', 'AJCUSTO', (v) => v.ajuda_custo + v.vr + v.vt], ['bonif', 'BONIF', (v) => v.bonificacao], ['reembolso', 'REEMBOLSO', (v) => v.reembolso],
  ['tx_adm', 'TX-ADM', (v) => v.taxa_adm], ['ajimpostos', 'AJIMPOSTOS', null], ['prod2', 'PROD2', null],
];
const FOLHA_RUBRICA = { prodfol: ['1010'], adicnotfol: ['1020'], insalubrfol: ['1021'], ajcustofol: ['2027', '2028', '2034'] };
const FOLHA_CATEGORIA = { boniffol: ['bonificacao'], reembolsofol: ['reembolso'] };
const COLS_FOLHA_SEM_DADOS = ['comissao', 'darfol', 'dsrfol', 'adiant', 'sobras', 'prod2fol', 'outrosefol', 'quotas', 'rateioadm', 'desc1fol', 'desc2fol', 'tarifa_ted', 'convenio', 'seguro', 'descadiant', 'inss', 'irpf'];

export async function modeloMapaNotas({ ini, fim }) {
  const [notas] = await pool.query(
    `SELECT n.*, p.codigo AS processo_codigo, p.competencia, p.cooperativa, p.id AS pid, e.cnpj, e.cpf, u.nome_unidade,
            (SELECT MIN(c.vencimento) FROM faturamento_cobrancas c WHERE c.nota_id = n.id AND c.status <> 'cancelada') AS vencimento,
            (SELECT COALESCE(SUM(c.valor_recebido), 0) FROM faturamento_cobrancas c WHERE c.nota_id = n.id AND c.status <> 'cancelada') AS recebido,
            (SELECT MAX(r.data_pagamento) FROM financeiro_recebimentos r JOIN faturamento_cobrancas c ON c.id = r.cobranca_id WHERE c.nota_id = n.id AND r.situacao = 'ativo') AS data_baixa
       FROM faturamento_notas n JOIN faturamento_processos p ON p.id = n.processo_id JOIN empresas e ON e.id = p.empresa_id
       LEFT JOIN parametro_unidades u ON u.id = p.unidade_id
      WHERE n.numero IS NOT NULL AND n.status IN ('emitida','cancelada') AND n.data_emissao BETWEEN ? AND ? ORDER BY n.data_emissao, n.id`, [ini, fim]
  );
  const pids = [...new Set(notas.map((n) => n.pid))];
  const itensPorProc = new Map();
  const respPorProc = new Map();
  const folhaPorProc = new Map();
  if (pids.length) {
    const [itens] = await pool.query(`SELECT id, processo_id, candidato_id, valores_json FROM faturamento_itens WHERE processo_id IN (?)`, [pids]);
    for (const it of itens) { if (!itensPorProc.has(it.processo_id)) itensPorProc.set(it.processo_id, []); itensPorProc.get(it.processo_id).push(it); }
    const [resp] = await pool.query(`SELECT processo_id, papel, usuario_nome FROM faturamento_responsaveis WHERE processo_id IN (?)`, [pids]).catch(() => [[]]);
    for (const r of resp) { if (!respPorProc.has(r.processo_id)) respPorProc.set(r.processo_id, []); respPorProc.get(r.processo_id).push(r); }
    const idItens = itens.map((i) => i.id);
    if (idItens.length) {
      const [lancs] = await pool.query(
        `SELECT origem_ref, rubrica, categoria, tipo, valor FROM cooperado_lancamentos WHERE situacao <> 'cancelado' AND origem = 'faturamento' AND origem_ref IN (?)`,
        [idItens.map((i) => `faturamento_itens#${i}`)]
      ).catch(() => [[]]);
      const procDoItem = new Map(itens.map((i) => [`faturamento_itens#${i.id}`, i.processo_id]));
      for (const l of lancs) {
        const pid = procDoItem.get(l.origem_ref);
        if (!folhaPorProc.has(pid)) folhaPorProc.set(pid, []);
        folhaPorProc.get(pid).push(l);
      }
    }
  }
  const nomesPapel = (pid, papeis) => [...new Set((respPorProc.get(pid) || []).filter((r) => papeis.some((p) => String(r.papel).toLowerCase().includes(p))).map((r) => r.usuario_nome))].join(', ') || null;
  const linhas = notas.map((n) => {
    const cancelada = n.status === 'cancelada';
    const itens = itensPorProc.get(n.pid) || [];
    const vals = itens.map((i) => json(i.valores_json, null)).filter(Boolean);
    const z = (k) => vals.reduce((s, v) => s + (Number(v[k]) || 0), 0);
    const V = new Proxy({}, { get: (_, k) => z(k) });
    const l = {
      tipo_doc: cancelada ? 'NFS-e cancelada' : 'NFS-e', processo_princ: n.processo_codigo, num_nf: n.numero, num_nd: null, dt_emissao: iso(n.data_emissao),
      data_venc: iso(n.vencimento), contrato: null, cnpj: so(n.cnpj || n.cpf) || null, mes_base: Number(String(n.competencia).slice(5, 7)),
      ano_base: Number(String(n.competencia).slice(0, 4)), data_ref: n.competencia, classif: null, unidade: n.nome_unidade || null,
      ref_comercial: nomesPapel(n.pid, ['comercial', 'consultor']), pos_vendas: nomesPapel(n.pid, ['pos', 'pós']), ref_geral: nomesPapel(n.pid, ['geral', 'executivo']),
      qt_coop: new Set(itens.map((i) => i.candidato_id).filter(Boolean)).size,
      fat_liquido: cancelada ? 0 : r2(n.valor_liquido ?? n.valor_servicos), dt_baixa: iso(n.data_baixa), vr_recebido: cancelada ? 0 : r2(n.recebido),
    };
    for (const [k, , fn] of CAMPOS_FAT) l[k] = fn && vals.length && !cancelada ? r2(fn(V)) : null;
    l.entradas_fat = cancelada ? 0 : r2(n.valor_servicos);
    l.desc = cancelada ? 0 : r2(n.valor_deducoes);
    l.irrf = cancelada ? 0 : r2(n.valor_irrf); l.cofins = cancelada ? 0 : r2(n.valor_cofins); l.pis = cancelada ? 0 : r2(n.valor_pis);
    l.iss = cancelada ? 0 : (Number(n.iss_retido) ? r2(n.valor_iss) : 0);
    l.saidas_fat = r2(l.desc + l.irrf + l.cofins + l.pis + l.iss + (cancelada ? 0 : Number(n.valor_csll) + Number(n.valor_inss) + Number(n.outras_retencoes)));
    const fol = folhaPorProc.get(n.pid) || [];
    const cred = (f) => r2(fol.filter((x) => x.tipo === 'credito' && f(x)).reduce((s, x) => s + Number(x.valor), 0));
    for (const [k, rubs] of Object.entries(FOLHA_RUBRICA)) l[k] = cred((x) => rubs.includes(x.rubrica));
    for (const [k, cats] of Object.entries(FOLHA_CATEGORIA)) l[k] = cred((x) => cats.includes(x.categoria));
    for (const k of COLS_FOLHA_SEM_DADOS) l[k] = null;
    l.entradas_fol = cred(() => true);
    l.liquido_fol = null;
    return l;
  });
  const colunas = [
    col('tipo_doc', 'TipoDoc'), col('processo_princ', 'ProcessoPrinc'), col('num_nf', 'NumNF'), col('num_nd', 'NumND'), col('dt_emissao', 'DtEmissão', 'data'),
    col('data_venc', 'DataVenc', 'data'), col('contrato', 'Contrato'), col('cnpj', 'CNPJ'), col('mes_base', 'MesBase', 'numero'), col('ano_base', 'AnoBase', 'numero'),
    col('data_ref', 'DataRef', 'competencia'), col('classif', 'Classif'), col('unidade', 'Unidade'), col('ref_comercial', 'Ref.Comercial'), col('pos_vendas', 'PosVendas'),
    col('ref_geral', 'Ref.Geral'), col('qt_coop', 'QtCoop', 'numero'), col('fat_liquido', 'FAT.LIQUIDO', 'moeda'), col('dt_baixa', 'DtBaixa', 'data'), col('vr_recebido', 'VR.RECEBIDO', 'moeda'),
    ...CAMPOS_FAT.map(([k, t]) => col(k, t, 'moeda')), col('entradas_fat', 'ENTRADAS FAT', 'moeda'), col('desc', 'DESC', 'moeda'), col('irrf', 'IRRF', 'moeda'),
    col('cofins', 'COFINS', 'moeda'), col('pis', 'PIS', 'moeda'), col('iss', 'ISS', 'moeda'), col('saidas_fat', 'SAIDAS FAT', 'moeda'),
    col('prodfol', 'PRODFOL', 'moeda'), col('adicnotfol', 'ADICNOTFOL', 'moeda'), col('insalubrfol', 'INSALUBRFOL', 'moeda'), col('comissao', 'COMISSAO', 'moeda'),
    col('darfol', 'DARFOL', 'moeda'), col('dsrfol', 'DSRFOL', 'moeda'), col('adiant', 'ADIANT', 'moeda'), col('ajcustofol', 'AJCUSTOFOL', 'moeda'), col('boniffol', 'BONIFFOL', 'moeda'),
    col('reembolsofol', 'REEMBOLSOFOL', 'moeda'), col('sobras', 'SOBRAS', 'moeda'), col('prod2fol', 'PROD2FOL', 'moeda'), col('outrosefol', 'OUTROSEFOL', 'moeda'),
    col('entradas_fol', 'ENTRADAS FOL', 'moeda'), col('quotas', 'QUOTAS', 'moeda'), col('rateioadm', 'RATEIOADM', 'moeda'), col('desc1fol', 'DESC1FOL', 'moeda'),
    col('desc2fol', 'DESC2FOL', 'moeda'), col('tarifa_ted', 'TARIFA_TED', 'moeda'), col('convenio', 'CONVENIO', 'moeda'), col('seguro', 'SEGURO', 'moeda'),
    col('descadiant', 'DESCADIANT', 'moeda'), col('inss', 'INSS', 'moeda'), col('irpf', 'IRPF', 'moeda'), col('liquido_fol', 'LIQUIDO FOL', 'moeda'),
  ];
  const tot = {};
  for (const c of colunas) if (c.tipo === 'moeda') tot[c.chave] = soma(linhas, c.chave);
  return {
    titulo: RELATORIOS_MODELO.modelo_mapa_notas,
    filtros: { dataInicio: ini, dataFim: fim },
    resumo: [
      { rotulo: 'Notas emitidas', valor: linhas.filter((l) => l.tipo_doc === 'NFS-e').length, tipo: 'numero' },
      { rotulo: 'Notas canceladas', valor: linhas.filter((l) => l.tipo_doc !== 'NFS-e').length, tipo: 'numero' },
      { rotulo: 'Faturamento líquido', valor: soma(linhas, 'fat_liquido'), tipo: 'moeda' },
      { rotulo: 'Recebido', valor: soma(linhas, 'vr_recebido'), tipo: 'moeda' },
    ],
    divergencias: [],
    secoes: [{ titulo: 'Mapa de notas', colunas, linhas, totais: tot }],
    avisos: [
      'Período pela data de emissão. Colunas do faturamento (PROD a TX-ADM) vêm dos valores congelados na aprovação do processo; ENTRADAS/SAÍDAS FAT e retenções, da nota fiscal.',
      'Correspondência usada (a confirmar com a ATESA): PROD = remuneração + periculosidade + horas excedentes; AJCUSTO = ajuda de custo + VR + VT; DAR = provisão DAR. Colunas FOL = repasse lançado para os cooperados do processo, por rubrica (1010, 1020, 1021, 2027/2028/2034).',
      'Descontos da folha (INSS, IRPF, rateio, quotas, seguro, adiantamentos, tarifa) são por cooperado e competência, não por nota: veja a Relação Geral de Repasse.',
      semDados(['NumND', 'Contrato', 'Classif', 'AJIMPOSTOS', 'PROD2', 'COMISSAO', 'DARFOL', 'DSRFOL', 'SOBRAS', 'PROD2FOL', 'OUTROSEFOL', 'CONVENIO', 'LIQUIDO FOL']),
    ],
  };
}

// ── Lançamentos de repasse por cooperado (base do IR e da Relação Geral) ────
async function lancamentosRepasse(ini, fim) {
  const [lancs] = await pool.query(
    `SELECT l.candidato_id, l.competencia, l.tipo, l.categoria, l.rubrica, l.descricao, l.valor, c.nome, c.matricula, c.cpf
       FROM cooperado_lancamentos l JOIN ra_candidatos c ON c.id = l.candidato_id
      WHERE l.competencia BETWEEN ? AND ? AND l.situacao <> 'cancelado' ORDER BY c.nome, l.rubrica`, [ini, fim]
  );
  return lancs;
}

const DENOMINACAO_CATEGORIA = {
  ...Object.fromEntries(RUBRICAS_REPASSE.map((r) => [r.categoria, r.descricao])),
  inss: 'INSS', irrf: 'IRRF', rateio: 'RATEIO ADMINISTRATIVO', seguro_vida: 'SEGURO DE VIDA', quota_parte: 'QUOTA-PARTE', cota: 'QUOTA-PARTE',
  adiantamento: 'ADIANTAMENTO', compensacao_adiantamento: 'DESCONTO DE ADIANTAMENTO', desconto_cliente: 'DESCONTO DO CLIENTE', desconto_fixo: 'DESCONTO',
  ajuste: 'AJUSTE', outro: 'OUTROS', saldo_anterior: 'SALDO ANTERIOR', saldo_transferido: 'SALDO TRANSFERIDO',
};
const RUBRICA_CATEGORIA = { rateio: RUBRICA_RATEIO, inss: RUBRICA_INSS, irrf: RUBRICA_IRRF };

// ── Relatório IR por Conta Repasse e Período ────────────────────────────────
export async function modeloIr({ ini, fim }) {
  const lancs = await lancamentosRepasse(ini, fim);
  const [nits] = await pool.query(`SELECT candidato_id, nit FROM ra_dados_sensiveis`).catch(() => [[]]);
  const nit = new Map(nits.map((n) => [n.candidato_id, n.nit]));
  const [rem] = await pool.query(`SELECT candidato_id, competencia, valor_bruto FROM esocial_remuneracoes WHERE competencia BETWEEN ? AND ?`, [ini, fim]).catch(() => [[]]);
  const brutoEsocial = new Map(rem.map((r) => [`${r.candidato_id}|${r.competencia}`, Number(r.valor_bruto)]));
  const grupos = new Map();
  for (const l of lancs) {
    const k = `${l.competencia}|${l.candidato_id}`;
    if (!grupos.has(k)) grupos.set(k, { competencia: l.competencia, candidato_id: l.candidato_id, nome: l.nome, matricula: l.matricula, base: 0, ir: 0 });
    const g = grupos.get(k);
    if (l.tipo === 'credito' && String(l.rubrica || '').startsWith('1')) g.base += Number(l.valor);
    if (l.tipo === 'debito' && (l.categoria === 'irrf' || l.rubrica === RUBRICA_IRRF)) g.ir += Number(l.valor);
  }
  const porComp = new Map();
  for (const g of grupos.values()) {
    const base = brutoEsocial.get(`${g.candidato_id}|${g.competencia}`) ?? g.base;
    if (!porComp.has(g.competencia)) porComp.set(g.competencia, []);
    porComp.get(g.competencia).push({ matricula: g.matricula, nome: g.nome, inss_pis: nit.get(g.candidato_id) ?? null, qtd_perc: null, base: r2(base), total: r2(g.ir) });
  }
  const secoes = [...porComp.entries()].sort().map(([comp, linhas]) => ({
    titulo: `${cooperativa()} · Data de Referência: ${comp.split('-').reverse().join('/')} · Total de Cooperados: ${linhas.length}`,
    colunas: [col('matricula', 'Matr.'), col('nome', 'Nome'), col('inss_pis', 'Inss/Pis'), col('qtd_perc', 'Qtd./Perc', 'numero'), col('base', 'Base', 'moeda'), col('total', 'Total', 'moeda')],
    linhas, totais: { base: soma(linhas, 'base'), total: soma(linhas, 'total') },
  }));
  const todas = secoes.flatMap((s) => s.linhas);
  return {
    titulo: RELATORIOS_MODELO.modelo_ir,
    filtros: { competenciaInicio: ini, competenciaFim: fim },
    resumo: [{ rotulo: 'Cooperados', valor: todas.length, tipo: 'numero' }, { rotulo: 'Base', valor: soma(todas, 'base'), tipo: 'moeda' }, { rotulo: 'IR', valor: soma(todas, 'total'), tipo: 'moeda' }],
    divergencias: [],
    secoes,
    avisos: ['Total = IRRF lançado no repasse da competência. Base = bruto informado no eSocial; sem ele, a soma das rubricas 1xxx do repasse (deduções e alíquota a confirmar com a ATESA).',
      semDados(['Qtd./Perc', 'separação por processo'])],
  };
}

// ── Relação Geral de Repasse ────────────────────────────────────────────────
export async function modeloRelacaoRepasse({ ini, fim }) {
  const lancs = await lancamentosRepasse(ini, fim);
  const [funcoes] = await pool.query(
    `SELECT i.candidato_id, MAX(i.atividade) AS funcao FROM faturamento_itens i JOIN faturamento_processos p ON p.id = i.processo_id
      WHERE p.competencia BETWEEN ? AND ? GROUP BY i.candidato_id`, [ini, fim]
  ).catch(() => [[]]);
  const funcao = new Map(funcoes.map((f) => [f.candidato_id, f.funcao]));
  const coops = new Map();
  for (const l of lancs) {
    if (!coops.has(l.candidato_id)) coops.set(l.candidato_id, { nome: l.nome, matricula: l.matricula, itens: new Map() });
    const cod = l.rubrica || RUBRICA_CATEGORIA[l.categoria] || '';
    const den = DENOMINACAO_CATEGORIA[l.categoria] || l.descricao;
    const k = `${cod}|${den}`;
    const it = coops.get(l.candidato_id).itens;
    if (!it.has(k)) it.set(k, { codigo: cod, denominacao: den, producao: 0, descontos: 0 });
    it.get(k)[l.tipo === 'credito' ? 'producao' : 'descontos'] += Number(l.valor);
  }
  const linhas = [];
  let totalLiquido = 0;
  for (const [cid, c] of [...coops.entries()].sort((a, b) => String(a[1].nome).localeCompare(String(b[1].nome)))) {
    const itens = [...c.itens.values()].sort((a, b) => String(a.codigo || '9999').localeCompare(String(b.codigo || '9999')));
    const base = { matricula: c.matricula, cooperado: c.nome, funcao: funcao.get(cid) ?? null };
    for (const it of itens) linhas.push({ ...base, codigo: it.codigo, denominacao: it.denominacao, producao: it.producao ? r2(it.producao) : null, descontos: it.descontos ? r2(it.descontos) : null });
    const prod = r2(itens.reduce((s, i) => s + i.producao, 0));
    const desc = r2(itens.reduce((s, i) => s + i.descontos, 0));
    linhas.push({ ...base, codigo: '', denominacao: 'Totais:', producao: prod, descontos: desc });
    linhas.push({ ...base, codigo: '', denominacao: 'Vr.Líquido:', producao: r2(prod - desc), descontos: null });
    totalLiquido += prod - desc;
  }
  const totaisLinhas = linhas.filter((l) => l.denominacao === 'Totais:');
  return {
    titulo: RELATORIOS_MODELO.modelo_relacao_repasse,
    filtros: { competenciaInicio: ini, competenciaFim: fim },
    resumo: [
      { rotulo: 'Cooperados', valor: coops.size, tipo: 'numero' },
      { rotulo: 'Produção', valor: soma(totaisLinhas, 'producao'), tipo: 'moeda' },
      { rotulo: 'Descontos', valor: soma(totaisLinhas, 'descontos'), tipo: 'moeda' },
      { rotulo: 'Líquido', valor: r2(totalLiquido), tipo: 'moeda' },
    ],
    divergencias: [],
    secoes: [{
      titulo: `${cooperativa()} · Período: ${ini.split('-').reverse().join('/')} a ${fim.split('-').reverse().join('/')}`,
      colunas: [col('matricula', 'Matrícula'), col('cooperado', 'Cooperado'), col('funcao', 'Função'), col('codigo', 'Cód.'), col('denominacao', 'Denominação'),
        col('producao', 'Produção', 'moeda'), col('descontos', 'Descontos', 'moeda')],
      linhas,
    }],
    avisos: ['Lançamentos do repasse (Financeiro → Lançamentos de cooperados) da competência, exceto cancelados. Função: atividade do cooperado no faturamento.'],
  };
}

// ── Fluxo Financeiro (extrato bancário) ─────────────────────────────────────
export async function modeloFluxoFinanceiro({ ini, fim }) {
  await garantirEstruturaExtratos();
  const [contas] = await pool.query(`SELECT DISTINCT banco_codigo, agencia, conta FROM financeiro_extrato_lancamentos ORDER BY banco_codigo, agencia, conta`);
  const secoes = [];
  const avisos = ['Movimentos dos extratos OFX importados (Financeiro → Extratos). Saldo anterior calculado a partir do saldo do último extrato da conta.'];
  const resumo = [];
  for (const ct of contas) {
    const chave = [ct.banco_codigo, ct.agencia, ct.conta];
    const filtroConta = `banco_codigo <=> ? AND agencia <=> ? AND conta <=> ?`;
    const [[ref]] = await pool.query(`SELECT saldo_final, saldo_data FROM financeiro_extratos WHERE ${filtroConta} AND saldo_final IS NOT NULL ORDER BY saldo_data DESC, id DESC LIMIT 1`, chave);
    let saldoAnterior = null;
    if (ref) {
      const sd = iso(ref.saldo_data);
      // saldo no fim de (ini - 1) = saldo em sd - movimentos de ini até sd (ou + movimentos de sd+1 até ini-1)
      const [[mv]] = sd >= ini
        ? await pool.query(`SELECT COALESCE(SUM(IF(tipo='credito', valor, -valor)), 0) s FROM financeiro_extrato_lancamentos WHERE ${filtroConta} AND data BETWEEN ? AND ?`, [...chave, ini, sd])
        : await pool.query(`SELECT COALESCE(SUM(IF(tipo='credito', valor, -valor)), 0) s FROM financeiro_extrato_lancamentos WHERE ${filtroConta} AND data > ? AND data < ?`, [...chave, sd, ini]);
      saldoAnterior = r2(sd >= ini ? Number(ref.saldo_final) - Number(mv.s) : Number(ref.saldo_final) + Number(mv.s));
    } else {
      avisos.push(`Conta ${chave.filter(Boolean).join(' / ')}: extrato sem saldo informado; saldo anterior em branco.`);
    }
    const [movs] = await pool.query(
      `SELECT x.*,
              r.pagador_nome AS rec_pagador, c.codigo AS rec_cobranca, e.nome_empresa AS rec_empresa, p.centro_custo AS rec_ccusto,
              cp.descricao AS cp_descricao, f.nome AS cp_fornecedor, cat.nome AS cp_categoria, l.codigo AS lote_codigo
         FROM financeiro_extrato_lancamentos x
         LEFT JOIN financeiro_recebimentos r ON x.conciliacao_tipo = 'recebimento' AND r.id = x.conciliacao_ref_id
         LEFT JOIN faturamento_cobrancas c ON c.id = r.cobranca_id LEFT JOIN empresas e ON e.id = c.empresa_id LEFT JOIN faturamento_processos p ON p.id = c.processo_id
         LEFT JOIN contas_pagar cp ON x.conciliacao_tipo = 'conta_pagar' AND cp.id = x.conciliacao_ref_id
         LEFT JOIN fornecedores f ON f.id = cp.fornecedor_id LEFT JOIN contas_pagar_categorias cat ON cat.id = cp.categoria_id
         LEFT JOIN pagamento_lotes l ON x.conciliacao_tipo = 'lote' AND l.id = x.conciliacao_ref_id
        WHERE x.banco_codigo <=> ? AND x.agencia <=> ? AND x.conta <=> ? AND x.data BETWEEN ? AND ? ORDER BY x.data, x.id`, [...chave, ini, fim]
    );
    let saldo = saldoAnterior ?? 0;
    const linhas = movs.map((m) => {
      const v = Number(m.valor);
      saldo = r2(saldo + (m.tipo === 'credito' ? v : -v));
      const pagoA = m.rec_empresa || m.rec_pagador || m.cp_fornecedor || (m.lote_codigo ? 'Cooperados (lote de pagamento)' : null) || m.descricao;
      const classif = m.cp_categoria || (m.conciliacao_tipo === 'recebimento' ? 'Recebimento de cliente' : m.conciliacao_tipo === 'lote' ? 'Repasse a cooperados' : null);
      return {
        nr_interno: m.id, data: iso(m.data), tipo: m.tipo === 'credito' ? 'C' : 'D', n_doc: m.documento, pago_recebido: pagoA,
        entradas: m.tipo === 'credito' ? r2(v) : null, saidas: m.tipo === 'debito' ? r2(v) : null, conc: Number(m.conciliado) ? 'Sim' : 'Não',
        saldo: saldoAnterior === null ? null : saldo, classif_fin: classif, centro_custo: m.rec_ccusto || null,
        historico: [m.rec_cobranca, m.cp_descricao, m.lote_codigo].filter(Boolean).join(' · ') || m.descricao, complemento: m.conciliacao_obs,
      };
    });
    const nome = `Banco ${ct.banco_codigo ?? '—'} · ag. ${ct.agencia ?? '—'} · cc ${ct.conta ?? '—'}`;
    secoes.push({
      titulo: `${nome} · Período: ${ini.split('-').reverse().join('/')} a ${fim.split('-').reverse().join('/')} · Saldo Anterior: ${saldoAnterior === null ? '—' : saldoAnterior.toFixed(2).replace('.', ',')}`,
      colunas: [col('nr_interno', 'Nr.Interno'), col('data', 'Data', 'data'), col('tipo', 'Tipo'), col('n_doc', 'N.Doc.'), col('pago_recebido', 'Pago a / Recebido De'),
        col('entradas', 'Entradas', 'moeda'), col('saidas', 'Saídas', 'moeda'), col('conc', 'Conc?'), col('saldo', 'Saldo', 'moeda'), col('classif_fin', 'Classificação Financeira'),
        col('centro_custo', 'Centro de Custo'), col('historico', 'Histórico'), col('complemento', 'Complemento')],
      linhas, totais: { entradas: soma(linhas, 'entradas'), saidas: soma(linhas, 'saidas') },
    });
    resumo.push({ rotulo: `Saldo final ${nome}`, valor: saldoAnterior === null ? null : saldo, tipo: 'moeda' });
  }
  if (!contas.length) avisos.push('Nenhum extrato OFX importado ainda.');
  return { titulo: RELATORIOS_MODELO.modelo_fluxo_financeiro, filtros: { dataInicio: ini, dataFim: fim }, resumo, divergencias: [], secoes, avisos };
}

export const GERADORES_MODELO = {
  modelo_contas_pagar: { filtro: 'datas', fn: modeloContasPagar },
  modelo_contas_receber: { filtro: 'datas', fn: modeloContasReceber },
  modelo_pagamentos_cooperados: { filtro: 'competencias', fn: modeloPagamentosCooperados },
  modelo_mapa_notas: { filtro: 'datas', fn: modeloMapaNotas },
  modelo_ir: { filtro: 'competencias', fn: modeloIr },
  modelo_relacao_repasse: { filtro: 'competencias', fn: modeloRelacaoRepasse },
  modelo_fluxo_financeiro: { filtro: 'datas', fn: modeloFluxoFinanceiro },
};

