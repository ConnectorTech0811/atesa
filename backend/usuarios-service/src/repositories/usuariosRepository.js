import { pool } from '../config/database.js';

export async function listarUsuarios() {
  await colunasProntas;
  const [linhas] = await pool.query(`
    SELECT id, nome, email, cpf, telefone, tipo_usuario, eh_executivo, regiao_id, ativo, trocar_senha, criado_em,
           apontamento_interno, horario_entrada, horario_saida_almoco, horario_retorno_almoco, horario_saida, gestor_apontamento_id
    FROM usuarios
    ORDER BY nome ASC
  `);
  return linhas;
}

export async function buscarUsuarioPorEmail(email) {
  if (!email) return null;
  const emailLimpo = String(email).trim().toLowerCase();
  const [linhas] = await pool.query('SELECT * FROM usuarios WHERE LOWER(email) = ?', [emailLimpo]);
  return linhas[0] ?? null;
}

export async function buscarUsuarioPorEmailOuCpf(login) {
  if (!login) return null;
  const loginLimpo = String(login).trim().toLowerCase();
  const cpfLimpo = String(login).replace(/\D/g, '');

  const [linhas] = await pool.query(
    `SELECT * FROM usuarios 
     WHERE LOWER(email) = ? OR (LENGTH(?) >= 11 AND REPLACE(REPLACE(REPLACE(cpf, '.', ''), '-', ''), ' ', '') = ?)`,
    [loginLimpo, cpfLimpo, cpfLimpo]
  );
  return linhas[0] ?? null;
}

