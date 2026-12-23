import { Router } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import multer from 'multer';
import { obterUsuarioAutenticado } from '../../../shared/src/auth.js';
import { temPermissao } from '../../../shared/src/permissoes.js';
import {
  emitirConviteCooperado,
  emitirTokenCooperado,
  validarTokenCooperado,
  extrairTokenBearer,
  VALIDADE_SESSAO_PORTAL_SEG,
  VALIDADE_SESSAO_APP_SEG,
} from '../../../shared/src/tokensCooperado.js';
import { pool } from '../config/database.js';
import {
  obterDadosSensiveis, salvarDadosSensiveis,
  obterDadosBancarios, salvarDadosBancarios,
  listarDocumentos, inserirDocumento, validarDocumento, rejeitarDocumento,
  removerDocumento, obterDocumento,
  obterDescontos, salvarDescontos,
  listarAlertas, criarAlerta, marcarAlertaLido, marcarTodosLidos,
  registrarAuditoria, listarAuditoria,
  listarQualificacoesCatalogo, criarQualificacaoCatalogo,
  obterQualificacoesCandidato, salvarQualificacoesCandidato,
  listarCotasMensais, criarCotaMensal, atualizarCotaMensal, removerCotaMensal,
  processarFechamentoMensal, obterDadosCompletosPortal, aceitarVagaPortal,
  declinarVagaPortal, desligarCooperado, obterContatosEmergencia, salvarContatosEmergencia,
  obterPropostaAdesao, salvarVideoAssistido, salvarDeclaracaoEnviada,
  salvarAdesaoCompleta, homologarAdesao100,
  registrarInicioELocalizacaoAdesao, registrarProgressoSecao,
  definirSenhaCooperado, sincronizarApontamentosEmMassa,
  obterHistoricoApontamentos, solicitarCorrecaoDados, obterEscalasCooperado,
  autenticarCooperadoApp, obterOuGerarSenhaTemporaria,
  validarAcessoPortalCooperado, verificarStatusSenhaCooperado,
  solicitarCodigoResetApp, validarTokenResetApp, redefinirSenhaApp
} from '../repositories/beneficiosRepository.js';
import { buscarCandidatoPorId } from '../repositories/candidatosRepository.js';
import { podeVerInterno } from '../utils/acessoInterno.js';
import esocialRoutes from './esocial.js';
import {
  situacaoD4sign, listarAssinaturas, buscarAssinatura, solicitarAssinaturaFicha, solicitarAssinaturaFolha,
  solicitarAssinaturaContrato, cancelarAssinatura, tentarNovamente, receberAviso,
} from '../repositories/assinaturasD4signRepository.js';
import { obterTipo } from '../../../shared/src/auth.js';
import { clientesDaSupervisao } from '../../../supervisao-service/src/repositories/escopoSupervisao.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// Em produção serverless (Vercel) o filesystem é read-only — usa /tmp como fallback temporário
const IS_SERVERLESS = process.env.VERCEL === '1' || process.env.NODE_ENV === 'production';
const UPLOADS_DIR = IS_SERVERLESS
  ? '/tmp/beneficios-uploads'
  : path.join(__dirname, '../../uploads');
if (!IS_SERVERLESS && !fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const router = Router();
// Permissões e Grupos (2026-12-01): cada rota exige ao menos uma das funcionalidades.
// O RA usa alertas e o catálogo de qualificações daqui, por isso essas rotas aceitam também o RA.
function verificar(req, res, funcionalidades) {
  const usuario = obterUsuarioAutenticado(req);
  if (!usuario) {
    res.status(401).json({ erro: 'Usuário não identificado.' });
    return false;
  }
  if (!funcionalidades.some((f) => temPermissao(req, f))) {
    res.status(403).json({ erro: 'Seu usuário não tem permissão para esta ação (Permissões e Grupos).' });
    return false;
  }
  return usuario;
}

// ── Multer (Armazena em memória para persistência direta no banco de dados MySQL) ──
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }, // 50MB para suportar fotos de alta resolução e PDFs
  fileFilter: (_req, _file, cb) => {
    // Permite uploads de cooperados sem bloquear mimetypes de smartphones
    cb(null, true);
  },
});

const ROTULO_TIPO_DOC = {
  foto_3x4: 'Foto 3x4', rg_frente: 'RG (frente)', rg_verso: 'RG (verso)', cpf: 'CPF', pis: 'PIS',
  comprovante_residencia: 'Comprovante de Residência', comprovante_bancario: 'Comprovante Bancário',
  cnh: 'CNH', certificado: 'Certificado/Diploma', contrato: 'Contrato', outro: 'Outro',
  ficha_adesao_assinada: 'Ficha de adesão assinada (D4Sign)',
  folha_apontamento_assinada: 'Folha de apontamento assinada (D4Sign)',
};

// ── Assinatura eletrônica D4Sign (2026-12-23) ───────────────────────────────
// Cada documento usa as permissões da tela de onde é enviado:
//  ficha de adesão → Suporte à Adesão (RA ou Benefícios; cooperado interno só para quem pode vê-lo)
//  folha de apontamento → Supervisão → Relatórios (apontamentos ou cooperados; supervisor só a própria carteira)
//  contrato → Jurídico → Contratos
const PERMISSOES_FICHA = ['ra', 'beneficios'];
const PERMISSOES_FOLHA = ['monitoramento.apontamentos', 'monitoramento.cooperados'];
const PERMISSOES_CONTRATO = ['juridico.contratos'];
const PERMISSOES_POR_DOCUMENTO = { ficha_adesao: PERMISSOES_FICHA, folha_apontamento: PERMISSOES_FOLHA, contrato: PERMISSOES_CONTRATO };

async function cooperadoAcessivel(req, res, candidatoId) {
  const c = await buscarCandidatoPorId(candidatoId);
  if (!c) { res.status(404).json({ erro: 'Cooperado não encontrado.' }); return null; }
  if (c.tipo_contratacao === 'interno' && !podeVerInterno(req)) {
    res.status(403).json({ erro: 'Acesso restrito: cooperado interno.' });
    return null;
  }
  return c;
}

function escopoFolha(req, u) {
  return clientesDaSupervisao(u.id, obterTipo(req));
}

/** Confere se o usuário pode mexer neste envio, pelas regras do documento. */
async function envioAcessivel(req, res, id) {
  const reg = await buscarAssinatura(id);
  if (!reg) { res.status(404).json({ erro: 'Envio não encontrado.' }); return null; }
  const u = verificar(req, res, PERMISSOES_POR_DOCUMENTO[reg.documento] || PERMISSOES_FICHA); if (!u) return null;
  if (reg.documento === 'ficha_adesao' && !(await cooperadoAcessivel(req, res, reg.candidato_id))) return null;
  if (reg.documento === 'folha_apontamento') {
    const escopo = await escopoFolha(req, u);
    if (escopo && !escopo.has(Number(reg.empresa_id))) { res.status(403).json({ erro: 'Este cliente não está na sua carteira.' }); return null; }
  }
  return { u, reg };
}

function responderErro(res, e, padrao) {
  const status = Number(e?.status) || 500;
  if (status >= 500) console.error(padrao, e);
  res.status(status).json({ erro: status >= 500 ? padrao : e.message });
}

router.get('/d4sign/situacao', (req, res) => {
  const u = verificar(req, res, [...PERMISSOES_FICHA, ...PERMISSOES_FOLHA, ...PERMISSOES_CONTRATO]); if (!u) return;
  res.json(situacaoD4sign());
});

