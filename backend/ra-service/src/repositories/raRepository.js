import { pool } from '../config/database.js';
import { dataLocalISO } from '../../../shared/src/datas.js';
import { emitirConviteCooperado } from '../../../shared/src/tokensCooperado.js';

// ── Geração de matrícula ─────────────────────────────────────────────────────

/** Gera próxima matrícula sequencial numérica (padrão 34638, 34639...). */
export async function gerarProximaMatricula(conexao = pool) {
  const [[row]] = await conexao.query(
    `SELECT MAX(CAST(matricula AS UNSIGNED)) AS maxMatricula FROM ra_candidatos WHERE matricula REGEXP '^[0-9]+$'`
  );
  const base = 34638;
  const maior = Number(row?.maxMatricula) || 0;
  if (maior < base) {
    return String(base);
  }
  return String(maior + 1);
}

// ── Candidatos ───────────────────────────────────────────────────────────────

export async function listarCandidatos({ status, cooperativa, busca, tipo_contratacao, permitirInterno = true } = {}) {
  let sql = `
    SELECT c.*,
           (SELECT GROUP_CONCAT(DISTINCT q.nome ORDER BY q.nome SEPARATOR ', ')
            FROM ra_candidato_qualificacoes cq
            JOIN ra_qualificacoes_catalogo q ON q.id = cq.qualificacao_id
            WHERE cq.candidato_id = c.id) AS qualificacoes,
           COUNT(a.id) AS total_alocacoes,
           COUNT(CASE WHEN a.status = 'ativa' THEN 1 END) AS alocacoes_ativas,
           (SELECT hd.matricula FROM ra_historico_desligamentos hd WHERE hd.candidato_id = c.id AND (hd.matricula_sucessora = c.matricula OR (hd.matricula IS NOT NULL AND hd.matricula != c.matricula)) ORDER BY hd.id DESC LIMIT 1) AS matricula_anterior,
           (SELECT COUNT(*) FROM ra_historico_desligamentos hd WHERE hd.candidato_id = c.id) AS total_desligamentos
    FROM ra_candidatos c
    LEFT JOIN ra_alocacoes a ON a.candidato_id = c.id
    WHERE 1=1
  `;
  const params = [];

  if (!permitirInterno) {
    sql += " AND c.tipo_contratacao != 'interno'";
  }

  if (status !== undefined && status !== '') {
    sql += ' AND c.status = ?';
    params.push(Number(status));
  }
  if (tipo_contratacao) {
    sql += ' AND c.tipo_contratacao = ?';
    params.push(tipo_contratacao);
  }
  if (cooperativa) {
    sql += ' AND c.cooperativa = ?';
    params.push(cooperativa);
  }
  if (busca) {
    sql += ' AND (c.nome LIKE ? OR c.cpf LIKE ? OR c.matricula LIKE ?)';
    const like = `%${busca}%`;
    params.push(like, like, like);
  }

  sql += ' GROUP BY c.id ORDER BY c.nome ASC';
  const [rows] = await pool.query(sql, params);
  return rows;
}

export async function buscarCandidatoPorId(id) {
  const [[row]] = await pool.query(
    `SELECT c.*,
            (SELECT GROUP_CONCAT(DISTINCT q.nome ORDER BY q.nome SEPARATOR ', ')
             FROM ra_candidato_qualificacoes cq
             JOIN ra_qualificacoes_catalogo q ON q.id = cq.qualificacao_id
             WHERE cq.candidato_id = c.id) AS qualificacoes,
            COUNT(a.id) AS total_alocacoes,
            COUNT(CASE WHEN a.status = 'ativa' THEN 1 END) AS alocacoes_ativas,
            (SELECT hd.matricula FROM ra_historico_desligamentos hd WHERE hd.candidato_id = c.id AND (hd.matricula_sucessora = c.matricula OR (hd.matricula IS NOT NULL AND hd.matricula != c.matricula)) ORDER BY hd.id DESC LIMIT 1) AS matricula_anterior,
            (SELECT COUNT(*) FROM ra_historico_desligamentos hd WHERE hd.candidato_id = c.id) AS total_desligamentos
     FROM ra_candidatos c
     LEFT JOIN ra_alocacoes a ON a.candidato_id = c.id
     WHERE c.id = ?
     GROUP BY c.id`,
    [id]
  );
  return row ?? null;
}

export async function buscarCandidatosParecidos(nome, excludeId = null) {
  const like = `%${nome.trim()}%`;
  const params = [like, like];
  let sql = `
    SELECT id, nome, cpf, matricula, tipo_contratacao, status, nota_avaliacao
    FROM ra_candidatos
    WHERE (nome LIKE ? OR SOUNDEX(nome) = SOUNDEX(?))
  `;
  if (excludeId) {
    sql += ' AND id != ?';
    params.push(excludeId);
  }
  sql += ' ORDER BY nome ASC LIMIT 5';
  const [rows] = await pool.query(sql, params);
  return rows;
}

export async function buscarCandidatoPorCpf(cpf, excludeId = null) {
  const cpfLimpo = String(cpf).replace(/\D/g, '');
  let sqlCand = `SELECT id, nome, cpf, matricula, tipo_contratacao, status, nota_avaliacao FROM ra_candidatos WHERE cpf = ?`;
  const paramsCand = [cpfLimpo];
  if (excludeId) {
    sqlCand += ` AND id != ?`;
    paramsCand.push(Number(excludeId));
  }
  sqlCand += ` LIMIT 1`;
  const [[rowCand]] = await pool.query(sqlCand, paramsCand);

  let rowUser = null;
  try {
    const [[user]] = await pool.query(
      `SELECT id, nome, email, tipo_usuario FROM usuarios WHERE cpf = ? LIMIT 1`,
      [cpfLimpo]
    );
    rowUser = user ?? null;
  } catch {
    /* tabela usuarios pode não estar acessível em ambiente isolado */
  }

  return {
    candidato: rowCand ?? null,
    usuario: rowUser ?? null,
  };
}

export async function buscarCandidatoPorEmail(email, excludeId = null) {
  if (!email || !String(email).trim()) return { cooperado: null, usuario: null };
  const emailLimpo = String(email).trim().toLowerCase();

  let sqlCand = `SELECT id, nome, email, matricula, tipo_contratacao, status FROM ra_candidatos WHERE LOWER(TRIM(email)) = ?`;
  const paramsCand = [emailLimpo];
  if (excludeId) {
    sqlCand += ` AND id != ?`;
    paramsCand.push(Number(excludeId));
  }
  sqlCand += ` LIMIT 1`;
  const [[rowCand]] = await pool.query(sqlCand, paramsCand);

  let rowUser = null;
  try {
    const [[user]] = await pool.query(
      `SELECT id, nome, email, tipo_usuario FROM usuarios WHERE LOWER(TRIM(email)) = ? LIMIT 1`,
      [emailLimpo]
    );
    rowUser = user ?? null;
  } catch {
    /* tabela usuarios pode não estar acessível em ambiente isolado */
  }

  return {
    cooperado: rowCand ?? null,
    usuario: rowUser ?? null,
  };
}

/** Busca por nome/CPF/matrícula/qualificação. Padrão: só aprovados (status 1). */
export async function buscarCandidatosPorTexto(texto, statuses = [1]) {
  const like = `%${texto}%`;
  const listaStatus = (Array.isArray(statuses) ? statuses : [statuses])
    .map(Number).filter((n) => [0, 1, 2, 3, 4].includes(n));
  if (!listaStatus.length) listaStatus.push(1);
  const [rows] = await pool.query(
    `SELECT c.id, c.nome, c.cpf, c.matricula, c.cooperativa, c.tipo_contratacao, c.status, c.nota_avaliacao,
            GROUP_CONCAT(DISTINCT q.nome ORDER BY q.nome SEPARATOR ', ') AS qualificacoes
     FROM ra_candidatos c
     LEFT JOIN ra_candidato_qualificacoes cq ON cq.candidato_id = c.id
     LEFT JOIN ra_qualificacoes_catalogo q ON q.id = cq.qualificacao_id
     WHERE c.status IN (?) AND (c.nome LIKE ? OR c.cpf LIKE ? OR c.matricula LIKE ? OR q.nome LIKE ?)
     GROUP BY c.id, c.nome, c.cpf, c.matricula, c.cooperativa, c.tipo_contratacao, c.status, c.nota_avaliacao
     ORDER BY c.nome ASC
     LIMIT 20`,
    [listaStatus, like, like, like, like]
  );
  return rows;
}

