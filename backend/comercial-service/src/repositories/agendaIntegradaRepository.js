/**
 * Agenda integrada (QA 2026-12-09; faixa início–término em 2026-12-15): evita conflito de horário entre compromissos da mesma pessoa,
 * nesta cooperativa e nas demais cooperativas do grupo, SEM expor os detalhes dos compromissos de
 * uma cooperativa para a outra (das outras só se sabe "ocupado").
 *
 * Conflito = sobreposição de faixas: um compromisso das 07:00 às 08:00 bloqueia qualquer outro que
 * invada essa faixa; os que terminam até 07:00 ou começam a partir de 08:00 são livres.
 * Compromisso sem término gravado (antigos, ou de cooperativa ainda sem a coluna) ocupa DURACAO_PADRAO_MIN.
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

/** Compromisso sem horário de término gravado ocupa esta janela (minutos) a partir do início. */
export const DURACAO_PADRAO_MIN = Math.max(15, Number(process.env.AGENDA_DURACAO_PADRAO_MIN) || 60);

const STATUS_LIVRES = ['cancelada', 'realizada'];

/** "2026-12-10T14:30" | "2026-12-10T14:30:00" | "2026-12-10 14:30:00" → "2026-12-10 14:30:00" */
export function normalizarDataHora(dataHora) {
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(dataHora ?? '').trim());
  return m ? `${m[1]} ${m[2]}:${m[3]}:${m[4] ?? '00'}` : null;
}

const pad = (n) => String(n).padStart(2, '0');