// Ficha de adesão
router.get('/candidatos/:id/assinaturas', async (req, res) => {
  const u = verificar(req, res, PERMISSOES_FICHA); if (!u) return;
  try {
    if (!(await cooperadoAcessivel(req, res, req.params.id))) return;
    res.json(await listarAssinaturas({ candidatoId: req.params.id, documento: 'ficha_adesao' }));
  } catch (e) { responderErro(res, e, 'Erro ao listar as assinaturas eletrônicas.'); }
});

router.post('/candidatos/:id/assinaturas/ficha-adesao', async (req, res) => {
  const u = verificar(req, res, PERMISSOES_FICHA); if (!u) return;
  try {
    if (!(await cooperadoAcessivel(req, res, req.params.id))) return;
    res.status(201).json(await solicitarAssinaturaFicha(req.params.id, req.body?.html, u));
  } catch (e) { responderErro(res, e, 'Erro ao enviar a ficha para assinatura eletrônica.'); }
});

// Folha de apontamento (um envio por cooperado)
router.get('/assinaturas/folhas', async (req, res) => {
  const u = verificar(req, res, PERMISSOES_FOLHA); if (!u) return;
  try {
    const { empresaId, inicio, fim } = req.query;
    if (!Number(empresaId)) return res.status(400).json({ erro: 'Informe o cliente.' });
    const escopo = await escopoFolha(req, u);
    if (escopo && !escopo.has(Number(empresaId))) return res.status(403).json({ erro: 'Este cliente não está na sua carteira.' });
    res.json(await listarAssinaturas({ documento: 'folha_apontamento', empresaId, inicio, fim }));
  } catch (e) { responderErro(res, e, 'Erro ao listar as folhas enviadas para assinatura.'); }
});

router.post('/assinaturas/folha', async (req, res) => {
  const u = verificar(req, res, PERMISSOES_FOLHA); if (!u) return;
  try {
    const b = req.body || {};
    if (!(await cooperadoAcessivel(req, res, b.candidatoId))) return;
    const reg = await solicitarAssinaturaFolha(
      { candidatoId: Number(b.candidatoId), empresaId: Number(b.empresaId), inicio: b.inicio, fim: b.fim, html: b.html },
      u, await escopoFolha(req, u)
    );
    res.status(201).json(reg);
  } catch (e) { responderErro(res, e, 'Erro ao enviar a folha para assinatura eletrônica.'); }
});

// Contratos do Jurídico (anexo do contrato)
router.get('/assinaturas/contratos', async (req, res) => {
  const u = verificar(req, res, PERMISSOES_CONTRATO); if (!u) return;
  try {
    const ids = String(req.query.documentos || '').split(',').map(Number).filter((n) => n > 0).slice(0, 200);
    res.json(await listarAssinaturas({ documento: 'contrato', referenciaIds: ids }));
  } catch (e) { responderErro(res, e, 'Erro ao listar as assinaturas dos contratos.'); }
});

router.post('/assinaturas/contrato', async (req, res) => {
  const u = verificar(req, res, PERMISSOES_CONTRATO); if (!u) return;
  try {
    const b = req.body || {};
    res.status(201).json(await solicitarAssinaturaContrato(Number(b.documentoId), { emails: b.emails, incluirCooperativa: Boolean(b.incluirCooperativa) }, u));
  } catch (e) { responderErro(res, e, 'Erro ao enviar o contrato para assinatura eletrônica.'); }
});

