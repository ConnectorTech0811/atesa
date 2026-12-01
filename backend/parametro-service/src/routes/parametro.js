import { Router } from 'express';
import {
  listarEmpresasParametro,
  empresaVisivelNoParametro,
  listarUnidadesPorEmpresa,
  criarUnidade,
  atualizarUnidade,
  alternarAtivacaoUnidade,
  criarVaga,
  atualizarVaga,
  registrarIncremento,
  alternarAtivacaoVaga,
  listarIncrementosPorVaga,
  alterarStatusEmpresa,
  listarLog,
  listarAgendaVaga,
  atualizarStatusAgenda,
  regerarAgendaVaga,
  listarAtividadesPrimarias,
  alterarExecutivoEmpresa,
  alterarRepresentanteEmpresa,
  alterarSupervisorEmpresa,
} from '../repositories/parametroRepository.js';
import { buscarEmpresaCompletaPorId, buscarCondicoesPropostaPorEmpresa } from '../repositories/empresasRepository.js';
import { criarVerificadorAcesso, obterUsuarioAutenticado, obterTipo, obterPermissoes } from '../../../shared/src/auth.js';
import { temPermissao } from '../../../shared/src/permissoes.js';

const router = Router();

const verificarAcesso = criarVerificadorAcesso(
  ['administrador', 'parametro'],
  'Parâmetro',
  'parametro'
);

// Edição e visualização completa (ativos, inativos, suspensos e logs): perfil Parâmetro.
// Demais perfis: somente visualização dos PDFs (consolidado/individual) de clientes ATIVOS.
const PERFIS_EDICAO = ['administrador', 'suporte', 'parametro'];

function verificarEdicao(req, res, item) {
  const tipo = obterTipo(req);
  if (obterUsuarioAutenticado(req) && !PERFIS_EDICAO.includes(tipo)) {
    res.status(403).json({ erro: 'Somente o perfil Parâmetro pode alterar ou consultar estes dados. Seu acesso é apenas de visualização dos PDFs.' });
    return false;
  }
  const usuario = verificarAcesso(req, res);
  if (!usuario) return false;
  // Item de Permissões e Grupos da ação (2026-12-01)
  if (item && !temPermissao(req, item)) {
    res.status(403).json({ erro: 'Seu usuário não tem permissão para esta ação (Permissões e Grupos).' });
    return false;
  }
  return usuario;
}

/** Retorna { usuario, completo } ou responde 401/403. */
function verificarLeitura(req, res) {
  const usuario = obterUsuarioAutenticado(req);
  if (!usuario) {
    res.status(401).json({ erro: 'Usuário não identificado.' });
    return null;
  }
  const tipo = obterTipo(req);
  if (PERFIS_EDICAO.includes(tipo)) {
    return verificarAcesso(req, res) ? { usuario, completo: true } : null;
  }
  if (obterPermissoes(req).parametro === false) {
    res.status(403).json({ erro: 'Acesso ao módulo Parâmetro desabilitado para seu perfil.' });
    return null;
  }
  return { usuario, completo: false };
}

// ── Empresas ─────────────────────────────────────────────────────────────────

router.get('/parametro/empresas', async (req, res) => {
  const acesso = verificarLeitura(req, res);
  if (!acesso) return;
  try {
    const empresas = await listarEmpresasParametro({ somenteAtivos: !acesso.completo });
    res.json(empresas);
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao listar empresas.' });
  }
});

router.get('/parametro/empresas/:id', async (req, res) => {
  const acesso = verificarLeitura(req, res);
  if (!acesso) return;
  try {
    if (!(await empresaVisivelNoParametro(req.params.id, { somenteAtivos: !acesso.completo }))) {
      return res.status(404).json({ erro: 'Cliente não disponível no Parâmetro (requer Negócio Fechado e, para visualização, status Ativo).' });
    }
    const empresa = await buscarEmpresaCompletaPorId(req.params.id);
    if (!empresa) return res.status(404).json({ erro: 'Empresa não encontrada.' });
    const [unidades, proposta] = await Promise.all([
      listarUnidadesPorEmpresa(req.params.id),
      buscarCondicoesPropostaPorEmpresa(req.params.id),
    ]);
    res.json({ ...empresa, unidades, proposta });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao obter empresa.' });
  }
});