// ── Geolocalização e Tabelas de Histórico ─────────────────────────────────────
async function garantirEstruturaBanco() {
  try {
    const [cols] = await pool.query(`SHOW COLUMNS FROM ra_candidatos LIKE 'latitude'`);
    if (cols.length === 0) {
      await pool.query(`ALTER TABLE ra_candidatos ADD COLUMN latitude VARCHAR(50) NULL AFTER observacoes`);
    }
    const [colsLong] = await pool.query(`SHOW COLUMNS FROM ra_candidatos LIKE 'longitude'`);
    if (colsLong.length === 0) {
      await pool.query(`ALTER TABLE ra_candidatos ADD COLUMN longitude VARCHAR(50) NULL AFTER latitude`);
    }

    try {
      await pool.query(`ALTER TABLE ra_candidatos MODIFY COLUMN tipo_contratacao VARCHAR(50) NOT NULL DEFAULT 'externo'`);
    } catch {}

    // Tabela de histórico de notas e pareceres
    await pool.query(`
      CREATE TABLE IF NOT EXISTS ra_historico_notas (
        id INT AUTO_INCREMENT PRIMARY KEY,
        candidato_id INT NOT NULL,
        nota_anterior DECIMAL(4,2) NULL,
        nota_nova DECIMAL(4,2) NOT NULL,
        observacao_anterior TEXT NULL,
        observacao_nova TEXT NULL,
        usuario_id INT NULL,
        usuario_nome VARCHAR(255) NULL,
        criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_cand (candidato_id),
        INDEX idx_criado (criado_em)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);

    // Tabela de histórico de desligamentos e recontratações
    await pool.query(`
      CREATE TABLE IF NOT EXISTS ra_historico_desligamentos (
        id INT AUTO_INCREMENT PRIMARY KEY,
        candidato_id INT NOT NULL,
        matricula VARCHAR(50) NULL,
        data_desligamento DATE NULL,
        motivo_desligamento TEXT NULL,
        desligado_por_id INT NULL,
        desligado_por_nome VARCHAR(255) NULL,
        data_recontratacao DATETIME NULL,
        recontratado_por_id INT NULL,
        recontratado_por_nome VARCHAR(255) NULL,
        matricula_sucessora VARCHAR(50) NULL,
        criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_cand (candidato_id),
        INDEX idx_matricula (matricula),
        INDEX idx_sucessora (matricula_sucessora)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
  } catch (e) {
    console.error('[RA] Erro ao verificar/criar estrutura de banco:', e?.message);
  }
}
garantirEstruturaBanco();

export async function listarHistoricoNotas(candidatoId) {
  try {
    const [rows] = await pool.query(
      `SELECT * FROM ra_historico_notas WHERE candidato_id = ? ORDER BY id DESC`,
      [candidatoId]
    );
    return rows;
  } catch (err) {
    console.error('[RA] Erro ao listar histórico de notas:', err?.message);
    return [];
  }
}

export async function listarHistoricoDesligamentos(candidatoId) {
  try {
    const [rows] = await pool.query(
      `SELECT * FROM ra_historico_desligamentos WHERE candidato_id = ? ORDER BY id DESC`,
      [candidatoId]
    );
    return rows;
  } catch (err) {
    console.error('[RA] Erro ao listar histórico de desligamentos:', err?.message);
    return [];
  }
}

export async function salvarQualificacoesCandidatoHelper(candidatoId, { qualificacoes, qualificacao_ids } = {}) {
  let ids = [];
  if (Array.isArray(qualificacao_ids) && qualificacao_ids.length > 0) {
    ids = qualificacao_ids.map(Number).filter((n) => !isNaN(n) && n > 0);
  } else if (qualificacoes) {
    const arr = Array.isArray(qualificacoes)
      ? qualificacoes
      : String(qualificacoes).split(',').map((s) => s.trim()).filter(Boolean);
    for (const item of arr) {
      if (!item) continue;
      const [[cat]] = await pool.query(
        `SELECT id, nome FROM ra_qualificacoes_catalogo WHERE LOWER(TRIM(nome)) = LOWER(?) LIMIT 1`,
        [item]
      );
      if (cat) {
        ids.push(cat.id);
      } else {
        const [r] = await pool.query(
          `INSERT INTO ra_qualificacoes_catalogo (nome, ativo) VALUES (?, 1)`,
          [item]
        );
        ids.push(r.insertId);
      }
    }
  }

  if (qualificacao_ids !== undefined || qualificacoes !== undefined) {
    await pool.query(`DELETE FROM ra_candidato_qualificacoes WHERE candidato_id = ?`, [candidatoId]);
    if (ids.length > 0) {
      const values = ids.map((qid) => [candidatoId, qid]);
      await pool.query(
        `INSERT IGNORE INTO ra_candidato_qualificacoes (candidato_id, qualificacao_id) VALUES ?`,
        [values]
      );
    }
    // Sincroniza também ra_dados_sensiveis
    try {
      const [rowsQ] = await pool.query(
        `SELECT q.nome FROM ra_candidato_qualificacoes cq
         JOIN ra_qualificacoes_catalogo q ON q.id = cq.qualificacao_id
         WHERE cq.candidato_id = ?
         ORDER BY q.nome`,
        [candidatoId]
      );
      const strQuals = rowsQ.map((r) => r.nome).join(', ');
      await pool.query(
        `INSERT INTO ra_dados_sensiveis (candidato_id, qualificacoes)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE qualificacoes = VALUES(qualificacoes), atualizado_em = NOW()`,
        [candidatoId, strQuals || null]
      );
    } catch {}
  }
}

export async function inserirCandidato({ nome, cpf, email, telefone, whatsapp, cooperativa, tipo_contratacao, observacoes, latitude, longitude, qualificacoes, qualificacao_ids }) {
  // Nome completo sempre em caixa alta (padrão do RA)
  nome = nome == null ? nome : String(nome).trim().toLocaleUpperCase('pt-BR');
  const cpfLimpo = String(cpf).replace(/\D/g, '');
  const emailLimpo = email ? String(email).trim().toLowerCase() : null;

  // 1. Validação de duplicidade de CPF
  const { candidato: cpfCand, usuario: cpfUser } = await buscarCandidatoPorCpf(cpfLimpo);
  if (cpfCand) {
    const err = new Error(`Já existe um cooperado cadastrado com este CPF (${cpfCand.nome} - Matrícula: ${cpfCand.matricula || 'N/A'}).`);
    err.code = 'ER_DUP_CPF_COOPERADO';
    throw err;
  }
  if (cpfUser) {
    const err = new Error(`Este CPF já pertence ao colaborador ${cpfUser.nome} (${cpfUser.tipo_usuario}) no sistema. Um colaborador não pode ser cadastrado como cooperado com o mesmo CPF.`);
    err.code = 'ER_DUP_CPF_USUARIO';
    throw err;
  }

  // 2. Validação de duplicidade de E-mail
  if (emailLimpo) {
    const { cooperado: emailCand, usuario: emailUser } = await buscarCandidatoPorEmail(emailLimpo);
    if (emailCand) {
      const err = new Error(`Já existe um cooperado cadastrado com este E-mail (${emailCand.nome}).`);
      err.code = 'ER_DUP_EMAIL_COOPERADO';
      throw err;
    }
    if (emailUser) {
      const err = new Error(`Este E-mail já pertence ao colaborador ${emailUser.nome} (${emailUser.tipo_usuario}) no sistema. Não é permitido cadastrar cooperados com e-mail de colaboradores.`);
      err.code = 'ER_DUP_EMAIL_USUARIO';
      throw err;
    }
  }

  const tipo = tipo_contratacao === 'interno' ? 'interno' : tipo_contratacao === 'hibrido' ? 'hibrido' : 'externo';
  const [res] = await pool.query(
    `INSERT INTO ra_candidatos (nome, cpf, email, telefone, whatsapp, cooperativa, tipo_contratacao, observacoes, latitude, longitude, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    [nome, cpfLimpo, emailLimpo, telefone ?? null, whatsapp ?? null, cooperativa, tipo, observacoes ?? null, latitude ?? null, longitude ?? null]
  );
  const insertId = res.insertId;

  if (qualificacoes !== undefined || qualificacao_ids !== undefined) {
    await salvarQualificacoesCandidatoHelper(insertId, { qualificacoes, qualificacao_ids });
  }

  return insertId;
}

export async function atualizarCandidato(id, { nome, email, telefone, whatsapp, cooperativa, tipo_contratacao, observacoes, latitude, longitude, qualificacoes, qualificacao_ids }) {
  // Nome completo sempre em caixa alta (padrão do RA)
  nome = nome == null ? nome : String(nome).trim().toLocaleUpperCase('pt-BR');
  const emailLimpo = email ? String(email).trim().toLowerCase() : null;

  // Validação de duplicidade de E-mail na edição (excluindo o próprio id)
  if (emailLimpo) {
    const { cooperado: emailCand, usuario: emailUser } = await buscarCandidatoPorEmail(emailLimpo, id);
    if (emailCand && Number(emailCand.id) !== Number(id)) {
      const err = new Error(`Já existe outro cooperado cadastrado com este E-mail (${emailCand.nome}).`);
      err.code = 'ER_DUP_EMAIL_COOPERADO';
      throw err;
    }
    if (emailUser) {
      const err = new Error(`Este E-mail já pertence ao colaborador ${emailUser.nome} (${emailUser.tipo_usuario}) no sistema. Não é permitido cadastrar cooperados com e-mail de colaboradores.`);
      err.code = 'ER_DUP_EMAIL_USUARIO';
      throw err;
    }
  }

  const tipo = tipo_contratacao === 'interno' ? 'interno' : tipo_contratacao === 'hibrido' ? 'hibrido' : 'externo';
  await pool.query(
    `UPDATE ra_candidatos
     SET nome = ?, email = ?, telefone = ?, whatsapp = ?, cooperativa = ?,
         tipo_contratacao = ?, observacoes = ?,
         latitude = COALESCE(?, latitude), longitude = COALESCE(?, longitude)
     WHERE id = ?`,
    [nome, emailLimpo, telefone ?? null, whatsapp ?? null, cooperativa || 'ATESA', tipo, observacoes ?? null, latitude ?? null, longitude ?? null, id]
  );

  // Qualificações sempre podem ser editadas
  if (qualificacoes !== undefined || qualificacao_ids !== undefined) {
    await salvarQualificacoesCandidatoHelper(id, { qualificacoes, qualificacao_ids });
  }
}

export async function tornarCandidatoHibrido(candidatoId, { usuarioId, usuarioNome } = {}) {
  const candidato = await buscarCandidatoPorId(candidatoId);
  if (!candidato) throw new Error('Cooperado não encontrado.');

  await pool.query(`UPDATE ra_candidatos SET tipo_contratacao = 'hibrido' WHERE id = ?`, [candidatoId]);

  try {
    await pool.query(
      `INSERT INTO ra_historico_notas (candidato_id, nota_nova, observacao_nova, usuario_id, usuario_nome)
       VALUES (?, 10.0, 'Cooperado interno habilitado para atuar também como Híbrido (cópia de dados cadastrais externos sincronizada com sucesso).', ?, ?)`,
      [candidatoId, usuarioId ?? null, usuarioNome ?? 'Gestão de Cooperados']
    );
  } catch {}

  return { ok: true, mensagem: 'Cooperado habilitado para atuar como Híbrido com cópia de cadastro externo.' };
}


export async function avaliarCandidato(id, { nota, observacao, usuarioId, usuarioNome }) {
  const notaNum = Number(nota);
  if (isNaN(notaNum) || notaNum < 0 || notaNum > 10) {
    throw new Error('A nota deve ser um valor numérico entre 0.0 e 10.0.');
  }
  const conexao = await pool.getConnection();
  try {
    await conexao.beginTransaction();
    const [[cand]] = await conexao.query(`SELECT id, status, matricula, nota_avaliacao, observacao_avaliacao FROM ra_candidatos WHERE id = ?`, [id]);
    if (!cand) throw new Error('Candidato não encontrado.');

    const aprovado = notaNum >= 7.0;
    const novoStatus = aprovado ? 1 : 3; // 1 = Aprovado/Ativo, 3 = Reprovado

    // A nota da prova NÃO gera matrícula. A matrícula oficial só é gerada quando o cooperado atingir 100% de adesão homologada em Benefícios!
    const matricula = cand.matricula ? String(cand.matricula).trim() : null;

    await conexao.query(
      `UPDATE ra_candidatos
       SET status = ?,
           matricula = ?,
           nota_avaliacao = ?,
           avaliado_em = NOW(),
           avaliado_por_id = ?,
           avaliado_por_nome = ?,
           observacao_avaliacao = ?,
           aprovado_em = CASE WHEN ? = 1 THEN COALESCE(aprovado_em, NOW()) ELSE aprovado_em END,
           aprovado_por_id = CASE WHEN ? = 1 THEN COALESCE(aprovado_por_id, ?) ELSE aprovado_por_id END,
           aprovado_por_nome = CASE WHEN ? = 1 THEN COALESCE(aprovado_por_nome, ?) ELSE aprovado_por_nome END
       WHERE id = ?`,
      [
        novoStatus,
        matricula,
        notaNum,
        usuarioId ?? null,
        usuarioNome ?? null,
        observacao ?? null,
        novoStatus,
        novoStatus, usuarioId ?? null,
        novoStatus, usuarioNome ?? null,
        id,
      ]
    );

    // Gravação no Histórico de Notas
    try {
      await conexao.query(
        `INSERT INTO ra_historico_notas (candidato_id, nota_anterior, nota_nova, observacao_anterior, observacao_nova, usuario_id, usuario_nome)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          cand.nota_avaliacao !== null && cand.nota_avaliacao !== undefined ? Number(cand.nota_avaliacao) : null,
          notaNum,
          cand.observacao_avaliacao ?? null,
          observacao ?? null,
          usuarioId ?? null,
          usuarioNome ?? null,
        ]
      );
    } catch (errHist) {
      console.error('[RA] Erro ao registrar histórico de nota:', errHist?.message);
    }

    try {
      await conexao.query(
        `INSERT INTO ra_auditoria (candidato_id, tabela, campo, acao, valor_anterior, valor_novo, observacao, usuario_id, usuario_nome)
         VALUES (?, 'ra_candidatos', 'status', 'edicao', ?, ?, ?, ?, ?)`,
        [
          id,
          String(cand.status),
          String(novoStatus),
          `Avaliação/Prova registrada. Nota: ${notaNum.toFixed(1)} (${aprovado ? 'Aprovado' : 'Reprovado'}). ${observacao ? `Obs: ${observacao}` : ''}`,
          usuarioId ?? null,
          usuarioNome ?? null,
        ]
      );
    } catch { /* auditoria opcional */ }

    await conexao.commit();
    return { status: novoStatus, nota: notaNum, matricula, aprovado };
  } catch (e) {
    await conexao.rollback();
    throw e;
  } finally {
    conexao.release();
  }
}

