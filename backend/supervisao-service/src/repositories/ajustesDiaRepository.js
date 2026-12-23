// ── Ajuste de apontamentos por dia (Monitoramento → Ajuste, 2026-12-03) ───────
// Pedido do cliente: tela para ajustar vários cooperados e dias de uma vez (folga, licença, DSR...),
// sem mexer no layout da aba Apontamentos. Cada cooperado tem no máximo um status por dia; aplicar de
// novo substitui, remover volta o dia ao normal. Toda mudança fica no histórico com autor e perfil.
// Efeito nos valores (regra da ATESA, 2026-12-22), aplicado na planilha de faturamento:
//  DSR e Folga entram no cálculo; Falta = "Não exerceu atividade", sem desconto; licenças não entram
//  no cálculo nem geram desconto; os demais status não mudam valores.
import { pool } from '../config/database.js';
import { exigirCompetenciaAberta } from './periodoFechado.js';
import { exigirEdicaoLiberada } from './fechamentoRepository.js';

export const STATUS_AJUSTE_DIA = {
  abonar: 'Abonar',
  ajuste_horario: 'Ajuste horário (cooperado não fez a marcação)',
  ago: 'AGO (Assembleia Geral Ordinária)',
  dar: 'DAR (Descanso Anual Remunerado)', // pedido do Caio, 2026-12-23; efeito nos valores a confirmar (hoje não muda valores)
  dsr: 'DSR',
  feriado: 'Feriado',
  folga: 'Folga',
  licenca_maternidade: 'Licença maternidade',
  nao_exerceu: 'Não exerceu atividade (falta)',
  licenca_medica: 'Licença médica',
  consulta_medica: 'Consulta médica',
};

const MAX_DIAS = 31 * 50;
const erro = (status, msg) => Object.assign(new Error(msg), { status });
const dataValida = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d)) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));

