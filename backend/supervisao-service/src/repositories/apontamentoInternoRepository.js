// Apontamento interno (2026-12-17): marcação de ponto pelo computador para os cooperados internos (sede).
// O horário de cada um (entrada, saída e retorno do almoço, fim do expediente), a liberação do menu e o
// gestor da área ficam no Cadastro de Usuários (tabela usuarios). As marcações ficam em apontamentos_internos,
// separadas dos apontamentos dos cooperados externos (não entram em escalas, apuração nem faturamento).
// O horário de cada marcação é o do servidor, no fuso de São Paulo: o relógio do computador não vale.
import { pool } from '../config/database.js';
import { horaParaMin, validarHorarioCadastro } from '../../../shared/src/horarioInterno.js';
import { STATUS_AJUSTE_DIA } from './ajustesDiaRepository.js';

export { horaParaMin, validarHorarioCadastro };

export function erro(status, mensagem) {
  return Object.assign(new Error(mensagem), { status });
}

export const TIPOS = ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'];
export const ROTULOS = {
  entrada: 'Entrada',
  saida_almoco: 'Saída para almoço',
  retorno_almoco: 'Retorno do almoço',
  saida: 'Fim do expediente',
};
/** Mesmas regras do App do Cooperado (frontend/src/pages/regrasJornadaApp.ts). */
export const ANTECEDENCIA_ENTRADA_MIN = 15;
export const PERMANENCIA_MINIMA_MIN = 60;
/** Jornada noturna aberta há mais que isso não recebe mais marcações pelo computador (só ajuste do gestor). */
const JORNADA_ABERTA_MAX_HORAS = 20;
const FUSO = 'America/Sao_Paulo';

