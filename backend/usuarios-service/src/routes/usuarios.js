import { Router } from 'express';
import bcrypt from 'bcryptjs';
import {
  atualizarSenha,
  atualizarUsuario,
  buscarUsuarioPorEmail,
  buscarUsuarioPorId,
  criarUsuario,
  forcarTrocaSenha,
  listarExecutivosPorRegiao,
  listarUsuarios,
  salvarApontamentoInterno,
} from '../repositories/usuariosRepository.js';
import { validarCpf } from '../utils/validarCpf.js';
import { validarHorarioCadastro } from '../../../shared/src/horarioInterno.js';
import { exigirPermissao, temPermissao } from '../../../shared/src/permissoes.js';

const TIPOS_VALIDOS = [
  'administrador',
  'consultor',
  'executivo_contas',
  'parametro',
  'ra',
  'beneficios',
  'supervisao',
  'supervisao_adm',
  'faturamento',
  'financeiro',
  'suporte',
  'juridico',
  'escalista',
];

const router = Router();

/**
 * Apontamento interno (2026-12-17): liberação do menu Apontamento, horário de trabalho e gestor da área.
 * `dados` = { habilitado, entrada, saida_almoco, retorno_almoco, saida, gestorId }. Sem liberação, os
 * horários podem ficar em branco; com liberação, os 4 horários (inclusive o almoço) são obrigatórios.
 * Retorna { erro } ou { valor } pronto para salvarApontamentoInterno.
 */
async function validarApontamentoInterno(dados, usuarioId) {
  const habilitado = Boolean(dados.habilitado);
  const vazio = !['entrada', 'saida_almoco', 'retorno_almoco', 'saida'].some((k) => String(dados[k] ?? '').trim());
  let horario = { entrada: null, saida_almoco: null, retorno_almoco: null, saida: null };
  if (habilitado || !vazio) {
    const v = validarHorarioCadastro(dados);
    if (!v.ok) return { erro: `Apontamento: ${v.erro}` };
    horario = v.horario;
  }
  const gestorId = dados.gestorId ? Number(dados.gestorId) : null;
  if (gestorId) {
    if (usuarioId && gestorId === Number(usuarioId)) return { erro: 'O gestor da área não pode ser o próprio usuário.' };
    const gestor = await buscarUsuarioPorId(gestorId).catch(() => null);
    if (!gestor || !gestor.ativo) return { erro: 'Gestor da área não encontrado ou inativo.' };
  }
  return { valor: { habilitado, horario, gestorId } };
}

router.get('/usuarios', async (_req, res) => {
  try {
    const usuarios = await listarUsuarios();
    res.json(usuarios);
  } catch (erro) {
    console.error(erro);
    res.status(500).json({ erro: 'Erro ao listar usuários.' });
  }
});

/** Endpoint interno consumido pelo empresas-service para montar o rodízio de executivos. */
router.get('/usuarios/executivos', async (req, res) => {
  const regiaoId = Number(req.query.regiaoId);
  if (!regiaoId) {
    return res.status(400).json({ erro: 'Informe regiaoId.' });
  }
  try {
    const executivos = await listarExecutivosPorRegiao(regiaoId);
    res.json(executivos);
  } catch (erro) {
    console.error(erro);
    res.status(500).json({ erro: 'Erro ao listar executivos da região.' });
  }
});

