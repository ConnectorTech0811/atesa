// Rotas do módulo Jurídico (2026-12-14). Montadas pelo router da supervisão: /api/supervisao/juridico/...
import { Router } from 'express';
import { temPermissao } from '../../../shared/src/permissoes.js';
import { exigirAcesso, podeVerCooperadoInterno, usuarioAuditoria } from './acesso.js';
import {
  opcoesJuridico, buscarCooperados, painelJuridico,
  listarProcessos, obterProcesso, criarProcesso, atualizarProcesso,
  listarPrazos, criarPrazo, atualizarPrazo, mudarStatusPrazo,
  listarContratos, obterContrato, criarContrato, atualizarContrato,
  listarOcorrencias, obterOcorrencia, criarOcorrencia, atualizarOcorrencia,
  adicionarAndamento, anexarDocumento, obterConteudoDocumento, registrarDownload,
  dossieCooperado, listarAuditoria,
} from '../repositories/juridicoRepository.js';

const router = Router();
const p3 = (sub) => [sub, `/supervisao${sub}`, `/monitoramento${sub}`];
const u = usuarioAuditoria;

const pode = (req, item) => temPermissao(req, item);
const ITENS = ['juridico.processos', 'juridico.contratos', 'juridico.ocorrencias', 'juridico.dossie'];
// Item de cada tipo de registro (andamentos, anexos e prazos seguem o registro a que pertencem)
const ITEM_ENTIDADE = { processo: 'juridico.processos', contrato: 'juridico.contratos', ocorrencia: 'juridico.ocorrencias' };

const exigirModulo = exigirAcesso(ITENS.map((i) => [pode, i]), 'Seu usuário não tem permissão para acessar o Jurídico.');
const exigirProcessos = exigirAcesso([[pode, 'juridico.processos']], 'Seu usuário não tem permissão para os processos do Jurídico.');
const exigirContratos = exigirAcesso([[pode, 'juridico.contratos']], 'Seu usuário não tem permissão para os contratos do Jurídico.');
const exigirOcorrencias = exigirAcesso([[pode, 'juridico.ocorrencias']], 'Seu usuário não tem permissão para as notificações e ocorrências.');
const exigirDossie = exigirAcesso([[pode, 'juridico.dossie']], 'Seu usuário não tem permissão para o dossiê do cooperado.');
const exigirPrazos = exigirAcesso(
  ['juridico.processos', 'juridico.contratos', 'juridico.ocorrencias'].map((i) => [pode, i]),
  'Seu usuário não tem permissão para os prazos do Jurídico.'
);

const responder = (fn, padrao, status = 200) => async (req, res) => {
  try {
    res.status(status).json(await fn(req));
  } catch (err) {
    if (!err.status || err.status >= 500) console.error(padrao, err);
    res.status(err.status || 500).json({ erro: err.message || padrao });
  }
};

/** Anexos e andamentos: exige a permissão do tipo de registro. */
function exigirEntidade(req, res, next) {
  const item = ITEM_ENTIDADE[req.params.entidade];
  if (!item) return res.status(400).json({ erro: 'Registro inválido.' });
  if (!pode(req, item)) return res.status(403).json({ erro: 'Seu usuário não tem permissão para este registro do Jurídico.' });
  next();
}

/** Prazo vinculado a contrato/ocorrência exige também a permissão desse registro. */
function exigirVinculosPrazo(req, res, next) {
  const b = req.body ?? {};
  if (b.processo_id && !pode(req, 'juridico.processos')) return res.status(403).json({ erro: 'Sem permissão para processos.' });
  if (b.contrato_id && !pode(req, 'juridico.contratos')) return res.status(403).json({ erro: 'Sem permissão para contratos.' });
  if (b.ocorrencia_id && !pode(req, 'juridico.ocorrencias')) return res.status(403).json({ erro: 'Sem permissão para ocorrências.' });
  next();
}

// Painel, opções e busca de cooperados
router.get(p3('/juridico/painel'), exigirModulo, responder(() => painelJuridico(), 'Erro ao carregar o painel do Jurídico.'));
router.get(p3('/juridico/opcoes'), exigirModulo, responder(() => opcoesJuridico(), 'Erro ao carregar as opções do Jurídico.'));
router.get(p3('/juridico/cooperados'), exigirModulo, responder((req) => buscarCooperados(req.query, podeVerCooperadoInterno(req)), 'Erro ao buscar cooperados.'));