router.patch('/parametro/empresas/:id/status', async (req, res) => {
  const usuario = verificarEdicao(req, res, 'parametro');
  if (!usuario) return;
  // Status do cliente: quem edita o Parâmetro, salvo se "Inativar empresas" estiver desmarcado
  if (obterTipo(req) !== 'administrador' && obterPermissoes(req)['empresas.inativar'] === false) {
    return res.status(403).json({ erro: 'Seu usuário não tem permissão para alterar o status do cliente.' });
  }
  const { status } = req.body ?? {};
  if (!status) return res.status(400).json({ erro: 'Informe o status.' });
  try {
    await alterarStatusEmpresa(req.params.id, status, usuario.id, usuario.nome);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao alterar status.' });
  }
});

router.patch('/parametro/empresas/:id/executivo', async (req, res) => {
  const usuario = verificarEdicao(req, res);
  if (!usuario) return;
  const { executivoId, executivoNome } = req.body ?? {};
  try {
    await alterarExecutivoEmpresa(req.params.id, executivoId, executivoNome, usuario.id, usuario.nome);
    res.json({ ok: true, executivoId, executivoNome });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao alterar executivo de contas.' });
  }
});

router.patch('/parametro/empresas/:id/supervisor', async (req, res) => {
  const usuario = verificarEdicao(req, res);
  if (!usuario) return;
  const { supervisorId } = req.body ?? {};
  try {
    const resultado = await alterarSupervisorEmpresa(req.params.id, supervisorId ? Number(supervisorId) : null, usuario.id, usuario.nome);
    res.json({ ok: true, ...resultado });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ erro: e.message });
    console.error(e);
    res.status(500).json({ erro: 'Erro ao alterar supervisor responsável.' });
  }
});

router.patch('/parametro/empresas/:id/representante', async (req, res) => {
  const usuario = verificarEdicao(req, res);
  if (!usuario) return;
  const { representante } = req.body ?? {};
  try {
    await alterarRepresentanteEmpresa(req.params.id, representante, usuario.id, usuario.nome);
    res.json({ ok: true, representante });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao alterar representante.' });
  }
});

router.get('/parametro/empresas/:id/log', async (req, res) => {
  const usuario = verificarEdicao(req, res);
  if (!usuario) return;
  try {
    const log = await listarLog(req.params.id);
    res.json(log);
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao listar log.' });
  }
});

// ── Unidades ─────────────────────────────────────────────────────────────────

router.post('/parametro/empresas/:id/unidades', async (req, res) => {
  const usuario = verificarEdicao(req, res, 'parametro.unidades');
  if (!usuario) return;
  const { nomeUnidade, ...dados } = req.body ?? {};
  if (!nomeUnidade) return res.status(400).json({ erro: 'Nome da unidade é obrigatório.' });
  try {
    const id = await criarUnidade(req.params.id, { nomeUnidade, ...dados }, usuario.id, usuario.nome);
    res.status(201).json({ id });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao criar unidade.' });
  }
});

router.put('/parametro/unidades/:id', async (req, res) => {
  const usuario = verificarEdicao(req, res, 'parametro.unidades');
  if (!usuario) return;
  const { nomeUnidade, empresaId, ...dados } = req.body ?? {};
  if (!nomeUnidade || !empresaId) return res.status(400).json({ erro: 'Campos obrigatórios ausentes.' });
  try {
    await atualizarUnidade(req.params.id, { nomeUnidade, ...dados }, empresaId, usuario.id, usuario.nome);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao atualizar unidade.' });
  }
});

router.patch('/parametro/unidades/:id/ativacao', async (req, res) => {
  const usuario = verificarEdicao(req, res, 'parametro.unidades');
  if (!usuario) return;
  const { ativa, empresaId } = req.body ?? {};
  if (typeof ativa !== 'boolean' || !empresaId) return res.status(400).json({ erro: 'Campos obrigatórios ausentes.' });
  try {
    await alternarAtivacaoUnidade(req.params.id, ativa, empresaId, usuario.id, usuario.nome);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao alterar ativação da unidade.' });
  }
});

// ── Vagas ─────────────────────────────────────────────────────────────────────