export async function aprovarPreCadastro(id, { usuarioId, usuarioNome, observacao } = {}) {
  const conexao = await pool.getConnection();
  try {
    await conexao.beginTransaction();
    const [[cand]] = await conexao.query(`SELECT id, status, nome, matricula FROM ra_candidatos WHERE id = ?`, [id]);
    if (!cand) throw new Error('Candidato não encontrado.');

    await conexao.query(
      `UPDATE ra_candidatos
       SET status = 1,
           aprovado_em = NOW(),
           aprovado_por_id = ?,
           aprovado_por_nome = ?
       WHERE id = ?`,
      [usuarioId ?? null, usuarioNome ?? null, id]
    );

    await conexao.query(
      `INSERT INTO ra_auditoria (candidato_id, tabela, campo, acao, valor_anterior, valor_novo, observacao, usuario_id, usuario_nome)
       VALUES (?, 'ra_candidatos', 'status', 'aprovacao_pre_cadastro', ?, '1', ?, ?, ?)`,
      [
        id,
        String(cand.status),
        `Pré-cadastro aprovado por ${usuarioNome || 'RA'}.${observacao ? ` Obs: ${observacao}` : ''}`,
        usuarioId ?? null,
        usuarioNome ?? null,
      ]
    );

    await conexao.commit();
    return { ok: true, status: 1 };
  } catch (err) {
    await conexao.rollback();
    throw err;
  } finally {
    conexao.release();
  }
}

export async function reprovarPreCadastro(id, { usuarioId, usuarioNome, observacao, motivo } = {}) {
  const conexao = await pool.getConnection();
  try {
    await conexao.beginTransaction();
    const [[cand]] = await conexao.query(`SELECT id, status, nome FROM ra_candidatos WHERE id = ?`, [id]);
    if (!cand) throw new Error('Candidato não encontrado.');

    const obsFinal = motivo || observacao || 'Pré-cadastro reprovado na triagem inicial.';

    await conexao.query(
      `UPDATE ra_candidatos
       SET status = 3,
           observacao_avaliacao = ?
       WHERE id = ?`,
      [obsFinal, id]
    );

    await conexao.query(
      `INSERT INTO ra_auditoria (candidato_id, tabela, campo, acao, valor_anterior, valor_novo, observacao, usuario_id, usuario_nome)
       VALUES (?, 'ra_candidatos', 'status', 'reprovacao_pre_cadastro', ?, '3', ?, ?, ?)`,
      [
        id,
        String(cand.status),
        `Pré-cadastro reprovado por ${usuarioNome || 'RA'}. Motivo: ${obsFinal}`,
        usuarioId ?? null,
        usuarioNome ?? null,
      ]
    );

    await conexao.commit();
    return { ok: true, status: 3 };
  } catch (err) {
    await conexao.rollback();
    throw err;
  } finally {
    conexao.release();
  }
}

export async function aprovarCandidato(id, usuarioId, usuarioNome) {
  return aprovarPreCadastro(id, { usuarioId, usuarioNome });
}

export async function reprovarCandidato(id, usuarioId, usuarioNome, observacao) {
  return reprovarPreCadastro(id, { usuarioId, usuarioNome, observacao });
}

export async function inativarCandidato(id, { usuarioId, usuarioNome, motivo } = {}) {
  const conexao = await pool.getConnection();
  try {
    await conexao.beginTransaction();
    await conexao.query(
      `UPDATE ra_candidatos
       SET status = 2, inativado_em = NOW(), inativado_por_id = ?, inativado_por_nome = ?, motivo_inativacao = ?
       WHERE id = ?`,
      [usuarioId ?? null, usuarioNome ?? null, motivo ?? null, id]
    );

    // Notifica inativação
    try {
      const [[c]] = await conexao.query(`SELECT nome, matricula FROM ra_candidatos WHERE id = ?`, [id]);
      const nomeCand = c?.nome || 'Cooperado';
      const matCand = c?.matricula ? ` · Matrícula: #${c.matricula}` : '';
      await conexao.query(
        `INSERT INTO ra_alertas (candidato_id, tipo, mensagem) VALUES (?, 'inativacao', ?)`,
        [id, `ℹ️ Cooperado ${nomeCand}${matCand} foi inativado (pausado) por ${usuarioNome || 'Supervisão'}. Motivo: ${motivo || 'Sem motivo informado'}.`]
      );
    } catch (err) {
      console.error('Erro ao registrar alerta de inativação:', err);
    }

    try {
      await conexao.query(
        `INSERT INTO ra_auditoria (candidato_id, tabela, campo, acao, valor_anterior, valor_novo, observacao, usuario_id, usuario_nome)
         VALUES (?, 'ra_candidatos', 'status', 'inativacao', '1', '2', ?, ?, ?)`,
        [id, motivo ? `Inativação temporária de cooperado. Motivo: ${motivo}` : 'Inativação temporária de cooperado.', usuarioId ?? null, usuarioNome ?? null]
      );
    } catch { /* auditoria opcional */ }

    await conexao.commit();
    return true;
  } catch (e) {
    await conexao.rollback();
    throw e;
  } finally {
    conexao.release();
  }
}