// Comuns aos três
router.get('/assinaturas/:id/pdf-enviado', async (req, res) => {
  try {
    const ok = await envioAcessivel(req, res, req.params.id); if (!ok) return;
    const reg = await buscarAssinatura(req.params.id, { comPdf: true });
    if (!reg?.pdf_original) return res.status(404).json({ erro: 'Arquivo não encontrado.' });
    res.setHeader('Content-Type', reg.mime || 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${String(reg.nome_arquivo || 'documento.pdf').replace(/[^\w.-]/g, '_')}"`);
    res.send(reg.pdf_original);
  } catch (e) { responderErro(res, e, 'Erro ao abrir o arquivo enviado.'); }
});

router.post('/assinaturas/:id/cancelar', async (req, res) => {
  try {
    const ok = await envioAcessivel(req, res, req.params.id); if (!ok) return;
    res.json(await cancelarAssinatura(req.params.id, req.body?.motivo, ok.u));
  } catch (e) { responderErro(res, e, 'Erro ao cancelar a assinatura eletrônica.'); }
});

router.post('/assinaturas/:id/tentar-novamente', async (req, res) => {
  try {
    const ok = await envioAcessivel(req, res, req.params.id); if (!ok) return;
    res.json(await tentarNovamente(req.params.id, ok.u));
  } catch (e) { responderErro(res, e, 'Erro ao tentar o envio de novo.'); }
});

// Aviso da D4Sign (sem login): protegido pelo segredo no endereço e, se configurado, pelo Content-Hmac.
// A D4Sign manda em form-data.
router.post('/d4sign/webhook/:segredo', multer().none(), async (req, res) => {
  try {
    const r = await receberAviso(req.params.segredo, req.body || {}, req.headers);
    res.json({ ok: true, ...r });
  } catch (e) {
    const status = Number(e?.status) || 500;
    if (status >= 500) console.error('[d4sign] aviso:', e);
    res.status(status).json({ erro: status >= 500 ? 'Erro ao processar o aviso.' : e.message });
  }
});

// ── Dados Sensíveis ───────────────────────────────────────────────────────────
router.get('/candidatos/:id/dados-sensiveis', async (req, res) => {
  const u = verificar(req, res, ['beneficios.cooperados']); if (!u) return;
  try {
    const c = await buscarCandidatoPorId(req.params.id);
    const temAcessoInterno = podeVerInterno(req);
    if (c?.tipo_contratacao === 'interno' && !temAcessoInterno) {
      return res.status(403).json({ erro: 'Acesso restrito: Dados de cooperado interno podem ser visualizados apenas por Edilaine e Raquel.' });
    }
    const dados = await obterDadosSensiveis(req.params.id) ?? {};
    if (c?.tipo_contratacao === 'hibrido' && !temAcessoInterno) {
      return res.json({
        data_nascimento: dados.data_nascimento,
        telefone_recado: dados.telefone_recado,
        telefone_residencial: dados.telefone_residencial,
      });
    }
    res.json(dados);
  }
  catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao obter dados sensíveis.' }); }
});

router.put('/candidatos/:id/dados-sensiveis', async (req, res) => {
  const u = verificar(req, res, ['beneficios.cooperados']); if (!u) return;
  try {
    const c = await buscarCandidatoPorId(req.params.id);
    if (!c) return res.status(404).json({ erro: 'Candidato não encontrado.' });
    const ant = await obterDadosSensiveis(req.params.id);
    await salvarDadosSensiveis(req.params.id, req.body ?? {});
    await criarAlerta(req.params.id, 'dados_sensiveis', `Dados pessoais atualizados por ${u.nome}.`);
    await registrarAuditoria({ candidatoId: req.params.id, tabela: 'ra_dados_sensiveis', acao: ant ? 'edicao' : 'criacao', observacao: `Dados pessoais salvos por ${u.nome}`, usuarioId: u.id, usuarioNome: u.nome });
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao salvar dados sensíveis.' }); }
});

// ── Dados Bancários ───────────────────────────────────────────────────────────
router.get('/candidatos/:id/dados-bancarios', async (req, res) => {
  const u = verificar(req, res, ['beneficios.cooperados']); if (!u) return;
  try {
    const c = await buscarCandidatoPorId(req.params.id);
    const temAcessoInterno = podeVerInterno(req);
    if (c?.tipo_contratacao === 'interno' && !temAcessoInterno) {
      return res.status(403).json({ erro: 'Acesso restrito: Dados de cooperado interno podem ser visualizados apenas por Edilaine e Raquel.' });
    }
    res.json(await obterDadosBancarios(req.params.id) ?? {});
  }
  catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao obter dados bancários.' }); }
});

router.put('/candidatos/:id/dados-bancarios', async (req, res) => {
  const u = verificar(req, res, ['beneficios.cooperados']); if (!u) return;
  try {
    const c = await buscarCandidatoPorId(req.params.id);
    if (!c) return res.status(404).json({ erro: 'Candidato não encontrado.' });
    const ant = await obterDadosBancarios(req.params.id);
    await salvarDadosBancarios(req.params.id, req.body ?? {});
    await criarAlerta(req.params.id, 'dados_bancarios', `Dados bancários atualizados por ${u.nome}.`);
    await registrarAuditoria({ candidatoId: req.params.id, tabela: 'ra_dados_bancarios', campo: 'banco', acao: ant ? 'edicao' : 'criacao', valorAnterior: ant?.banco ?? null, valorNovo: req.body?.banco ?? null, usuarioId: u.id, usuarioNome: u.nome });
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao salvar dados bancários.' }); }
});

// ── Documentos ────────────────────────────────────────────────────────────────
// Cooperado híbrido: sem acesso a dados internos, só estes tipos ficam visíveis
const TIPOS_DOC_HIBRIDO = ['comprovante_bancario', 'demonstrativo_pagamento', 'holerite', 'outro'];

/** Mesma regra da listagem: interno só com acesso interno; híbrido só os tipos liberados. */
function usuarioPodeVerDocumento(req, candidato, doc) {
  if (podeVerInterno(req)) return true;
  if (candidato?.tipo_contratacao === 'interno') return false;
  if (candidato?.tipo_contratacao === 'hibrido') return TIPOS_DOC_HIBRIDO.includes(doc.tipo);
  return true;
}

function enviarArquivoDocumento(res, doc) {
  const cabecalhos = () => {
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(doc.nome_original)}"`);
    res.setHeader('Content-Type', doc.mime_type || 'application/octet-stream');
    res.setHeader('Cache-Control', 'private, no-store');
  };
  if (doc.conteudo_blob) {
    cabecalhos();
    return res.send(doc.conteudo_blob);
  }
  const filePath = path.join(UPLOADS_DIR, doc.nome_arquivo);
  if (fs.existsSync(filePath)) {
    cabecalhos();
    return res.sendFile(filePath);
  }
  return res.status(404).json({ erro: 'Arquivo não encontrado.' });
}

router.get('/candidatos/:id/documentos', async (req, res) => {
  const u = verificar(req, res, ['beneficios.cooperados', 'beneficios.documentos']); if (!u) return;
  try {
    const c = await buscarCandidatoPorId(req.params.id);
    const temAcessoInterno = podeVerInterno(req);
    if (c?.tipo_contratacao === 'interno' && !temAcessoInterno) {
      return res.status(403).json({ erro: 'Acesso restrito: Dados de cooperado interno podem ser visualizados apenas por Edilaine e Raquel.' });
    }
    const docs = await listarDocumentos(req.params.id);
    if (c?.tipo_contratacao === 'hibrido' && !temAcessoInterno) {
      const docsFiltrados = docs.filter(d => TIPOS_DOC_HIBRIDO.includes(d.tipo));
      return res.json(docsFiltrados);
    }
    res.json(docs);
  }
  catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao listar documentos.' }); }
});

router.post('/candidatos/:id/documentos', (req, res, next) => {
  upload.single('arquivo')(req, res, (err) => {
    if (err) {
      console.error('[Upload Multer Error]:', err);
      return res.status(400).json({ erro: err?.message || 'Erro ao processar arquivo enviado.' });
    }
    next();
  });
}, async (req, res) => {
  const u = verificar(req, res, ['beneficios.documentos']); if (!u) return;
  if (!req.file) return res.status(400).json({ erro: 'Nenhum arquivo enviado.' });
  const { tipo } = req.body;
  if (!tipo) return res.status(400).json({ erro: 'Campo "tipo" é obrigatório.' });
  try {
    const c = await buscarCandidatoPorId(req.params.id);
    if (!c) return res.status(404).json({ erro: 'Candidato não encontrado.' });
    const ext = path.extname(req.file.originalname);
    const nomeArquivo = `${Date.now()}_${Math.random().toString(36).slice(2)}${ext}`;
    const { docId, eraSubstituicao } = await inserirDocumento({
      candidatoId: req.params.id,
      tipo,
      nomeOriginal: req.file.originalname,
      nomeArquivo,
      mimeType: req.file.mimetype,
      tamanhoBytes: req.file.size,
      conteudoBlob: req.file.buffer,
      enviadoPorNome: u.nome,
    });
    const rotulo = ROTULO_TIPO_DOC[tipo] ?? tipo;
    const msg = eraSubstituicao
      ? `Documento "${rotulo}" atualizado/substituído por ${u.nome} (Cooperado: ${c.nome}). Requer nova validação.`
      : `Documento "${rotulo}" enviado por ${u.nome} (Cooperado: ${c.nome}). Requer validação.`;
    await criarAlerta(req.params.id, 'documento_enviado', msg);
    await registrarAuditoria({ candidatoId: req.params.id, tabela: 'ra_documentos', campo: 'arquivo', acao: 'upload', valorNovo: `${rotulo} — ${req.file.originalname}`, observacao: eraSubstituicao ? 'Substituição de documento existente' : 'Primeiro envio', usuarioId: u.id, usuarioNome: u.nome });
    res.status(201).json({ id: docId, nomeArquivo });
  } catch (e) {
    console.error(e); res.status(500).json({ erro: 'Erro ao salvar documento.' });
  }
});

// Usuário interno: mesmas permissões da listagem de documentos do cooperado
router.get(['/documentos/:id/download', '/api/beneficios/documentos/:id/download'], async (req, res) => {
  // Jurídico (2026-12-14): consulta pelo dossiê do cooperado
  const u = verificar(req, res, ['beneficios', 'ra', 'juridico.dossie']); if (!u) return;
  try {
    const doc = await obterDocumento(req.params.id);
    if (!doc) return res.status(404).json({ erro: 'Documento não encontrado.' });
    const c = await buscarCandidatoPorId(doc.candidato_id);
    if (!usuarioPodeVerDocumento(req, c, doc)) {
      return res.status(403).json({ erro: 'Acesso restrito: você não tem permissão para visualizar este documento.' });
    }
    return enviarArquivoDocumento(res, doc);
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao baixar documento.' });
  }
});

// Cooperado (Portal/App): só os próprios documentos, com a sessão do cooperado
router.get('/portal/documentos/:id/download', exigirSessaoCooperado, async (req, res) => {
  try {
    const doc = await obterDocumento(req.params.id);
    if (!doc) return res.status(404).json({ erro: 'Documento não encontrado.' });
    if (Number(doc.candidato_id) !== req.candidatoIdPortal) {
      return res.status(403).json({ erro: 'Acesso restrito: este documento não pertence ao seu cadastro.' });
    }
    return enviarArquivoDocumento(res, doc);
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao baixar documento.' });
  }
});

router.patch('/documentos/:id/validar', async (req, res) => {
  const u = verificar(req, res, ['beneficios.documentos']); if (!u) return;
  try {
    const doc = await obterDocumento(req.params.id);
    if (!doc) return res.status(404).json({ erro: 'Documento não encontrado.' });
    const c = await buscarCandidatoPorId(doc.candidato_id);
    await validarDocumento(req.params.id, u.nome);
    const r = ROTULO_TIPO_DOC[doc.tipo] ?? doc.tipo;
    const nomeC = c ? ` (Cooperado: ${c.nome})` : '';
    await criarAlerta(doc.candidato_id, 'documento_validado', `Documento "${r}" validado por ${u.nome}${nomeC}.`);
    await registrarAuditoria({ candidatoId: doc.candidato_id, tabela: 'ra_documentos', campo: 'validado', acao: 'validacao', valorAnterior: '0', valorNovo: '1', observacao: `"${r}" validado por ${u.nome}`, usuarioId: u.id, usuarioNome: u.nome });
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao validar documento.' }); }
});

router.patch('/documentos/:id/rejeitar', async (req, res) => {
  const u = verificar(req, res, ['beneficios.documentos']); if (!u) return;
  const { motivo } = req.body;
  if (!motivo) return res.status(400).json({ erro: 'Motivo da rejeição é obrigatório.' });
  try {
    const doc = await obterDocumento(req.params.id);
    if (!doc) return res.status(404).json({ erro: 'Documento não encontrado.' });
    const c = await buscarCandidatoPorId(doc.candidato_id);
    await rejeitarDocumento(req.params.id, motivo, u.nome);
    const r = ROTULO_TIPO_DOC[doc.tipo] ?? doc.tipo;
    const nomeC = c ? ` (Cooperado: ${c.nome})` : '';
    await criarAlerta(doc.candidato_id, 'documento_rejeitado', `Documento "${r}" rejeitado por ${u.nome}${nomeC}. Motivo: ${motivo}`);
    await registrarAuditoria({ candidatoId: doc.candidato_id, tabela: 'ra_documentos', campo: 'rejeitado', acao: 'rejeicao', valorNovo: motivo, observacao: `"${r}" rejeitado por ${u.nome}`, usuarioId: u.id, usuarioNome: u.nome });
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao rejeitar documento.' }); }
});

router.delete('/documentos/:id', async (req, res) => {
  const u = verificar(req, res, ['beneficios.documentos']); if (!u) return;
  try {
    const doc = await obterDocumento(req.params.id);
    if (!doc) return res.status(404).json({ erro: 'Documento não encontrado.' });
    const c = await buscarCandidatoPorId(doc.candidato_id);
    const nomeArq = await removerDocumento(req.params.id);
    if (nomeArq) fs.unlink(path.join(UPLOADS_DIR, nomeArq), () => {});
    const r = ROTULO_TIPO_DOC[doc.tipo] ?? doc.tipo;
    const nomeC = c ? ` (Cooperado: ${c.nome})` : '';
    await criarAlerta(doc.candidato_id, 'documento_removido', `Documento "${r}" removido por ${u.nome}${nomeC}.`);
    await registrarAuditoria({ candidatoId: doc.candidato_id, tabela: 'ra_documentos', campo: 'arquivo', acao: 'exclusao', valorAnterior: `${r} — ${doc.nome_original}`, usuarioId: u.id, usuarioNome: u.nome });
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao remover documento.' }); }
});

// ── Descontos ─────────────────────────────────────────────────────────────────
router.get('/candidatos/:id/descontos', async (req, res) => {
  const u = verificar(req, res, ['beneficios.cooperados', 'beneficios.descontos']); if (!u) return;
  try {
    const c = await buscarCandidatoPorId(req.params.id);
    const temAcessoInterno = podeVerInterno(req);
    if (c?.tipo_contratacao === 'interno' && !temAcessoInterno) {
      return res.status(403).json({ erro: 'Acesso restrito a cooperado interno.' });
    }
    if (c?.tipo_contratacao === 'hibrido' && !temAcessoInterno) {
      return res.json({
        inss_percentual: 0,
        seguro_vida_percentual: 0,
        quota_parte_valor: 0,
        quota_parcelada: false,
        quota_total_cotas: 0,
        quota_cotas_pagas: 0,
        rateio_percentual: 0,
        outras_descricao: null,
        outras_valor: 0,
        outros_descontos: [],
      });
    }
    res.json(await obterDescontos(req.params.id) ?? {});
  }
  catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao obter descontos.' }); }
});

router.put('/candidatos/:id/descontos', async (req, res) => {
  const u = verificar(req, res, ['beneficios.descontos']); if (!u) return;
  try {
    const ant = await obterDescontos(req.params.id);
    await salvarDescontos(req.params.id, req.body ?? {});
    await registrarAuditoria({ candidatoId: req.params.id, tabela: 'ra_descontos', acao: ant ? 'edicao' : 'criacao', observacao: `Descontos salvos por ${u.nome}`, usuarioId: u.id, usuarioNome: u.nome });
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao salvar descontos.' }); }
});

router.get('/alertas', async (req, res) => {
  const u = verificar(req, res, ['beneficios.alertas', 'ra']); if (!u) return;
  try {
    const filtro = {};
    if (req.query.lido !== undefined) filtro.lido = req.query.lido === '1' || req.query.lido === 'true';
    if (req.query.tipo) filtro.tipo = req.query.tipo;
    if (req.query.busca) filtro.busca = req.query.busca;
    if (req.query.limite) filtro.limite = parseInt(req.query.limite, 10);
    res.json(await listarAlertas(filtro));
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao listar alertas.' }); }
});

router.patch('/alertas/:id/lido', async (req, res) => {
  const u = verificar(req, res, ['beneficios.alertas', 'ra']); if (!u) return;
  try { await marcarAlertaLido(req.params.id); res.json({ ok: true }); }
  catch (e) { res.status(500).json({ erro: 'Erro ao marcar alerta.' }); }
});

router.patch('/alertas/marcar-todos-lidos', async (req, res) => {
  const u = verificar(req, res, ['beneficios.alertas', 'ra']); if (!u) return;
  try { await marcarTodosLidos(); res.json({ ok: true }); }
  catch (e) { res.status(500).json({ erro: 'Erro ao marcar alertas.' }); }
});

// ── Auditoria ─────────────────────────────────────────────────────────────────
router.get('/candidatos/:id/auditoria', async (req, res) => {
  const u = verificar(req, res, ['beneficios.cooperados']); if (!u) return;
  try {
    const limite = Math.min(Number(req.query.limite ?? 100), 500);
    res.json(await listarAuditoria(req.params.id, { limite }));
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao obter auditoria.' }); }
});

// ── Qualificações — Catálogo ──────────────────────────────────────────────────
router.get('/qualificacoes', async (req, res) => {
  const u = verificar(req, res, ['beneficios', 'ra']); if (!u) return;
  try { res.json(await listarQualificacoesCatalogo()); }
  catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao listar qualificações.' }); }
});

router.post('/qualificacoes', async (req, res) => {
  const u = verificar(req, res, ['beneficios.cooperados', 'ra.candidatos_criar']); if (!u) return;
  const { nome, categoria } = req.body;
  if (!nome) return res.status(400).json({ erro: 'Nome é obrigatório.' });
  try {
    const id = await criarQualificacaoCatalogo(nome, categoria);
    res.status(201).json({ id });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ erro: 'Qualificação já existe.' });
    console.error(e); res.status(500).json({ erro: 'Erro ao criar qualificação.' });
  }
});

// ── Qualificações — Por Candidato ─────────────────────────────────────────────
router.get('/candidatos/:id/qualificacoes', async (req, res) => {
  const u = verificar(req, res, ['beneficios', 'ra']); if (!u) return;
  try { res.json(await obterQualificacoesCandidato(req.params.id)); }
  catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao obter qualificações.' }); }
});

router.put('/candidatos/:id/qualificacoes', async (req, res) => {
  const u = verificar(req, res, ['beneficios.cooperados', 'ra.candidatos_criar']); if (!u) return;
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Boolean) : [];
  try {
    await salvarQualificacoesCandidato(req.params.id, ids);
    await registrarAuditoria({ candidatoId: req.params.id, tabela: 'ra_candidato_qualificacoes', acao: 'edicao', observacao: `${ids.length} qualificação(ões) salva(s) por ${u.nome}`, usuarioId: u.id, usuarioNome: u.nome });
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao salvar qualificações.' }); }
});

// ── Cotas Mensais ─────────────────────────────────────────────────────────────
router.get('/candidatos/:id/cotas-mensais', async (req, res) => {
  const u = verificar(req, res, ['beneficios.cooperados', 'beneficios.descontos']); if (!u) return;
  try { res.json(await listarCotasMensais(req.params.id)); }
  catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao listar cotas.' }); }
});

router.post('/candidatos/:id/cotas-mensais', async (req, res) => {
  const u = verificar(req, res, ['beneficios.descontos']); if (!u) return;
  const { descricao, tipo, valor, totalParcelas, recorrente, observacao } = req.body;
  if (!descricao || valor === undefined) return res.status(400).json({ erro: 'descricao e valor são obrigatórios.' });
  try {
    const id = await criarCotaMensal({ candidatoId: req.params.id, descricao, tipo, valor, totalParcelas, recorrente, observacao });
    await registrarAuditoria({ candidatoId: req.params.id, tabela: 'ra_cotas_mensais', acao: 'criacao', valorNovo: `${descricao} — R$ ${Number(valor).toFixed(2)}`, usuarioId: u.id, usuarioNome: u.nome });
    res.status(201).json({ id });
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao criar cota.' }); }
});

router.put('/cotas-mensais/:id', async (req, res) => {
  const u = verificar(req, res, ['beneficios.descontos']); if (!u) return;
  try { await atualizarCotaMensal(req.params.id, req.body); res.json({ ok: true }); }
  catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao atualizar cota.' }); }
});

router.delete('/cotas-mensais/:id', async (req, res) => {
  const u = verificar(req, res, ['beneficios.descontos']); if (!u) return;
  try { await removerCotaMensal(req.params.id); res.json({ ok: true }); }
  catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao remover cota.' }); }
});

// ── WhatsApp ──────────────────────────────────────────────────────────────────
router.post('/candidatos/:id/notificar-whatsapp', async (req, res) => {
  const u = verificar(req, res, ['beneficios.whatsapp']); if (!u) return;
  try {
    const c = await buscarCandidatoPorId(req.params.id);
    if (!c) return res.status(404).json({ erro: 'Candidato não encontrado.' });
    const telefone = (c.telefone ?? '').replace(/\D/g, '');
    if (!telefone) return res.status(400).json({ erro: 'Candidato sem telefone cadastrado.' });

    let baseUrl = req.body?.origem || req.headers['origin'] || req.headers['x-forwarded-host'] || req.headers['referer'];
    if (baseUrl && typeof baseUrl === 'string') {
      try {
        if (baseUrl.startsWith('http://') || baseUrl.startsWith('https://')) {
          const parsed = new URL(baseUrl);
          baseUrl = `${parsed.protocol}//${parsed.host}`;
        } else {
          const proto = req.headers['x-forwarded-proto'] || 'https';
          baseUrl = `${proto}://${baseUrl}`;
        }
      } catch {
        baseUrl = null;
      }
    }
    if (!baseUrl) {
      baseUrl = (
        process.env.PORTAL_COOPERADO_URL ||
        process.env.APP_URL ||
        process.env.FRONTEND_URL ||
        (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '') ||
        (process.env.NODE_ENV === 'production' ? 'https://atesa.connectortech.com.br' : 'http://localhost:8100')
      ).replace(/\/+$/, '');
    }

    const tokenParam = await emitirConviteCooperado(pool, c.id, u.nome);
    const link = `${baseUrl}/cooperado/cadastro?token=${tokenParam}`;
    const senhaTemp = await obterOuGerarSenhaTemporaria(req.params.id);
    const mensagem = `Olá, ${c.nome.split(' ')[0]}! 🌟\n\nSua cooperativa ATESA está finalizando seu cadastro.\n\nAcesse o link abaixo para completar seus dados, enviar documentos e baixar o aplicativo:\n\n${link}\n\n🔑 *Sua Senha Temporária de Acesso:* ${senhaTemp}\n(Utilize seu CPF e esta senha temporária para autenticar seu acesso)\n\nBem-vindo(a)! 💙`;
    const numero = telefone.startsWith('55') ? telefone : `55${telefone}`;
    const whatsappWebUrl = `https://api.whatsapp.com/send?phone=${numero}&text=${encodeURIComponent(mensagem)}`;

    let enviado = false;
    let erroEnvio = null;
    const zapiId = process.env.ZAPI_INSTANCE_ID;
    const zapiTok = process.env.ZAPI_TOKEN;
    if (zapiId && zapiTok) {
      try {
        const { default: fetch } = await import('node-fetch').catch(() => ({ default: globalThis.fetch }));
        const resp = await fetch(`https://api.z-api.io/instances/${zapiId}/token/${zapiTok}/send-text`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(process.env.ZAPI_CLIENT_TOKEN ? { 'Client-Token': process.env.ZAPI_CLIENT_TOKEN } : {}) },
          body: JSON.stringify({ phone: numero, message: mensagem })
        });
        enviado = resp.ok;
        if (!resp.ok) erroEnvio = await resp.text();
      } catch (e) { erroEnvio = e.message; }
    }

    await criarAlerta(req.params.id, 'whatsapp', `Notificação WhatsApp ${enviado ? 'enviada automaticamente' : 'gerada para envio'} para ${c.nome} por ${u.nome}.`);
    await registrarAuditoria({ candidatoId: req.params.id, tabela: 'ra_candidatos', acao: 'whatsapp', observacao: `Link de cadastro ${enviado ? 'enviado via Z-API' : 'preparado para envio via WhatsApp Web'} por ${u.nome}. Tel: ${telefone}`, usuarioId: u.id, usuarioNome: u.nome });

    res.json({ ok: true, enviado, link, telefone, mensagem, whatsappWebUrl, erroEnvio });
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao gerar notificação WhatsApp.' }); }
});

// ── Desligamento ─────────────────────────────────────────────────────────────
router.post('/candidatos/:id/desligar', async (req, res) => {
  const u = verificar(req, res, ['ra.candidatos_inativar', 'beneficios.cooperados']); if (!u) return;
  try {
    const c = await buscarCandidatoPorId(req.params.id);
    if (!c) return res.status(404).json({ erro: 'Candidato não encontrado.' });
    const { motivo, data_desligamento } = req.body;
    await desligarCooperado(req.params.id, {
      usuarioId: u.id,
      usuarioNome: u.nome,
      motivo,
      dataDesligamento: data_desligamento,
    });
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao notificar desligamento.' }); }
});

// ── Helper para extração de IP do cliente (compatível com proxies, mobile app e web) ──
function extrairIpCliente(req) {
  let ip = req.headers['x-forwarded-for'] ||
           req.headers['x-real-ip'] ||
           req.headers['cf-connecting-ip'] ||
           req.socket?.remoteAddress ||
           req.ip ||
           '';
  if (ip) {
    ip = String(ip).split(',')[0].trim();
  }
  if (!ip || ip === '::1' || ip === '::ffff:127.0.0.1' || ip === '127.0.0.1') {
    return '127.0.0.1 (Localhost / Dev)';
  }
  if (ip.startsWith('::ffff:')) {
    ip = ip.substring(7);
  }
  return ip;
}

// ── Proposta de Adesão & Homologação 100% ─────────────────────────────────────
router.get('/candidatos/:id/proposta-adesao', async (req, res) => {
  const u = verificar(req, res, ['beneficios.cooperados']); if (!u) return;
  try {
    const proposta = await obterPropostaAdesao(req.params.id);
    const contatos = await obterContatosEmergencia(req.params.id);
    res.json({ proposta, contatos });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao carregar proposta de adesão.' });
  }
});

router.post('/candidatos/:id/homologar-100', async (req, res) => {
  const u = verificar(req, res, ['beneficios.cooperados']); if (!u) return;
  try {
    const c = await buscarCandidatoPorId(req.params.id);
    if (!c) return res.status(404).json({ erro: 'Candidato não encontrado.' });
    const resultado = await homologarAdesao100(req.params.id, {
      usuarioId: u.id,
      usuarioNome: u.nome,
    });
    res.json(resultado);
  } catch (e) {
    if (!e.status || e.status >= 500) console.error(e);
    res.status(e.status || 500).json({ erro: e.message || 'Erro ao homologar adesão 100%.' });
  }
});

// ── Portal do Cooperado (Rotas Públicas autenticadas por Token) ───────────────

// O segmento :token das rotas não é usado como credencial: a sessão vem em
// "Authorization: Bearer <token>" e o convite (link do WhatsApp) no corpo do validar-acesso.

/** Exige sessão válida do cooperado; o cooperado só acessa os próprios dados (req.candidatoIdPortal). */
async function exigirSessaoCooperado(req, res, next) {
  try {
    const candidatoId = await validarTokenCooperado(pool, extrairTokenBearer(req), 'sessao');
    if (!candidatoId) return res.status(401).json({ erro: 'Sessão inválida ou expirada. Entre novamente com seu CPF/E-mail e senha.' });
    req.candidatoIdPortal = candidatoId;
    next();
  } catch (e) {
    console.error('Erro ao validar sessão do cooperado:', e.message);
    res.status(500).json({ erro: 'Erro ao validar sessão.' });
  }
}

const ROTAS_PORTAL_GET = [
  '/portal/cooperado/:token',
  '/api/beneficios/portal/cooperado/:token',
  '/beneficios/portal/cooperado/:token'
];

router.get(ROTAS_PORTAL_GET, exigirSessaoCooperado, async (req, res) => {
  const candidatoId = req.candidatoIdPortal;
  try {
    const dados = await obterDadosCompletosPortal(candidatoId);
    if (!dados) return res.status(404).json({ erro: 'Cooperado não encontrado.' });
    res.json(dados);
  } catch (e) {
    console.error('Erro ao carregar dados do portal do cooperado:', e);
    res.status(500).json({ erro: e.message || 'Erro ao carregar dados do portal.' });
  }
});

const ROTAS_PORTAL_VALIDAR_ACESSO = [
  '/portal/cooperado/:token/validar-acesso',
  '/api/beneficios/portal/cooperado/:token/validar-acesso',
  '/beneficios/portal/cooperado/:token/validar-acesso'
];

router.post(ROTAS_PORTAL_VALIDAR_ACESSO, async (req, res) => {
  const { convite, login, senha, latitude, longitude } = req.body ?? {};
  if (!login || !senha) {
    return res.status(400).json({ erro: 'Informe seu CPF ou E-mail cadastrado e sua senha temporária.' });
  }
  try {
    const candidatoId = await validarTokenCooperado(pool, convite, 'convite');
    if (!candidatoId) return res.status(401).json({ erro: 'Link de acesso inválido ou expirado. Solicite um novo link à ATESA.' });
    const resultado = await validarAcessoPortalCooperado(candidatoId, { login, senha });
    const ip = extrairIpCliente(req);
    const userAgent = req.headers['user-agent'] || null;
    await registrarInicioELocalizacaoAdesao(candidatoId, { latitude, longitude, ip, userAgent });
    const sessao = await emitirTokenCooperado(pool, candidatoId, 'sessao', VALIDADE_SESSAO_PORTAL_SEG);
    res.json({ ...resultado, sessao });
  } catch (e) {
    res.status(401).json({ erro: e.message || 'Erro ao validar acesso.' });
  }
});

const ROTAS_PORTAL_LOCALIZACAO = [
  '/portal/cooperado/:token/iniciar-localizacao',
  '/api/beneficios/portal/cooperado/:token/iniciar-localizacao',
  '/beneficios/portal/cooperado/:token/iniciar-localizacao',
  '/portal/cooperado/:token/registrar-localizacao',
  '/api/beneficios/portal/cooperado/:token/registrar-localizacao',
  '/beneficios/portal/cooperado/:token/registrar-localizacao'
];

router.post(ROTAS_PORTAL_LOCALIZACAO, exigirSessaoCooperado, async (req, res) => {
  const candidatoId = req.candidatoIdPortal;
  try {
    const ip = extrairIpCliente(req);
    const userAgent = req.headers['user-agent'] || null;
    const { latitude, longitude } = req.body ?? {};
    const resultado = await registrarInicioELocalizacaoAdesao(candidatoId, { latitude, longitude, ip, userAgent });
    res.json(resultado);
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao registrar geolocalização.' });
  }
});

const ROTAS_PORTAL_PROGRESSO_SECAO = [
  '/portal/cooperado/:token/progresso-secao',
  '/api/beneficios/portal/cooperado/:token/progresso-secao',
  '/beneficios/portal/cooperado/:token/progresso-secao'
];

router.post(ROTAS_PORTAL_PROGRESSO_SECAO, exigirSessaoCooperado, async (req, res) => {
  const candidatoId = req.candidatoIdPortal;
  try {
    const ip = extrairIpCliente(req);
    const userAgent = req.headers['user-agent'] || null;
    const { secaoAtual, secaoNome } = req.body ?? {};
    const resultado = await registrarProgressoSecao(candidatoId, { secaoAtual, secaoNome, ip, userAgent });
    res.json(resultado);
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao registrar progresso de seção.' });
  }
});

const ROTAS_PORTAL_ACEITAR = [
  '/portal/cooperado/:token/aceitar-vaga',
  '/api/beneficios/portal/cooperado/:token/aceitar-vaga',
  '/beneficios/portal/cooperado/:token/aceitar-vaga'
];

router.post(ROTAS_PORTAL_ACEITAR, exigirSessaoCooperado, async (req, res) => {
  const candidatoId = req.candidatoIdPortal;
  try {
    const ip = extrairIpCliente(req);
    const userAgent = req.headers['user-agent'] || null;
    const resultado = await aceitarVagaPortal(candidatoId, { ...(req.body ?? {}), ip, userAgent });
    res.json(resultado);
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao aceitar vaga.' }); }
});

const ROTAS_PORTAL_VIDEO = [
  '/portal/cooperado/:token/video-concluido',
  '/api/beneficios/portal/cooperado/:token/video-concluido',
  '/beneficios/portal/cooperado/:token/video-concluido'
];

router.post(ROTAS_PORTAL_VIDEO, exigirSessaoCooperado, async (req, res) => {
  const candidatoId = req.candidatoIdPortal;
  try {
    const ip = extrairIpCliente(req);
    const userAgent = req.headers['user-agent'] || null;
    await salvarVideoAssistido(candidatoId, { ip, userAgent });
    await criarAlerta(candidatoId, 'video_concluido', `Cooperado assistiu integralmente o Vídeo Institucional da ATESA.`);
    await registrarAuditoria({
      candidatoId,
      tabela: 'ra_proposta_adesao',
      campo: 'video_assistido_em',
      acao: 'visualizacao',
      observacao: `Vídeo da Palestra ATESA assistido integralmente. IP: ${ip}.`,
      usuarioNome: 'Cooperado (Portal)',
    });
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao registrar conclusão do vídeo.' }); }
});

const ROTAS_PORTAL_ADESAO_COMPLETA = [
  '/portal/cooperado/:token/adesao-completa',
  '/api/beneficios/portal/cooperado/:token/adesao-completa',
  '/beneficios/portal/cooperado/:token/adesao-completa'
];

router.post(ROTAS_PORTAL_ADESAO_COMPLETA, exigirSessaoCooperado, async (req, res) => {
  const candidatoId = req.candidatoIdPortal;
  try {
    const ip = extrairIpCliente(req);
    const userAgent = req.headers['user-agent'] || null;
    const { dadosSensiveis, dadosBancarios, contatosEmergencia, dadosJson, latitude, longitude } = req.body ?? {};
    await salvarAdesaoCompleta(candidatoId, {
      dadosSensiveis,
      dadosBancarios,
      contatosEmergencia,
      dadosJson,
      latitude,
      longitude,
      ip,
      userAgent
    });
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao salvar proposta de adesão completa.' });
  }
});

const ROTAS_PORTAL_DADOS = [
  '/portal/cooperado/:token/dados',
  '/api/beneficios/portal/cooperado/:token/dados',
  '/beneficios/portal/cooperado/:token/dados'
];

router.post(ROTAS_PORTAL_DADOS, exigirSessaoCooperado, async (req, res) => {
  const candidatoId = req.candidatoIdPortal;
  try {
    const ip = extrairIpCliente(req);
    const userAgent = req.headers['user-agent'] || null;
    const { dadosSensiveis, dadosBancarios, contatosEmergencia } = req.body ?? {};
    if (dadosSensiveis) await salvarDadosSensiveis(candidatoId, dadosSensiveis);
    if (dadosBancarios) await salvarDadosBancarios(candidatoId, dadosBancarios);
    if (contatosEmergencia) await salvarContatosEmergencia(candidatoId, contatosEmergencia);
    await criarAlerta(candidatoId, 'dados_portal', 'Dados cadastrais atualizados pelo cooperado através do Portal Web.');
    await registrarAuditoria({ candidatoId, tabela: 'ra_candidatos', acao: 'edicao', observacao: `Atualização de cadastro via Portal Web. IP: ${ip}.`, usuarioNome: 'Cooperado (Portal)' });
    res.json({ ok: true });
  } catch (e) { console.error(e); res.status(500).json({ erro: 'Erro ao salvar dados pelo portal.' }); }
});

const ROTAS_PORTAL_DOCS = [
  '/portal/cooperado/:token/documentos',
  '/api/beneficios/portal/cooperado/:token/documentos',
  '/beneficios/portal/cooperado/:token/documentos'
];

router.post(ROTAS_PORTAL_DOCS, exigirSessaoCooperado, (req, res, next) => {
  upload.single('arquivo')(req, res, (err) => {
    if (err) {
      console.error('[Upload Multer Error]:', err);
      return res.status(400).json({ erro: err?.message || 'Erro ao processar arquivo enviado.' });
    }
    next();
  });
}, async (req, res) => {
  const candidatoId = req.candidatoIdPortal;
  if (!req.file) return res.status(400).json({ erro: 'Nenhum arquivo enviado.' });
  const { tipo } = req.body;
  if (!tipo) return res.status(400).json({ erro: 'Campo "tipo" é obrigatório.' });
  try {
    const c = await buscarCandidatoPorId(candidatoId);
    const ip = extrairIpCliente(req);
    const userAgent = req.headers['user-agent'] || null;
    const ext = path.extname(req.file.originalname || '') || '.png';
    const nomeArquivo = `${Date.now()}_${Math.random().toString(36).slice(2)}${ext}`;

    try {
      if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      fs.writeFileSync(path.join(UPLOADS_DIR, nomeArquivo), req.file.buffer);
    } catch {}

    const { docId, eraSubstituicao } = await inserirDocumento({
      candidatoId,
      tipo,
      nomeOriginal: req.file.originalname || 'documento',
      nomeArquivo,
      mimeType: req.file.mimetype || 'application/octet-stream',
      tamanhoBytes: req.file.size,
      conteudoBlob: req.file.buffer,
      enviadoPorNome: 'Cooperado (Portal)',
      ipEnvio: ip,
      userAgent: userAgent,
    });

    if (tipo === 'declaracao_adesao') {
      try {
        await salvarDeclaracaoEnviada(candidatoId, { ip, userAgent });
      } catch (errDec) {
        console.warn('Erro ao salvar declaracao enviada:', errDec);
      }
    }

    const rotulo = ROTULO_TIPO_DOC[tipo] ?? (tipo === 'declaracao_adesao' ? 'Declaração de Livre Adesão (Manuscrita)' : tipo);
    const nomeC = c ? c.nome : 'Cooperado';
    const msg = eraSubstituicao
      ? `Documento "${rotulo}" atualizado/substituído pelo cooperado ${nomeC} via Portal Web. Requer validação.`
      : `Documento "${rotulo}" enviado pelo cooperado ${nomeC} via Portal Web. Requer validação.`;
    try {
      await criarAlerta(candidatoId, 'documento_enviado', msg);
    } catch {}
    try {
      await registrarAuditoria({
        candidatoId,
        tabela: 'ra_documentos',
        campo: 'arquivo',
        acao: 'upload',
        valorNovo: `${rotulo} — ${req.file.originalname}`,
        observacao: `${eraSubstituicao ? 'Substituição via Portal' : 'Envio via Portal'}. IP: ${ip}`,
        usuarioNome: `Cooperado (${nomeC})`
      });
    } catch {}
    res.status(201).json({ id: docId, nomeArquivo });
  } catch (e) {
    console.error('[Upload Documento Error]:', e);
    res.status(500).json({ erro: e?.message || 'Erro ao enviar documento pelo portal.' });
  }
});

// ── Declinar Vaga Ofertada ───────────────────────────────────────────────────
const ROTAS_PORTAL_DECLINAR = [
  '/portal/cooperado/:token/declinar-vaga',
  '/api/beneficios/portal/cooperado/:token/declinar-vaga',
  '/beneficios/portal/cooperado/:token/declinar-vaga'
];

router.post(ROTAS_PORTAL_DECLINAR, exigirSessaoCooperado, async (req, res) => {
  const candidatoId = req.candidatoIdPortal;
  try {
    const { motivo, alocacaoId } = req.body ?? {};
    const resultado = await declinarVagaPortal(candidatoId, { motivo, alocacaoId });
    res.json(resultado);
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao declinar vaga.' });
  }
});

// ── Definir Senha do Cooperado pelo Portal / App ──────────────────────────────
const ROTAS_PORTAL_DEFINIR_SENHA = [
  '/portal/cooperado/:token/definir-senha',
  '/api/beneficios/portal/cooperado/:token/definir-senha',
  '/beneficios/portal/cooperado/:token/definir-senha'
];

router.post(ROTAS_PORTAL_DEFINIR_SENHA, exigirSessaoCooperado, async (req, res) => {
  const candidatoId = req.candidatoIdPortal;
  const { senha } = req.body ?? {};
  if (!senha || senha.length < 6) {
    return res.status(400).json({ erro: 'A senha deve ter no mínimo 6 caracteres.' });
  }
  try {
    const resultado = await definirSenhaCooperado(candidatoId, senha);
    res.json(resultado);
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: e.message || 'Erro ao definir senha.' });
  }
});

// ── Sincronização em Massa de Apontamentos (Ponto Eletrônico) ─────────────────
const ROTAS_PORTAL_APONTAMENTOS_SYNC = [
  '/portal/cooperado/:token/apontamentos/sincronizar',
  '/api/beneficios/portal/cooperado/:token/apontamentos/sincronizar',
  '/beneficios/portal/cooperado/:token/apontamentos/sincronizar'
];

router.post(ROTAS_PORTAL_APONTAMENTOS_SYNC, exigirSessaoCooperado, async (req, res) => {
  const candidatoId = req.candidatoIdPortal;
  const { batidas } = req.body ?? {};
  try {
    const ip = extrairIpCliente(req);
    const resultado = await sincronizarApontamentosEmMassa(candidatoId, batidas, ip);
    res.json(resultado);
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao sincronizar apontamentos.' });
  }
});

const ROTAS_PORTAL_APONTAMENTOS_HISTORICO = [
  '/portal/cooperado/:token/apontamentos/historico',
  '/api/beneficios/portal/cooperado/:token/apontamentos/historico',
  '/beneficios/portal/cooperado/:token/apontamentos/historico'
];

router.get(ROTAS_PORTAL_APONTAMENTOS_HISTORICO, exigirSessaoCooperado, async (req, res) => {
  const candidatoId = req.candidatoIdPortal;
  try {
    const { dataInicio, dataFim, limite } = req.query ?? {};
    const historico = await obterHistoricoApontamentos(candidatoId, { dataInicio, dataFim, limite });
    res.json(historico);
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao buscar histórico de apontamentos.' });
  }
});

// ── Escalas do cooperado (somente leitura no App) ────────────────────────────
const ROTAS_PORTAL_ESCALAS = [
  '/portal/cooperado/:token/escalas',
  '/api/beneficios/portal/cooperado/:token/escalas',
  '/beneficios/portal/cooperado/:token/escalas'
];

router.get(ROTAS_PORTAL_ESCALAS, exigirSessaoCooperado, async (req, res) => {
  try {
    const { diasPassados, diasFuturos } = req.query ?? {};
    res.json(await obterEscalasCooperado(req.candidatoIdPortal, { diasPassados, diasFuturos }));
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao carregar as escalas.' });
  }
});

// ── Solicitar Correção Cadastral pelo App ─────────────────────────────────────
const ROTAS_PORTAL_SOLICITAR_CORRECAO = [
  '/portal/cooperado/:token/solicitar-correcao',
  '/api/beneficios/portal/cooperado/:token/solicitar-correcao',
  '/beneficios/portal/cooperado/:token/solicitar-correcao'
];

router.post(ROTAS_PORTAL_SOLICITAR_CORRECAO, exigirSessaoCooperado, async (req, res) => {
  const candidatoId = req.candidatoIdPortal;
  try {
    const ip = extrairIpCliente(req);
    const { dadosSensiveis, dadosBancarios, contatosEmergencia, motivo } = req.body ?? {};
    const resultado = await solicitarCorrecaoDados(candidatoId, {
      dadosSensiveis,
      dadosBancarios,
      contatosEmergencia,
      motivo,
      ip
    });
    res.json(resultado);
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao solicitar correção cadastral.' });
  }
});

// ── Login Exclusivo do Cooperado (App) ───────────────────────────────────────
const ROTAS_APP_LOGIN = [
  '/portal/cooperado/login',
  '/api/beneficios/portal/cooperado/login',
  '/beneficios/portal/cooperado/login',
  '/portal/login',
  '/api/beneficios/portal/login',
  '/beneficios/portal/login'
];

router.post(ROTAS_APP_LOGIN, async (req, res) => {
  const { login, senha } = req.body ?? {};
  try {
    const resultado = await autenticarCooperadoApp({ login, senha });
    const token = await emitirTokenCooperado(pool, resultado.candidato.id, 'sessao', VALIDADE_SESSAO_APP_SEG);
    res.json({ ...resultado, token });
  } catch (e) {
    console.warn('Falha no login do App do Cooperado:', e.message);
    const status = e.message && e.message.includes('Acesso restrito') ? 403 : 401;
    res.status(status).json({ erro: e.message || 'Erro ao realizar login.' });
  }
});

// ── Esqueci Minha Senha: 1. Verificação de Status ─────────────────────────────
const ROTAS_VERIFICAR_STATUS_SENHA = [
  '/portal/cooperado/verificar-status-senha',
  '/api/beneficios/portal/cooperado/verificar-status-senha',
  '/beneficios/portal/cooperado/verificar-status-senha'
];

router.post(ROTAS_VERIFICAR_STATUS_SENHA, async (req, res) => {
  const { identificador } = req.body ?? {};
  try {
    const resultado = await verificarStatusSenhaCooperado(identificador);
    res.json(resultado);
  } catch (e) {
    console.error(e);
    res.status(400).json({ erro: e.message || 'Erro ao verificar status do cooperado.' });
  }
});

// ── Esqueci Minha Senha: 2. Solicitar Código de 6 Dígitos ─────────────────────
const ROTAS_SOLICITAR_CODIGO_RESET = [
  '/portal/cooperado/solicitar-codigo-reset',
  '/api/beneficios/portal/cooperado/solicitar-codigo-reset',
  '/beneficios/portal/cooperado/solicitar-codigo-reset'
];

router.post(ROTAS_SOLICITAR_CODIGO_RESET, async (req, res) => {
  const { identificador } = req.body ?? {};
  try {
    const ip = extrairIpCliente(req);
    const resultado = await solicitarCodigoResetApp(identificador, ip);
    res.json(resultado);
  } catch (e) {
    console.error(e);
    res.status(400).json({ erro: e.message || 'Erro ao solicitar código de recuperação.' });
  }
});

// ── Esqueci Minha Senha: 3. Validar Token de Reset ───────────────────────────
const ROTAS_VALIDAR_TOKEN_RESET = [
  '/portal/cooperado/validar-token-reset',
  '/api/beneficios/portal/cooperado/validar-token-reset',
  '/beneficios/portal/cooperado/validar-token-reset'
];

router.post(ROTAS_VALIDAR_TOKEN_RESET, async (req, res) => {
  const { token } = req.body ?? {};
  try {
    const resultado = await validarTokenResetApp(token);
    res.json(resultado);
  } catch (e) {
    console.error(e);
    res.status(400).json({ valido: false, erro: e.message || 'Erro ao validar link de recuperação.' });
  }
});

// ── Esqueci Minha Senha: 4. Confirmar Redefinição com Token/Código ───────────
const ROTAS_REDEFINIR_SENHA_APP = [
  '/portal/cooperado/redefinir-senha',
  '/api/beneficios/portal/cooperado/redefinir-senha',
  '/beneficios/portal/cooperado/redefinir-senha'
];

router.post(ROTAS_REDEFINIR_SENHA_APP, async (req, res) => {
  const { identificador, codigo, tokenReset, token, novaSenha } = req.body ?? {};
  try {
    const resultado = await redefinirSenhaApp({
      identificador,
      codigo,
      tokenReset: tokenReset || token,
      novaSenha
    });
    res.json(resultado);
  } catch (e) {
    console.error(e);
    res.status(400).json({ erro: e.message || 'Erro ao redefinir senha.' });
  }
});

// ── eSocial ───────────────────────────────────────────────────────────────────
router.use('/esocial', esocialRoutes);

export default router;