router.post('/parametro/unidades/:id/vagas', async (req, res) => {
  const usuario = verificarEdicao(req, res, 'parametro.vagas');
  if (!usuario) return;
  const { empresaId, ...dados } = req.body ?? {};
  if (!dados.cargo || !empresaId) return res.status(400).json({ erro: 'Cargo e empresaId são obrigatórios.' });
  try {
    const id = await criarVaga(req.params.id, empresaId, dados, usuario.id, usuario.nome);
    res.status(201).json({ id });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao criar vaga.' });
  }
});

router.put('/parametro/vagas/:id', async (req, res) => {
  const usuario = verificarEdicao(req, res, 'parametro.vagas');
  if (!usuario) return;
  const { empresaId, unidadeId, ...dados } = req.body ?? {};
  if (!dados.cargo || !empresaId || !unidadeId) return res.status(400).json({ erro: 'Campos obrigatórios ausentes.' });
  try {
    await atualizarVaga(req.params.id, unidadeId, empresaId, dados, usuario.id, usuario.nome);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao atualizar vaga.' });
  }
});

router.post('/parametro/vagas/:id/incremento', async (req, res) => {
  const usuario = verificarEdicao(req, res, 'parametro.vagas');
  if (!usuario) return;
  const { empresaId, unidadeId, delta, motivo, dataIncremento } = req.body ?? {};
  if (!empresaId || !unidadeId || delta === undefined || !dataIncremento) {
    return res.status(400).json({ erro: 'Campos obrigatórios ausentes.' });
  }
  try {
    const resultado = await registrarIncremento(req.params.id, unidadeId, empresaId, { delta, motivo, dataIncremento }, usuario.id, usuario.nome);
    res.json(resultado);
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: e.message || 'Erro ao registrar incremento.' });
  }
});

router.get('/parametro/vagas/:id/incrementos', async (req, res) => {
  const usuario = verificarEdicao(req, res);
  if (!usuario) return;
  try {
    const incrementos = await listarIncrementosPorVaga(req.params.id);
    res.json(incrementos);
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao listar incrementos.' });
  }
});

router.patch('/parametro/vagas/:id/ativacao', async (req, res) => {
  const usuario = verificarEdicao(req, res, 'parametro.vagas');
  if (!usuario) return;
  const { ativa, empresaId, unidadeId } = req.body ?? {};
  if (typeof ativa !== 'boolean' || !empresaId || !unidadeId) return res.status(400).json({ erro: 'Campos obrigatórios ausentes.' });
  try {
    await alternarAtivacaoVaga(req.params.id, ativa, unidadeId, empresaId, usuario.id, usuario.nome);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao alterar ativação da vaga.' });
  }
});

// ── Cadastro primário ────────────────────────────────────────────────────────

router.get('/parametro/empresas/:id/atividades-primarias', async (req, res) => {
  const usuario = verificarEdicao(req, res);
  if (!usuario) return;
  try {
    const atividades = await listarAtividadesPrimarias(req.params.id);
    res.json(atividades);
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao listar atividades.' });
  }
});

// ── Agenda de operação ────────────────────────────────────────────────────────

router.get('/parametro/vagas/:id/agenda', async (req, res) => {
  const usuario = verificarEdicao(req, res);
  if (!usuario) return;
  try {
    const agenda = await listarAgendaVaga(req.params.id);
    res.json(agenda);
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao listar agenda.' });
  }
});

router.patch('/parametro/agenda/:id/status', async (req, res) => {
  const usuario = verificarEdicao(req, res, 'parametro.escalas');
  if (!usuario) return;
  const { status, observacoes } = req.body ?? {};
  if (!status) return res.status(400).json({ erro: 'Informe o status.' });
  try {
    await atualizarStatusAgenda(req.params.id, status, observacoes, usuario.id, usuario.nome);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao atualizar agenda.' });
  }
});

router.post('/parametro/vagas/:id/agenda/regerar', async (req, res) => {
  const usuario = verificarEdicao(req, res, 'parametro.escalas');
  if (!usuario) return;
  const { unidadeId, empresaId, tipoEscala, dataInicio } = req.body ?? {};
  if (!unidadeId || !empresaId || !tipoEscala || !dataInicio) {
    return res.status(400).json({ erro: 'Campos obrigatórios ausentes.' });
  }
  try {
    const total = await regerarAgendaVaga(req.params.id, unidadeId, empresaId, tipoEscala, dataInicio, usuario.id, usuario.nome);
    res.json({ ok: true, total });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao regerar agenda.' });
  }
});

export default router;