router.post('/usuarios', exigirPermissao('usuarios.criar'), async (req, res) => {
  const { nome, email, cpf, telefone, senha, tipoUsuario, ehExecutivo, regiaoId, apontamentoInterno } = req.body ?? {};
  // Só Administrador cria Administrador
  if (tipoUsuario === 'administrador' && req.headers['x-usuario-tipo'] !== 'administrador') {
    return res.status(403).json({ erro: 'Somente um Administrador pode cadastrar outro Administrador.' });
  }

  if (!nome || !email || !cpf || !senha || !tipoUsuario || !regiaoId) {
    return res.status(400).json({ erro: 'Preencha nome, e-mail, CPF, senha, tipo de usuário e região.' });
  }

  if (!TIPOS_VALIDOS.includes(tipoUsuario)) {
    return res.status(400).json({ erro: 'Tipo de usuário inválido.' });
  }

  if (tipoUsuario === 'suporte') {
    const todos = await listarUsuarios();
    const countSuporte = todos.filter((u) => u.ativo && u.tipo_usuario === 'suporte').length;
    if (countSuporte >= 2) {
      return res.status(400).json({ erro: 'Limite máximo de 2 usuários com o perfil Suporte atingido (2/2).' });
    }
  }

  if (senha.length < 6) {
    return res.status(400).json({ erro: 'A senha deve ter pelo menos 6 caracteres.' });
  }

  const cpfLimpo = String(cpf).replace(/\D/g, '');
  if (!validarCpf(cpfLimpo)) {
    return res.status(400).json({ erro: 'CPF inválido.' });
  }

  let apontamento = null;
  if (apontamentoInterno) {
    const r = await validarApontamentoInterno(apontamentoInterno, null);
    if (r.erro) return res.status(400).json({ erro: r.erro });
    apontamento = r.valor;
  }

  const emailExistente = await buscarUsuarioPorEmail(email).catch(() => null);
  if (emailExistente) {
    return res.status(409).json({ erro: 'Já existe um usuário cadastrado com este e-mail.' });
  }

  try {
    const senhaHash = await bcrypt.hash(senha, 10);
    const id = await criarUsuario({
      nome,
      email,
      cpf: cpfLimpo,
      telefone,
      senhaHash,
      tipoUsuario,
      ehExecutivo: (tipoUsuario === 'consultor' || tipoUsuario === 'executivo_contas') ? Boolean(ehExecutivo) : false,
      regiaoId,
    });
    if (apontamento) await salvarApontamentoInterno(id, apontamento);
    res.status(201).json({ id });
  } catch (erro) {
    if (erro.code === 'ER_DUP_ENTRY') {
      if (erro.message.includes('uk_usuarios_nome') || erro.message.includes("'nome'")) {
        return res.status(409).json({ erro: 'Já existe um usuário cadastrado com este nome.' });
      }
      return res.status(409).json({ erro: 'Já existe um usuário cadastrado com este e-mail ou CPF.' });
    }
    console.error(erro);
    res.status(500).json({ erro: 'Erro ao cadastrar usuário.' });
  }
});

router.put('/usuarios/:id', exigirPermissao('usuarios.editar'), async (req, res) => {
  const id = Number(req.params.id);
  const { nome, email, telefone, tipoUsuario, ehExecutivo, regiaoId, ativo, apontamentoInterno } = req.body ?? {};
  const solicitanteAdmin = req.headers['x-usuario-tipo'] === 'administrador';

  if (!nome || !email || !tipoUsuario || regiaoId === undefined || ativo === undefined) {
    return res.status(400).json({ erro: 'Preencha nome, e-mail, tipo de usuário, região e status.' });
  }

  if (!TIPOS_VALIDOS.includes(tipoUsuario)) {
    return res.status(400).json({ erro: 'Tipo de usuário inválido.' });
  }

  if (tipoUsuario === 'suporte' && Boolean(ativo)) {
    const todos = await listarUsuarios();
    const countSuporte = todos.filter((u) => u.ativo && u.tipo_usuario === 'suporte' && u.id !== id).length;
    if (countSuporte >= 2) {
      return res.status(400).json({ erro: 'Limite máximo de 2 usuários com o perfil Suporte atingido (2/2).' });
    }
  }

  const existente = await buscarUsuarioPorId(id).catch(() => null);
  if (!existente) return res.status(404).json({ erro: 'Usuário não encontrado.' });

  // Só Administrador promove a Administrador ou altera um Administrador
  if (!solicitanteAdmin && (tipoUsuario === 'administrador' || existente.tipo_usuario === 'administrador')) {
    return res.status(403).json({ erro: 'Somente um Administrador pode alterar ou promover um Administrador.' });
  }
  // Ninguém altera o próprio perfil (evita se promover)
  if (!solicitanteAdmin && id === Number(req.headers['x-usuario-id']) && tipoUsuario !== existente.tipo_usuario) {
    return res.status(403).json({ erro: 'Você não pode alterar o seu próprio perfil.' });
  }
  // Inativar/reativar exige o item próprio
  if (Boolean(ativo) !== Boolean(existente.ativo) && !temPermissao(req, 'usuarios.inativar')) {
    return res.status(403).json({ erro: 'Seu usuário não tem permissão para inativar ou reativar usuários.' });
  }

  let apontamento = null;
  if (apontamentoInterno) {
    const r = await validarApontamentoInterno(apontamentoInterno, id);
    if (r.erro) return res.status(400).json({ erro: r.erro });
    apontamento = r.valor;
  }

  try {
    const deveSerExecutivo = tipoUsuario === 'consultor' || tipoUsuario === 'executivo_contas' ? Boolean(ehExecutivo) : false;
    await atualizarUsuario(id, { nome, email, telefone, tipoUsuario, ehExecutivo: deveSerExecutivo, regiaoId, ativo });
    if (apontamento) await salvarApontamentoInterno(id, apontamento);
    res.json({ ok: true });
  } catch (erro) {
    if (erro.code === 'ER_DUP_ENTRY') {
      if (erro.message.includes('uk_usuarios_nome') || erro.message.includes("'nome'")) {
        return res.status(409).json({ erro: 'Já existe um usuário cadastrado com este nome.' });
      }
      return res.status(409).json({ erro: 'Já existe um usuário cadastrado com este e-mail.' });
    }
    console.error(erro);
    res.status(500).json({ erro: 'Erro ao atualizar usuário.' });
  }
});