export async function desligarCandidato(id, { usuarioId, usuarioNome, motivo, dataDesligamento, tipoDesligamento = 'total' } = {}) {
  const conexao = await pool.getConnection();
  try {
    await conexao.beginTransaction();
    const [[cand]] = await conexao.query(`SELECT id, nome, matricula, status FROM ra_candidatos WHERE id = ?`, [id]);
    if (!cand) throw new Error('Candidato não encontrado.');

    const dataDesl = dataDesligamento || dataLocalISO();
    const isRealocacao = tipoDesligamento === 'realocacao';

    if (isRealocacao) {
      if (Number(cand.status) !== 1) {
        throw Object.assign(new Error('Somente cooperados ativos podem ser marcados como Inativo do Posto para realocação.'), { status: 400 });
      }
      const [[{ ativas }]] = await conexao.query(
        `SELECT COUNT(*) AS ativas FROM ra_alocacoes WHERE candidato_id = ? AND status = 'ativa'`, [id]
      );
      if (Number(ativas) === 0) {
        throw Object.assign(new Error('O cooperado não possui alocação ativa para encerrar. Ele já está disponível para uma nova alocação.'), { status: 400 });
      }
      // ── TIPO 2: Inativo do Posto para Realocação / Troca de Função ───────
      // O cooperado permanece com status = 1 (Ativo) e MANTÉM seu número de matrícula intacto.
      // Apenas suas alocações ativas são encerradas para liberar o profissional para nova função.
      await conexao.query(
        `UPDATE ra_alocacoes
         SET status = 'encerrada', data_fim = COALESCE(?, CURDATE()), encerrado_em = NOW(),
             encerrado_por_id = ?, encerrado_por_nome = ?,
             observacoes = CONCAT(COALESCE(observacoes, ''), ' [Remanejamento/Troca de função: ', COALESCE(?, 'Sem motivo informado'), ']')
         WHERE candidato_id = ? AND status = 'ativa'`,
        [dataDesligamento ?? null, usuarioId ?? null, usuarioNome ?? null, motivo ?? null, id]
      );

      // Histórico de remanejamento/desligamento de posto
      try {
        await conexao.query(
          `INSERT INTO ra_historico_desligamentos (candidato_id, matricula, data_desligamento, motivo_desligamento, desligado_por_id, desligado_por_nome)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            id,
            cand.matricula ?? null,
            dataDesl,
            `[Realocação/Troca de Função] ${motivo || 'Disponibilizado para novo posto'}`,
            usuarioId ?? null,
            usuarioNome ?? null,
          ]
        );
      } catch (errHist) {
        console.error('[RA] Erro ao gravar histórico de realocação:', errHist?.message);
      }

      // Alerta de remanejamento
      try {
        const nomeCand = cand.nome || 'Cooperado';
        const matCand = cand.matricula ? ` · Matrícula #${cand.matricula}` : '';
        await conexao.query(
          `INSERT INTO ra_alertas (candidato_id, tipo, mensagem) VALUES (?, 'alocacao', ?)`,
          [id, `ℹ️ Remanejamento: Cooperado ${nomeCand}${matCand} foi marcado como Inativo do Posto atual e está disponível para nova alocação em outra função. Cadastro e matrícula mantidos ativos.`]
        );
      } catch {}

      try {
        await conexao.query(
          `INSERT INTO ra_auditoria (candidato_id, tabela, campo, acao, valor_anterior, valor_novo, observacao, usuario_id, usuario_nome)
           VALUES (?, 'ra_alocacoes', 'status', 'edicao', 'ativa', 'encerrada', ?, ?, ?)`,
          [id, `Inativo do Posto para realocação em outra função. Motivo: ${motivo || 'Remanejamento interno'}`, usuarioId ?? null, usuarioNome ?? null]
        );
      } catch {}

      await conexao.commit();
      return { ok: true, tipo: 'realocacao', matriculaMantida: cand.matricula };
    } else {
      // ── TIPO 1: Desligamento Total da Cooperativa (Cancelamento de Cadastro) ────
      // O cooperado perde a matrícula ativa (arquivada no histórico).
      // Se retornar no futuro, precisará iniciar uma nova adesão do status 0.
      await conexao.query(
        `UPDATE ra_candidatos
         SET status = 4,
             matricula = NULL,
             inativado_em = NOW(),
             inativado_por_id = ?,
             inativado_por_nome = ?,
             motivo_inativacao = ?
         WHERE id = ?`,
        [usuarioId ?? null, usuarioNome ?? null, motivo ?? null, id]
      );

      // Reseta a proposta de adesão para que se for reaberto inicie do status 0
      try {
        await conexao.query(
          `UPDATE ra_proposta_adesao
           SET status_adesao = 'desligado', atualizado_em = NOW()
           WHERE candidato_id = ?`,
          [id]
        );
      } catch {}

      // Gravação no Histórico de Desligamentos
      try {
        await conexao.query(
          `INSERT INTO ra_historico_desligamentos (candidato_id, matricula, data_desligamento, motivo_desligamento, desligado_por_id, desligado_por_nome)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [
            id,
            cand.matricula ?? null,
            dataDesl,
            motivo ?? null,
            usuarioId ?? null,
            usuarioNome ?? null,
          ]
        );
      } catch (errHist) {
        console.error('[RA] Erro ao gravar histórico de desligamento:', errHist?.message);
      }

      // Encerra alocações ativas do cooperado
      await conexao.query(
        `UPDATE ra_alocacoes
         SET status = 'encerrada', data_fim = COALESCE(?, CURDATE()), encerrado_em = NOW(),
             encerrado_por_id = ?, encerrado_por_nome = ?,
             observacoes = CONCAT(COALESCE(observacoes, ''), ' [Desligamento total: ', COALESCE(?, 'Sem motivo informado'), ']')
         WHERE candidato_id = ? AND status = 'ativa'`,
        [dataDesligamento ?? null, usuarioId ?? null, usuarioNome ?? null, motivo ?? null, id]
      );

      // Desativa cotas mensais ativas
      try {
        await conexao.query(`UPDATE ra_cotas_mensais SET ativa = 0 WHERE candidato_id = ?`, [id]);
      } catch {}

      // Notifica o Módulo de Benefícios para cancelamento automático
      try {
        const nomeCand = cand.nome || 'Cooperado';
        const matCand = cand.matricula ? ` · Matrícula anterior: #${cand.matricula}` : '';
        const dataStr = dataDesligamento ? ` em ${dataDesligamento}` : '';
        await conexao.query(
          `INSERT INTO ra_alertas (candidato_id, tipo, mensagem) VALUES (?, 'desligamento', ?)`,
          [id, `⚠️ Cancelamento de Benefícios: Cooperado ${nomeCand}${matCand} teve desligamento total da cooperativa${dataStr} por ${usuarioNome || 'Supervisão'}. Motivo: ${motivo || 'Sem motivo informado'}. Cadastro cancelado e benefícios revogados.`]
        );
      } catch (err) {
        console.error('Erro ao registrar alerta de desligamento em Benefícios:', err);
      }

      try {
        await conexao.query(
          `INSERT INTO ra_auditoria (candidato_id, tabela, campo, acao, valor_anterior, valor_novo, observacao, usuario_id, usuario_nome)
           VALUES (?, 'ra_candidatos', 'status', 'edicao', ?, '4', ?, ?, ?)`,
          [id, String(cand.matricula || 'ativo'), motivo ? `Desligamento total da cooperativa. Motivo: ${motivo}` : 'Desligamento total da cooperativa.', usuarioId ?? null, usuarioNome ?? null]
        );
      } catch {}

      await conexao.commit();
      return { ok: true, tipo: 'total', matriculaArquivada: cand.matricula };
    }
  } catch (e) {
    await conexao.rollback();
    throw e;
  } finally {
    conexao.release();
  }
}

export async function reativarCandidato(id, { usuarioId, usuarioNome } = {}) {
  const conexao = await pool.getConnection();
  try {
    await conexao.beginTransaction();
    const [[cand]] = await conexao.query(`SELECT id, status, matricula, nome FROM ra_candidatos WHERE id = ?`, [id]);
    if (!cand) throw new Error('Candidato não encontrado.');

    const eraDesligado = cand.status === 4;
    let novaMatricula = cand.matricula;

    if (eraDesligado) {
      // Recontratação: gera uma nova matrícula sequencial automática mantendo todo o histórico anterior
      novaMatricula = await gerarProximaMatricula(conexao);

      // Atualiza o histórico de desligamento anterior com os dados da recontratação
      try {
        await conexao.query(
          `UPDATE ra_historico_desligamentos
           SET data_recontratacao = NOW(),
               recontratado_por_id = ?,
               recontratado_por_nome = ?,
               matricula_sucessora = ?
           WHERE candidato_id = ? AND data_recontratacao IS NULL
           ORDER BY id DESC LIMIT 1`,
          [usuarioId ?? null, usuarioNome ?? null, novaMatricula, id]
        );
      } catch (errHist) {
        console.error('[RA] Erro ao atualizar histórico de recontratação:', errHist?.message);
      }

      await conexao.query(
        `UPDATE ra_candidatos
         SET status = 1,
             matricula = ?,
             inativado_em = NULL,
             inativado_por_id = NULL,
             inativado_por_nome = NULL,
             motivo_inativacao = NULL
         WHERE id = ?`,
        [novaMatricula, id]
      );

      // Alerta de recontratação
      try {
        const matAntiga = cand.matricula ? ` · Matrícula anterior: #${cand.matricula}` : '';
        await conexao.query(
          `INSERT INTO ra_alertas (candidato_id, tipo, mensagem) VALUES (?, 'recontratacao', ?)`,
          [
            id,
            `🔄 Cooperado ${cand.nome} foi recontratado por ${usuarioNome || 'Supervisão'}. Nova matrícula gerada: #${novaMatricula}${matAntiga}. Histórico anterior preservado.`
          ]
        );
      } catch (err) {
        console.error('Erro ao registrar alerta de recontratação:', err);
      }

      try {
        await conexao.query(
          `INSERT INTO ra_auditoria (candidato_id, tabela, campo, acao, valor_anterior, valor_novo, observacao, usuario_id, usuario_nome)
           VALUES (?, 'ra_candidatos', 'matricula', 'recontratacao', ?, ?, ?, ?, ?)`,
          [
            id,
            String(cand.matricula || 'sem matrícula'),
            String(novaMatricula),
            `Recontratação de cooperado pós-desligamento. Nova matrícula gerada: #${novaMatricula}. Matrícula anterior: #${cand.matricula || '—'}.`,
            usuarioId ?? null,
            usuarioNome ?? null,
          ]
        );
      } catch { /* auditoria opcional */ }
    } else {
      // Reativação de inativação simples (status = 2)
      await conexao.query(
        `UPDATE ra_candidatos
         SET status = 1, inativado_em = NULL, inativado_por_id = NULL, inativado_por_nome = NULL, motivo_inativacao = NULL
         WHERE id = ?`,
        [id]
      );

      try {
        await conexao.query(
          `INSERT INTO ra_auditoria (candidato_id, tabela, campo, acao, valor_anterior, valor_novo, observacao, usuario_id, usuario_nome)
           VALUES (?, 'ra_candidatos', 'status', 'edicao', '2', '1', 'Reativação de cooperado inativo.', ?, ?)`,
          [id, usuarioId ?? null, usuarioNome ?? null]
        );
      } catch { /* auditoria opcional */ }
    }

    await conexao.commit();
    return {
      ok: true,
      recontratado: eraDesligado,
      novaMatricula,
      matriculaAnterior: eraDesligado ? cand.matricula : undefined,
    };
  } catch (e) {
    await conexao.rollback();
    throw e;
  } finally {
    conexao.release();
  }
}

export async function excluirCandidato(id, { usuarioId, usuarioNome } = {}) {
  const conexao = await pool.getConnection();
  try {
    await conexao.beginTransaction();

    // Remove referências em tabelas filhas/dependentes
    try { await conexao.query(`DELETE FROM ra_alertas WHERE candidato_id = ?`, [id]); } catch {}
    try { await conexao.query(`DELETE FROM ra_auditoria WHERE candidato_id = ?`, [id]); } catch {}
    try { await conexao.query(`DELETE FROM ra_cotas_mensais WHERE candidato_id = ?`, [id]); } catch {}
    try { await conexao.query(`DELETE FROM ra_candidato_qualificacoes WHERE candidato_id = ?`, [id]); } catch {}
    try { await conexao.query(`DELETE FROM ra_candidatos_qualificacoes WHERE candidato_id = ?`, [id]); } catch {}
    try { await conexao.query(`DELETE FROM ra_descontos WHERE candidato_id = ?`, [id]); } catch {}
    try { await conexao.query(`DELETE FROM ra_documentos WHERE candidato_id = ?`, [id]); } catch {}
    try { await conexao.query(`DELETE FROM ra_dados_bancarios WHERE candidato_id = ?`, [id]); } catch {}
    try { await conexao.query(`DELETE FROM ra_dados_sensiveis WHERE candidato_id = ?`, [id]); } catch {}
    try { await conexao.query(`DELETE FROM ra_alocacoes WHERE candidato_id = ?`, [id]); } catch {}

    // Exclui o cooperado/candidato
    const [result] = await conexao.query(`DELETE FROM ra_candidatos WHERE id = ?`, [id]);

    await conexao.commit();
    return result.affectedRows > 0;
  } catch (e) {
    await conexao.rollback();
    throw e;
  } finally {
    conexao.release();
  }
}

// ── Alocações ────────────────────────────────────────────────────────────────

export async function listarAlocacoesPorVaga(vagaId) {
  const [rows] = await pool.query(
    `SELECT a.*,
            COALESCE(c.nome, 'Cooperado') AS candidato_nome,
            c.cpf AS candidato_cpf,
            c.matricula AS candidato_matricula,
            c.tipo_contratacao
     FROM ra_alocacoes a
     LEFT JOIN ra_candidatos c ON c.id = a.candidato_id
     WHERE a.vaga_id = ?
     ORDER BY a.criado_em DESC`,
    [vagaId]
  );
  return rows;
}

export async function listarAlocacoesPorCandidato(candidatoId) {
  const [rows] = await pool.query(
    `SELECT a.*,
            e.nome_empresa, pu.nome_unidade, pv.cargo, pv.cbo
     FROM ra_alocacoes a
     JOIN empresas e ON e.id = a.empresa_id
     JOIN parametro_unidades pu ON pu.id = a.unidade_id
     JOIN parametro_vagas pv ON pv.id = a.vaga_id
     WHERE a.candidato_id = ?
     ORDER BY a.criado_em DESC`,
    [candidatoId]
  );
  return rows;
}

export async function inserirAlocacao({ candidatoId, vagaId, unidadeId, empresaId, dataInicio, observacoes, usuarioId, usuarioNome }) {
  const [res] = await pool.query(
    `INSERT INTO ra_alocacoes
       (candidato_id, vaga_id, unidade_id, empresa_id, data_inicio, observacoes, status, criado_por_id, criado_por_nome)
     VALUES (?, ?, ?, ?, ?, ?, 'ativa', ?, ?)`,
    [candidatoId, vagaId, unidadeId, empresaId, dataInicio, observacoes ?? null, usuarioId, usuarioNome]
  );

  const alocacaoId = res.insertId;

  // 0. Se a proposta anterior estava como declinada, reseta para pendente para permitir novo preenchimento
  try {
    await pool.query(
      `UPDATE ra_proposta_adesao 
       SET status_adesao = 'pendente', vaga_aceita_em = NULL 
       WHERE candidato_id = ? AND status_adesao = 'declinada'`,
      [candidatoId]
    );
  } catch {}

  // 1. Inicializa descontos padrão da cooperativa caso não existam
  try {
    await pool.query(
      `INSERT IGNORE INTO ra_descontos 
       (candidato_id, inss_percentual, seguro_vida_percentual, quota_parte_valor, quota_parcelada, quota_total_cotas, quota_cotas_pagas, rateio_percentual)
       VALUES (?, 20.00, 4.15, 10.00, 1, 5, 0, 3.00)`,
      [candidatoId]
    );
  } catch (err) {
    console.error('Erro ao inicializar descontos padrão:', err);
  }

  // 2. Disparo automático de WhatsApp com link para o Portal do Cooperado
  try {
    const [[cand]] = await pool.query(`SELECT nome, telefone FROM ra_candidatos WHERE id = ?`, [candidatoId]);
    const [[vaga]] = await pool.query(`SELECT cargo, cbo FROM parametro_vagas WHERE id = ?`, [vagaId]);
    const [[emp]] = await pool.query(`SELECT nome_empresa FROM empresas WHERE id = ?`, [empresaId]);
    const [[unid]] = await pool.query(`SELECT nome_unidade FROM parametro_unidades WHERE id = ?`, [unidadeId]);

    if (cand && cand.telefone) {
      const baseUrl = (
        process.env.PORTAL_COOPERADO_URL ||
        process.env.APP_URL ||
        process.env.FRONTEND_URL ||
        (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '') ||
        (process.env.NODE_ENV === 'production' ? 'https://atesa.connectortech.com.br' : 'http://localhost:8100')
      ).replace(/\/+$/, '');
      const token = await emitirConviteCooperado(pool, candidatoId, usuarioNome || 'RA (alocação)');
      const link = `${baseUrl}/cooperado/cadastro?token=${token}`;
      const cargoNome = vaga?.cargo || 'Vaga';
      const cboTexto = vaga?.cbo ? ` (CBO: ${vaga.cbo})` : '';
      const empNome = emp?.nome_empresa || '';
      const unidNome = unid?.nome_unidade || '';
      const mensagem = `Olá, ${cand.nome.split(' ')[0]}! 🌟\n\nVocê foi selecionado(a) para a vaga de *${cargoNome}*${cboTexto} na unidade ${unidNome} - ${empNome}!\n\nAcesse o link abaixo para visualizar os detalhes, completar seu cadastro com fotos/documentos, aceitar a vaga e baixar o aplicativo:\n\n${link}\n\nBem-vindo(a) à ATESA! 💙`;

      const zapiId = process.env.ZAPI_INSTANCE_ID;
      const zapiTok = process.env.ZAPI_TOKEN;
      if (zapiId && zapiTok && telefone) {
        try {
          const numero = telefone.startsWith('55') ? telefone : `55${telefone}`;
          await fetch(`https://api.z-api.io/instances/${zapiId}/token/${zapiTok}/send-text`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(process.env.ZAPI_CLIENT_TOKEN ? { 'Client-Token': process.env.ZAPI_CLIENT_TOKEN } : {}),
            },
            body: JSON.stringify({ phone: numero, message: mensagem }),
          });
        } catch (err) {
          console.error('Erro ao chamar Z-API na alocação:', err);
        }
      }

      await pool.query(
        `INSERT INTO ra_alertas (candidato_id, tipo, mensagem) VALUES (?, 'whatsapp', ?)`,
        [candidatoId, `WhatsApp de aceite de vaga e cadastro enviado para ${cand.nome} (${cargoNome}).`]
      );

      await pool.query(
        `INSERT INTO ra_auditoria (candidato_id, tabela, acao, observacao, usuario_id, usuario_nome)
         VALUES (?, 'ra_alocacoes', 'whatsapp', ?, ?, ?)`,
        [candidatoId, `Notificação de vaga "${cargoNome}" enviada via WhatsApp para ${cand.nome}. Tel: ${telefone}`, usuarioId || null, usuarioNome || null]
      );
    }
  } catch (err) {
    console.error('Erro ao processar WhatsApp automático na alocação:', err);
  }

  return alocacaoId;
}

