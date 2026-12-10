/**
 * Agenda integrada (QA 2026-12-09): evita conflito de horário entre compromissos da mesma pessoa,
 * nesta cooperativa e nas demais cooperativas do grupo, SEM expor os detalhes dos compromissos de
 * uma cooperativa para a outra (das outras só se sabe "ocupado").
 *
 * Pessoas envolvidas numa reunião: quem agendou (agendado_por_id) e o supervisor do cliente (empresas.supervisor_id).
 * Entre cooperativas a mesma pessoa é reconhecida pelo CPF ou, sem CPF, pelo e-mail do usuário.
 *
 * Outras cooperativas: variável AGENDA_COOPERATIVAS_INTEGRADAS com um JSON, por exemplo
 *   [{"nome":"DELTACOOPER","database":"conn0686_deltacooper","user":"conn0686_agenda","password":"..."},
 *    {"nome":"GOLDCOOPER","database":"conn0686_goldcooper","user":"...","password":"..."}]
 * (host/port padrão: os mesmos DB_HOST/DB_PORT). Basta um usuário MySQL com SELECT em `usuarios`,
 * `reunioes` e `empresas`. Sem a variável, só os conflitos desta cooperativa são verificados.
 */
import mysql from 'mysql2/promise';
import { pool } from '../config/database.js';

/** Reuniões não têm duração: cada compromisso ocupa esta janela (minutos) a partir do horário marcado. */
export const DURACAO_PADRAO_MIN = Math.max(15, Number(process.env.AGENDA_DURACAO_PADRAO_MIN) || 60);

const STATUS_LIVRES = ['cancelada', 'realizada'];

/** "2026-12-10T14:30" | "2026-12-10T14:30:00" | "2026-12-10 14:30:00" → "2026-12-10 14:30:00" */
export function normalizarDataHora(dataHora) {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(dataHora ?? '').trim());
  return m ? `${m[1]} ${m[2]}:${m[3]}:${m[4] ?? '00'}` : null;
}

const SQL_CONFLITO = `
  SELECT r.id, r.titulo, r.data_hora, r.agendado_por_id, e.supervisor_id, e.nome_empresa
  FROM reunioes r
  LEFT JOIN empresas e ON e.id = r.empresa_id
  WHERE LOWER(COALESCE(r.status, 'agendada')) NOT IN (${STATUS_LIVRES.map((s) => `'${s}'`).join(',')})
    AND ABS(TIMESTAMPDIFF(MINUTE, r.data_hora, ?)) < ?
    AND (r.agendado_por_id IN (?) OR e.supervisor_id IN (?))
    AND r.id <> ?
  ORDER BY r.data_hora ASC`;

async function buscarConflitos(conexao, dataHora, ids, ignorarId = 0) {
  if (!ids.length) return [];
  const [linhas] = await conexao.query(SQL_CONFLITO, [dataHora, DURACAO_PADRAO_MIN, ids, ids, Number(ignorarId) || 0]);
  return linhas;
}

// ── Outras cooperativas ──────────────────────────────────────────────────────

function lerCooperativasIntegradas() {
  const bruto = process.env.AGENDA_COOPERATIVAS_INTEGRADAS;
  if (!bruto) return [];
  try {
    const lista = JSON.parse(bruto);
    return (Array.isArray(lista) ? lista : [])
      .filter((c) => c && c.database && c.user)
      // Nunca consulta o próprio banco como se fosse "outra" cooperativa
      .filter((c) => c.database !== process.env.DB_NAME);
  } catch (e) {
    console.error('[agenda] AGENDA_COOPERATIVAS_INTEGRADAS não é um JSON válido:', e.message);
    return [];
  }
}

const POOLS_KEY = '__atesa_pools_agenda_integrada';
function poolDaCooperativa(c) {
  global[POOLS_KEY] ??= new Map();
  if (!global[POOLS_KEY].has(c.database)) {
    global[POOLS_KEY].set(c.database, mysql.createPool({
      host: c.host || process.env.DB_HOST,
      port: Number(c.port || process.env.DB_PORT || 3306),
      user: c.user,
      password: c.password ?? '',
      database: c.database,
      connectionLimit: 1,
      maxIdle: 0,
      idleTimeout: 3000,
      connectTimeout: 3000,
      dateStrings: true,
    }));
  }
  return global[POOLS_KEY].get(c.database);
}

/** Limita a espera pela outra cooperativa: se ela não responder, o agendamento segue (com aviso no log). */
function comTempoLimite(promessa, ms = 4000) {
  return Promise.race([promessa, new Promise((_, rej) => setTimeout(() => rej(new Error('tempo esgotado')), ms))]);
}

async function conflitosEmOutraCooperativa(c, dataHora, pessoas) {
  const cpfs = pessoas.map((p) => String(p.cpf || '').replace(/\D/g, '')).filter((cpf) => cpf.length === 11 && !/^0+$/.test(cpf));
  const emails = pessoas.map((p) => String(p.email || '').trim().toLowerCase()).filter(Boolean);
  if (!cpfs.length && !emails.length) return [];
  const remoto = poolDaCooperativa(c);
  const [usuarios] = await remoto.query(
    `SELECT id FROM usuarios
     WHERE ativo = 1 AND (${cpfs.length ? `REPLACE(REPLACE(cpf, '.', ''), '-', '') IN (?)` : '0'} OR ${emails.length ? 'LOWER(email) IN (?)' : '0'})`,
    [...(cpfs.length ? [cpfs] : []), ...(emails.length ? [emails] : [])]
  );
  const ids = usuarios.map((u) => u.id);
  // Só a existência importa: nenhum detalhe do compromisso da outra cooperativa sai daqui
  return (await buscarConflitos(remoto, dataHora, ids)).map((r) => ({ data_hora: r.data_hora }));
}