router.patch('/usuarios/:id/forcar-troca-senha', exigirPermissao('usuarios.resetar_senha'), async (req, res) => {
  const solicitanteTipo = req.headers['x-usuario-tipo'];
  try {
    const existente = await buscarUsuarioPorId(Number(req.params.id)).catch(() => null);
    if (!existente) return res.status(404).json({ erro: 'Usuário não encontrado.' });
    if (existente.tipo_usuario === 'administrador' && solicitanteTipo !== 'administrador') {
      return res.status(403).json({ erro: 'Somente um Administrador pode pedir a troca de senha de outro Administrador.' });
    }
    await forcarTrocaSenha(Number(req.params.id));
    res.json({ ok: true });
  } catch (erro) {
    console.error(erro);
    res.status(500).json({ erro: 'Erro ao pedir troca de senha.' });
  }
});

router.patch('/usuarios/:id/senha', async (req, res) => {
  const id = Number(req.params.id);
  const solicitanteId = Number(req.headers['x-usuario-id']);
  const solicitanteTipo = req.headers['x-usuario-tipo'];

  if (solicitanteId !== id && solicitanteTipo !== 'administrador') {
    return res.status(403).json({ erro: 'Sem permissão para alterar esta senha.' });
  }

  const { novaSenha } = req.body ?? {};
  if (!novaSenha || String(novaSenha).length < 6) {
    return res.status(400).json({ erro: 'A senha deve ter pelo menos 6 caracteres.' });
  }

  try {
    const senhaHash = await bcrypt.hash(novaSenha, 10);
    await atualizarSenha(id, senhaHash);
    res.json({ ok: true });
  } catch (erro) {
    console.error(erro);
    res.status(500).json({ erro: 'Erro ao alterar senha.' });
  }
});

router.delete('/usuarios/:id', async (req, res) => {
  const id = Number(req.params.id);
  const solicitanteId = Number(req.headers['x-usuario-id']);
  const solicitanteTipo = req.headers['x-usuario-tipo'];

  if (solicitanteTipo !== 'administrador') {
    return res.status(403).json({ erro: 'Apenas administradores podem excluir usuários permanentemente.' });
  }

  if (solicitanteId === id) {
    return res.status(400).json({ erro: 'Você não pode excluir seu próprio usuário logado.' });
  }

  const existente = await buscarUsuarioPorId(id).catch(() => null);
  if (!existente) return res.status(404).json({ erro: 'Usuário não encontrado.' });

  try {
    const { excluirUsuarioDefinitivo } = await import('../repositories/usuariosRepository.js');
    await excluirUsuarioDefinitivo(id);
    res.json({ ok: true, mensagem: 'Usuário e todo o histórico excluídos permanentemente.' });
  } catch (erro) {
    console.error(erro);
    res.status(500).json({ erro: 'Erro ao excluir usuário permanentemente.' });
  }
});

export default router;