export async function encerrarAlocacao(id, { usuarioId, usuarioNome, dataFim, observacoes } = {}) {
  const [[aloc]] = await pool.query(
    `SELECT a.candidato_id, c.nome, pv.cargo, pu.nome_unidade, e.nome_empresa
     FROM ra_alocacoes a
     JOIN ra_candidatos c ON c.id = a.candidato_id
     JOIN parametro_vagas pv ON pv.id = a.vaga_id
     JOIN parametro_unidades pu ON pu.id = a.unidade_id
     JOIN empresas e ON e.id = a.empresa_id
     WHERE a.id = ?`,
    [id]
  );

  await pool.query(
    `UPDATE ra_alocacoes
     SET status = 'encerrada', data_fim = ?, encerrado_em = NOW(), encerrado_por_id = ?, encerrado_por_nome = ?,
         observacoes = COALESCE(?, observacoes)
     WHERE id = ?`,
    [dataFim ?? new Date().toISOString().substring(0, 10), usuarioId ?? null, usuarioNome ?? null, observacoes ?? null, id]
  );

  if (aloc) {
    try {
      await pool.query(
        `INSERT INTO ra_alertas (candidato_id, tipo, mensagem) VALUES (?, 'desligamento', ?)`,
        [
          aloc.candidato_id,
          `⚠️ Alocação de ${aloc.nome} na vaga ${aloc.cargo} (${aloc.nome_empresa} - ${aloc.nome_unidade}) foi encerrada por ${usuarioNome || 'Supervisão'}. Motivo/Obs: ${observacoes || 'Sem observações'}. Benefícios vinculados ao posto devem ser cancelados.`
        ]
      );
      await pool.query(
        `INSERT INTO ra_auditoria (candidato_id, tabela, campo, acao, valor_anterior, valor_novo, observacao, usuario_id, usuario_nome)
         VALUES (?, 'ra_alocacoes', 'status', 'encerramento', 'ativa', 'encerrada', ?, ?, ?)`,
        [
          aloc.candidato_id,
          `Encerramento da alocação na vaga ${aloc.cargo} (${aloc.nome_empresa} - ${aloc.nome_unidade}). Obs: ${observacoes || '-'}`,
          usuarioId || null,
          usuarioNome || null
        ]
      );
    } catch (err) {
      console.error('Erro ao gerar alerta de encerramento de alocação:', err);
    }
  }
}

/**
 * Corrige a data de início de uma alocação (2026-12-28). Exige motivo, não passa da data de fim e
 * não mexe em competência já fechada (Supervisão/Faturamento) entre a data antiga e a nova.
 * Fica na auditoria do cooperado e na observação da alocação.
 */
export async function alterarDataInicioAlocacao(id, { dataInicio, motivo, usuarioId, usuarioNome } = {}) {
  const erro = (status, msg) => Object.assign(new Error(msg), { status });
  const nova = String(dataInicio ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(nova) || Number.isNaN(new Date(`${nova}T12:00:00`).getTime())) throw erro(400, 'Data de início inválida.');
  const texto = String(motivo ?? '').trim();
  if (texto.length < 5) throw erro(400, 'Informe o motivo da alteração (mínimo de 5 caracteres).');

  const [[aloc]] = await pool.query(
    `SELECT a.id, a.candidato_id, a.empresa_id, DATE_FORMAT(a.data_inicio, '%Y-%m-%d') AS data_inicio,
            DATE_FORMAT(a.data_fim, '%Y-%m-%d') AS data_fim, a.status, c.nome, pv.cargo, e.nome_empresa
       FROM ra_alocacoes a
       JOIN ra_candidatos c ON c.id = a.candidato_id
       LEFT JOIN parametro_vagas pv ON pv.id = a.vaga_id
       LEFT JOIN empresas e ON e.id = a.empresa_id
      WHERE a.id = ?`,
    [id]
  );
  if (!aloc) throw erro(404, 'Alocação não encontrada.');
  if (aloc.data_inicio === nova) throw erro(400, 'A data informada é a mesma da alocação.');
  if (aloc.data_fim && nova > aloc.data_fim) throw erro(400, `A data de início não pode ser depois do fim da alocação (${aloc.data_fim.split('-').reverse().join('/')}).`);

  // Competências entre a data antiga e a nova não podem estar fechadas para o cliente
  const de = [aloc.data_inicio || nova, nova].sort()[0].slice(0, 7);
  const ate = [aloc.data_inicio || nova, nova].sort()[1].slice(0, 7);
  const [fechadas] = await pool.query(
    `SELECT competencia FROM supervisao_fechamentos WHERE empresa_id = ? AND competencia BETWEEN ? AND ? AND etapa <> 'aberto' ORDER BY competencia`,
    [aloc.empresa_id, de, ate]
  ).catch((e) => { if (e.code === 'ER_NO_SUCH_TABLE') return [[]]; throw e; });
  if (fechadas.length) {
    const lista = fechadas.map((f) => f.competencia.split('-').reverse().join('/')).join(', ');
    throw erro(409, `A competência ${lista} deste cliente está em fechamento. Reabra o fechamento antes de alterar a data de início.`);
  }

  const br = (d) => (d ? d.split('-').reverse().join('/') : '—');
  const descricao = `Data de início alterada de ${br(aloc.data_inicio)} para ${br(nova)} por ${usuarioNome || 'Supervisão'}. Motivo: ${texto}`;
  const conexao = await pool.getConnection();
  try {
    await conexao.beginTransaction();
    await conexao.query(
      `UPDATE ra_alocacoes SET data_inicio = ?, observacoes = TRIM(CONCAT(COALESCE(observacoes, ''), ' ', ?)) WHERE id = ?`,
      [nova, descricao.slice(0, 500), id]
    );
    await conexao.query(
      `INSERT INTO ra_auditoria (candidato_id, tabela, campo, acao, valor_anterior, valor_novo, observacao, usuario_id, usuario_nome)
       VALUES (?, 'ra_alocacoes', 'data_inicio', 'edicao', ?, ?, ?, ?, ?)`,
      [aloc.candidato_id, aloc.data_inicio, nova,
        `Alocação na vaga ${aloc.cargo || '—'} (${aloc.nome_empresa || '—'}): ${descricao}`.slice(0, 1000), usuarioId || null, usuarioNome || null]
    );
    await conexao.commit();
  } catch (e) {
    await conexao.rollback();
    throw e;
  } finally {
    conexao.release();
  }
  return { ok: true, dataInicio: nova };
}