// Processos
router.get(p3('/juridico/processos'), exigirProcessos, responder((req) => listarProcessos(req.query), 'Erro ao listar processos.'));
router.get(p3('/juridico/processos/:id'), exigirProcessos, responder((req) => obterProcesso(req.params.id), 'Erro ao carregar o processo.'));
router.post(p3('/juridico/processos'), exigirProcessos, responder((req) => criarProcesso(req.body ?? {}, u(req)), 'Erro ao cadastrar o processo.', 201));
router.put(p3('/juridico/processos/:id'), exigirProcessos, responder((req) => atualizarProcesso(req.params.id, req.body ?? {}, u(req)), 'Erro ao alterar o processo.'));

// Prazos e audiências
router.get(p3('/juridico/prazos'), exigirPrazos, responder((req) => listarPrazos(req.query), 'Erro ao listar prazos.'));
router.post(p3('/juridico/prazos'), exigirPrazos, exigirVinculosPrazo, responder((req) => criarPrazo(req.body ?? {}, u(req)), 'Erro ao cadastrar o prazo.', 201));
router.put(p3('/juridico/prazos/:id'), exigirPrazos, exigirVinculosPrazo, responder((req) => atualizarPrazo(req.params.id, req.body ?? {}, u(req)), 'Erro ao alterar o prazo.'));
router.post(p3('/juridico/prazos/:id/status'), exigirPrazos, responder((req) => mudarStatusPrazo(req.params.id, req.body ?? {}, u(req)), 'Erro ao alterar o status do prazo.'));

// Contratos
router.get(p3('/juridico/contratos'), exigirContratos, responder((req) => listarContratos(req.query), 'Erro ao listar contratos.'));
router.get(p3('/juridico/contratos/:id'), exigirContratos, responder((req) => obterContrato(req.params.id), 'Erro ao carregar o contrato.'));
router.post(p3('/juridico/contratos'), exigirContratos, responder((req) => criarContrato(req.body ?? {}, u(req)), 'Erro ao cadastrar o contrato.', 201));
router.put(p3('/juridico/contratos/:id'), exigirContratos, responder((req) => atualizarContrato(req.params.id, req.body ?? {}, u(req)), 'Erro ao alterar o contrato.'));

// Notificações e ocorrências
router.get(p3('/juridico/ocorrencias'), exigirOcorrencias, responder((req) => listarOcorrencias(req.query), 'Erro ao listar registros.'));
router.get(p3('/juridico/ocorrencias/:id'), exigirOcorrencias, responder((req) => obterOcorrencia(req.params.id), 'Erro ao carregar o registro.'));
router.post(p3('/juridico/ocorrencias'), exigirOcorrencias, responder((req) => criarOcorrencia(req.body ?? {}, u(req)), 'Erro ao cadastrar o registro.', 201));
router.put(p3('/juridico/ocorrencias/:id'), exigirOcorrencias, responder((req) => atualizarOcorrencia(req.params.id, req.body ?? {}, u(req)), 'Erro ao alterar o registro.'));

// Andamentos e anexos de processos, contratos e ocorrências
router.post(p3('/juridico/:entidade/:id/andamentos'), exigirEntidade, responder((req) => adicionarAndamento(req.params.entidade, req.params.id, req.body ?? {}, u(req)), 'Erro ao registrar o andamento.', 201));
router.post(p3('/juridico/:entidade/:id/documentos'), exigirEntidade, responder((req) => anexarDocumento(req.params.entidade, req.params.id, req.body ?? {}, u(req)), 'Erro ao anexar o documento.', 201));
router.get(p3('/juridico/documentos/:id'), exigirModulo, async (req, res) => {
  try {
    const doc = await obterConteudoDocumento(req.params.id);
    if (!pode(req, ITEM_ENTIDADE[doc.entidade])) return res.status(403).json({ erro: 'Seu usuário não tem permissão para este documento.' });
    await registrarDownload(doc, u(req));
    const nome = String(doc.nome_arquivo).replace(/[^\w.\- ]+/g, '_');
    res.setHeader('Content-Type', doc.mime);
    res.setHeader('Content-Disposition', `attachment; filename="${nome}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(doc.conteudo);
  } catch (err) {
    if (!err.status || err.status >= 500) console.error('Erro ao baixar documento do Jurídico.', err);
    res.status(err.status || 500).json({ erro: err.message || 'Erro ao baixar o documento.' });
  }
});

// Dossiê do cooperado (somente leitura; cada consulta fica na auditoria)
router.get(p3('/juridico/dossie/:candidatoId'), exigirDossie, responder((req) => dossieCooperado(req.params.candidatoId, u(req), podeVerCooperadoInterno(req)), 'Erro ao montar o dossiê.'));

// Auditoria
router.get(p3('/juridico/auditoria'), exigirModulo, responder((req) => listarAuditoria(req.query), 'Erro ao carregar a auditoria.'));

export default router;