export async function criarUsuario({ nome, email, cpf, telefone, senhaHash, tipoUsuario, ehExecutivo, regiaoId }) {
  const [resultado] = await pool.query(
    `INSERT INTO usuarios (nome, email, cpf, telefone, senha_hash, tipo_usuario, eh_executivo, regiao_id, trocar_senha)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    [nome, email, cpf, telefone ?? null, senhaHash, tipoUsuario, ehExecutivo ? 1 : 0, regiaoId]
  );
  return resultado.insertId;
}

/**
 * Lista, em ordem de cadastro, os usuários aptos a atuar como Executivo de
 * Contas em uma região: quem tem tipo_usuario = 'executivo_contas' ou é
 * consultor com a flag eh_executivo marcada. Usado pelo empresas-service
 * para montar a fila do rodízio.
 */
export async function buscarUsuarioPorId(id) {
  const [linhas] = await pool.query(
    'SELECT id, nome, email, cpf, telefone, tipo_usuario, eh_executivo, regiao_id, ativo FROM usuarios WHERE id = ?',
    [id]
  );
  return linhas[0] ?? null;
}

export async function atualizarUsuario(id, { nome, email, telefone, tipoUsuario, ehExecutivo, regiaoId, ativo }) {
  await pool.query(
    `UPDATE usuarios SET nome = ?, email = ?, telefone = ?, tipo_usuario = ?, eh_executivo = ?, regiao_id = ?, ativo = ?, atualizado_em = NOW() WHERE id = ?`,
    [nome, email, telefone ?? null, tipoUsuario, ehExecutivo ? 1 : 0, regiaoId, ativo ? 1 : 0, id]
  );
}

/**
 * Apontamento interno (2026-12-17): liberação do menu Apontamento, horário de trabalho e gestor da área.
 * `dados` já validado (horários 'HH:MM' ou null).
 */
export async function salvarApontamentoInterno(id, { habilitado, horario, gestorId }) {
  await colunasProntas;
  await pool.query(
    `UPDATE usuarios SET apontamento_interno = ?, horario_entrada = ?, horario_saida_almoco = ?,
       horario_retorno_almoco = ?, horario_saida = ?, gestor_apontamento_id = ?, atualizado_em = NOW()
     WHERE id = ?`,
    [habilitado ? 1 : 0, horario.entrada, horario.saida_almoco, horario.retorno_almoco, horario.saida, gestorId ?? null, id]
  );
}

export async function forcarTrocaSenha(id) {
  await pool.query(
    'UPDATE usuarios SET trocar_senha = 1, atualizado_em = NOW() WHERE id = ?',
    [id]
  );
}

// Garante colunas de reset_token e valores de ENUM no banco
async function inicializarColunasReset() {
  try { await pool.query(`ALTER TABLE usuarios ADD COLUMN reset_token VARCHAR(255) NULL`); } catch {}
  try { await pool.query(`ALTER TABLE usuarios ADD COLUMN reset_token_expira DATETIME NULL`); } catch {}
  try {
    await pool.query(`ALTER TABLE usuarios MODIFY COLUMN tipo_usuario ENUM('administrador', 'consultor', 'executivo_contas', 'parametro', 'ra', 'beneficios', 'supervisao', 'supervisao_adm', 'faturamento', 'financeiro', 'suporte', 'juridico', 'enfermeira', 'enfermeiro', 'escalista') NOT NULL`);
  } catch {}
  // Apontamento interno (2026-12-17); o supervisao-service cria as mesmas colunas se chegar primeiro
  for (const coluna of [
    'apontamento_interno TINYINT(1) NOT NULL DEFAULT 0',
    'horario_entrada TIME NULL',
    'horario_saida_almoco TIME NULL',
    'horario_retorno_almoco TIME NULL',
    'horario_saida TIME NULL',
    'gestor_apontamento_id INT NULL',
  ]) {
    try { await pool.query(`ALTER TABLE usuarios ADD COLUMN ${coluna}`); } catch {}
  }
}
const colunasProntas = inicializarColunasReset().catch(() => {});

export async function salvarTokenRecuperacao(id, token, expiraEm) {
  await pool.query(
    'UPDATE usuarios SET reset_token = ?, reset_token_expira = ?, atualizado_em = NOW() WHERE id = ?',
    [token, expiraEm, id]
  );
}

export async function buscarUsuarioPorTokenRecuperacao(token) {
  const [linhas] = await pool.query(
    'SELECT * FROM usuarios WHERE reset_token = ? AND reset_token_expira > NOW() AND ativo = 1',
    [token]
  );
  return linhas[0] ?? null;
}

export async function redefinirSenhaPorToken(token, senhaHash) {
  const [res] = await pool.query(
    `UPDATE usuarios 
     SET senha_hash = ?, reset_token = NULL, reset_token_expira = NULL, trocar_senha = 0, atualizado_em = NOW() 
     WHERE reset_token = ? AND reset_token_expira > NOW() AND ativo = 1`,
    [senhaHash, token]
  );
  return res.affectedRows > 0;
}

export async function atualizarSenha(id, senhaHash) {
  await pool.query(
    'UPDATE usuarios SET senha_hash = ?, trocar_senha = 0, atualizado_em = NOW() WHERE id = ?',
    [senhaHash, id]
  );
}

export async function listarExecutivosPorRegiao(regiaoId) {
  const [linhas] = await pool.query(
    `SELECT id, nome
     FROM usuarios
     WHERE ativo = TRUE
       AND regiao_id = ?
       AND (tipo_usuario = 'executivo_contas' OR (tipo_usuario = 'consultor' AND eh_executivo = TRUE))
     ORDER BY criado_em ASC`,
    [regiaoId]
  );
  return linhas;
}

export async function excluirUsuarioDefinitivo(id) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(`DELETE FROM usuarios_grupos WHERE usuario_id = ?`, [id]).catch(() => {});
    await conn.query(`DELETE FROM usuarios_permissoes WHERE usuario_id = ?`, [id]).catch(() => {});
    await conn.query(`DELETE FROM sessoes WHERE usuario_id = ?`, [id]).catch(() => {});
    const [res] = await conn.query(`DELETE FROM usuarios WHERE id = ?`, [id]);
    await conn.commit();
    return res.affectedRows > 0;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}