// ── Dashboard / métricas ─────────────────────────────────────────────────────

export async function obterMetricasRA() {
  const [[totais]] = await pool.query(`
    SELECT
      COUNT(*) AS total_candidatos,
      SUM(CASE WHEN status = 0 THEN 1 ELSE 0 END) AS pre_cadastro,
      SUM(CASE WHEN status = 1 THEN 1 ELSE 0 END) AS ativos,
      SUM(CASE WHEN status = 2 THEN 1 ELSE 0 END) AS inativos,
      SUM(CASE WHEN status = 3 THEN 1 ELSE 0 END) AS reprovados,
      SUM(CASE WHEN status = 4 THEN 1 ELSE 0 END) AS desligados,
      SUM(CASE WHEN tipo_contratacao = 'interno' THEN 1 ELSE 0 END) AS internos,
      SUM(CASE WHEN tipo_contratacao = 'externo' THEN 1 ELSE 0 END) AS externos
    FROM ra_candidatos
  `);

  const [[alocacoes]] = await pool.query(`
    SELECT
      COUNT(*) AS total_alocacoes,
      COUNT(CASE WHEN status = 'ativa' THEN 1 END) AS ativas,
      COUNT(DISTINCT candidato_id) AS candidatos_alocados
    FROM ra_alocacoes
  `);

  const [vagasOcupacao] = await pool.query(`
    SELECT pv.id, pv.cargo, pv.cbo, pv.quantidade AS total_vagas,
           pu.nome_unidade, e.nome_empresa,
           COALESCE(aloc.ocupadas, 0) AS ocupadas
    FROM parametro_vagas pv
    JOIN parametro_unidades pu ON pu.id = pv.unidade_id
    JOIN empresas e ON e.id = pu.empresa_id
    LEFT JOIN (
      SELECT vaga_id, COUNT(*) AS ocupadas
      FROM ra_alocacoes
      WHERE status = 'ativa'
      GROUP BY vaga_id
    ) aloc ON aloc.vaga_id = pv.id
    WHERE pv.ativa = 1
    ORDER BY (COALESCE(aloc.ocupadas, 0) / pv.quantidade) DESC
    LIMIT 10
  `);

  return {
    total_candidatos: Number(totais.total_candidatos || 0),
    pre_cadastro: Number(totais.pre_cadastro || 0),
    ativos: Number(totais.ativos || 0),
    inativos: Number(totais.inativos || 0),
    reprovados: Number(totais.reprovados || 0),
    desligados: Number(totais.desligados || 0),
    internos: Number(totais.internos || 0),
    externos: Number(totais.externos || 0),
    total_alocacoes: Number(alocacoes.total_alocacoes || 0),
    ativas: Number(alocacoes.ativas || 0),
    candidatos_alocados: Number(alocacoes.candidatos_alocados || 0),
    vagas_top: vagasOcupacao
  };
}

// ── Vagas (leitura do módulo Parâmetro com filtro de Tomador e Status) ─────────

export async function listarVagasDisponiveis({ empresaId, tomador, cargo, cooperativa, status } = {}) {
  let sql = `
    SELECT pv.id, pv.cargo, pv.cbo, pv.quantidade AS total_vagas, pv.tipo_escala, pv.periodicidade,
           pv.salario_base, pv.ativa,
           pu.id AS unidade_id, pu.nome_unidade,
           e.id AS empresa_id, e.nome_empresa, e.cooperativa,
           COALESCE(aloc.ocupadas, 0) AS ocupadas,
           (pv.quantidade - COALESCE(aloc.ocupadas, 0)) AS vagas_livres
    FROM parametro_vagas pv
    JOIN parametro_unidades pu ON pu.id = pv.unidade_id
    JOIN empresas e ON e.id = pu.empresa_id
    LEFT JOIN (
      SELECT vaga_id, COUNT(*) AS ocupadas
      FROM ra_alocacoes
      WHERE status = 'ativa'
      GROUP BY vaga_id
    ) aloc ON aloc.vaga_id = pv.id
    WHERE 1=1
  `;
  const params = [];

  if (status === 'abertas') {
    sql += ' AND pv.ativa = 1';
  } else if (status === 'fechadas') {
    sql += ' AND pv.ativa = 0';
  } else if (status === 'todas') {
    // não restringe por ativa
  } else if (status === 'beneficios') {
    // Benefícios (2026-12-03): abertas + fechadas que ainda têm cooperado alocado. Antes a vaga fechada
    // no RA com "Candidato Encontrado" sumia do Benefícios junto com o cooperado vinculado.
    sql += ' AND (pv.ativa = 1 OR COALESCE(aloc.ocupadas, 0) > 0)';
  } else {
    // Padrão: vagas abertas
    sql += ' AND pv.ativa = 1';
  }

  if (empresaId) { sql += ' AND e.id = ?'; params.push(empresaId); }
  if (tomador)   { sql += ' AND (e.nome_empresa LIKE ? OR pu.nome_unidade LIKE ?)'; params.push(`%${tomador}%`, `%${tomador}%`); }
  if (cargo)     { sql += ' AND pv.cargo LIKE ?'; params.push(`%${cargo}%`); }
  if (cooperativa) { sql += ' AND e.cooperativa = ?'; params.push(cooperativa); }

  sql += ' ORDER BY e.nome_empresa ASC, pu.nome_unidade ASC, pv.cargo ASC';
  const [rows] = await pool.query(sql, params);
  return rows;
}

export async function alternarAtivacaoVagaRA(vagaId, ativa, { usuarioId, usuarioNome, motivo } = {}) {
  const conexao = await pool.getConnection();
  try {
    await conexao.beginTransaction();

    const [[vaga]] = await conexao.query(`
      SELECT pv.cargo, pv.unidade_id, pu.empresa_id, pu.nome_unidade, e.nome_empresa
      FROM parametro_vagas pv
      JOIN parametro_unidades pu ON pu.id = pv.unidade_id
      JOIN empresas e ON e.id = pu.empresa_id
      WHERE pv.id = ?
    `, [vagaId]);

    if (!vaga) throw new Error('Vaga não encontrada.');

    await conexao.query('UPDATE parametro_vagas SET ativa = ? WHERE id = ?', [ativa ? 1 : 0, vagaId]);

    // Registro de log
    try {
      await conexao.query(`
        INSERT INTO parametro_logs (empresa_id, unidade_id, vaga_id, usuario_id, usuario_nome, acao, descricao)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `, [
        vaga.empresa_id,
        vaga.unidade_id,
        vagaId,
        usuarioId || null,
        usuarioNome || 'RA',
        ativa ? 'reabrir_vaga' : 'fechar_vaga',
        `${ativa ? 'Reabriu' : 'Fechou'} a vaga "${vaga.cargo}" (${vaga.nome_empresa} - ${vaga.nome_unidade})${motivo ? `. Motivo: ${motivo}` : ''}`
      ]);
    } catch {
      // silencioso se tabela parametro_logs não existir
    }

    await conexao.commit();
  } catch (e) {
    await conexao.rollback();
    throw e;
  } finally {
    conexao.release();
  }
}

/**
 * Fecha a vaga com o status "Candidato Encontrado": vincula (aloca) o candidato
 * escolhido — pré-cadastro ou aprovado — e fecha a vaga para novas alocações.
 * Se a alocação falhar depois do fechamento, a vaga é reaberta.
 */
export async function fecharVagaComCandidatoEncontrado(vagaId, { candidatoId, dataInicio, motivo, usuarioId, usuarioNome }) {
  const erro = (status, msg) => Object.assign(new Error(msg), { status });

  const [[vaga]] = await pool.query(
    `SELECT pv.id, pv.cargo, pv.ativa, pv.quantidade, pv.unidade_id, pu.empresa_id,
            (SELECT COUNT(*) FROM ra_alocacoes a WHERE a.vaga_id = pv.id AND a.status = 'ativa') AS ocupadas
       FROM parametro_vagas pv
       JOIN parametro_unidades pu ON pu.id = pv.unidade_id
      WHERE pv.id = ?`,
    [vagaId]
  );
  if (!vaga) throw erro(404, 'Vaga não encontrada.');
  if (!Number(vaga.ativa)) throw erro(409, 'A vaga já está fechada.');

  const [[cand]] = await pool.query(`SELECT id, nome, status FROM ra_candidatos WHERE id = ?`, [candidatoId]);
  if (!cand) throw erro(404, 'Candidato não encontrado.');
  if (![0, 1].includes(Number(cand.status))) {
    throw erro(400, 'Só é possível vincular candidatos em pré-cadastro ou aprovados.');
  }

  const [[jaAlocado]] = await pool.query(
    `SELECT id FROM ra_alocacoes WHERE vaga_id = ? AND candidato_id = ? AND status = 'ativa' LIMIT 1`,
    [vagaId, candidatoId]
  );
  if (jaAlocado) throw erro(409, `${cand.nome} já está alocado(a) nesta vaga.`);
  if (Number(vaga.ocupadas) >= Number(vaga.quantidade)) {
    throw erro(409, 'Não há posição livre nesta vaga para vincular o candidato.');
  }

  const motivoFinal = `${motivo} — Candidato: ${cand.nome}`;
  await alternarAtivacaoVagaRA(vagaId, false, { usuarioId, usuarioNome, motivo: motivoFinal });

  try {
    const alocacaoId = await inserirAlocacao({
      candidatoId,
      vagaId,
      unidadeId: vaga.unidade_id,
      empresaId: vaga.empresa_id,
      dataInicio,
      observacoes: `Vinculado ao fechar a vaga (Candidato Encontrado).`,
      usuarioId,
      usuarioNome,
    });
    return { alocacaoId, candidato: { id: cand.id, nome: cand.nome } };
  } catch (e) {
    await alternarAtivacaoVagaRA(vagaId, true, {
      usuarioId, usuarioNome, motivo: 'Reabertura automática: falha ao vincular o candidato encontrado',
    }).catch((err) => console.error('[RA] Falha ao reabrir vaga após erro de vínculo:', err));
    throw e;
  }
}

// ── Suporte e Acompanhamento de Adesões ─────────────────────────────────────

