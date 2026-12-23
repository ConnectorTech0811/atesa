// ============================================================
// Assinatura eletrônica pela D4Sign (2026-12-23).
//
// Documentos (confirmado pelo usuário em 23/12: ficha, folha de apontamento e contratos do Jurídico):
//  • ficha_adesao       — Suporte à Adesão. Assinam o cooperado e quem assina pela cooperativa
//                         (D4SIGN_SIGNATARIOS_EMPRESA). PDF assinado → documentos do cooperado.
//  • folha_apontamento  — Supervisão → Relatórios → Folha de Apontamentos. Um envio por cooperado.
//                         Assinam o cooperado e o supervisor do cliente (Carteira de Supervisores),
//                         como nos campos da folha impressa. PDF assinado → documentos do cooperado.
//  • contrato           — Jurídico → Contratos: um anexo do contrato. Assinam os e-mails informados
//                         pelo usuário (e, se marcado, quem assina pela cooperativa). PDF assinado →
//                         novo anexo do contrato.
//
// Ficha e folha: o navegador monta o mesmo HTML da impressão e o servidor gera o PDF (Chromium).
// A fila manda à D4Sign uma etapa por vez, respeitando o limite de chamadas por hora. Quando todos
// assinam, a D4Sign avisa (webhook) e o PDF assinado é salvo.
//
// A CONFIRMAR com a ATESA: quem assina pela cooperativa e se o cooperado confirma por SMS/WhatsApp.
// O histórico (ra_auditoria.acao) só aceita criacao/edicao/...: mudanças de etapa entram como 'edicao'.
// ============================================================
import crypto from 'node:crypto';
import { pool } from '../config/database.js';
import { configD4sign, segredoConfere, hmacConfere, ErroD4sign } from '../../../shared/src/d4sign.js';
import { htmlParaPdf } from '../../../shared/src/pdfDeHtml.js';
import {
  executarEtapa, tratarFalha, interpretarAviso, ETAPAS_ATIVAS, ROTULO_ETAPA,
} from '../../../shared/src/d4signFluxo.js';
import { inserirDocumento, registrarAuditoria, criarAlerta } from './beneficiosRepository.js';

export const TIPO_DOC_FICHA_ASSINADA = 'ficha_adesao_assinada';
export const TIPO_DOC_FOLHA_ASSINADA = 'folha_apontamento_assinada';
export const DOCUMENTOS = ['ficha_adesao', 'folha_apontamento', 'contrato'];
const NOME_DOCUMENTO = { ficha_adesao: 'Ficha de adesão', folha_apontamento: 'Folha de apontamento', contrato: 'Contrato' };
const EMAIL_VALIDO = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const DATA_ISO = /^\d{4}-\d{2}-\d{2}$/;
// Formatos que a D4Sign aceita no upload
const MIMES_D4SIGN = {
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'image/jpeg': 'jpg',
  'image/png': 'png',
};
const MAX_SIGNATARIOS = 10;

function erro(status, mensagem) {
  return Object.assign(new Error(mensagem), { status });
}

function marca() {
  return process.env.MARCA_NOME || 'ATESA';
}

function nomeArquivoSeguro(texto, max = 80) {
  return String(texto || 'documento').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, max) || 'documento';
}

function dataBR(iso) {
  return DATA_ISO.test(String(iso)) ? String(iso).split('-').reverse().join('/') : String(iso || '');
}

