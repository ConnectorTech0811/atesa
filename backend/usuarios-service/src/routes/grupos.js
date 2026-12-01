import { Router } from 'express';
import {
  adicionarMembro,
  atualizarGrupo,
  buscarGrupoPorId,
  criarGrupo,
  excluirGrupo,
  listarGrupos,
  listarMembrosPorGrupo,
  listarPermissoesGrupo,
  listarPermissoesUsuario,
  limparPermissoesUsuario,
  permissoesEfetivasUsuario,
  removerMembro,
  salvarPermissoesGrupo,
  salvarPermissoesUsuario,
} from '../repositories/gruposRepository.js';
import { buscarUsuarioPorId, listarUsuarios } from '../repositories/usuariosRepository.js';
import { exigirPermissao, temPermissao } from '../../../shared/src/permissoes.js';

const router = Router();

// Permissões e Grupos (2026-12-01): Administrador, ou quem tiver o módulo "permissoes" (Suporte por padrão)
// com o item da ação. Quem não é Administrador não concede o que não tem, não mexe em Administrador
// nem nas próprias permissões (evita se dar acesso, ex.: liberar pagamento por exceção).
const ehAdmin = (req) => req.headers['x-usuario-tipo'] === 'administrador';
const soAdmin = exigirPermissao('permissoes');
const podeCriarGrupo = exigirPermissao('permissoes.grupos_criar');
const podeEditarGrupo = exigirPermissao('permissoes.grupos_editar');
const podeEditarUsuarios = exigirPermissao('permissoes.usuarios_editar');

/** Concessões (true) que o solicitante não tem; vazio = pode conceder tudo. */
function concessoesIndevidas(req, permissoes, atuais = {}) {
  if (ehAdmin(req)) return [];
  // Só conta o que passa a ser concedido agora (o que já estava concedido pode ficar)
  return Object.entries(permissoes ?? {})
    .filter(([f, v]) => v === true && atuais[f] !== true && !temPermissao(req, f))
    .map(([f]) => f);
}

function recusarConcessao(res, indevidas) {
  return res.status(403).json({ erro: `Você não pode conceder permissões que não tem: ${indevidas.join(', ')}.` });
}

async function alvoProibido(req, usuarioId) {
  if (ehAdmin(req)) return null;
  if (Number(usuarioId) === Number(req.headers['x-usuario-id'])) return 'Você não pode alterar as suas próprias permissões.';
  const alvo = await buscarUsuarioPorId(Number(usuarioId)).catch(() => null);
  if (alvo?.tipo_usuario === 'administrador') return 'Somente um Administrador altera as permissões de outro Administrador.';
  return null;
}

// ── Grupos ────────────────────────────────────────────────────────────────────

router.get('/grupos', soAdmin, async (_req, res) => {
  try {
    res.json(await listarGrupos());
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao listar grupos.' });
  }
});

router.post('/grupos', podeCriarGrupo, async (req, res) => {
  const { nome, descricao } = req.body ?? {};
  if (!nome) return res.status(400).json({ erro: 'Informe o nome do grupo.' });
  try {
    const id = await criarGrupo({ nome, descricao });
    res.status(201).json({ id });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ erro: 'Já existe um grupo com este nome.' });
    console.error(e);
    res.status(500).json({ erro: 'Erro ao criar grupo.' });
  }
});

router.put('/grupos/:id', podeEditarGrupo, async (req, res) => {
  const { nome, descricao } = req.body ?? {};
  if (!nome) return res.status(400).json({ erro: 'Informe o nome do grupo.' });
  try {
    const grupo = await buscarGrupoPorId(req.params.id);
    if (!grupo) return res.status(404).json({ erro: 'Grupo não encontrado.' });
    await atualizarGrupo(req.params.id, { nome, descricao });
    res.json({ ok: true });
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') return res.status(409).json({ erro: 'Já existe um grupo com este nome.' });
    console.error(e);
    res.status(500).json({ erro: 'Erro ao atualizar grupo.' });
  }
});

router.delete('/grupos/:id', podeCriarGrupo, async (req, res) => {
  try {
    const grupo = await buscarGrupoPorId(req.params.id);
    if (!grupo) return res.status(404).json({ erro: 'Grupo não encontrado.' });
    await excluirGrupo(req.params.id);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao excluir grupo.' });
  }
});

// ── Membros ───────────────────────────────────────────────────────────────────

router.get('/grupos/:id/membros', soAdmin, async (req, res) => {
  try {
    const grupo = await buscarGrupoPorId(req.params.id);
    if (!grupo) return res.status(404).json({ erro: 'Grupo não encontrado.' });
    res.json(await listarMembrosPorGrupo(req.params.id));
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao listar membros.' });
  }
});

