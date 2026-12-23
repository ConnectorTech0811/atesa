// Rotas do Apontamento interno (2026-12-17): /api/supervisao/apontamento-interno/...
// Não dependem de módulo em Permissões e Grupos: o menu vale para quem tem a liberação no
// Cadastro de Usuários (apontamento_interno) e, para ajustar, para o gestor da área, Raquel,
// Edilaine e o Administrador. O próprio cooperado interno só marca e visualiza.
import { Router } from 'express';
import { obterTipo, obterUsuarioAutenticado } from '../../../shared/src/auth.js';
import { podeVerCooperadoInterno, usuarioAuditoria } from './acesso.js';
import {
  contexto, marcar, diasDoMes, ajustarDia, historicoDoMes, listarEquipe, obterUsuarioInterno, podeAjustar,
  aplicarStatusDias, removerStatusDias,
} from '../repositories/apontamentoInternoRepository.js';

const router = Router();
const p3 = (sub) => [sub, `/supervisao${sub}`, `/monitoramento${sub}`];

/**
 * Raquel e Edilaine (identificadas como em podeVerCooperadoInterno) e o Administrador veem e ajustam todos.
 * O Suporte não entra: o pedido da ATESA restringe o ajuste ao gestor da área, Raquel e Edilaine.
 */
function opcoesDe(req) {
  const ehAdministrador = obterTipo(req) === 'administrador';
  const ehSuporte = obterTipo(req) === 'suporte';
  return { gerenteGeral: !ehSuporte && podeVerCooperadoInterno(req), ehAdministrador };
}

const responder = (fn, padrao) => async (req, res) => {
  const usuario = obterUsuarioAutenticado(req);
  if (!usuario) return res.status(401).json({ erro: 'Usuário não identificado.' });
  try {
    res.json(await fn(req, usuario));
  } catch (err) {
    if (!err.status || err.status >= 500) console.error(padrao, err);
    res.status(err.status || 500).json({ erro: err.status ? err.message : padrao });
  }
};

/** O próprio usuário ou quem pode ajustar as marcações dele. */
async function exigirLeitura(req, usuario, alvoId) {
  if (Number(alvoId) === Number(usuario.id)) return;
  const alvo = await obterUsuarioInterno(alvoId);
  const opcoes = opcoesDe(req);
  if (!podeAjustar({ solicitante: usuario, alvo, ...opcoes })) {
    throw Object.assign(new Error('Você não tem acesso às marcações deste cooperado.'), { status: 403 });
  }
}

router.get(p3('/apontamento-interno/contexto'), responder(
  (req, usuario) => contexto(usuario, opcoesDe(req)),
  'Erro ao carregar o Apontamento.'
));

router.post(p3('/apontamento-interno/marcar'), responder(
  (req, usuario) => marcar(usuario, req.body?.tipo, usuarioAuditoria(req).ip),
  'Erro ao registrar a marcação.'
));

router.get(p3('/apontamento-interno/meus'), responder(
  (req, usuario) => diasDoMes(usuario.id, req.query.mes),
  'Erro ao carregar as marcações.'
));

router.get(p3('/apontamento-interno/equipe'), responder(
  (req, usuario) => listarEquipe(usuario, opcoesDe(req)),
  'Erro ao carregar a equipe.'
));

router.get(p3('/apontamento-interno/usuarios/:id'), responder(async (req, usuario) => {
  await exigirLeitura(req, usuario, req.params.id);
  return diasDoMes(req.params.id, req.query.mes);
}, 'Erro ao carregar as marcações.'));

router.get(p3('/apontamento-interno/usuarios/:id/historico'), responder(async (req, usuario) => {
  await exigirLeitura(req, usuario, req.params.id);
  return historicoDoMes(req.params.id, req.query.mes);
}, 'Erro ao carregar o histórico.'));

/** Só o gestor da área, Raquel, Edilaine e o Administrador ajustam (nunca as próprias marcações). */
async function exigirAjuste(req, usuario, alvoId) {
  const alvo = await obterUsuarioInterno(alvoId);
  if (!alvo) throw Object.assign(new Error('Usuário não encontrado.'), { status: 404 });
  if (!podeAjustar({ solicitante: usuario, alvo, ...opcoesDe(req) })) {
    const proprio = Number(alvo.id) === Number(usuario.id);
    throw Object.assign(new Error(proprio
      ? 'Você só pode visualizar as próprias marcações. O ajuste é feito pelo gestor da área, Raquel ou Edilaine.'
      : 'Somente o gestor da área, Raquel e Edilaine podem ajustar estas marcações.'), { status: 403 });
  }
  return alvo;
}

router.put(p3('/apontamento-interno/usuarios/:id/dias/:data'), responder(async (req, usuario) => {
  const alvo = await exigirAjuste(req, usuario, req.params.id);
  return ajustarDia(alvo.id, req.params.data, req.body, usuarioAuditoria(req));
}, 'Erro ao ajustar as marcações.'));

// Status do dia (Folga, DSR, DAR, Licença...) em vários dias de uma vez
router.post(p3('/apontamento-interno/usuarios/:id/status'), responder(async (req, usuario) => {
  const alvo = await exigirAjuste(req, usuario, req.params.id);
  return aplicarStatusDias(alvo.id, req.body, usuarioAuditoria(req));
}, 'Erro ao aplicar o status.'));

router.post(p3('/apontamento-interno/usuarios/:id/status/remover'), responder(async (req, usuario) => {
  const alvo = await exigirAjuste(req, usuario, req.params.id);
  return removerStatusDias(alvo.id, req.body, usuarioAuditoria(req));
}, 'Erro ao remover o status.'));

export default router;
