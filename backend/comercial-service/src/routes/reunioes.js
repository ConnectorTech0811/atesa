import { Router } from 'express';
import {
  atualizarReuniao,
  atualizarStatusReuniao,
  buscarReuniaoPorId,
  excluirReuniao,
  inserirReuniao,
  listarReunioesPorEmpresa,
  listarReunioesPorExecutivo,
  listarReunioesPorSupervisor,
  listarTodasReunioes,
  salvarFeedbackReuniao,
} from '../repositories/reunioesRepository.js';
import { verificarConflitoAgenda, listarOcupadosOutrasCooperativas } from '../repositories/agendaIntegradaRepository.js';
import { obterUsuarioAutenticado, obterTipo } from '../../../shared/src/auth.js';
import { exigirPermissao, temPermissao } from '../../../shared/src/permissoes.js';


const STATUS_VALIDOS = ['agendada', 'realizada', 'cancelada', 'pos_venda', 'alinhamento', 'fechamento'];

const router = Router();

// Permissões e Grupos (2026-12-01). A visita pós-venda é agendada no Parâmetro ao vincular o supervisor,
// por isso quem edita o Parâmetro também pode criar reunião.
const PERFIS_EDICAO_PARAMETRO = ['administrador', 'suporte', 'parametro'];
function podeCriarReuniao(req, res, next) {
  if (temPermissao(req, 'agenda.criar') || (PERFIS_EDICAO_PARAMETRO.includes(obterTipo(req)) && temPermissao(req, 'parametro'))) return next();
  return res.status(403).json({ erro: 'Seu usuário não tem permissão para agendar reuniões (Permissões e Grupos).' });
}
function podeAlterarStatus(req, res, next) {
  // Só feedback (sem status): basta acessar a Agenda
  if (!req.body?.status) {
    if (temPermissao(req, 'agenda') || temPermissao(req, 'executivo')) return next();
    return res.status(403).json({ erro: 'Seu usuário não tem acesso à Agenda.' });
  }
  const item = req.body.status === 'cancelada' ? 'agenda.cancelar' : 'agenda.status';
  if (temPermissao(req, item)) return next();
  return res.status(403).json({ erro: item === 'agenda.cancelar'
    ? 'Seu usuário não tem permissão para cancelar reuniões.'
    : 'Seu usuário não tem permissão para alterar o status de reuniões.' });
}

router.get('/reunioes', async (req, res) => {
  const usuario = obterUsuarioAutenticado(req);
  if (!usuario) return res.status(401).json({ erro: 'Usuário não identificado.' });
  const tipo = obterTipo(req);
  // ?supervisorId=X: agenda do supervisor do pós-venda (usada ao escolher o supervisor no Parâmetro).
  // Só as próximas reuniões, exceto para Administrador/Suporte/Supervisão, que já veem a agenda completa.
  const supervisorId = Number(req.query.supervisorId);
  if (supervisorId) {
    try {
      const completo = tipo === 'administrador' || tipo === 'supervisao' || tipo === 'supervisao_adm' || tipo === 'suporte';
      const hoje = new Date().toISOString().slice(0, 10);
      return res.json(await listarReunioesPorSupervisor(supervisorId, { aPartirDe: completo ? undefined : hoje }));
    } catch (erro) {
      console.error(erro);
      return res.status(500).json({ erro: 'Erro ao listar a agenda do supervisor.' });
    }
  }
  try {
    const reunioes = (tipo === 'administrador' || tipo === 'supervisao' || tipo === 'supervisao_adm' || tipo === 'suporte')
      ? await listarTodasReunioes()
      : await listarReunioesPorExecutivo(usuario.id);
    res.json(reunioes);
  } catch (erro) {
    console.error(erro);
    res.status(500).json({ erro: 'Erro ao listar reuniões.' });
  }
});

// Agenda integrada: horários ocupados do usuário nas outras cooperativas do grupo (sem detalhes)
router.get('/reunioes/ocupados-externos', async (req, res) => {
  const usuario = obterUsuarioAutenticado(req);
  if (!usuario) return res.status(401).json({ erro: 'Usuário não identificado.' });
  const de = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.de)) ? String(req.query.de) : new Date().toISOString().slice(0, 10);
  const ate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.ate)) ? String(req.query.ate) : de;
  try {
    res.json(await listarOcupadosOutrasCooperativas(usuario.id, de, ate));
  } catch (erro) {
    console.error(erro);
    res.status(500).json({ erro: 'Erro ao consultar a agenda integrada.' });
  }
});

router.get('/empresas/:empresaId/reunioes', async (req, res) => {
  try {
    const reunioes = await listarReunioesPorEmpresa(req.params.empresaId);
    res.json(reunioes);
  } catch (erro) {
    console.error(erro);
    res.status(500).json({ erro: 'Erro ao listar reuniões.' });
  }
});