export async function listarSuporteCooperados({ busca, cooperativa, statusAdesao } = {}) {
  let sql = `
    SELECT c.id,
           c.nome,
           c.cpf,
           c.email,
           c.telefone,
           c.whatsapp,
           c.cooperativa,
           c.matricula,
           c.status,
           COALESCE(p.latitude, c.latitude) AS latitude,
           COALESCE(p.longitude, c.longitude) AS longitude,
           COALESCE(p.adesao_iniciada_em, p.vaga_aceita_em, c.criado_em) AS data_inicio,
           p.adesao_iniciada_em,
           p.adesao_concluida_em,
           p.secao_atual,
           p.secao_nome,
           c.inativado_em,
           c.motivo_inativacao,
           p.id AS proposta_id,
           CASE
             WHEN p.status_adesao = 'declinada' THEN 'declinada'
             WHEN (
               SELECT COUNT(*) 
               FROM ra_alocacoes a 
               WHERE a.candidato_id = c.id 
                 AND (a.status IN ('recusada', 'declinada') OR (a.status = 'encerrada' AND a.observacoes LIKE '%Vaga Recusada%'))
                 AND NOT EXISTS (SELECT 1 FROM ra_alocacoes a2 WHERE a2.candidato_id = c.id AND a2.status = 'ativa')
             ) > 0 THEN 'declinada'
             ELSE COALESCE(p.status_adesao, 'pendente')
           END AS status_adesao,
           (
             p.status_adesao = 'declinada' OR 
             (
               SELECT COUNT(*) 
               FROM ra_alocacoes a 
               WHERE a.candidato_id = c.id 
                 AND (a.status IN ('recusada', 'declinada') OR (a.status = 'encerrada' AND a.observacoes LIKE '%Vaga Recusada%'))
                 AND NOT EXISTS (SELECT 1 FROM ra_alocacoes a2 WHERE a2.candidato_id = c.id AND a2.status = 'ativa')
             ) > 0
           ) AS vaga_declinada,
           (
             SELECT a.observacoes 
             FROM ra_alocacoes a 
             WHERE a.candidato_id = c.id 
               AND (a.status IN ('recusada', 'declinada') OR (a.status = 'encerrada' AND a.observacoes LIKE '%Vaga Recusada%'))
             ORDER BY a.id DESC LIMIT 1
           ) AS motivo_recusa_alocacao,
           p.ip_registro,
           p.user_agent,
           p.video_assistido_em,
           p.declaracao_enviada_em,
           p.homologado_em,
           p.homologado_por_nome,
           p.dados_json,
           p.atualizado_em AS adesao_atualizado_em,
           (SELECT COUNT(*) FROM ra_documentos d WHERE d.candidato_id = c.id) AS total_documentos,
           (SELECT COUNT(*) FROM ra_documentos d WHERE d.candidato_id = c.id AND d.validado = 1) AS docs_validados,
           (SELECT COUNT(*) FROM ra_documentos d WHERE d.candidato_id = c.id AND d.rejeitado = 1) AS docs_rejeitados,
           (SELECT COUNT(*) FROM ra_documentos d WHERE d.candidato_id = c.id AND d.validado = 0 AND d.rejeitado = 0) AS docs_pendentes,
           (SELECT d.ip_envio FROM ra_documentos d WHERE d.candidato_id = c.id AND d.ip_envio IS NOT NULL ORDER BY d.id DESC LIMIT 1) AS ultimo_ip_doc
    FROM ra_candidatos c
    LEFT JOIN ra_proposta_adesao p ON p.candidato_id = c.id
    WHERE 1=1
  `;
  const params = [];

  if (cooperativa) {
    sql += ' AND c.cooperativa = ?';
    params.push(cooperativa);
  }
  if (busca) {
    sql += ' AND (c.nome LIKE ? OR c.cpf LIKE ? OR c.matricula LIKE ? OR c.email LIKE ? OR p.ip_registro LIKE ?)';
    const like = `%${busca}%`;
    params.push(like, like, like, like, like);
  }

  sql += ' ORDER BY c.criado_em DESC, c.nome ASC';
  const [rows] = await pool.query(sql, params);
  // O filtro de status é aplicado aqui, com a mesma regra do badge exibido na
  // tela, para que o resultado do filtro sempre bata com o status mostrado.
  if (!statusAdesao) return rows;
  return rows.filter((r) => classificarStatusAdesao(r) === statusAdesao);
}

/**
 * Classifica a adesão em uma das categorias do filtro de Acompanhamento de
 * Adesão: declinada | homologado | enviado | reprovado | em_andamento | pendente.
 * Espelha renderBadgeStatusAdesao (frontend/src/pages/dashboard/SuporteAdesao.tsx).
 */
function classificarStatusAdesao(r) {
  const s = String(r.status_adesao || '').toLowerCase();
  const secao = Number(r.secao_atual) || 0;
  if (['declinada', 'recusada', 'encerrada'].includes(s) || Number(r.vaga_declinada) === 1) return 'declinada';
  if (s === 'homologado' || s === 'homologado_100' || secao === 12) return 'homologado';
  if (['enviado', 'documentos_enviados', 'declaracao_enviada'].includes(s)) return 'enviado';
  if (s === 'reprovado') return 'reprovado';
  if (['em_andamento', 'video_concluido', 'adesao_preenchida'].includes(s) || secao > 0) return 'em_andamento';
  return 'pendente';
}

export async function buscarSuporteCooperadoDetalhe(id) {
  const [[c]] = await pool.query(
    `SELECT c.*,
            COALESCE(p.latitude, c.latitude) AS latitude,
            COALESCE(p.longitude, c.longitude) AS longitude,
            p.id AS proposta_id,
            CASE
              WHEN p.status_adesao = 'declinada' THEN 'declinada'
              WHEN (
                SELECT COUNT(*) 
                FROM ra_alocacoes a 
                WHERE a.candidato_id = c.id 
                  AND (a.status IN ('recusada', 'declinada') OR (a.status = 'encerrada' AND a.observacoes LIKE '%Vaga Recusada%'))
                  AND NOT EXISTS (SELECT 1 FROM ra_alocacoes a2 WHERE a2.candidato_id = c.id AND a2.status = 'ativa')
              ) > 0 THEN 'declinada'
              ELSE COALESCE(p.status_adesao, 'pendente')
            END AS status_adesao,
            (
              p.status_adesao = 'declinada' OR 
              (
                SELECT COUNT(*) 
                FROM ra_alocacoes a 
                WHERE a.candidato_id = c.id 
                  AND (a.status IN ('recusada', 'declinada') OR (a.status = 'encerrada' AND a.observacoes LIKE '%Vaga Recusada%'))
                  AND NOT EXISTS (SELECT 1 FROM ra_alocacoes a2 WHERE a2.candidato_id = c.id AND a2.status = 'ativa')
              ) > 0
            ) AS vaga_declinada,
            (
              SELECT a.observacoes 
              FROM ra_alocacoes a 
              WHERE a.candidato_id = c.id 
                AND (a.status IN ('recusada', 'declinada') OR (a.status = 'encerrada' AND a.observacoes LIKE '%Vaga Recusada%'))
              ORDER BY a.id DESC LIMIT 1
            ) AS motivo_recusa_alocacao,
            p.adesao_iniciada_em,
            p.adesao_concluida_em,
            p.secao_atual,
            p.secao_nome,
            p.ip_registro,
            p.user_agent,
            p.video_assistido_em,
            p.declaracao_enviada_em,
            p.homologado_em,
            p.homologado_por_nome,
            p.dados_json,
            p.atualizado_em AS adesao_atualizado_em
     FROM ra_candidatos c
     LEFT JOIN ra_proposta_adesao p ON p.candidato_id = c.id
     WHERE c.id = ?`,
    [id]
  );
  if (!c) return null;

  // Documentos com IP e status
  const [documentos] = await pool.query(
    `SELECT id, tipo, nome_original, mime_type, tamanho_bytes, validado, rejeitado, motivo_rejeicao, enviado_em, ip_envio, user_agent
     FROM ra_documentos
     WHERE candidato_id = ?
     ORDER BY id ASC`,
    [id]
  );

  // Alocações (para histórico e verificação de recusa)
  let alocacoes = [];
  try {
    const [alocs] = await pool.query(
      `SELECT a.*, pv.cargo, e.nome_empresa, pu.nome_unidade
       FROM ra_alocacoes a
       LEFT JOIN parametro_vagas pv ON pv.id = a.vaga_id
       LEFT JOIN empresas e ON e.id = a.empresa_id
       LEFT JOIN parametro_unidades pu ON pu.id = a.unidade_id
       WHERE a.candidato_id = ?
       ORDER BY a.criado_em DESC`,
      [id]
    );
    alocacoes = alocs || [];
  } catch {}

  // Dados sensíveis
  let dadosSensiveis = null;
  try {
    const [[ds]] = await pool.query(
      `SELECT * FROM ra_dados_sensiveis WHERE candidato_id = ?`,
      [id]
    );
    dadosSensiveis = ds || null;
  } catch {}

  // Dados bancários
  let dadosBancarios = null;
  try {
    const [[db]] = await pool.query(
      `SELECT * FROM ra_dados_bancarios WHERE candidato_id = ?`,
      [id]
    );
    dadosBancarios = db || null;
  } catch {}

  // Contatos de emergência
  let contatosEmergencia = [];
  try {
    const [ce] = await pool.query(
      `SELECT * FROM ra_contatos_emergencia WHERE candidato_id = ? ORDER BY id ASC`,
      [id]
    );
    contatosEmergencia = ce || [];
  } catch {}

  return {
    ...c,
    documentos: documentos || [],
    alocacoes: alocacoes || [],
    alocacaoAtual: alocacoes[0] || null,
    dadosSensiveis,
    dadosBancarios,
    contatosEmergencia,
  };
}