// ── Estrutura ───────────────────────────────────────────────────────────────
let estrutura = null;
export function garantirEstruturaApontamentoInterno() {
  if (!estrutura) {
    estrutura = (async () => {
      const colunas = [
        'apontamento_interno TINYINT(1) NOT NULL DEFAULT 0',
        'horario_entrada TIME NULL',
        'horario_saida_almoco TIME NULL',
        'horario_retorno_almoco TIME NULL',
        'horario_saida TIME NULL',
        'gestor_apontamento_id INT NULL',
      ];
      for (const c of colunas) {
        try { await pool.query(`ALTER TABLE usuarios ADD COLUMN ${c}`); } catch { /* já existe */ }
      }
      await pool.query(`CREATE TABLE IF NOT EXISTS apontamentos_internos (
        id INT AUTO_INCREMENT PRIMARY KEY,
        usuario_id INT NOT NULL,
        data DATE NOT NULL,
        tipo ENUM('entrada','saida_almoco','retorno_almoco','saida') NOT NULL,
        horario DATETIME NOT NULL,
        origem ENUM('computador','ajuste') NOT NULL DEFAULT 'computador',
        registrado_por_id INT NULL,
        registrado_por_nome VARCHAR(150) NULL,
        ip VARCHAR(45) NULL,
        criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uk_ai_dia_tipo (usuario_id, data, tipo),
        INDEX idx_ai_data (data)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
      // Histórico imutável dos ajustes feitos pelo gestor, Raquel ou Edilaine (autor, perfil, antes/depois e motivo)
      await pool.query(`CREATE TABLE IF NOT EXISTS apontamentos_internos_historico (
        id INT AUTO_INCREMENT PRIMARY KEY,
        usuario_id INT NOT NULL,
        data DATE NOT NULL,
        antes JSON NULL,
        depois JSON NULL,
        motivo VARCHAR(500) NOT NULL,
        autor_id INT NULL,
        autor_nome VARCHAR(150) NULL,
        autor_perfil VARCHAR(40) NULL,
        criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_aih_usuario_data (usuario_id, data)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
      // Status do dia (Equipe → ajustes, 2026-12-23): mesma lista da tela Ajuste da Supervisão (Folga, DSR, DAR...)
      await pool.query(`CREATE TABLE IF NOT EXISTS apontamentos_internos_status (
        usuario_id INT NOT NULL,
        data DATE NOT NULL,
        status VARCHAR(40) NOT NULL,
        observacao VARCHAR(500) NULL,
        autor_id INT NULL,
        autor_nome VARCHAR(150) NULL,
        autor_perfil VARCHAR(40) NULL,
        atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (usuario_id, data)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
    })().catch((e) => { estrutura = null; throw e; });
  }
  return estrutura;
}

// ── Regras puras (testadas sem banco) ─────────────────────────────────────────
const pad = (n) => String(n).padStart(2, '0');

/** Data e hora atuais em São Paulo: { data: 'AAAA-MM-DD', hora: 'HH:MM:SS', dataHora: 'AAAA-MM-DD HH:MM:SS' }. */
export function agoraSaoPaulo(agora = new Date()) {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(agora).map((p) => [p.type, p.value])
  );
  const data = `${partes.year}-${partes.month}-${partes.day}`;
  const hora = `${partes.hour}:${partes.minute}:${partes.second}`;
  return { data, hora, dataHora: `${data} ${hora}` };
}

/** 'AAAA-MM-DD HH:MM:SS' (horário local, sem fuso) → milissegundos comparáveis entre si. */
export function dataHoraMs(valor) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(valor ?? ''));
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
}

export function somarDias(dataISO, dias) {
  const [a, m, d] = dataISO.split('-').map(Number);
  const dt = new Date(Date.UTC(a, m - 1, d + dias));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** Minutos previstos de trabalho pelo horário do cadastro (desconta o almoço). */
export function minutosPrevistos(horario) {
  if (!horario?.entrada || !horario?.saida) return null;
  let total = horaParaMin(horario.saida) - horaParaMin(horario.entrada);
  if (horario.saida_almoco && horario.retorno_almoco) total -= horaParaMin(horario.retorno_almoco) - horaParaMin(horario.saida_almoco);
  return total;
}

/**
 * Totais do dia a partir das marcações { entrada, saida_almoco, retorno_almoco, saida } ('AAAA-MM-DD HH:MM:SS').
 * Sem entrada ou sem saída o total fica null (dia incompleto). Almoço só desconta com saída e retorno.
 */
export function totaisDoDia(marcas, previstoMin) {
  const ms = (t) => (marcas?.[t] ? dataHoraMs(marcas[t]) : null);
  const e = ms('entrada'); const s = ms('saida');
  if (e === null || s === null || s <= e) return { totalMin: null, saldoMin: null };
  let total = (s - e) / 60000;
  const sa = ms('saida_almoco'); const ra = ms('retorno_almoco');
  if (sa !== null && ra !== null && ra > sa) total -= (ra - sa) / 60000;
  total = Math.round(total);
  return { totalMin: total, saldoMin: previstoMin == null ? null : total - previstoMin };
}

/**
 * Próxima marcação permitida, dadas as marcações já feitas na jornada (objeto tipo → horário).
 * Entrada → saída para almoço → retorno do almoço → fim do expediente, sem pular o almoço
 * (obrigatório, pedido da ATESA em 2026-12-17). Retorna a lista de tipos possíveis agora (vazia = encerrada).
 */
export function proximasMarcacoes(marcas = {}) {
  if (!marcas.entrada) return ['entrada'];
  if (marcas.saida) return [];
  if (!marcas.saida_almoco) return ['saida_almoco'];
  if (!marcas.retorno_almoco) return ['retorno_almoco'];
  return ['saida'];
}

/**
 * Verifica se a marcação `tipo` pode ser feita agora. Regras do App do Cooperado, sem a etapa de Aceite:
 * entrada liberada a partir de 15 min antes do horário de entrada do cadastro; fim do expediente só
 * depois de 60 min da entrada; saída e retorno do almoço na ordem. Devolve null (ok) ou a mensagem.
 */
export function motivoBloqueio(tipo, { marcas = {}, horario, agora }) {
  if (!TIPOS.includes(tipo)) return 'Tipo de marcação inválido.';
  const possiveis = proximasMarcacoes(marcas);
  if (!possiveis.includes(tipo)) {
    if (!possiveis.length) return 'O expediente de hoje já foi encerrado.';
    return `A próxima marcação é: ${possiveis.map((t) => ROTULOS[t]).join(' ou ')}.`;
  }
  const agoraMs = dataHoraMs(agora.dataHora);
  if (tipo === 'entrada' && horario?.entrada) {
    const liberadaMin = horaParaMin(horario.entrada) - ANTECEDENCIA_ENTRADA_MIN;
    const agoraMin = horaParaMin(agora.hora);
    if (agoraMin < liberadaMin) {
      const hh = pad(Math.floor(Math.max(liberadaMin, 0) / 60)); const mm = pad(Math.max(liberadaMin, 0) % 60);
      return `A entrada fica liberada a partir das ${hh}:${mm} (${ANTECEDENCIA_ENTRADA_MIN} min antes do seu horário).`;
    }
  }
  if (tipo === 'saida') {
    const minutos = (agoraMs - dataHoraMs(marcas.entrada)) / 60000;
    if (minutos < PERMANENCIA_MINIMA_MIN) {
      return `O fim do expediente só pode ser registrado ${PERMANENCIA_MINIMA_MIN} min depois da entrada (faltam ${Math.ceil(PERMANENCIA_MINIMA_MIN - minutos)} min).`;
    }
  }
  return null;
}

/** Quem pode ajustar as marcações de um cooperado interno: o gestor dele, Raquel, Edilaine e o Administrador. Ninguém ajusta as próprias (exceto o Administrador). */
export function podeAjustar({ solicitante, alvo, gerenteGeral, ehAdministrador }) {
  if (!alvo) return false;
  if (ehAdministrador) return true;
  if (Number(solicitante.id) === Number(alvo.id)) return false;
  if (gerenteGeral) return true;
  return Number(alvo.gestor_apontamento_id) === Number(solicitante.id);
}

// ── Banco ───────────────────────────────────────────────────────────────────
const hhmm = (t) => (t ? String(t).slice(0, 5) : null);

function horarioDe(u) {
  return {
    entrada: hhmm(u.horario_entrada), saida_almoco: hhmm(u.horario_saida_almoco),
    retorno_almoco: hhmm(u.horario_retorno_almoco), saida: hhmm(u.horario_saida),
  };
}

export async function obterUsuarioInterno(id) {
  await garantirEstruturaApontamentoInterno();
  const [[u]] = await pool.query(
    `SELECT u.id, u.nome, u.email, u.tipo_usuario, u.ativo, u.apontamento_interno,
            u.horario_entrada, u.horario_saida_almoco, u.horario_retorno_almoco, u.horario_saida,
            u.gestor_apontamento_id, g.nome AS gestor_nome
       FROM usuarios u LEFT JOIN usuarios g ON g.id = u.gestor_apontamento_id
      WHERE u.id = ?`,
    [Number(id)]
  );
  if (!u) return null;
  return { ...u, apontamento_interno: Boolean(u.apontamento_interno), horario: horarioDe(u) };
}

async function marcasDoDia(usuarioId, data) {
  const [linhas] = await pool.query(
    `SELECT tipo, horario, origem FROM apontamentos_internos WHERE usuario_id = ? AND data = ?`,
    [usuarioId, data]
  );
  const marcas = {}; const origens = {};
  for (const l of linhas) { marcas[l.tipo] = l.horario; origens[l.tipo] = l.origem; }
  return { marcas, origens };
}

/**
 * true = a jornada de ontem ainda recebe marcações hoje. O ciclo recomeça a cada dia, mesmo com o dia
 * anterior incompleto (pedido do Caio, 2026-12-23: o dia incompleto fica para ajuste do gestor). Só continua
 * se o horário do cadastro vira a noite (fim do expediente antes da entrada) e até 20 h após a entrada.
 */
export function continuaJornadaDeOntem(marcasOntem, horario, agora) {
  if (!marcasOntem?.entrada || marcasOntem.saida) return false;
  const viraNoite = horario?.entrada && horario?.saida && horaParaMin(horario.saida) < horaParaMin(horario.entrada);
  if (!viraNoite) return false;
  const horas = (dataHoraMs(agora.dataHora) - dataHoraMs(marcasOntem.entrada)) / 3600000;
  return horas <= JORNADA_ABERTA_MAX_HORAS;
}

/** Jornada em que a próxima marcação cai: a de ontem só em horário noturno ainda aberto; senão a de hoje. */
async function jornadaAtual(usuarioId, agora, horario) {
  const ontem = somarDias(agora.data, -1);
  const doOntem = await marcasDoDia(usuarioId, ontem);
  if (continuaJornadaDeOntem(doOntem.marcas, horario, agora)) return { data: ontem, ...doOntem };
  return { data: agora.data, ...(await marcasDoDia(usuarioId, agora.data)) };
}

/** Lista de usuários cujas marcações o solicitante pode ajustar. */
export async function listarEquipe(solicitante, { gerenteGeral, ehAdministrador }) {
  await garantirEstruturaApontamentoInterno();
  const todos = gerenteGeral || ehAdministrador;
  const [linhas] = await pool.query(
    `SELECT u.id, u.nome, u.tipo_usuario, u.ativo, u.horario_entrada, u.horario_saida_almoco,
            u.horario_retorno_almoco, u.horario_saida, u.gestor_apontamento_id, g.nome AS gestor_nome
       FROM usuarios u LEFT JOIN usuarios g ON g.id = u.gestor_apontamento_id
      WHERE u.apontamento_interno = 1 ${todos ? '' : 'AND u.gestor_apontamento_id = ?'}
      ORDER BY u.nome`,
    todos ? [] : [Number(solicitante.id)]
  );
  return linhas
    .filter((u) => ehAdministrador || Number(u.id) !== Number(solicitante.id))
    .map((u) => ({ id: u.id, nome: u.nome, ativo: Boolean(u.ativo), gestor_nome: u.gestor_nome, horario: horarioDe(u) }));
}

/** Contexto da tela: se o menu vale para o usuário, o horário, a jornada atual e se ele gerencia alguém. */
export async function contexto(solicitante, opcoes, agora = agoraSaoPaulo()) {
  const u = await obterUsuarioInterno(solicitante.id);
  const equipe = await listarEquipe(solicitante, opcoes);
  const podeGerenciar = equipe.length > 0 || opcoes.gerenteGeral || opcoes.ehAdministrador;
  const habilitado = Boolean(u?.apontamento_interno && u?.ativo);
  let jornada = null;
  if (habilitado) {
    const j = await jornadaAtual(u.id, agora, u.horario);
    const proximas = proximasMarcacoes(j.marcas).map((tipo) => ({
      tipo, rotulo: ROTULOS[tipo], bloqueio: motivoBloqueio(tipo, { marcas: j.marcas, horario: u.horario, agora }),
    }));
    jornada = { data: j.data, marcas: j.marcas, origens: j.origens, proximas };
  }
  return {
    agora: agora.dataHora,
    habilitado,
    horario: u?.horario ?? null,
    previstoMin: u ? minutosPrevistos(u.horario) : null,
    gestor_nome: u?.gestor_nome ?? null,
    jornada,
    podeGerenciar: Boolean(podeGerenciar),
    totalEquipe: equipe.length,
  };
}

/** Registra a marcação do próprio usuário com o horário do servidor. */
export async function marcar(solicitante, tipo, ip, agora = agoraSaoPaulo()) {
  const u = await obterUsuarioInterno(solicitante.id);
  if (!u?.apontamento_interno || !u.ativo) throw erro(403, 'O Apontamento não está liberado para o seu usuário. Fale com o administrador.');
  if (!u.horario.entrada || !u.horario.saida_almoco || !u.horario.retorno_almoco || !u.horario.saida) throw erro(400, 'Seu horário de trabalho ainda não foi configurado no Cadastro de Usuários.');
  const j = await jornadaAtual(u.id, agora, u.horario);
  const bloqueio = motivoBloqueio(tipo, { marcas: j.marcas, horario: u.horario, agora });
  if (bloqueio) throw erro(409, bloqueio);
  try {
    await pool.query(
      `INSERT INTO apontamentos_internos (usuario_id, data, tipo, horario, origem, registrado_por_id, registrado_por_nome, ip)
       VALUES (?, ?, ?, ?, 'computador', ?, ?, ?)`,
      [u.id, j.data, tipo, agora.dataHora, u.id, u.nome, ip || null]
    );
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw erro(409, `${ROTULOS[tipo]} já registrada nesta jornada.`);
    throw e;
  }
  return { ok: true, data: j.data, tipo, horario: agora.dataHora };
}

function validarMes(mes) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(mes ?? ''))) throw erro(400, 'Informe o mês no formato AAAA-MM.');
  return mes;
}

/** Dias do mês com as marcações, totais, saldo e a última observação (motivo do ajuste). */
export async function diasDoMes(usuarioId, mes) {
  validarMes(mes);
  const u = await obterUsuarioInterno(usuarioId);
  if (!u) throw erro(404, 'Usuário não encontrado.');
  const inicio = `${mes}-01`;
  const fim = somarDias(somarDias(inicio, 31).slice(0, 8) + '01', -1);
  const [marcacoes] = await pool.query(
    `SELECT DATE_FORMAT(data, '%Y-%m-%d') AS data, tipo, horario, origem
       FROM apontamentos_internos WHERE usuario_id = ? AND data BETWEEN ? AND ? ORDER BY data, horario`,
    [u.id, inicio, fim]
  );
  const [ajustes] = await pool.query(
    `SELECT DATE_FORMAT(data, '%Y-%m-%d') AS data, motivo, autor_nome, criado_em
       FROM apontamentos_internos_historico WHERE usuario_id = ? AND data BETWEEN ? AND ? ORDER BY id`,
    [u.id, inicio, fim]
  );
  const [statusLinhas] = await pool.query(
    `SELECT DATE_FORMAT(data, '%Y-%m-%d') AS data, status, observacao, autor_nome
       FROM apontamentos_internos_status WHERE usuario_id = ? AND data BETWEEN ? AND ?`,
    [u.id, inicio, fim]
  );
  const statusDia = new Map(statusLinhas.map((l) => [l.data, {
    valor: l.status, rotulo: STATUS_AJUSTE_DIA[l.status] ?? l.status, observacao: l.observacao, autor_nome: l.autor_nome,
  }]));
  const previstoMin = minutosPrevistos(u.horario);
  const porDia = new Map();
  for (const m of marcacoes) {
    if (!porDia.has(m.data)) porDia.set(m.data, { marcas: {}, ajustado: false });
    const d = porDia.get(m.data);
    d.marcas[m.tipo] = m.horario;
    if (m.origem === 'ajuste') d.ajustado = true;
  }
  const obs = new Map();
  for (const a of ajustes) obs.set(a.data, { motivo: a.motivo, autor_nome: a.autor_nome, em: a.criado_em });
  const dias = [];
  for (let data = inicio; data <= fim; data = somarDias(data, 1)) {
    const d = porDia.get(data) ?? { marcas: {}, ajustado: false };
    const { totalMin, saldoMin } = totaisDoDia(d.marcas, previstoMin);
    dias.push({
      data,
      marcas: d.marcas,
      ajustado: d.ajustado || obs.has(data),
      totalMin,
      saldoMin,
      incompleto: Boolean(d.marcas.entrada) && !d.marcas.saida,
      observacao: obs.get(data) ?? null,
      status: statusDia.get(data) ?? null,
    });
  }
  return {
    usuario: { id: u.id, nome: u.nome, gestor_nome: u.gestor_nome, horario: u.horario },
    previstoMin,
    dias,
    statusOpcoes: Object.entries(STATUS_AJUSTE_DIA).map(([valor, rotulo]) => ({ valor, rotulo })),
  };
}

/**
 * Ajuste do dia pelo gestor, Raquel, Edilaine ou Administrador: grava os 4 horários informados
 * ('HH:MM', vazio = remove) com motivo obrigatório e registra o antes/depois no histórico.
 * Fim do expediente antes da entrada = dia seguinte (virada da noite).
 */
export async function ajustarDia(alvoId, data, corpo, autor) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(data))) throw erro(400, 'Data inválida.');
  const motivo = String(corpo?.motivo ?? '').trim();
  if (motivo.length < 5) throw erro(400, 'Informe o motivo do ajuste (mínimo de 5 caracteres).');
  const alvo = await obterUsuarioInterno(alvoId);
  if (!alvo) throw erro(404, 'Usuário não encontrado.');

  const novos = {};
  for (const tipo of TIPOS) {
    const v = String(corpo?.[tipo] ?? '').trim();
    if (!v) continue;
    if (horaParaMin(v) === null) throw erro(400, `${ROTULOS[tipo]}: horário inválido (use HH:MM).`);
    novos[tipo] = v.length === 5 ? `${v}:00` : v;
  }
  if ((novos.saida_almoco && !novos.retorno_almoco) || (!novos.saida_almoco && novos.retorno_almoco)) {
    throw erro(400, 'Informe a saída e o retorno do almoço juntos.');
  }
  if (!novos.entrada && Object.keys(novos).length) throw erro(400, 'Informe a entrada para registrar os demais horários.');

  // Monta data/hora: o que vier antes da entrada pertence ao dia seguinte (jornada que vira a noite)
  const entradaMin = novos.entrada ? horaParaMin(novos.entrada) : null;
  const completos = {};
  for (const [tipo, hora] of Object.entries(novos)) {
    const dia = entradaMin !== null && horaParaMin(hora) < entradaMin ? somarDias(data, 1) : data;
    completos[tipo] = `${dia} ${hora}`;
  }
  const ordem = TIPOS.filter((t) => completos[t]).map((t) => dataHoraMs(completos[t]));
  if (ordem.some((v, i) => i > 0 && v <= ordem[i - 1])) {
    throw erro(400, 'Os horários devem seguir a ordem: entrada, saída para almoço, retorno, fim do expediente.');
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [antesLinhas] = await conn.query(
      `SELECT tipo, horario FROM apontamentos_internos WHERE usuario_id = ? AND data = ? FOR UPDATE`, [alvo.id, data]
    );
    const antes = Object.fromEntries(antesLinhas.map((l) => [l.tipo, l.horario]));
    for (const tipo of TIPOS) {
      if (!completos[tipo]) {
        await conn.query(`DELETE FROM apontamentos_internos WHERE usuario_id = ? AND data = ? AND tipo = ?`, [alvo.id, data, tipo]);
      } else if (antes[tipo] !== completos[tipo]) {
        await conn.query(
          `INSERT INTO apontamentos_internos (usuario_id, data, tipo, horario, origem, registrado_por_id, registrado_por_nome)
           VALUES (?, ?, ?, ?, 'ajuste', ?, ?)
           ON DUPLICATE KEY UPDATE horario = VALUES(horario), origem = 'ajuste',
             registrado_por_id = VALUES(registrado_por_id), registrado_por_nome = VALUES(registrado_por_nome)`,
          [alvo.id, data, tipo, completos[tipo], autor.id, autor.nome]
        );
      }
    }
    await conn.query(
      `INSERT INTO apontamentos_internos_historico (usuario_id, data, antes, depois, motivo, autor_id, autor_nome, autor_perfil)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [alvo.id, data, JSON.stringify(antes), JSON.stringify(completos), motivo.slice(0, 500), autor.id, autor.nome, autor.perfil]
    );
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  return { ok: true };
}

function validarDatas(datas) {
  const lista = [...new Set((Array.isArray(datas) ? datas : []).map(String))];
  if (!lista.length) throw erro(400, 'Selecione os dias.');
  if (lista.length > 62) throw erro(400, 'Selecione no máximo 62 dias por vez.');
  if (lista.some((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d))) throw erro(400, 'Data inválida.');
  return lista.sort();
}

const textoStatus = (s) => (s ? STATUS_AJUSTE_DIA[s] ?? s : 'sem status');

/**
 * Aplica um status (Folga, DSR, DAR, Licença...) aos dias selecionados de um cooperado interno, substituindo
 * o anterior. Não muda as marcações nem o saldo. Fica no histórico de ajustes com autor e observação.
 */
export async function aplicarStatusDias(alvoId, { datas, status, observacao } = {}, autor) {
  await garantirEstruturaApontamentoInterno();
  if (!STATUS_AJUSTE_DIA[status]) throw erro(400, 'Selecione o status do ajuste.');
  const dias = validarDatas(datas);
  const obs = String(observacao ?? '').trim().slice(0, 500) || null;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [antes] = await conn.query(
      `SELECT DATE_FORMAT(data, '%Y-%m-%d') AS data, status FROM apontamentos_internos_status WHERE usuario_id = ? AND data IN (?) FOR UPDATE`,
      [Number(alvoId), dias]
    );
    const anterior = new Map(antes.map((l) => [l.data, l.status]));
    await conn.query(
      `INSERT INTO apontamentos_internos_status (usuario_id, data, status, observacao, autor_id, autor_nome, autor_perfil) VALUES ?
       ON DUPLICATE KEY UPDATE status = VALUES(status), observacao = VALUES(observacao), autor_id = VALUES(autor_id),
         autor_nome = VALUES(autor_nome), autor_perfil = VALUES(autor_perfil)`,
      [dias.map((d) => [Number(alvoId), d, status, obs, autor.id ?? null, autor.nome ?? null, autor.perfil ?? null])]
    );
    await conn.query(
      `INSERT INTO apontamentos_internos_historico (usuario_id, data, antes, depois, motivo, autor_id, autor_nome, autor_perfil) VALUES ?`,
      [dias.map((d) => [Number(alvoId), d, JSON.stringify({ status: anterior.get(d) ?? null }), JSON.stringify({ status }),
        `Status: ${textoStatus(anterior.get(d))} → ${textoStatus(status)}${obs ? ` — ${obs}` : ''}`.slice(0, 500),
        autor.id ?? null, autor.nome ?? null, autor.perfil ?? null])]
    );
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  return { ok: true, dias: dias.length };
}

/** Remove o status dos dias selecionados (o dia volta a ser avaliado só pelas marcações). */
export async function removerStatusDias(alvoId, { datas } = {}, autor) {
  await garantirEstruturaApontamentoInterno();
  const dias = validarDatas(datas);
  const [antes] = await pool.query(
    `SELECT DATE_FORMAT(data, '%Y-%m-%d') AS data, status FROM apontamentos_internos_status WHERE usuario_id = ? AND data IN (?)`,
    [Number(alvoId), dias]
  );
  if (!antes.length) return { ok: true, dias: 0 };
  await pool.query('DELETE FROM apontamentos_internos_status WHERE usuario_id = ? AND data IN (?)', [Number(alvoId), antes.map((l) => l.data)]);
  await pool.query(
    `INSERT INTO apontamentos_internos_historico (usuario_id, data, antes, depois, motivo, autor_id, autor_nome, autor_perfil) VALUES ?`,
    [antes.map((l) => [Number(alvoId), l.data, JSON.stringify({ status: l.status }), JSON.stringify({ status: null }),
      `Status removido: ${textoStatus(l.status)}`, autor.id ?? null, autor.nome ?? null, autor.perfil ?? null])]
  );
  return { ok: true, dias: antes.length };
}

/** Histórico de ajustes de um cooperado interno no mês. */
export async function historicoDoMes(usuarioId, mes) {
  validarMes(mes);
  await garantirEstruturaApontamentoInterno();
  const [linhas] = await pool.query(
    `SELECT id, DATE_FORMAT(data, '%Y-%m-%d') AS data, antes, depois, motivo, autor_nome, autor_perfil, criado_em
       FROM apontamentos_internos_historico
      WHERE usuario_id = ? AND DATE_FORMAT(data, '%Y-%m') = ? ORDER BY id DESC`,
    [Number(usuarioId), mes]
  );
  const json = (v) => (typeof v === 'string' ? JSON.parse(v || '{}') : v || {});
  return linhas.map((l) => ({ ...l, antes: json(l.antes), depois: json(l.depois) }));
}