router.post('/reunioes', podeCriarReuniao, async (req, res) => {
  const usuario = obterUsuarioAutenticado(req);
  if (!usuario) return res.status(401).json({ erro: 'Usuário não identificado.' });

  const { empresaId, trabalhoId, titulo, dataHora, localReuniao, observacoes, status } = req.body ?? {};
  if (!empresaId || !titulo || !dataHora) {
    return res.status(400).json({ erro: 'Informe a empresa, título e data/hora.' });
  }
  if (status && !STATUS_VALIDOS.includes(status)) {
    return res.status(400).json({ erro: 'Status inválido.' });
  }

  try {
    // Agenda integrada: bloqueia horário já ocupado (nesta ou em outra cooperativa)
    if (status !== 'cancelada') {
      const conflito = await verificarConflitoAgenda({ dataHora, empresaId, agendadoPorId: usuario.id });
      if (conflito) return res.status(409).json({ erro: conflito.mensagem, conflito: true });
    }
    const id = await inserirReuniao({
      empresaId, trabalhoId, titulo, dataHora, localReuniao, observacoes, status,
      agendadoPorId: usuario.id, agendadoPorNome: usuario.nome,
    });
    res.status(201).json({ id });
  } catch (erro) {
    console.error(erro);
    res.status(500).json({ erro: 'Erro ao agendar reunião.' });
  }
});

router.put('/reunioes/:id', exigirPermissao('agenda.criar', 'agenda.status'), async (req, res) => {
  const usuario = obterUsuarioAutenticado(req);
  if (!usuario) return res.status(401).json({ erro: 'Usuário não identificado.' });

  const { empresaId, titulo, dataHora, localReuniao, observacoes, status } = req.body ?? {};
  try {
    const reuniao = await buscarReuniaoPorId(req.params.id);
    if (!reuniao) return res.status(404).json({ erro: 'Reunião não encontrada.' });
    // Agenda integrada: ao remarcar (ou trocar o cliente), o novo horário não pode conflitar
    const statusFinal = status ?? reuniao.status;
    if ((dataHora || empresaId) && !['cancelada', 'realizada'].includes(statusFinal)) {
      const conflito = await verificarConflitoAgenda({
        dataHora: dataHora ?? reuniao.data_hora,
        empresaId: empresaId ?? reuniao.empresa_id,
        agendadoPorId: reuniao.agendado_por_id,
        ignorarReuniaoId: reuniao.id,
      });
      if (conflito) return res.status(409).json({ erro: conflito.mensagem, conflito: true });
    }
    await atualizarReuniao(req.params.id, { empresaId, titulo, dataHora, localReuniao, observacoes, status });
    res.json({ ok: true });
  } catch (erro) {
    console.error(erro);
    res.status(500).json({ erro: 'Erro ao atualizar reunião.' });
  }
});

router.patch('/reunioes/:id', podeAlterarStatus, async (req, res) => {
  const { status, feedback } = req.body ?? {};
  if (!status && feedback === undefined) {
    return res.status(400).json({ erro: 'Informe o status ou feedback para atualizar.' });
  }
  if (status && !STATUS_VALIDOS.includes(status)) {
    return res.status(400).json({ erro: 'Status inválido.' });
  }
  try {
    const reuniao = await buscarReuniaoPorId(req.params.id);
    if (!reuniao) return res.status(404).json({ erro: 'Reunião não encontrada.' });
    // Agenda integrada: reativar um compromisso cancelado/realizado não pode criar conflito de horário
    const livres = ['cancelada', 'realizada'];
    if (status && !livres.includes(status) && livres.includes(reuniao.status)) {
      const conflito = await verificarConflitoAgenda({
        dataHora: reuniao.data_hora,
        empresaId: reuniao.empresa_id,
        agendadoPorId: reuniao.agendado_por_id,
        ignorarReuniaoId: reuniao.id,
      });
      if (conflito) return res.status(409).json({ erro: conflito.mensagem, conflito: true });
    }
    if (status) {
      await atualizarStatusReuniao(req.params.id, status);
    }
    if (feedback !== undefined) {
      await salvarFeedbackReuniao(req.params.id, feedback);
    }
    res.json({ ok: true });
  } catch (erro) {
    console.error(erro);
    res.status(500).json({ erro: 'Erro ao atualizar reunião.' });
  }
});

router.delete('/reunioes/:id', exigirPermissao('agenda.cancelar'), async (req, res) => {
  const usuario = obterUsuarioAutenticado(req);
  if (!usuario) return res.status(401).json({ erro: 'Usuário não identificado.' });

  try {
    const reuniao = await buscarReuniaoPorId(req.params.id);
    if (!reuniao) return res.status(404).json({ erro: 'Reunião não encontrada.' });
    await excluirReuniao(req.params.id);
    res.json({ ok: true });
  } catch (erro) {
    console.error(erro);
    res.status(500).json({ erro: 'Erro ao excluir reunião.' });
  }
});

export default router;