// ── Verificação usada pelas rotas ────────────────────────────────────────────

/**
 * Procura conflitos para uma reunião. Retorna null se o horário estiver livre ou
 * { mensagem, local?: boolean } descrevendo o primeiro conflito encontrado.
 */
export async function verificarConflitoAgenda({ dataHora, empresaId, agendadoPorId, ignorarReuniaoId = 0 }) {
  const quando = normalizarDataHora(dataHora);
  if (!quando) return null;

  const [[empresa]] = empresaId
    ? await pool.query('SELECT supervisor_id FROM empresas WHERE id = ?', [empresaId])
    : [[null]];
  const ids = [...new Set([Number(agendadoPorId) || 0, Number(empresa?.supervisor_id) || 0].filter(Boolean))];
  if (!ids.length) return null;

  const [pessoas] = await pool.query('SELECT id, nome, cpf, email FROM usuarios WHERE id IN (?)', [ids]);
  const nomeDe = (id) => pessoas.find((p) => p.id === id)?.nome ?? 'O responsável';

  // 1) Mesma cooperativa: pode mostrar o compromisso que conflita
  const locais = await buscarConflitos(pool, quando, ids, ignorarReuniaoId);
  if (locais.length) {
    const r = locais[0];
    const pessoaId = ids.find((id) => id === r.agendado_por_id || id === r.supervisor_id) ?? ids[0];
    const hora = String(r.data_hora).slice(11, 16);
    return {
      local: true,
      mensagem: `Conflito de horário: ${nomeDe(pessoaId)} já tem o compromisso "${r.titulo}"${r.nome_empresa ? ` (${r.nome_empresa})` : ''} às ${hora} deste dia. `
        + `Cada compromisso reserva ${DURACAO_PADRAO_MIN} minutos — escolha outro horário.`,
    };
  }

  // 2) Outras cooperativas: só "ocupado", sem detalhes
  for (const c of lerCooperativasIntegradas()) {
    for (const p of pessoas) {
      try {
        const externos = await comTempoLimite(conflitosEmOutraCooperativa(c, quando, [p]));
        if (externos.length) {
          return {
            local: false,
            mensagem: `Horário indisponível: ${p.nome} já tem um compromisso neste horário na agenda de outra cooperativa do grupo. `
              + 'Os detalhes não são exibidos — escolha outro horário.',
          };
        }
      } catch (e) {
        console.warn(`[agenda] Não foi possível consultar a agenda de ${c.nome || c.database}: ${e.message}`);
      }
    }
  }
  return null;
}

/**
 * Horários ocupados de um usuário nas outras cooperativas (sem detalhes), para exibir como "Ocupado" na agenda.
 * `de` e `ate` em YYYY-MM-DD.
 */
export async function listarOcupadosOutrasCooperativas(usuarioId, de, ate) {
  const [[pessoa]] = await pool.query('SELECT id, cpf, email FROM usuarios WHERE id = ?', [usuarioId]);
  if (!pessoa) return [];
  const ocupados = [];
  for (const c of lerCooperativasIntegradas()) {
    try {
      const remoto = poolDaCooperativa(c);
      const cpf = String(pessoa.cpf || '').replace(/\D/g, '');
      const email = String(pessoa.email || '').trim().toLowerCase();
      const [usuarios] = await comTempoLimite(remoto.query(
        `SELECT id FROM usuarios WHERE ativo = 1 AND ((? <> '' AND ? NOT REGEXP '^0+$' AND REPLACE(REPLACE(cpf, '.', ''), '-', '') = ?) OR (? <> '' AND LOWER(email) = ?))`,
        [cpf, cpf, cpf, email, email]
      ));
      const ids = usuarios.map((u) => u.id);
      if (!ids.length) continue;
      const [linhas] = await comTempoLimite(remoto.query(
        `SELECT r.data_hora FROM reunioes r LEFT JOIN empresas e ON e.id = r.empresa_id
         WHERE LOWER(COALESCE(r.status, 'agendada')) NOT IN (${STATUS_LIVRES.map((s) => `'${s}'`).join(',')})
           AND r.data_hora >= ? AND r.data_hora < DATE_ADD(?, INTERVAL 1 DAY)
           AND (r.agendado_por_id IN (?) OR e.supervisor_id IN (?))`,
        [de, ate, ids, ids]
      ));
      for (const l of linhas) ocupados.push({ inicio: l.data_hora, duracao_minutos: DURACAO_PADRAO_MIN });
    } catch (e) {
      console.warn(`[agenda] Não foi possível consultar a agenda de ${c.nome || c.database}: ${e.message}`);
    }
  }
  return ocupados.sort((a, b) => String(a.inicio).localeCompare(String(b.inicio)));
}
