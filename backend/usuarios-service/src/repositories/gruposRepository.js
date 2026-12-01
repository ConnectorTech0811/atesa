import { pool } from '../config/database.js';

// ── Grupos ────────────────────────────────────────────────────────────────────

export async function listarGrupos() {
  const [linhas] = await pool.query(
    `SELECT g.*, COUNT(ug.usuario_id) AS total_membros
     FROM grupos g
     LEFT JOIN usuarios_grupos ug ON ug.grupo_id = g.id
     GROUP BY g.id
     ORDER BY g.nome ASC`
  );
  return linhas;
}

export async function buscarGrupoPorId(id) {
  const [linhas] = await pool.query('SELECT * FROM grupos WHERE id = ?', [id]);
  return linhas[0] ?? null;
}

export async function criarGrupo({ nome, descricao }) {
  const [resultado] = await pool.query(
    'INSERT INTO grupos (nome, descricao) VALUES (?, ?)',
    [nome, descricao ?? null]
  );
  return resultado.insertId;
}

export async function atualizarGrupo(id, { nome, descricao }) {
  await pool.query(
    'UPDATE grupos SET nome = ?, descricao = ? WHERE id = ?',
    [nome, descricao ?? null, id]
  );
}

export async function excluirGrupo(id) {
  await pool.query('DELETE FROM grupos WHERE id = ?', [id]);
}

// ── Membros ───────────────────────────────────────────────────────────────────

export async function listarMembrosPorGrupo(grupoId) {
  const [linhas] = await pool.query(
    `SELECT u.id, u.nome, u.email, u.tipo_usuario, u.ativo
     FROM usuarios u
     JOIN usuarios_grupos ug ON ug.usuario_id = u.id
     WHERE ug.grupo_id = ?
     ORDER BY u.nome ASC`,
    [grupoId]
  );
  return linhas;
}

export async function adicionarMembro(grupoId, usuarioId) {
  await pool.query(
    'INSERT IGNORE INTO usuarios_grupos (usuario_id, grupo_id) VALUES (?, ?)',
    [usuarioId, grupoId]
  );
}

export async function removerMembro(grupoId, usuarioId) {
  await pool.query(
    'DELETE FROM usuarios_grupos WHERE usuario_id = ? AND grupo_id = ?',
    [usuarioId, grupoId]
  );
}

// ── Permissões por grupo ──────────────────────────────────────────────────────

export async function listarPermissoesGrupo(grupoId) {
  const [linhas] = await pool.query(
    'SELECT funcionalidade, ativo FROM permissoes_grupo WHERE grupo_id = ?',
    [grupoId]
  );
  return Object.fromEntries(linhas.map((r) => [r.funcionalidade, Boolean(r.ativo)]));
}

export async function salvarPermissoesGrupo(grupoId, permissoes) {
  if (!Object.keys(permissoes).length) return;
  const valores = Object.entries(permissoes).map(([f, ativo]) => [grupoId, f, ativo ? 1 : 0]);
  await pool.query(
    `INSERT INTO permissoes_grupo (grupo_id, funcionalidade, ativo) VALUES ?
     ON DUPLICATE KEY UPDATE ativo = VALUES(ativo)`,
    [valores]
  );
}

// ── Permissões por usuário (override individual) ──────────────────────────────

export async function listarPermissoesUsuario(usuarioId) {
  const [linhas] = await pool.query(
    'SELECT funcionalidade, ativo FROM permissoes_usuario WHERE usuario_id = ?',
    [usuarioId]
  );
  return Object.fromEntries(linhas.map((r) => [r.funcionalidade, Boolean(r.ativo)]));
}

export async function salvarPermissoesUsuario(usuarioId, permissoes) {
  if (!Object.keys(permissoes).length) return;
  const valores = Object.entries(permissoes).map(([f, ativo]) => [usuarioId, f, ativo ? 1 : 0]);
  await pool.query(
    `INSERT INTO permissoes_usuario (usuario_id, funcionalidade, ativo) VALUES ?
     ON DUPLICATE KEY UPDATE ativo = VALUES(ativo)`,
    [valores]
  );
}

export async function limparPermissoesUsuario(usuarioId) {
  await pool.query('DELETE FROM permissoes_usuario WHERE usuario_id = ?', [usuarioId]);
}

// ── Permissões efetivas de um usuário ────────────────────────────────────────
// Resolução: permissão de usuário > grupo (só libera) > padrão do perfil

export async function permissoesEfetivasUsuario(usuarioId) {
  // Permissões dos grupos do usuário. Grupo libera (2026-11-27): "false" de módulo não bloqueia o padrão
  // do perfil. Mas um item desligado dentro de um módulo que o próprio grupo libera vale como false
  // (2026-12-01), senão liberar o módulo no grupo liberava todos os itens dele. Entre grupos, true vence.
  const [grupoLinhas] = await pool.query(
    `SELECT pg.grupo_id, pg.funcionalidade, pg.ativo
     FROM permissoes_grupo pg
     JOIN usuarios_grupos ug ON ug.grupo_id = pg.grupo_id
     WHERE ug.usuario_id = ?`,
    [usuarioId]
  );
  const porGrupoId = new Map();
  for (const r of grupoLinhas) {
    if (!porGrupoId.has(r.grupo_id)) porGrupoId.set(r.grupo_id, {});
    porGrupoId.get(r.grupo_id)[r.funcionalidade] = Boolean(r.ativo);
  }
  const porGrupo = {};
  for (const perms of porGrupoId.values()) {
    for (const [f, ativo] of Object.entries(perms)) {
      if (ativo) { porGrupo[f] = true; continue; }
      const modulo = f.split('.')[0];
      if (f.includes('.') && perms[modulo] === true && porGrupo[f] !== true) porGrupo[f] = false;
    }
  }

  // Override individual
  const porUsuario = await listarPermissoesUsuario(usuarioId);

  return { ...porGrupo, ...porUsuario };
}