// ── Cadastro e Gestão de Geolocalização (Perímetros de Ponto) ────────────────
async function inicializarTabelaGeolocalizacao() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS ra_geolocalizacoes (
        id INT AUTO_INCREMENT PRIMARY KEY,
        empresa_id INT NULL,
        empresa_nome VARCHAR(255) NULL,
        unidade_id INT NULL,
        nome_local VARCHAR(255) NOT NULL,
        candidato_id INT NULL,
        candidato_nome VARCHAR(255) NULL,
        candidato_matricula VARCHAR(50) NULL,
        endereco VARCHAR(255) NULL,
        latitude DECIMAL(10, 8) NOT NULL,
        longitude DECIMAL(11, 8) NOT NULL,
        raio_metros INT NOT NULL DEFAULT 1000,
        excecao TINYINT(1) NOT NULL DEFAULT 0,
        bloqueio_ativo TINYINT(1) NOT NULL DEFAULT 1,
        mensagem_bloqueio VARCHAR(255) DEFAULT 'Para realizar a marcação é preciso estar no local de serviço.',
        ativo TINYINT(1) NOT NULL DEFAULT 1,
        criado_em DATETIME DEFAULT CURRENT_TIMESTAMP,
        atualizado_em DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `);
    try { await pool.query(`ALTER TABLE ra_geolocalizacoes ADD COLUMN empresa_id INT NULL AFTER id`); } catch {}
    try { await pool.query(`ALTER TABLE ra_geolocalizacoes ADD COLUMN unidade_id INT NULL AFTER empresa_nome`); } catch {}
    try { await pool.query(`ALTER TABLE ra_geolocalizacoes ADD COLUMN candidato_id INT NULL AFTER nome_local`); } catch {}
    try { await pool.query(`ALTER TABLE ra_geolocalizacoes ADD COLUMN candidato_nome VARCHAR(255) NULL AFTER candidato_id`); } catch {}
    try { await pool.query(`ALTER TABLE ra_geolocalizacoes ADD COLUMN candidato_matricula VARCHAR(50) NULL AFTER candidato_nome`); } catch {}
    try { await pool.query(`ALTER TABLE ra_geolocalizacoes ADD COLUMN excecao TINYINT(1) NOT NULL DEFAULT 0 AFTER raio_metros`); } catch {}
  } catch (err) {
    console.error('Erro ao inicializar ra_geolocalizacoes:', err?.message);
  }
}
inicializarTabelaGeolocalizacao().catch(() => {});

export async function listarHierarquiaGeolocalizacao() {
  let empresas = [];
  try {
    const [rowsEmp] = await pool.query(
      `SELECT id, nome_empresa, cnpj, status
       FROM empresas
       ORDER BY nome_empresa ASC`
    );
    empresas = rowsEmp || [];
  } catch (err) {
    console.error('Erro ao listar empresas na hierarquia de geolocalizacao:', err?.message);
    try {
      const [rowsFallback] = await pool.query('SELECT id, nome_empresa FROM empresas ORDER BY nome_empresa ASC');
      empresas = rowsFallback || [];
    } catch {}
  }

  let unidades = [];
  try {
    const [rowsUnid] = await pool.query(
      `SELECT pu.id, pu.empresa_id, pu.nome_unidade, pu.endereco, e.nome_empresa,
              rg.latitude, rg.longitude
       FROM parametro_unidades pu
       LEFT JOIN empresas e ON e.id = pu.empresa_id
       LEFT JOIN ra_geolocalizacoes rg ON rg.unidade_id = pu.id AND rg.candidato_id IS NULL AND rg.ativo = 1
       ORDER BY pu.nome_unidade ASC`
    );
    unidades = rowsUnid || [];
  } catch (err) {
    console.error('Erro ao listar unidades na hierarquia de geolocalizacao:', err?.message);
    try {
      const [rowsUnidFallback] = await pool.query(
        `SELECT id, empresa_id, nome_unidade, endereco FROM parametro_unidades ORDER BY nome_unidade ASC`
      );
      unidades = rowsUnidFallback || [];
    } catch {}
  }

  let cooperados = [];
  try {
    const [rowsCoop] = await pool.query(
      `SELECT c.id, c.nome, c.cpf, c.matricula,
              COALESCE(rg.latitude, p.latitude, c.latitude) AS latitude,
              COALESCE(rg.longitude, p.longitude, c.longitude) AS longitude,
              COALESCE(a.empresa_id, pu.empresa_id) AS empresa_id,
              COALESCE(a.unidade_id, pv.unidade_id) AS unidade_id,
              a.id AS alocacao_id,
              COALESCE(pv.cargo, 'Cooperado') AS cargo,
              COALESCE(e.nome_empresa, '') AS nome_empresa,
              COALESCE(pu.nome_unidade, '') AS nome_unidade,
              COALESCE(p.status_adesao, 'homologado_100') AS status_adesao,
              p.homologado_em
       FROM ra_candidatos c
       LEFT JOIN (
         SELECT a1.* FROM ra_alocacoes a1 
         INNER JOIN (
           SELECT candidato_id, MAX(id) as max_id FROM ra_alocacoes GROUP BY candidato_id
         ) a2 ON a1.id = a2.max_id
       ) a ON a.candidato_id = c.id
       LEFT JOIN parametro_vagas pv ON pv.id = a.vaga_id
       LEFT JOIN parametro_unidades pu ON pu.id = COALESCE(a.unidade_id, pv.unidade_id)
       LEFT JOIN empresas e ON e.id = COALESCE(a.empresa_id, pu.empresa_id)
       LEFT JOIN ra_proposta_adesao p ON p.candidato_id = c.id
       LEFT JOIN ra_geolocalizacoes rg ON rg.candidato_id = c.id AND rg.ativo = 1
       WHERE (
         c.status = 1 
         OR (c.matricula IS NOT NULL AND c.matricula != '')
         OR p.status_adesao = 'homologado_100'
         OR p.homologado_em IS NOT NULL
         OR p.secao_atual > 0
         OR p.status_adesao = 'adesao_preenchida'
       )
       AND (p.status_adesao IS NULL OR p.status_adesao NOT IN ('declinada', 'recusada'))
       ORDER BY c.nome ASC`
    );
    cooperados = rowsCoop || [];
  } catch (err) {
    console.error('Erro ao listar cooperados na hierarquia de geolocalizacao:', err?.message);
    try {
      const [rowsCoopFallback] = await pool.query(
        `SELECT id, nome, cpf, matricula, latitude, longitude, status FROM ra_candidatos WHERE status = 1 ORDER BY nome ASC`
      );
      cooperados = rowsCoopFallback || [];
    } catch {}
  }

  // Vínculos do cooperado com clientes/locais (2026-12-03): todas as alocações ativas e os plantões lançados
  // nas Escalas (30 dias para trás, 60 para frente), e não só a última alocação. Quem tem escala num cliente
  // aparece na lista desse cliente para o bloqueio de geolocalização.
  try {
    const [vinc] = await pool.query(
      `SELECT candidato_id, empresa_id, unidade_id FROM ra_alocacoes WHERE status = 'ativa' AND empresa_id IS NOT NULL
       UNION
       SELECT s.candidato_id, COALESCE(s.empresa_id, p.empresa_id) AS empresa_id, s.unidade_id
         FROM supervisao_escalas s
         LEFT JOIN supervisao_pacientes p ON p.id = s.paciente_id
        WHERE s.status <> 'cancelada' AND COALESCE(s.empresa_id, p.empresa_id) IS NOT NULL
          AND s.data BETWEEN DATE_SUB(CURDATE(), INTERVAL 30 DAY) AND DATE_ADD(CURDATE(), INTERVAL 60 DAY)`
    );
    const porCand = new Map();
    for (const v of vinc) {
      const id = Number(v.candidato_id);
      if (!porCand.has(id)) porCand.set(id, []);
      porCand.get(id).push({ empresa_id: Number(v.empresa_id), unidade_id: v.unidade_id == null ? null : Number(v.unidade_id) });
    }
    cooperados = cooperados.map((c) => ({ ...c, vinculos: porCand.get(Number(c.id)) ?? [] }));
  } catch (err) {
    if (err?.code !== 'ER_NO_SUCH_TABLE') console.error('Erro ao listar vínculos dos cooperados na geolocalizacao:', err?.message);
  }

  return {
    empresas: empresas || [],
    unidades: unidades || [],
    cooperados: cooperados || [],
  };
}

export async function listarGeolocalizacoes({ busca, empresaId, unidadeId, candidatoId, bloqueio } = {}) {
  let sql = 'SELECT * FROM ra_geolocalizacoes WHERE ativo = 1';
  const params = [];
  if (empresaId) {
    sql += ' AND empresa_id = ?';
    params.push(Number(empresaId));
  }
  if (unidadeId) {
    sql += ' AND unidade_id = ?';
    params.push(Number(unidadeId));
  }
  if (candidatoId) {
    sql += ' AND candidato_id = ?';
    params.push(Number(candidatoId));
  }
  if (busca) {
    sql += ' AND (nome_local LIKE ? OR empresa_nome LIKE ? OR candidato_nome LIKE ? OR candidato_matricula LIKE ? OR endereco LIKE ?)';
    const like = `%${busca}%`;
    params.push(like, like, like, like, like);
  }
  if (bloqueio !== undefined && bloqueio !== '' && bloqueio !== 'todos') {
    sql += ' AND bloqueio_ativo = ?';
    params.push(bloqueio === 'ativos' ? 1 : 0);
  }
  sql += ' ORDER BY id DESC';
  const [rows] = await pool.query(sql, params);
  return rows;
}

export async function criarGeolocalizacao({
  empresa_id,
  empresa_nome,
  unidade_id,
  nome_local,
  candidato_id,
  candidato_nome,
  candidato_matricula,
  endereco,
  latitude,
  longitude,
  raio_metros,
  excecao,
  bloqueio_ativo,
  mensagem_bloqueio,
}) {
  const [res] = await pool.query(
    `INSERT INTO ra_geolocalizacoes
      (empresa_id, empresa_nome, unidade_id, nome_local, candidato_id, candidato_nome, candidato_matricula, endereco, latitude, longitude, raio_metros, excecao, bloqueio_ativo, mensagem_bloqueio)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      empresa_id || null,
      empresa_nome || null,
      unidade_id || null,
      nome_local,
      candidato_id || null,
      candidato_nome || null,
      candidato_matricula || null,
      endereco || null,
      latitude,
      longitude,
      Number(raio_metros) || 1000,
      excecao !== undefined ? (excecao ? 1 : 0) : 0,
      bloqueio_ativo !== undefined ? (bloqueio_ativo ? 1 : 0) : 1,
      mensagem_bloqueio || 'Para realizar a marcação é preciso estar no local de serviço.',
    ]
  );
  return res.insertId;
}

export async function atualizarGeolocalizacao(id, {
  empresa_id,
  empresa_nome,
  unidade_id,
  nome_local,
  candidato_id,
  candidato_nome,
  candidato_matricula,
  endereco,
  latitude,
  longitude,
  raio_metros,
  excecao,
  bloqueio_ativo,
  mensagem_bloqueio,
}) {
  await pool.query(
    `UPDATE ra_geolocalizacoes
     SET empresa_id = COALESCE(?, empresa_id),
         empresa_nome = COALESCE(?, empresa_nome),
         unidade_id = COALESCE(?, unidade_id),
         nome_local = ?,
         candidato_id = ?,
         candidato_nome = ?,
         candidato_matricula = ?,
         endereco = ?,
         latitude = ?,
         longitude = ?,
         raio_metros = ?,
         excecao = ?,
         bloqueio_ativo = ?,
         mensagem_bloqueio = ?
     WHERE id = ?`,
    [
      empresa_id || null,
      empresa_nome || null,
      unidade_id || null,
      nome_local,
      candidato_id || null,
      candidato_nome || null,
      candidato_matricula || null,
      endereco || null,
      latitude,
      longitude,
      Number(raio_metros) || 1000,
      excecao !== undefined ? (excecao ? 1 : 0) : 0,
      bloqueio_ativo ? 1 : 0,
      mensagem_bloqueio || 'Para realizar a marcação é preciso estar no local de serviço.',
      id,
    ]
  );
}

export async function alternarBloqueioGeolocalizacao(id, bloqueioAtivo) {
  await pool.query(
    `UPDATE ra_geolocalizacoes SET bloqueio_ativo = ? WHERE id = ?`,
    [bloqueioAtivo ? 1 : 0, id]
  );
}

export async function alternarExcecaoGeolocalizacao(id, excecao) {
  await pool.query(
    `UPDATE ra_geolocalizacoes SET excecao = ? WHERE id = ?`,
    [excecao ? 1 : 0, id]
  );
}

export async function excluirGeolocalizacao(id) {
  await pool.query(
    `UPDATE ra_geolocalizacoes SET ativo = 0 WHERE id = ?`,
    [id]
  );
}