let estruturaPronta = null;
export function garantirEstruturaAssinaturas() {
  if (!estruturaPronta) {
    estruturaPronta = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS assinaturas_eletronicas (
        id INT AUTO_INCREMENT PRIMARY KEY,
        candidato_id INT NULL,
        documento VARCHAR(40) NOT NULL,
        titulo VARCHAR(255) NULL,
        empresa_id INT NULL,
        periodo_inicio DATE NULL,
        periodo_fim DATE NULL,
        referencia_id INT NULL,
        etapa VARCHAR(30) NOT NULL,
        d4sign_uuid VARCHAR(80) NULL,
        situacao VARCHAR(255) NULL,
        nome_arquivo VARCHAR(200) NULL,
        mime VARCHAR(120) NULL,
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
        KEY idx_referencia (documento, referencia_id),
        KEY idx_folha (documento, empresa_id, periodo_inicio),
        KEY idx_fila (etapa, proxima_tentativa_em)
      )`);
      // Tabela criada pela primeira versão (só ficha de adesão): acrescenta o que falta
      const extras = [
        'MODIFY COLUMN candidato_id INT NULL',
        'ADD COLUMN titulo VARCHAR(255) NULL',
        'ADD COLUMN empresa_id INT NULL',
        'ADD COLUMN periodo_inicio DATE NULL',
        'ADD COLUMN periodo_fim DATE NULL',
        'ADD COLUMN referencia_id INT NULL',
        'ADD COLUMN mime VARCHAR(120) NULL',
      ];
      for (const alt of extras) {
        try { await pool.query(`ALTER TABLE assinaturas_eletronicas ${alt}`); } catch { /* já existe */ }
      }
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

const COLUNAS_LISTA = `id, candidato_id, documento, titulo, empresa_id, periodo_inicio, periodo_fim, referencia_id, etapa,
  d4sign_uuid, situacao, nome_arquivo, mime, signatarios_json, assinados_json, tentativas, ultimo_erro, proxima_tentativa_em,
  documento_assinado_id, criado_por_nome, criado_em, enviado_em, concluido_em, cancelado_em, cancelado_por_nome, motivo_cancelamento`;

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

/** Lista envios. Filtros: candidatoId; documento + empresaId + inicio/fim (folhas); documento + referenciaIds (contratos). */
export async function listarAssinaturas({ candidatoId, documento, empresaId, inicio, fim, referenciaIds } = {}) {
  await garantirEstruturaAssinaturas();
  const where = [];
  const params = [];
  if (candidatoId) { where.push('candidato_id = ?'); params.push(Number(candidatoId)); }
  if (documento) { where.push('documento = ?'); params.push(documento); }
  if (empresaId) { where.push('empresa_id = ?'); params.push(Number(empresaId)); }
  if (DATA_ISO.test(String(inicio || ''))) { where.push('periodo_inicio = ?'); params.push(inicio); }
  if (DATA_ISO.test(String(fim || ''))) { where.push('periodo_fim = ?'); params.push(fim); }
  if (Array.isArray(referenciaIds)) {
    const ids = referenciaIds.map(Number).filter((n) => n > 0);
    if (!ids.length) return [];
    where.push('referencia_id IN (?)'); params.push(ids);
  }
  if (!where.length) throw erro(400, 'Informe o filtro da consulta.');
  const [rows] = await pool.query(
    `SELECT ${COLUNAS_LISTA} FROM assinaturas_eletronicas WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT 500`,
    params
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

// ── Histórico ────────────────────────────────────────────────────────────────

/** Ficha/folha: histórico do cooperado (ra_auditoria). Contrato: auditoria do Jurídico. */
async function auditarEnvio(reg, { anterior, novo, observacao, usuario }) {
  if (reg.documento === 'contrato') {
    try {
      await pool.query(
        `INSERT INTO juridico_auditoria (entidade, entidade_id, acao, detalhe, usuario_id, usuario_nome, usuario_perfil, ip)
         VALUES ('contrato', ?, 'assinatura_eletronica', ?, ?, ?, NULL, NULL)`,
        [reg.referencia_contrato_id ?? null, String(observacao).slice(0, 4000), usuario?.id ?? null, usuario?.nome ?? 'D4Sign']
      );
    } catch (e) { console.error('[d4sign] auditoria do Jurídico:', e?.message || e); }
    return;
  }
  if (!reg.candidato_id) return;
  await registrarAuditoria({
    candidatoId: reg.candidato_id, tabela: 'assinaturas_eletronicas', campo: reg.documento,
    acao: anterior ? 'edicao' : 'criacao', valorAnterior: anterior || null, valorNovo: novo,
    observacao, usuarioId: usuario?.id, usuarioNome: usuario?.nome || 'D4Sign',
  });
}

async function alertarCooperado(reg, mensagem) {
  if (reg.candidato_id && reg.documento !== 'contrato') await criarAlerta(reg.candidato_id, 'assinatura_eletronica', mensagem);
}

/** O contrato de um anexo do Jurídico (para a auditoria e para anexar o PDF assinado). */
async function contratoDoAnexo(documentoJuridicoId) {
  const [[d]] = await pool.query(
    "SELECT entidade_id FROM juridico_documentos WHERE id = ? AND entidade = 'contrato'",
    [documentoJuridicoId]
  );
  return d?.entidade_id ?? null;
}

async function comContrato(reg) {
  if (reg.documento !== 'contrato' || reg.referencia_contrato_id !== undefined) return reg;
  return { ...reg, referencia_contrato_id: await contratoDoAnexo(reg.referencia_id) };
}

// ── Criação dos envios ───────────────────────────────────────────────────────

function exigirAtiva() {
  const cfg = configD4sign();
  if (!cfg.ativo) throw erro(409, 'A assinatura eletrônica (D4Sign) ainda não está configurada nesta cooperativa.');
  return cfg;
}

function exigirHtml(html, nome) {
  if (!html || typeof html !== 'string' || html.length < 300) throw erro(400, `${nome} não foi enviada.`);
  if (html.length > 45 * 1024 * 1024) throw erro(413, `${nome} ficou grande demais para envio (anexos muito pesados).`);
}

async function criarEnvio(dados, usuario) {
  const [r] = await pool.query(
    `INSERT INTO assinaturas_eletronicas
      (candidato_id, documento, titulo, empresa_id, periodo_inicio, periodo_fim, referencia_id, etapa, nome_arquivo, mime,
       mensagem, pdf_original, signatarios_json, assinados_json, criado_por_id, criado_por_nome, proxima_tentativa_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'enviar_pdf', ?, ?, ?, ?, ?, '[]', ?, ?, NOW())`,
    [
      dados.candidatoId ?? null, dados.documento, String(dados.titulo || '').slice(0, 255) || null,
      dados.empresaId ?? null, dados.periodoInicio ?? null, dados.periodoFim ?? null, dados.referenciaId ?? null,
      dados.nomeArquivo, dados.mime || 'application/pdf', String(dados.mensagem || '').slice(0, 500), dados.arquivo,
      JSON.stringify(dados.signatarios), usuario?.id || null, usuario?.nome || null,
    ]
  );
  const reg = await comContrato({ id: r.insertId, candidato_id: dados.candidatoId ?? null, documento: dados.documento, referencia_id: dados.referenciaId ?? null });
  await auditarEnvio(reg, {
    novo: 'enviar_pdf', usuario,
    observacao: `${NOME_DOCUMENTO[dados.documento]} enviada para assinatura eletrônica (D4Sign, ${configD4sign().ambiente}): ${dados.titulo}. Assinam: ${dados.signatarios.join(', ')}.`,
  });
  dispararFila();
  return formatar(await buscarAssinatura(r.insertId));
}

async function emailDoCooperado(candidatoId) {
  const [[cand]] = await pool.query('SELECT id, nome, email FROM ra_candidatos WHERE id = ?', [candidatoId]);
  if (!cand) throw erro(404, 'Cooperado não encontrado.');
  const email = String(cand.email || '').trim().toLowerCase();
  if (!EMAIL_VALIDO.test(email)) throw erro(409, `${cand.nome}: sem e-mail válido no cadastro. Corrija o e-mail antes de enviar para assinatura.`);
  return { ...cand, email };
}

async function exigirSemEnvioAtivo(sql, params, mensagem) {
  const [[ativa]] = await pool.query(
    `SELECT id FROM assinaturas_eletronicas WHERE ${sql} AND etapa NOT IN ('concluido', 'cancelado', 'erro') LIMIT 1`,
    params
  );
  if (ativa) throw erro(409, mensagem);
}

/** Ficha de adesão. `html` = a ficha montada pelo navegador. */
export async function solicitarAssinaturaFicha(candidatoId, html, usuario) {
  const cfg = exigirAtiva();
  exigirHtml(html, 'A ficha de adesão');
  await garantirEstruturaAssinaturas();
  const cand = await emailDoCooperado(candidatoId);
  const [[prop]] = await pool.query('SELECT status_adesao FROM ra_proposta_adesao WHERE candidato_id = ?', [candidatoId]);
  if (!prop || !['adesao_preenchida', 'homologado_100'].includes(prop.status_adesao)) {
    throw erro(409, 'A ficha de adesão só pode ir para assinatura depois que o cooperado concluir o preenchimento.');
  }
  await exigirSemEnvioAtivo("candidato_id = ? AND documento = 'ficha_adesao'", [candidatoId],
    'Já existe uma ficha deste cooperado em andamento na D4Sign. Cancele a anterior para enviar de novo.');
  const pdf = await htmlParaPdf(html);
  return criarEnvio({
    candidatoId: Number(candidatoId), documento: 'ficha_adesao', titulo: `Ficha de adesão — ${cand.nome}`,
    nomeArquivo: `Ficha_de_adesao_${nomeArquivoSeguro(cand.nome)}.pdf`,
    mensagem: `${marca()}: ficha de adesão de ${cand.nome} para assinatura eletrônica.`,
    arquivo: pdf, signatarios: [...new Set([cand.email, ...cfg.signatariosEmpresa])],
  }, usuario);
}

/**
 * Folha de apontamento de um cooperado em um cliente e período. Assinam o cooperado e o supervisor
 * do cliente (Carteira de Supervisores). `escopo`: Set de clientes permitidos ou null (todos).
 */
export async function solicitarAssinaturaFolha({ candidatoId, empresaId, inicio, fim, html }, usuario, escopo = null) {
  exigirAtiva();
  exigirHtml(html, 'A folha de apontamento');
  if (!DATA_ISO.test(String(inicio || '')) || !DATA_ISO.test(String(fim || '')) || fim < inicio) throw erro(400, 'Período inválido.');
  if (escopo && !escopo.has(Number(empresaId))) throw erro(403, 'Este cliente não está na sua carteira.');
  await garantirEstruturaAssinaturas();
  const [[emp]] = await pool.query(
    `SELECT e.id, e.nome_empresa, u.nome AS supervisor_nome, u.email AS supervisor_email
       FROM empresas e LEFT JOIN usuarios u ON u.id = e.supervisor_id WHERE e.id = ?`,
    [empresaId]
  ).catch(async (e) => {
    if (!/supervisor_id/.test(e?.message || '')) throw e;
    return pool.query('SELECT id, nome_empresa, NULL AS supervisor_nome, NULL AS supervisor_email FROM empresas WHERE id = ?', [empresaId]);
  });
  if (!emp) throw erro(404, 'Cliente não encontrado.');
  const supEmail = String(emp.supervisor_email || '').trim().toLowerCase();
  if (!EMAIL_VALIDO.test(supEmail)) {
    throw erro(409, `O cliente ${emp.nome_empresa} não tem supervisor com e-mail na Carteira de Supervisores (definido no Parâmetro). A folha precisa da assinatura do supervisor.`);
  }
  const cand = await emailDoCooperado(candidatoId);
  const [[aloc]] = await pool.query(
    'SELECT id FROM ra_alocacoes WHERE candidato_id = ? AND empresa_id = ? LIMIT 1',
    [candidatoId, empresaId]
  );
  if (!aloc) throw erro(409, `${cand.nome} não tem alocação neste cliente.`);
  await exigirSemEnvioAtivo(
    "documento = 'folha_apontamento' AND candidato_id = ? AND empresa_id = ? AND periodo_inicio = ? AND periodo_fim = ?",
    [candidatoId, empresaId, inicio, fim],
    `${cand.nome}: já existe uma folha deste período em andamento na D4Sign.`
  );
  const pdf = await htmlParaPdf(html);
  const periodo = `${dataBR(inicio)} a ${dataBR(fim)}`;
  return criarEnvio({
    candidatoId: Number(candidatoId), documento: 'folha_apontamento', empresaId: Number(empresaId),
    periodoInicio: inicio, periodoFim: fim,
    titulo: `Folha de apontamento — ${cand.nome} — ${emp.nome_empresa} — ${periodo}`,
    nomeArquivo: `Folha_${nomeArquivoSeguro(cand.nome, 50)}_${inicio}_a_${fim}.pdf`,
    mensagem: `${marca()}: folha de apontamento de ${cand.nome} (${emp.nome_empresa}, ${periodo}) para assinatura eletrônica.`,
    arquivo: pdf, signatarios: [...new Set([cand.email, supEmail])],
  }, usuario);
}

/**
 * Contrato do Jurídico: manda um anexo do contrato. `emails`: quem assina (cliente, testemunhas...);
 * `incluirCooperativa`: acrescenta quem assina pela cooperativa (D4SIGN_SIGNATARIOS_EMPRESA).
 */
export async function solicitarAssinaturaContrato(documentoJuridicoId, { emails, incluirCooperativa } = {}, usuario) {
  const cfg = exigirAtiva();
  await garantirEstruturaAssinaturas();
  const [[doc]] = await pool.query(
    `SELECT d.id, d.entidade, d.entidade_id, d.nome_arquivo, d.mime, d.conteudo, c.numero, c.objeto, e.nome_empresa
       FROM juridico_documentos d
       JOIN juridico_contratos c ON c.id = d.entidade_id
       LEFT JOIN empresas e ON e.id = c.empresa_id
      WHERE d.id = ? AND d.entidade = 'contrato'`,
    [documentoJuridicoId]
  );
  if (!doc) throw erro(404, 'Anexo de contrato não encontrado.');
  const ext = MIMES_D4SIGN[doc.mime];
  if (!ext) throw erro(409, 'A D4Sign aceita PDF, Word (DOC/DOCX) ou imagem (JPG/PNG). Anexe o contrato em um desses formatos.');
  const lista = (Array.isArray(emails) ? emails : String(emails || '').split(/[,;\s]+/))
    .map((e) => String(e).trim().toLowerCase()).filter(Boolean);
  const invalidos = lista.filter((e) => !EMAIL_VALIDO.test(e));
  if (invalidos.length) throw erro(400, `E-mail inválido: ${invalidos.join(', ')}.`);
  const signatarios = [...new Set([...lista, ...(incluirCooperativa ? cfg.signatariosEmpresa : [])])];
  if (!signatarios.length) throw erro(400, 'Informe ao menos um e-mail de quem assina.');
  if (incluirCooperativa && !cfg.signatariosEmpresa.length) throw erro(409, 'Ainda não há quem assine pela cooperativa configurado na D4Sign.');
  if (signatarios.length > MAX_SIGNATARIOS) throw erro(400, `No máximo ${MAX_SIGNATARIOS} signatários por documento.`);
  await exigirSemEnvioAtivo("documento = 'contrato' AND referencia_id = ?", [doc.id],
    'Este anexo já está em andamento na D4Sign. Cancele o envio anterior para mandar de novo.');
  const contrato = `${doc.numero ? `nº ${doc.numero} — ` : ''}${doc.objeto}${doc.nome_empresa ? ` (${doc.nome_empresa})` : ''}`;
  return criarEnvio({
    documento: 'contrato', referenciaId: doc.id,
    titulo: `Contrato ${contrato} — ${doc.nome_arquivo}`,
    nomeArquivo: String(doc.nome_arquivo || `contrato.${ext}`).slice(0, 200),
    mime: doc.mime,
    mensagem: `${marca()}: contrato ${contrato} para assinatura eletrônica.`,
    arquivo: doc.conteudo, signatarios,
  }, usuario);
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
  await auditarEnvio(await comContrato(reg), { anterior: reg.etapa, novo: etapa, observacao: `Assinatura eletrônica cancelada (${reg.titulo || reg.documento}): ${texto}`, usuario });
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
  await auditarEnvio(await comContrato(reg), { anterior: 'erro', novo: etapa, observacao: `Nova tentativa de envio à D4Sign (${reg.titulo || reg.documento}).`, usuario });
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
    'SELECT id, candidato_id, documento, titulo, etapa, assinados_json FROM assinaturas_eletronicas WHERE d4sign_uuid = ?',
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
    await alertarCooperado(reg, `⚠️ ${NOME_DOCUMENTO[reg.documento] || 'Documento'}: ${mud.ultimo_erro}`);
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

/** Guarda o PDF assinado no lugar certo e devolve o id do documento criado. */
async function salvarAssinado(reg, arquivo) {
  const nomeAssinado = String(reg.nome_arquivo || 'documento.pdf').replace(/\.[a-z0-9]+$/i, '') + '_assinado.pdf';
  if (reg.documento === 'contrato') {
    if (!reg.referencia_contrato_id) throw new ErroD4sign('O contrato do anexo não foi encontrado (anexo excluído?).');
    const sha256 = crypto.createHash('sha256').update(arquivo).digest('hex');
    const [[dup]] = await pool.query(
      "SELECT id FROM juridico_documentos WHERE entidade = 'contrato' AND entidade_id = ? AND sha256 = ?",
      [reg.referencia_contrato_id, sha256]
    );
    if (dup) return dup.id;
    const [r] = await pool.query(
      `INSERT INTO juridico_documentos (entidade, entidade_id, descricao, nome_arquivo, mime, tamanho, sha256, conteudo, enviado_por_id, enviado_por_nome)
       VALUES ('contrato', ?, ?, ?, 'application/pdf', ?, ?, ?, NULL, 'D4Sign (assinatura eletrônica)')`,
      [reg.referencia_contrato_id, 'Assinado eletronicamente (D4Sign)', nomeAssinado.slice(0, 200), arquivo.length, sha256, arquivo]
    );
    return r.insertId;
  }
  const { docId } = await inserirDocumento({
    candidatoId: reg.candidato_id,
    tipo: reg.documento === 'folha_apontamento' ? TIPO_DOC_FOLHA_ASSINADA : TIPO_DOC_FICHA_ASSINADA,
    nomeOriginal: nomeAssinado,
    nomeArquivo: `${Date.now()}_d4sign_${reg.id}.pdf`,
    mimeType: 'application/pdf',
    tamanhoBytes: arquivo.length,
    conteudoBlob: arquivo,
    enviadoPorNome: 'D4Sign (assinatura eletrônica)',
  });
  return docId;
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

  const nome = NOME_DOCUMENTO[reg.documento] || 'Documento';
  if (res.documentoAssinado) {
    const docId = await salvarAssinado(reg, res.documentoAssinado);
    sets.push('documento_assinado_id = ?', 'concluido_em = NOW()');
    vals.push(docId);
    const onde = reg.documento === 'contrato' ? 'nos anexos do contrato' : 'nos documentos do cooperado';
    await auditarEnvio(reg, { anterior: reg.etapa, novo: 'concluido', observacao: `${nome} assinada por todos na D4Sign (${reg.titulo || ''}); PDF assinado salvo ${onde}.` });
    await alertarCooperado(reg, `✅ ${nome} assinada eletronicamente (D4Sign). O PDF assinado está nos documentos do cooperado.`);
  }
  if (res.etapa === 'cancelado') {
    await auditarEnvio(reg, { anterior: reg.etapa, novo: 'cancelado', observacao: res.situacao || reg.motivo_cancelamento || 'Cancelado na D4Sign.' });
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
    await auditarEnvio(reg, { anterior: reg.etapa, novo: 'erro', observacao: `Envio à D4Sign parou (${reg.titulo || reg.documento}): ${f.ultimo_erro}` });
    await alertarCooperado(reg, `⚠️ ${NOME_DOCUMENTO[reg.documento] || 'Documento'}: o envio à D4Sign parou com erro: ${f.ultimo_erro}`);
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
      const prox = await proximoDaFila(usadas, cfg.limiteHora);
      if (!prox) break;
      const reg = await comContrato(prox);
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