/** Soma minutos a "AAAA-MM-DD HH:MM:SS" (sem fuso: a agenda grava hora local). */
export function somarMinutos(dataHora, minutos) {
  const [d, h] = dataHora.split(' ');
  const [a, m, dia] = d.split('-').map(Number);
  const [hh, mm, ss] = h.split(':').map(Number);
  const t = new Date(Date.UTC(a, m - 1, dia, hh, mm + minutos, ss || 0));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())} ${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}:${pad(t.getUTCSeconds())}`;
}

/**
 * Faixa ocupada por um compromisso: { inicio, fim } normalizados.
 * Sem término (ou término inválido) → início + DURACAO_PADRAO_MIN. Término antes do início → null.
 */
export function faixaDoCompromisso(dataHora, dataHoraFim) {
  const inicio = normalizarDataHora(dataHora);
  if (!inicio) return null;
  const fimInformado = normalizarDataHora(dataHoraFim);
  if (fimInformado && fimInformado <= inicio) return null;
  return { inicio, fim: fimInformado ?? somarMinutos(inicio, DURACAO_PADRAO_MIN) };
}

/** Faixas se sobrepõem? Encostar (uma termina quando a outra começa) não é conflito. */
export function faixasSobrepostas(a, b) {
  return a.inicio < b.fim && b.inicio < a.fim;
}

const hhmm = (dataHora) => String(dataHora).slice(11, 16);

// Cooperativa que ainda não tem a coluna data_hora_fim: usa a duração padrão para os compromissos dela
const TEM_FIM_KEY = '__agenda_integrada_tem_fim';
async function temColunaFim(conexao, chave) {
  global[TEM_FIM_KEY] ??= new Map();
  const cache = global[TEM_FIM_KEY].get(chave);
  if (cache && (cache.valor || Date.now() - cache.em < 10 * 60 * 1000)) return cache.valor;
  let valor = false;
  try {
    const [cols] = await conexao.query("SHOW COLUMNS FROM reunioes LIKE 'data_hora_fim'");
    valor = cols.length > 0;
  } catch {
    valor = false;
  }
  global[TEM_FIM_KEY].set(chave, { valor, em: Date.now() });
  return valor;
}

async function buscarConflitos(conexao, chave, faixa, ids, ignorarId = 0) {
  if (!ids.length) return [];
  const comFim = await temColunaFim(conexao, chave);
  const fimSql = comFim
    ? `COALESCE(r.data_hora_fim, DATE_ADD(r.data_hora, INTERVAL ${DURACAO_PADRAO_MIN} MINUTE))`
    : `DATE_ADD(r.data_hora, INTERVAL ${DURACAO_PADRAO_MIN} MINUTE)`;
  const [linhas] = await conexao.query(
    `SELECT r.id, r.titulo, r.data_hora, ${fimSql} AS data_hora_fim, r.agendado_por_id, e.supervisor_id, e.nome_empresa
     FROM reunioes r
     LEFT JOIN empresas e ON e.id = r.empresa_id
     WHERE LOWER(COALESCE(r.status, 'agendada')) NOT IN (${STATUS_LIVRES.map((s) => `'${s}'`).join(',')})
       AND r.data_hora < ? AND ${fimSql} > ?
       AND (r.agendado_por_id IN (?) OR e.supervisor_id IN (?))
       AND r.id <> ?
     ORDER BY r.data_hora ASC`,
    [faixa.fim, faixa.inicio, ids, ids, Number(ignorarId) || 0]
  );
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

async function conflitosEmOutraCooperativa(c, faixa, pessoas) {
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
  return (await buscarConflitos(remoto, `remoto:${c.database}`, faixa, ids)).map((r) => ({ data_hora: r.data_hora, data_hora_fim: r.data_hora_fim }));
}

// ── Verificação usada pelas rotas ────────────────────────────────────────────

/**
 * Procura conflitos para uma reunião. Retorna null se o horário estiver livre ou
 * { mensagem, local?: boolean } descrevendo o primeiro conflito encontrado.
 */
export async function verificarConflitoAgenda({ dataHora, dataHoraFim, empresaId, agendadoPorId, ignorarReuniaoId = 0 }) {
  const faixa = faixaDoCompromisso(dataHora, dataHoraFim);
  if (!faixa) return null;

  const [[empresa]] = empresaId
    ? await pool.query('SELECT supervisor_id FROM empresas WHERE id = ?', [empresaId])
    : [[null]];
  const ids = [...new Set([Number(agendadoPorId) || 0, Number(empresa?.supervisor_id) || 0].filter(Boolean))];
  if (!ids.length) return null;

  const [pessoas] = await pool.query('SELECT id, nome, cpf, email FROM usuarios WHERE id IN (?)', [ids]);
  const nomeDe = (id) => pessoas.find((p) => p.id === id)?.nome ?? 'O responsável';

  // 1) Mesma cooperativa: pode mostrar o compromisso que conflita
  const locais = await buscarConflitos(pool, 'local', faixa, ids, ignorarReuniaoId);
  if (locais.length) {
    const r = locais[0];
    const pessoaId = ids.find((id) => id === r.agendado_por_id || id === r.supervisor_id) ?? ids[0];
    return {
      local: true,
      mensagem: `Conflito de horário: ${nomeDe(pessoaId)} já tem o compromisso "${r.titulo}"${r.nome_empresa ? ` (${r.nome_empresa})` : ''} das ${hhmm(r.data_hora)} às ${hhmm(r.data_hora_fim)} deste dia. `
        + `Escolha um horário que termine até as ${hhmm(r.data_hora)} ou comece a partir das ${hhmm(r.data_hora_fim)}.`,
    };
  }

  // 2) Outras cooperativas: só "ocupado", sem detalhes
  for (const c of lerCooperativasIntegradas()) {
    for (const p of pessoas) {
      try {
        const externos = await comTempoLimite(conflitosEmOutraCooperativa(c, faixa, [p]));
        if (externos.length) {
          const x = externos[0];
          return {
            local: false,
            mensagem: `Horário indisponível: ${p.nome} já tem outro compromisso das ${hhmm(x.data_hora)} às ${hhmm(x.data_hora_fim)} deste dia. `
              + `Escolha um horário que termine até as ${hhmm(x.data_hora)} ou comece a partir das ${hhmm(x.data_hora_fim)}.`,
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
      const comFim = await temColunaFim(remoto, `remoto:${c.database}`);
      const [linhas] = await comTempoLimite(remoto.query(
        `SELECT r.data_hora, ${comFim ? 'r.data_hora_fim' : 'NULL AS data_hora_fim'} FROM reunioes r LEFT JOIN empresas e ON e.id = r.empresa_id
         WHERE LOWER(COALESCE(r.status, 'agendada')) NOT IN (${STATUS_LIVRES.map((s) => `'${s}'`).join(',')})
           AND r.data_hora >= ? AND r.data_hora < DATE_ADD(?, INTERVAL 1 DAY)
           AND (r.agendado_por_id IN (?) OR e.supervisor_id IN (?))`,
        [de, ate, ids, ids]
      ));
      for (const l of linhas) {
        const faixa = faixaDoCompromisso(l.data_hora, l.data_hora_fim);
        if (!faixa) continue;
        const duracao = Math.round((new Date(faixa.fim.replace(' ', 'T') + 'Z') - new Date(faixa.inicio.replace(' ', 'T') + 'Z')) / 60000);
        ocupados.push({ inicio: faixa.inicio, fim: faixa.fim, duracao_minutos: duracao });
      }
    } catch (e) {
      console.warn(`[agenda] Não foi possível consultar a agenda de ${c.nome || c.database}: ${e.message}`);
    }
  }
  return ocupados.sort((a, b) => String(a.inicio).localeCompare(String(b.inicio)));
}