router.post('/grupos/:id/membros', podeEditarGrupo, async (req, res) => {
  const { usuarioId } = req.body ?? {};
  if (!usuarioId) return res.status(400).json({ erro: 'Informe o usuarioId.' });
  try {
    const grupo = await buscarGrupoPorId(req.params.id);
    if (!grupo) return res.status(404).json({ erro: 'Grupo não encontrado.' });
    const usuario = await buscarUsuarioPorId(Number(usuarioId)).catch(() => null);
    if (!usuario) return res.status(404).json({ erro: 'Usuário não encontrado.' });
    const proibido = await alvoProibido(req, usuarioId);
    if (proibido) return res.status(403).json({ erro: proibido });
    // Entrar no grupo concede o que o grupo libera: quem não é Administrador só adiciona a grupo
    // cujas permissões ele mesmo tem
    const indevidas = concessoesIndevidas(req, await listarPermissoesGrupo(req.params.id));
    if (indevidas.length) return recusarConcessao(res, indevidas);
    await adicionarMembro(req.params.id, usuarioId);
    res.status(201).json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao adicionar membro.' });
  }
});

router.delete('/grupos/:id/membros/:usuarioId', podeEditarGrupo, async (req, res) => {
  try {
    await removerMembro(req.params.id, req.params.usuarioId);
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao remover membro.' });
  }
});

// ── Permissões do grupo ───────────────────────────────────────────────────────

router.get('/grupos/:id/permissoes', soAdmin, async (req, res) => {
  try {
    const grupo = await buscarGrupoPorId(req.params.id);
    if (!grupo) return res.status(404).json({ erro: 'Grupo não encontrado.' });
    res.json(await listarPermissoesGrupo(req.params.id));
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao listar permissões.' });
  }
});

router.put('/grupos/:id/permissoes', podeEditarGrupo, async (req, res) => {
  try {
    const grupo = await buscarGrupoPorId(req.params.id);
    if (!grupo) return res.status(404).json({ erro: 'Grupo não encontrado.' });
    const indevidas = concessoesIndevidas(req, req.body ?? {}, await listarPermissoesGrupo(req.params.id));
    if (indevidas.length) return recusarConcessao(res, indevidas);
    await salvarPermissoesGrupo(req.params.id, req.body ?? {});
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao salvar permissões.' });
  }
});

// ── Permissões individuais do usuário ─────────────────────────────────────────

router.get('/usuarios/:id/permissoes', podeEditarUsuarios, async (req, res) => {
  try {
    res.json(await listarPermissoesUsuario(Number(req.params.id)));
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao listar permissões.' });
  }
});

router.put('/usuarios/:id/permissoes', podeEditarUsuarios, async (req, res) => {
  try {
    const proibido = await alvoProibido(req, req.params.id);
    if (proibido) return res.status(403).json({ erro: proibido });
    const indevidas = concessoesIndevidas(req, req.body ?? {}, await listarPermissoesUsuario(Number(req.params.id)));
    if (indevidas.length) return recusarConcessao(res, indevidas);
    await limparPermissoesUsuario(Number(req.params.id));
    if (Object.keys(req.body ?? {}).length) {
      await salvarPermissoesUsuario(Number(req.params.id), req.body);
    }
    res.json({ ok: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao salvar permissões.' });
  }
});

// ── Permissões efetivas (usada pelo próprio usuário ao logar) ─────────────────

router.get('/usuarios/:id/permissoes-efetivas', async (req, res) => {
  const solicitanteId = Number(req.headers['x-usuario-id']);
  const solicitanteTipo = req.headers['x-usuario-tipo'];
  const alvoId = Number(req.params.id);
  if (solicitanteId !== alvoId && solicitanteTipo !== 'administrador') {
    return res.status(403).json({ erro: 'Sem permissão.' });
  }
  try {
    res.json(await permissoesEfetivasUsuario(alvoId));
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao calcular permissões.' });
  }
});

// ── Usuários disponíveis (para adicionar ao grupo) ───────────────────────────

router.get('/grupos/usuarios-disponiveis', soAdmin, async (_req, res) => {
  try {
    const todos = await listarUsuarios();
    res.json(todos.map(({ id, nome, email, tipo_usuario }) => ({ id, nome, email, tipo_usuario })));
  } catch (e) {
    console.error(e);
    res.status(500).json({ erro: 'Erro ao listar usuários.' });
  }
});

export default router;