let inicializado = null;
function inicializar() {
  if (!inicializado) {
    inicializado = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS supervisao_ajustes_dia (
          id INT AUTO_INCREMENT PRIMARY KEY,
          candidato_id INT NOT NULL,
          data DATE NOT NULL,
          status VARCHAR(40) NOT NULL,
          observacao TEXT NULL,
          usuario_id INT NULL,
          usuario_nome VARCHAR(150) NULL,
          usuario_perfil VARCHAR(50) NULL,
          criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          UNIQUE KEY uk_sad_cand_data (candidato_id, data),
          INDEX idx_sad_data (data)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
      `);
      await pool.query(`
        CREATE TABLE IF NOT EXISTS supervisao_ajustes_dia_historico (
          id INT AUTO_INCREMENT PRIMARY KEY,
          candidato_id INT NOT NULL,
          data DATE NOT NULL,
          status_anterior VARCHAR(40) NULL,
          status_novo VARCHAR(40) NULL,
          observacao TEXT NULL,
          usuario_id INT NULL,
          usuario_nome VARCHAR(150) NULL,
          usuario_perfil VARCHAR(50) NULL,
          criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_sadh_cand_data (candidato_id, data)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
      `);
    })().catch((e) => { inicializado = null; throw e; });
  }
  return inicializado;
}

function intervaloCompetencia(competencia) {
  if (!/^\d{4}-\d{2}$/.test(String(competencia || ''))) throw erro(400, 'Informe o mês (AAAA-MM).');
  const [a, m] = competencia.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return { inicio: `${competencia}-01`, fim: `${competencia}-${String(ultimo).padStart(2, '0')}` };
}

/**
 * Vínculos cooperado × cliente no mês: alocação que vigora no período ou plantão na escala
 * (2026-12-08: quem está na escala aparece mesmo sem alocação vigente ou sem nenhum registro).
 * Sem a tabela de escalas (base antiga), só as alocações.
 */
const SQL_VINCULOS_ALOCACAO = `
  SELECT a.candidato_id, a.empresa_id FROM ra_alocacoes a
   WHERE a.data_inicio <= ? AND (a.data_fim IS NULL OR a.data_fim >= ?) AND a.status <> 'cancelada'`;
const SQL_VINCULOS_ESCALA = `
  SELECT s.candidato_id, COALESCE(s.empresa_id, a2.empresa_id) AS empresa_id
    FROM supervisao_escalas s LEFT JOIN ra_alocacoes a2 ON a2.id = s.alocacao_id
   WHERE s.data BETWEEN ? AND ? AND s.status <> 'cancelada'`;
const semTabela = (e) => e?.code === 'ER_NO_SUCH_TABLE';

/** Consulta sobre os vínculos do período: {{VINCULOS}} no SQL vira a subconsulta; parâmetros na ordem antes → vínculos → depois. */
async function consultarComVinculos(sql, antes, inicio, fim, depois) {
  try {
    return await pool.query(sql.replace('{{VINCULOS}}', `${SQL_VINCULOS_ALOCACAO} UNION ${SQL_VINCULOS_ESCALA}`),
      [...antes, fim, inicio, inicio, fim, ...depois]);
  } catch (e) {
    if (!semTabela(e)) throw e;
    return pool.query(sql.replace('{{VINCULOS}}', SQL_VINCULOS_ALOCACAO), [...antes, fim, inicio, ...depois]);
  }
}

/**
 * Cooperados da lista lateral: alocação no cliente (que vigora no mês) ou plantão na escala do mês,
 * dentro do escopo do usuário. escopo: Set de empresa_id (escopoSupervisao.js); null = todos.
 */
export async function listarCooperadosAjuste({ competencia, empresaId, busca } = {}, escopo = null) {
  await inicializar();
  const { inicio, fim } = intervaloCompetencia(competencia);
  if (escopo && !escopo.size) return [];
  let sql = `
    SELECT c.id, c.nome, c.matricula,
           GROUP_CONCAT(DISTINCT e.nome_empresa ORDER BY e.nome_empresa SEPARATOR ', ') AS clientes,
           (SELECT COUNT(*) FROM supervisao_ajustes_dia d WHERE d.candidato_id = c.id AND d.data BETWEEN ? AND ?) AS dias_ajustados
      FROM ({{VINCULOS}}) v
      JOIN ra_candidatos c ON c.id = v.candidato_id
      JOIN empresas e ON e.id = v.empresa_id
     WHERE 1 = 1`;
  const depois = [];
  if (escopo) { sql += ' AND v.empresa_id IN (?)'; depois.push([...escopo]); }
  if (empresaId) { sql += ' AND v.empresa_id = ?'; depois.push(Number(empresaId)); }
  if (busca && String(busca).trim()) {
    const t = `%${String(busca).trim()}%`;
    sql += ' AND (c.nome LIKE ? OR c.matricula LIKE ?)';
    depois.push(t, t);
  }
  sql += ' GROUP BY c.id, c.nome, c.matricula ORDER BY c.nome ASC LIMIT 500';
  const [rows] = await consultarComVinculos(sql, [inicio, fim], inicio, fim, depois);
  return rows.map((r) => ({ ...r, dias_ajustados: Number(r.dias_ajustados) || 0 }));
}

/** Status de cada dia e plantões previstos na escala do cooperado no mês. */
export async function obterDiasAjuste({ candidatoId, competencia } = {}) {
  await inicializar();
  const id = Number(candidatoId);
  if (!Number.isInteger(id) || id <= 0) throw erro(400, 'Cooperado não informado.');
  const { inicio, fim } = intervaloCompetencia(competencia);
  const [ajustes] = await pool.query(
    `SELECT DATE_FORMAT(data, '%Y-%m-%d') AS data, status, observacao, usuario_nome, usuario_perfil,
            DATE_FORMAT(atualizado_em, '%Y-%m-%d %H:%i:%s') AS atualizado_em
       FROM supervisao_ajustes_dia WHERE candidato_id = ? AND data BETWEEN ? AND ? ORDER BY data`,
    [id, inicio, fim]
  );
  let escalas = [];
  try {
    [escalas] = await pool.query(
      `SELECT DATE_FORMAT(s.data, '%Y-%m-%d') AS data, TIME_FORMAT(s.hora_inicio, '%H:%i') AS hora_inicio,
              TIME_FORMAT(s.hora_fim, '%H:%i') AS hora_fim, s.status, s.alocacao_id,
              COALESCE(s.empresa_id, a.empresa_id) AS empresa_id, e.nome_empresa,
              v.desconta_refeicao, v.tempo_refeicao, v.desconta_pausa, v.tempo_pausa
         FROM supervisao_escalas s
         LEFT JOIN ra_alocacoes a ON a.id = s.alocacao_id
         LEFT JOIN empresas e ON e.id = COALESCE(s.empresa_id, a.empresa_id)
         LEFT JOIN parametro_vagas v ON v.id = COALESCE(s.vaga_id, a.vaga_id)
        WHERE s.candidato_id = ? AND s.data BETWEEN ? AND ? AND s.status <> 'cancelada' ORDER BY s.data, s.hora_inicio`,
      [id, inicio, fim]
    );
  } catch { /* tabela de escalas ainda não criada */ }
  // Horário cadastrado na vaga das alocações do mês: base do Excedente/Atraso nos dias sem plantão na escala
  let alocacoes = [];
  try {
    [alocacoes] = await pool.query(
      `SELECT a.id AS alocacao_id, a.empresa_id, DATE_FORMAT(a.data_inicio, '%Y-%m-%d') AS data_inicio,
              DATE_FORMAT(a.data_fim, '%Y-%m-%d') AS data_fim, v.horario,
              v.desconta_refeicao, v.tempo_refeicao, v.desconta_pausa, v.tempo_pausa
         FROM ra_alocacoes a
         JOIN parametro_vagas v ON v.id = a.vaga_id
        WHERE a.candidato_id = ? AND a.status <> 'cancelada'
          AND (a.data_inicio IS NULL OR a.data_inicio <= ?)
          AND (a.data_fim IS NULL OR a.data_fim >= ?)
          AND v.horario IS NOT NULL AND v.horario <> ''
        ORDER BY a.data_inicio DESC, a.id DESC`,
      [id, fim, inicio]
    );
  } catch { /* parâmetros de vaga indisponíveis */ }
  return { ajustes, escalas, alocacoes };
}

/** Clientes do cooperado no período, por alocação ou escala (para o escopo e as travas de fechamento). */
async function clientesDoCooperadoNoPeriodo(candidatoId, inicio, fim) {
  const [rows] = await consultarComVinculos(
    `SELECT DISTINCT v.empresa_id FROM ({{VINCULOS}}) v WHERE v.candidato_id = ? AND v.empresa_id IS NOT NULL`,
    [], inicio, fim, [Number(candidatoId)]
  );
  return rows.map((r) => Number(r.empresa_id));
}

function validarLote({ candidatoIds, datas }) {
  const cands = [...new Set((Array.isArray(candidatoIds) ? candidatoIds : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  const dias = [...new Set((Array.isArray(datas) ? datas : []).map(String))].sort();
  if (!cands.length) throw erro(400, 'Selecione ao menos um cooperado.');
  if (!dias.length) throw erro(400, 'Selecione ao menos uma data.');
  if (dias.some((d) => !dataValida(d))) throw erro(400, 'Data inválida.');
  if (cands.length * dias.length > MAX_DIAS) throw erro(400, `Limite de ${MAX_DIAS} dias por ajuste. Reduza a seleção.`);
  return { cands, dias };
}

async function conferirTravas(cands, dias, usuario, escopo, acao) {
  const empresas = new Set();
  for (const c of cands) {
    const doCoop = await clientesDoCooperadoNoPeriodo(c, dias[0], dias[dias.length - 1]);
    if (escopo && !doCoop.some((e) => escopo.has(e))) {
      throw erro(403, 'Um dos cooperados selecionados não está em cliente da sua carteira de supervisão.');
    }
    doCoop.forEach((e) => empresas.add(e));
  }
  await exigirCompetenciaAberta(dias, acao);
  await exigirEdicaoLiberada({ empresaIds: [...empresas], datas: dias, usuario });
}

/** Aplica o status a cada cooperado × data selecionados (substitui o status anterior do dia). */
export async function aplicarAjusteLote(dados, usuario, escopo = null) {
  await inicializar();
  const { cands, dias } = validarLote(dados ?? {});
  const status = String(dados?.status || '');
  if (!STATUS_AJUSTE_DIA[status]) throw erro(400, 'Selecione o status do ajuste.');
  const observacao = String(dados?.observacao || '').trim() || null;
  await conferirTravas(cands, dias, usuario, escopo, 'ajustar apontamentos');

  const conexao = await pool.getConnection();
  try {
    await conexao.beginTransaction();
    const [anteriores] = await conexao.query(
      `SELECT candidato_id, DATE_FORMAT(data, '%Y-%m-%d') AS data, status FROM supervisao_ajustes_dia
        WHERE candidato_id IN (?) AND data IN (?) FOR UPDATE`,
      [cands, dias]
    );
    const antes = new Map(anteriores.map((r) => [`${r.candidato_id}|${r.data}`, r.status]));
    const linhas = [];
    const hist = [];
    for (const c of cands) {
      for (const d of dias) {
        linhas.push([c, d, status, observacao, usuario.id ?? null, usuario.nome ?? null, usuario.tipoUsuario ?? null]);
        hist.push([c, d, antes.get(`${c}|${d}`) ?? null, status, observacao, usuario.id ?? null, usuario.nome ?? null, usuario.tipoUsuario ?? null]);
      }
    }
    await conexao.query(
      `INSERT INTO supervisao_ajustes_dia (candidato_id, data, status, observacao, usuario_id, usuario_nome, usuario_perfil)
       VALUES ? ON DUPLICATE KEY UPDATE status = VALUES(status), observacao = VALUES(observacao),
         usuario_id = VALUES(usuario_id), usuario_nome = VALUES(usuario_nome), usuario_perfil = VALUES(usuario_perfil)`,
      [linhas]
    );
    await conexao.query(
      `INSERT INTO supervisao_ajustes_dia_historico
         (candidato_id, data, status_anterior, status_novo, observacao, usuario_id, usuario_nome, usuario_perfil) VALUES ?`,
      [hist]
    );
    await conexao.commit();
    return { ok: true, dias: linhas.length };
  } catch (e) {
    await conexao.rollback();
    throw e;
  } finally {
    conexao.release();
  }
}

/** Remove o status dos dias selecionados (o dia volta a ser avaliado pelos apontamentos). */
export async function removerAjusteLote(dados, usuario, escopo = null) {
  await inicializar();
  const { cands, dias } = validarLote(dados ?? {});
  await conferirTravas(cands, dias, usuario, escopo, 'remover ajustes de apontamentos');
  const conexao = await pool.getConnection();
  try {
    await conexao.beginTransaction();
    const [anteriores] = await conexao.query(
      `SELECT candidato_id, DATE_FORMAT(data, '%Y-%m-%d') AS data, status FROM supervisao_ajustes_dia
        WHERE candidato_id IN (?) AND data IN (?) FOR UPDATE`,
      [cands, dias]
    );
    if (anteriores.length) {
      await conexao.query(`DELETE FROM supervisao_ajustes_dia WHERE candidato_id IN (?) AND data IN (?)`, [cands, dias]);
      await conexao.query(
        `INSERT INTO supervisao_ajustes_dia_historico
           (candidato_id, data, status_anterior, status_novo, observacao, usuario_id, usuario_nome, usuario_perfil) VALUES ?`,
        [anteriores.map((r) => [r.candidato_id, r.data, r.status, null, 'Status removido', usuario.id ?? null, usuario.nome ?? null, usuario.tipoUsuario ?? null])]
      );
    }
    await conexao.commit();
    return { ok: true, removidos: anteriores.length };
  } catch (e) {
    await conexao.rollback();
    throw e;
  } finally {
    conexao.release();
  }
}
