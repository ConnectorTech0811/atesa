// Módulo Jurídico (2026-12-14): processos e prazos, contratos de clientes, notificações e ocorrências,
// e o dossiê do cooperado (somente leitura). Anexos e trilha de auditoria próprios, separados do Financeiro.
import crypto from 'crypto';
import { pool } from '../config/database.js';

export function erro(status, mensagem) {
  return Object.assign(new Error(mensagem), { status });
}

// ── Domínios ────────────────────────────────────────────────────────────────
export const TIPOS_PROCESSO = {
  trabalhista: 'Trabalhista', civel: 'Cível', tributario: 'Tributário', previdenciario: 'Previdenciário',
  administrativo: 'Administrativo', criminal: 'Criminal', outro: 'Outro',
};
export const POLOS = { passivo: 'ATESA é ré (polo passivo)', ativo: 'ATESA é autora (polo ativo)', terceiro: 'Terceiro interessado' };
export const RISCOS = { provavel: 'Provável', possivel: 'Possível', remoto: 'Remoto' };
export const STATUS_PROCESSO = { ativo: 'Em andamento', suspenso: 'Suspenso', acordo: 'Acordo', encerrado: 'Encerrado', arquivado: 'Arquivado' };
export const TIPOS_PRAZO = { prazo: 'Prazo processual', audiencia: 'Audiência', pericia: 'Perícia', reuniao: 'Reunião', resposta: 'Resposta a notificação', outro: 'Outro' };
export const STATUS_PRAZO = { pendente: 'Pendente', cumprido: 'Cumprido', cancelado: 'Cancelado' };
export const STATUS_CONTRATO = { minuta: 'Minuta', vigente: 'Vigente', em_renovacao: 'Em renovação', encerrado: 'Encerrado', rescindido: 'Rescindido' };
export const TIPOS_OCORRENCIA = {
  notificacao_recebida: 'Notificação recebida', notificacao_enviada: 'Notificação enviada', ocorrencia: 'Ocorrência',
  reclamacao: 'Reclamação', parecer: 'Parecer interno',
};
export const STATUS_OCORRENCIA = { aberta: 'Aberta', em_analise: 'Em análise', respondida: 'Respondida', encerrada: 'Encerrada' };
const ENTIDADES = ['processo', 'contrato', 'ocorrencia'];

const lista = (obj) => Object.keys(obj).map((k) => `'${k}'`).join(',');

// ── Estrutura ───────────────────────────────────────────────────────────────
let estrutura = null;
export function garantirEstruturaJuridico() {
  if (!estrutura) {
    estrutura = (async () => {
      const tabelas = [
        `CREATE TABLE IF NOT EXISTS juridico_processos (
          id INT AUTO_INCREMENT PRIMARY KEY,
          numero VARCHAR(40) NULL,
          tipo ENUM(${lista(TIPOS_PROCESSO)}) NOT NULL DEFAULT 'trabalhista',
          polo ENUM(${lista(POLOS)}) NOT NULL DEFAULT 'passivo',
          assunto VARCHAR(300) NOT NULL,
          parte_contraria VARCHAR(200) NULL,
          candidato_id INT NULL,
          empresa_id INT NULL,
          tribunal VARCHAR(120) NULL,
          vara VARCHAR(120) NULL,
          comarca VARCHAR(120) NULL,
          uf CHAR(2) NULL,
          fase VARCHAR(120) NULL,
          advogado VARCHAR(150) NULL,
          escritorio VARCHAR(150) NULL,
          valor_causa DECIMAL(14,2) NULL,
          valor_provisionado DECIMAL(14,2) NULL,
          valor_acordo DECIMAL(14,2) NULL,
          risco ENUM(${lista(RISCOS)}) NULL,
          status ENUM(${lista(STATUS_PROCESSO)}) NOT NULL DEFAULT 'ativo',
          data_distribuicao DATE NULL,
          data_encerramento DATE NULL,
          resultado TEXT NULL,
          observacoes TEXT NULL,
          criado_por_id INT NULL,
          criado_por_nome VARCHAR(150) NULL,
          criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          INDEX idx_jp_status (status),
          INDEX idx_jp_cand (candidato_id),
          INDEX idx_jp_emp (empresa_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS juridico_contratos (
          id INT AUTO_INCREMENT PRIMARY KEY,
          empresa_id INT NOT NULL,
          numero VARCHAR(60) NULL,
          objeto VARCHAR(300) NOT NULL,
          data_inicio DATE NULL,
          data_fim DATE NULL,
          renovacao_automatica TINYINT(1) NOT NULL DEFAULT 0,
          aviso_previo_dias INT NULL,
          indice_reajuste VARCHAR(60) NULL,
          data_reajuste DATE NULL,
          valor_mensal DECIMAL(14,2) NULL,
          status ENUM(${lista(STATUS_CONTRATO)}) NOT NULL DEFAULT 'vigente',
          responsavel VARCHAR(150) NULL,
          observacoes TEXT NULL,
          criado_por_id INT NULL,
          criado_por_nome VARCHAR(150) NULL,
          criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          INDEX idx_jc_emp (empresa_id),
          INDEX idx_jc_fim (data_fim)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS juridico_ocorrencias (
          id INT AUTO_INCREMENT PRIMARY KEY,
          tipo ENUM(${lista(TIPOS_OCORRENCIA)}) NOT NULL DEFAULT 'ocorrencia',
          titulo VARCHAR(200) NOT NULL,
          descricao TEXT NULL,
          data_ocorrencia DATE NULL,
          prazo_resposta DATE NULL,
          candidato_id INT NULL,
          empresa_id INT NULL,
          processo_id INT NULL,
          responsavel VARCHAR(150) NULL,
          status ENUM(${lista(STATUS_OCORRENCIA)}) NOT NULL DEFAULT 'aberta',
          conclusao TEXT NULL,
          criado_por_id INT NULL,
          criado_por_nome VARCHAR(150) NULL,
          criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          atualizado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
          INDEX idx_jo_status (status),
          INDEX idx_jo_cand (candidato_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS juridico_prazos (
          id INT AUTO_INCREMENT PRIMARY KEY,
          processo_id INT NULL,
          contrato_id INT NULL,
          ocorrencia_id INT NULL,
          tipo ENUM(${lista(TIPOS_PRAZO)}) NOT NULL DEFAULT 'prazo',
          titulo VARCHAR(200) NOT NULL,
          data_limite DATE NOT NULL,
          hora VARCHAR(5) NULL,
          local VARCHAR(200) NULL,
          responsavel VARCHAR(150) NULL,
          status ENUM(${lista(STATUS_PRAZO)}) NOT NULL DEFAULT 'pendente',
          observacao TEXT NULL,
          concluido_por_nome VARCHAR(150) NULL,
          concluido_em DATETIME NULL,
          criado_por_id INT NULL,
          criado_por_nome VARCHAR(150) NULL,
          criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_jpr_data (status, data_limite),
          INDEX idx_jpr_proc (processo_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS juridico_andamentos (
          id INT AUTO_INCREMENT PRIMARY KEY,
          entidade VARCHAR(20) NOT NULL,
          entidade_id INT NOT NULL,
          data DATE NOT NULL,
          descricao TEXT NOT NULL,
          usuario_id INT NULL,
          usuario_nome VARCHAR(150) NULL,
          criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_ja_ent (entidade, entidade_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS juridico_documentos (
          id INT AUTO_INCREMENT PRIMARY KEY,
          entidade VARCHAR(20) NOT NULL,
          entidade_id INT NOT NULL,
          descricao VARCHAR(200) NULL,
          nome_arquivo VARCHAR(255) NOT NULL,
          mime VARCHAR(120) NOT NULL,
          tamanho INT NOT NULL,
          sha256 CHAR(64) NOT NULL,
          conteudo LONGBLOB NOT NULL,
          enviado_por_id INT NULL,
          enviado_por_nome VARCHAR(150) NULL,
          criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_jd_ent (entidade, entidade_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
        `CREATE TABLE IF NOT EXISTS juridico_auditoria (
          id INT AUTO_INCREMENT PRIMARY KEY,
          entidade VARCHAR(20) NOT NULL,
          entidade_id INT NULL,
          acao VARCHAR(40) NOT NULL,
          detalhe TEXT NULL,
          usuario_id INT NULL,
          usuario_nome VARCHAR(150) NULL,
          usuario_perfil VARCHAR(40) NULL,
          ip VARCHAR(45) NULL,
          criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          INDEX idx_jau_ent (entidade, entidade_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
      ];
      for (const sql of tabelas) await pool.query(sql);
    })().catch((e) => { estrutura = null; throw e; });
  }
  return estrutura;
}

// ── Utilitários ─────────────────────────────────────────────────────────────
const txt = (v, max) => {
  const s = String(v ?? '').trim();
  return s ? s.slice(0, max) : null;
};
const idOuNull = (v) => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};
const dataOuNull = (v, rotulo) => {
  const s = String(v ?? '').trim();
  if (!s) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(`${s}T12:00:00`))) throw erro(400, `${rotulo}: data inválida.`);
  return s;
};
/** "1.234,56", "1234.56" ou número → número com 2 casas (null se vazio). */
export function valorOuNull(v, rotulo) {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  if (typeof v === 'number') return Math.round(v * 100) / 100;
  const s = String(v).trim().replace(/[R$\s]/g, '');
  const normal = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  const n = Number(normal);
  if (!Number.isFinite(n) || n < 0) throw erro(400, `${rotulo}: valor inválido.`);
  return Math.round(n * 100) / 100;
}
const opcao = (v, dominio, rotulo, padrao) => {
  const s = String(v ?? '').trim();
  if (!s) {
    if (padrao !== undefined) return padrao;
    throw erro(400, `Informe ${rotulo}.`);
  }
  if (!Object.hasOwn(dominio, s)) throw erro(400, `${rotulo}: opção inválida.`);
  return s;
};
const D = (col, alias = col) => `DATE_FORMAT(${col}, '%Y-%m-%d') AS ${alias}`;
const DH = (col, alias = col) => `DATE_FORMAT(${col}, '%Y-%m-%d %H:%i:%s') AS ${alias}`;

async function auditar(conn, entidade, entidadeId, acao, detalhe, usuario) {
  await (conn ?? pool).query(
    `INSERT INTO juridico_auditoria (entidade, entidade_id, acao, detalhe, usuario_id, usuario_nome, usuario_perfil, ip)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [entidade, entidadeId ?? null, acao, detalhe ? String(detalhe).slice(0, 4000) : null,
      usuario?.id ?? null, usuario?.nome ?? null, usuario?.perfil ?? null, usuario?.ip ?? null]
  );
}

/** Diferenças entre o registro antigo e o novo, para a trilha de auditoria. */
function diferencas(antes, depois) {
  return Object.keys(depois)
    .filter((k) => String(antes?.[k] ?? '') !== String(depois[k] ?? ''))
    .map((k) => `${k}: "${antes?.[k] ?? ''}" → "${depois[k] ?? ''}"`)
    .join('; ');
}

async function exigirCandidato(id) {
  if (!id) return;
  const [[c]] = await pool.query('SELECT id FROM ra_candidatos WHERE id = ?', [id]);
  if (!c) throw erro(400, 'Cooperado não encontrado.');
}
async function exigirEmpresa(id, obrigatorio = false) {
  if (!id) {
    if (obrigatorio) throw erro(400, 'Selecione o cliente.');
    return;
  }
  const [[e]] = await pool.query('SELECT id FROM empresas WHERE id = ?', [id]);
  if (!e) throw erro(400, 'Cliente não encontrado.');
}

// ── Opções e busca ──────────────────────────────────────────────────────────
export async function opcoesJuridico() {
  await garantirEstruturaJuridico();
  const [empresas] = await pool.query('SELECT id, nome_empresa FROM empresas ORDER BY nome_empresa ASC');
  return {
    empresas,
    tiposProcesso: TIPOS_PROCESSO, polos: POLOS, riscos: RISCOS, statusProcesso: STATUS_PROCESSO,
    tiposPrazo: TIPOS_PRAZO, statusPrazo: STATUS_PRAZO, statusContrato: STATUS_CONTRATO,
    tiposOcorrencia: TIPOS_OCORRENCIA, statusOcorrencia: STATUS_OCORRENCIA,
  };
}

/** Cooperados para vincular e para o dossiê. Internos só para quem pode vê-los. */
export async function buscarCooperados({ busca } = {}, podeVerInterno = false) {
  const termo = String(busca ?? '').trim();
  if (termo.length < 2) return [];
  const digitos = termo.replace(/\D/g, '');
  let sql = `SELECT id, nome, cpf, matricula, cooperativa, status, tipo_contratacao, inativado_em
               FROM ra_candidatos WHERE (nome LIKE ? OR matricula LIKE ?${digitos.length >= 3 ? ' OR cpf LIKE ?' : ''})`;
  const params = [`%${termo}%`, `%${termo}%`];
  if (digitos.length >= 3) params.push(`%${digitos}%`);
  if (!podeVerInterno) sql += " AND (tipo_contratacao IS NULL OR tipo_contratacao <> 'interno')";
  sql += ' ORDER BY nome ASC LIMIT 30';
  const [rows] = await pool.query(sql, params);
  return rows;
}

// ── Processos ───────────────────────────────────────────────────────────────
function dadosProcesso(d) {
  return {
    numero: txt(d.numero, 40),
    tipo: opcao(d.tipo, TIPOS_PROCESSO, 'o tipo de processo', 'trabalhista'),
    polo: opcao(d.polo, POLOS, 'o polo', 'passivo'),
    assunto: txt(d.assunto, 300),
    parte_contraria: txt(d.parte_contraria, 200),
    candidato_id: idOuNull(d.candidato_id),
    empresa_id: idOuNull(d.empresa_id),
    tribunal: txt(d.tribunal, 120),
    vara: txt(d.vara, 120),
    comarca: txt(d.comarca, 120),
    uf: txt(d.uf, 2)?.toUpperCase() ?? null,
    fase: txt(d.fase, 120),
    advogado: txt(d.advogado, 150),
    escritorio: txt(d.escritorio, 150),
    valor_causa: valorOuNull(d.valor_causa, 'Valor da causa'),
    valor_provisionado: valorOuNull(d.valor_provisionado, 'Valor provisionado'),
    valor_acordo: valorOuNull(d.valor_acordo, 'Valor do acordo/condenação'),
    risco: d.risco ? opcao(d.risco, RISCOS, 'o risco') : null,
    status: opcao(d.status, STATUS_PROCESSO, 'o status', 'ativo'),
    data_distribuicao: dataOuNull(d.data_distribuicao, 'Data de distribuição'),
    data_encerramento: dataOuNull(d.data_encerramento, 'Data de encerramento'),
    resultado: txt(d.resultado, 5000),
    observacoes: txt(d.observacoes, 5000),
  };
}

async function validarProcesso(p) {
  if (!p.assunto) throw erro(400, 'Informe o assunto do processo.');
  if (['encerrado', 'arquivado', 'acordo'].includes(p.status) && !p.data_encerramento) {
    throw erro(400, 'Informe a data de encerramento para processo encerrado, arquivado ou com acordo.');
  }
  await exigirCandidato(p.candidato_id);
  await exigirEmpresa(p.empresa_id);
}

const SELECT_PROCESSO = `
  SELECT p.*, ${D('p.data_distribuicao', 'data_distribuicao')}, ${D('p.data_encerramento', 'data_encerramento')},
         ${DH('p.criado_em', 'criado_em')}, ${DH('p.atualizado_em', 'atualizado_em')},
         c.nome AS cooperado_nome, c.matricula AS cooperado_matricula, e.nome_empresa,
         (SELECT DATE_FORMAT(MIN(z.data_limite), '%Y-%m-%d') FROM juridico_prazos z WHERE z.processo_id = p.id AND z.status = 'pendente') AS proximo_prazo,
         (SELECT COUNT(*) FROM juridico_prazos z WHERE z.processo_id = p.id AND z.status = 'pendente' AND z.data_limite < CURDATE()) AS prazos_vencidos
    FROM juridico_processos p
    LEFT JOIN ra_candidatos c ON c.id = p.candidato_id
    LEFT JOIN empresas e ON e.id = p.empresa_id`;

export async function listarProcessos({ status, tipo, busca, candidatoId, empresaId } = {}) {
  await garantirEstruturaJuridico();
  let sql = `${SELECT_PROCESSO} WHERE 1=1`;
  const params = [];
  if (status === 'abertos') sql += " AND p.status IN ('ativo','suspenso')";
  else if (status && STATUS_PROCESSO[status]) { sql += ' AND p.status = ?'; params.push(status); }
  if (tipo && TIPOS_PROCESSO[tipo]) { sql += ' AND p.tipo = ?'; params.push(tipo); }
  if (idOuNull(candidatoId)) { sql += ' AND p.candidato_id = ?'; params.push(idOuNull(candidatoId)); }
  if (idOuNull(empresaId)) { sql += ' AND p.empresa_id = ?'; params.push(idOuNull(empresaId)); }
  const termo = String(busca ?? '').trim();
  if (termo) {
    sql += ' AND (p.numero LIKE ? OR p.assunto LIKE ? OR p.parte_contraria LIKE ? OR c.nome LIKE ? OR e.nome_empresa LIKE ?)';
    params.push(...Array(5).fill(`%${termo}%`));
  }
  sql += ' ORDER BY (p.status IN (\'ativo\',\'suspenso\')) DESC, proximo_prazo IS NULL, proximo_prazo ASC, p.id DESC LIMIT 500';
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function obterProcessoSimples(id) {
  const [[p]] = await pool.query(`${SELECT_PROCESSO} WHERE p.id = ?`, [Number(id)]);
  if (!p) throw erro(404, 'Processo não encontrado.');
  return p;
}

export async function obterProcesso(id) {
  await garantirEstruturaJuridico();
  const processo = await obterProcessoSimples(id);
  const [prazos, andamentos, documentos, ocorrencias] = await Promise.all([
    listarPrazos({ processoId: processo.id, status: 'todos' }),
    listarAndamentos('processo', processo.id),
    listarDocumentos('processo', processo.id),
    pool.query(`SELECT id, tipo, titulo, status, ${D('data_ocorrencia')} FROM juridico_ocorrencias WHERE processo_id = ? ORDER BY id DESC`, [processo.id]).then(([r]) => r),
  ]);
  return { processo, prazos, andamentos, documentos, ocorrencias };
}

export async function criarProcesso(d, usuario) {
  await garantirEstruturaJuridico();
  const p = dadosProcesso(d);
  await validarProcesso(p);
  const campos = Object.keys(p);
  const [r] = await pool.query(
    `INSERT INTO juridico_processos (${campos.join(', ')}, criado_por_id, criado_por_nome) VALUES (${campos.map(() => '?').join(', ')}, ?, ?)`,
    [...campos.map((k) => p[k]), usuario?.id ?? null, usuario?.nome ?? null]
  );
  await auditar(null, 'processo', r.insertId, 'criacao', `${p.numero ?? 's/ nº'} · ${p.assunto}`, usuario);
  return obterProcessoSimples(r.insertId);
}

export async function atualizarProcesso(id, d, usuario) {
  await garantirEstruturaJuridico();
  const antes = await obterProcessoSimples(id);
  const p = dadosProcesso(d);
  await validarProcesso(p);
  const campos = Object.keys(p);
  await pool.query(`UPDATE juridico_processos SET ${campos.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...campos.map((k) => p[k]), antes.id]);
  const dif = diferencas(antes, p);
  if (dif) await auditar(null, 'processo', antes.id, 'alteracao', dif, usuario);
  return obterProcessoSimples(antes.id);
}

// ── Prazos e audiências ─────────────────────────────────────────────────────
const SELECT_PRAZO = `
  SELECT z.*, ${D('z.data_limite', 'data_limite')}, ${DH('z.concluido_em', 'concluido_em')}, ${DH('z.criado_em', 'criado_em')},
         DATEDIFF(z.data_limite, CURDATE()) AS dias_restantes,
         p.numero AS processo_numero, p.assunto AS processo_assunto,
         o.titulo AS ocorrencia_titulo,
         ct.objeto AS contrato_objeto, ec.nome_empresa AS contrato_empresa
    FROM juridico_prazos z
    LEFT JOIN juridico_processos p ON p.id = z.processo_id
    LEFT JOIN juridico_ocorrencias o ON o.id = z.ocorrencia_id
    LEFT JOIN juridico_contratos ct ON ct.id = z.contrato_id
    LEFT JOIN empresas ec ON ec.id = ct.empresa_id`;

export async function listarPrazos({ status = 'pendente', processoId, ocorrenciaId, contratoId, ate, tipo } = {}) {
  await garantirEstruturaJuridico();
  let sql = `${SELECT_PRAZO} WHERE 1=1`;
  const params = [];
  if (status && status !== 'todos') {
    if (status === 'vencidos') sql += " AND z.status = 'pendente' AND z.data_limite < CURDATE()";
    else { sql += ' AND z.status = ?'; params.push(opcao(status, STATUS_PRAZO, 'o status')); }
  }
  if (idOuNull(processoId)) { sql += ' AND z.processo_id = ?'; params.push(idOuNull(processoId)); }
  if (idOuNull(ocorrenciaId)) { sql += ' AND z.ocorrencia_id = ?'; params.push(idOuNull(ocorrenciaId)); }
  if (idOuNull(contratoId)) { sql += ' AND z.contrato_id = ?'; params.push(idOuNull(contratoId)); }
  if (tipo && TIPOS_PRAZO[tipo]) { sql += ' AND z.tipo = ?'; params.push(tipo); }
  if (ate) { sql += ' AND z.data_limite <= ?'; params.push(dataOuNull(ate, 'Até')); }
  sql += ' ORDER BY z.status = \'pendente\' DESC, z.data_limite ASC, z.hora ASC, z.id ASC LIMIT 1000';
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function obterPrazo(id) {
  const [[z]] = await pool.query(`${SELECT_PRAZO} WHERE z.id = ?`, [Number(id)]);
  if (!z) throw erro(404, 'Prazo não encontrado.');
  return z;
}

async function dadosPrazo(d) {
  const z = {
    processo_id: idOuNull(d.processo_id),
    contrato_id: idOuNull(d.contrato_id),
    ocorrencia_id: idOuNull(d.ocorrencia_id),
    tipo: opcao(d.tipo, TIPOS_PRAZO, 'o tipo', 'prazo'),
    titulo: txt(d.titulo, 200),
    data_limite: dataOuNull(d.data_limite, 'Data'),
    hora: txt(d.hora, 5),
    local: txt(d.local, 200),
    responsavel: txt(d.responsavel, 150),
    observacao: txt(d.observacao, 5000),
  };
  if (!z.titulo) throw erro(400, 'Informe a descrição do prazo.');
  if (!z.data_limite) throw erro(400, 'Informe a data do prazo.');
  if (z.hora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(z.hora)) throw erro(400, 'Hora inválida (use HH:MM).');
  if (z.processo_id) await obterProcessoSimples(z.processo_id);
  if (z.ocorrencia_id) await obterOcorrenciaSimples(z.ocorrencia_id);
  if (z.contrato_id) await obterContratoSimples(z.contrato_id);
  return z;
}

export async function criarPrazo(d, usuario) {
  await garantirEstruturaJuridico();
  const z = await dadosPrazo(d);
  const campos = Object.keys(z);
  const [r] = await pool.query(
    `INSERT INTO juridico_prazos (${campos.join(', ')}, criado_por_id, criado_por_nome) VALUES (${campos.map(() => '?').join(', ')}, ?, ?)`,
    [...campos.map((k) => z[k]), usuario?.id ?? null, usuario?.nome ?? null]
  );
  await auditar(null, 'prazo', r.insertId, 'criacao', `${TIPOS_PRAZO[z.tipo]} · ${z.titulo} · ${z.data_limite}`, usuario);
  return obterPrazo(r.insertId);
}

export async function atualizarPrazo(id, d, usuario) {
  await garantirEstruturaJuridico();
  const antes = await obterPrazo(id);
  if (antes.status !== 'pendente') throw erro(409, 'Prazo já concluído ou cancelado: reabra antes de alterar.');
  const z = await dadosPrazo(d);
  const campos = Object.keys(z);
  await pool.query(`UPDATE juridico_prazos SET ${campos.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...campos.map((k) => z[k]), antes.id]);
  const dif = diferencas(antes, z);
  if (dif) await auditar(null, 'prazo', antes.id, 'alteracao', dif, usuario);
  return obterPrazo(antes.id);
}

/** Marca o prazo como cumprido, cancelado ou reabre (pendente). Cancelar exige motivo. */
export async function mudarStatusPrazo(id, { status, observacao } = {}, usuario) {
  await garantirEstruturaJuridico();
  const antes = await obterPrazo(id);
  const novo = opcao(status, STATUS_PRAZO, 'o status');
  if (novo === antes.status) return antes;
  const obs = txt(observacao, 2000);
  if (novo === 'cancelado' && !obs) throw erro(400, 'Informe o motivo do cancelamento.');
  const concluido = novo !== 'pendente';
  await pool.query(
    `UPDATE juridico_prazos SET status = ?, concluido_por_nome = ?, concluido_em = ${concluido ? 'NOW()' : 'NULL'},
            observacao = CASE WHEN ? IS NULL THEN observacao ELSE CONCAT(COALESCE(CONCAT(observacao, '\n'), ''), ?) END
      WHERE id = ?`,
    [novo, concluido ? usuario?.nome ?? null : null, obs, obs, antes.id]
  );
  await auditar(null, 'prazo', antes.id, `status_${novo}`, obs, usuario);
  return obterPrazo(antes.id);
}

// ── Contratos ───────────────────────────────────────────────────────────────
const SELECT_CONTRATO = `
  SELECT ct.*, ${D('ct.data_inicio', 'data_inicio')}, ${D('ct.data_fim', 'data_fim')}, ${D('ct.data_reajuste', 'data_reajuste')},
         ${DH('ct.criado_em', 'criado_em')}, ${DH('ct.atualizado_em', 'atualizado_em')},
         e.nome_empresa, DATEDIFF(ct.data_fim, CURDATE()) AS dias_para_vencer,
         DATEDIFF(ct.data_reajuste, CURDATE()) AS dias_para_reajuste
    FROM juridico_contratos ct
    JOIN empresas e ON e.id = ct.empresa_id`;

function dadosContrato(d) {
  const c = {
    empresa_id: idOuNull(d.empresa_id),
    numero: txt(d.numero, 60),
    objeto: txt(d.objeto, 300),
    data_inicio: dataOuNull(d.data_inicio, 'Início da vigência'),
    data_fim: dataOuNull(d.data_fim, 'Fim da vigência'),
    renovacao_automatica: d.renovacao_automatica === true || d.renovacao_automatica === 1 || d.renovacao_automatica === '1' || d.renovacao_automatica === 'true' ? 1 : 0,
    aviso_previo_dias: d.aviso_previo_dias === '' || d.aviso_previo_dias == null ? null : Number(d.aviso_previo_dias),
    indice_reajuste: txt(d.indice_reajuste, 60),
    data_reajuste: dataOuNull(d.data_reajuste, 'Data do reajuste'),
    valor_mensal: valorOuNull(d.valor_mensal, 'Valor mensal'),
    status: opcao(d.status, STATUS_CONTRATO, 'o status', 'vigente'),
    responsavel: txt(d.responsavel, 150),
    observacoes: txt(d.observacoes, 5000),
  };
  if (c.aviso_previo_dias !== null && (!Number.isInteger(c.aviso_previo_dias) || c.aviso_previo_dias < 0 || c.aviso_previo_dias > 3650)) {
    throw erro(400, 'Aviso prévio: informe o número de dias.');
  }
  if (!c.objeto) throw erro(400, 'Informe o objeto do contrato.');
  if (c.data_inicio && c.data_fim && c.data_fim < c.data_inicio) throw erro(400, 'O fim da vigência é anterior ao início.');
  return c;
}

export async function listarContratos({ status, empresaId, busca, vencendoEm } = {}) {
  await garantirEstruturaJuridico();
  let sql = `${SELECT_CONTRATO} WHERE 1=1`;
  const params = [];
  if (status === 'ativos') sql += " AND ct.status IN ('vigente','em_renovacao','minuta')";
  else if (status && STATUS_CONTRATO[status]) { sql += ' AND ct.status = ?'; params.push(status); }
  if (idOuNull(empresaId)) { sql += ' AND ct.empresa_id = ?'; params.push(idOuNull(empresaId)); }
  if (Number(vencendoEm) > 0) { sql += ' AND ct.data_fim IS NOT NULL AND ct.data_fim <= DATE_ADD(CURDATE(), INTERVAL ? DAY)'; params.push(Number(vencendoEm)); }
  const termo = String(busca ?? '').trim();
  if (termo) { sql += ' AND (ct.numero LIKE ? OR ct.objeto LIKE ? OR e.nome_empresa LIKE ?)'; params.push(...Array(3).fill(`%${termo}%`)); }
  sql += ' ORDER BY ct.data_fim IS NULL, ct.data_fim ASC, e.nome_empresa ASC LIMIT 500';
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function obterContratoSimples(id) {
  const [[c]] = await pool.query(`${SELECT_CONTRATO} WHERE ct.id = ?`, [Number(id)]);
  if (!c) throw erro(404, 'Contrato não encontrado.');
  return c;
}

export async function obterContrato(id) {
  await garantirEstruturaJuridico();
  const contrato = await obterContratoSimples(id);
  const [prazos, andamentos, documentos] = await Promise.all([
    listarPrazos({ contratoId: contrato.id, status: 'todos' }),
    listarAndamentos('contrato', contrato.id),
    listarDocumentos('contrato', contrato.id),
  ]);
  return { contrato, prazos, andamentos, documentos };
}

export async function criarContrato(d, usuario) {
  await garantirEstruturaJuridico();
  const c = dadosContrato(d);
  await exigirEmpresa(c.empresa_id, true);
  const campos = Object.keys(c);
  const [r] = await pool.query(
    `INSERT INTO juridico_contratos (${campos.join(', ')}, criado_por_id, criado_por_nome) VALUES (${campos.map(() => '?').join(', ')}, ?, ?)`,
    [...campos.map((k) => c[k]), usuario?.id ?? null, usuario?.nome ?? null]
  );
  await auditar(null, 'contrato', r.insertId, 'criacao', `${c.numero ?? 's/ nº'} · ${c.objeto}`, usuario);
  return obterContratoSimples(r.insertId);
}

export async function atualizarContrato(id, d, usuario) {
  await garantirEstruturaJuridico();
  const antes = await obterContratoSimples(id);
  const c = dadosContrato(d);
  await exigirEmpresa(c.empresa_id, true);
  const campos = Object.keys(c);
  await pool.query(`UPDATE juridico_contratos SET ${campos.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...campos.map((k) => c[k]), antes.id]);
  const dif = diferencas(antes, c);
  if (dif) await auditar(null, 'contrato', antes.id, 'alteracao', dif, usuario);
  return obterContratoSimples(antes.id);
}

// ── Notificações e ocorrências ──────────────────────────────────────────────
const SELECT_OCORRENCIA = `
  SELECT o.*, ${D('o.data_ocorrencia', 'data_ocorrencia')}, ${D('o.prazo_resposta', 'prazo_resposta')},
         ${DH('o.criado_em', 'criado_em')}, ${DH('o.atualizado_em', 'atualizado_em')},
         DATEDIFF(o.prazo_resposta, CURDATE()) AS dias_para_resposta,
         c.nome AS cooperado_nome, c.matricula AS cooperado_matricula, e.nome_empresa,
         p.numero AS processo_numero, p.assunto AS processo_assunto
    FROM juridico_ocorrencias o
    LEFT JOIN ra_candidatos c ON c.id = o.candidato_id
    LEFT JOIN empresas e ON e.id = o.empresa_id
    LEFT JOIN juridico_processos p ON p.id = o.processo_id`;

async function dadosOcorrencia(d) {
  const o = {
    tipo: opcao(d.tipo, TIPOS_OCORRENCIA, 'o tipo', 'ocorrencia'),
    titulo: txt(d.titulo, 200),
    descricao: txt(d.descricao, 10000),
    data_ocorrencia: dataOuNull(d.data_ocorrencia, 'Data'),
    prazo_resposta: dataOuNull(d.prazo_resposta, 'Prazo de resposta'),
    candidato_id: idOuNull(d.candidato_id),
    empresa_id: idOuNull(d.empresa_id),
    processo_id: idOuNull(d.processo_id),
    responsavel: txt(d.responsavel, 150),
    status: opcao(d.status, STATUS_OCORRENCIA, 'o status', 'aberta'),
    conclusao: txt(d.conclusao, 10000),
  };
  if (!o.titulo) throw erro(400, 'Informe o título.');
  if (o.status === 'encerrada' && !o.conclusao) throw erro(400, 'Informe a conclusão para encerrar.');
  await exigirCandidato(o.candidato_id);
  await exigirEmpresa(o.empresa_id);
  if (o.processo_id) await obterProcessoSimples(o.processo_id);
  return o;
}

export async function listarOcorrencias({ status, tipo, busca, candidatoId, empresaId } = {}) {
  await garantirEstruturaJuridico();
  let sql = `${SELECT_OCORRENCIA} WHERE 1=1`;
  const params = [];
  if (status === 'abertas') sql += " AND o.status IN ('aberta','em_analise')";
  else if (status && STATUS_OCORRENCIA[status]) { sql += ' AND o.status = ?'; params.push(status); }
  if (tipo && TIPOS_OCORRENCIA[tipo]) { sql += ' AND o.tipo = ?'; params.push(tipo); }
  if (idOuNull(candidatoId)) { sql += ' AND o.candidato_id = ?'; params.push(idOuNull(candidatoId)); }
  if (idOuNull(empresaId)) { sql += ' AND o.empresa_id = ?'; params.push(idOuNull(empresaId)); }
  const termo = String(busca ?? '').trim();
  if (termo) { sql += ' AND (o.titulo LIKE ? OR o.descricao LIKE ? OR c.nome LIKE ? OR e.nome_empresa LIKE ?)'; params.push(...Array(4).fill(`%${termo}%`)); }
  sql += " ORDER BY o.status IN ('aberta','em_analise') DESC, o.prazo_resposta IS NULL, o.prazo_resposta ASC, o.id DESC LIMIT 500";
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function obterOcorrenciaSimples(id) {
  const [[o]] = await pool.query(`${SELECT_OCORRENCIA} WHERE o.id = ?`, [Number(id)]);
  if (!o) throw erro(404, 'Registro não encontrado.');
  return o;
}

export async function obterOcorrencia(id) {
  await garantirEstruturaJuridico();
  const ocorrencia = await obterOcorrenciaSimples(id);
  const [prazos, andamentos, documentos] = await Promise.all([
    listarPrazos({ ocorrenciaId: ocorrencia.id, status: 'todos' }),
    listarAndamentos('ocorrencia', ocorrencia.id),
    listarDocumentos('ocorrencia', ocorrencia.id),
  ]);
  return { ocorrencia, prazos, andamentos, documentos };
}

export async function criarOcorrencia(d, usuario) {
  await garantirEstruturaJuridico();
  const o = await dadosOcorrencia(d);
  const campos = Object.keys(o);
  const [r] = await pool.query(
    `INSERT INTO juridico_ocorrencias (${campos.join(', ')}, criado_por_id, criado_por_nome) VALUES (${campos.map(() => '?').join(', ')}, ?, ?)`,
    [...campos.map((k) => o[k]), usuario?.id ?? null, usuario?.nome ?? null]
  );
  await auditar(null, 'ocorrencia', r.insertId, 'criacao', `${TIPOS_OCORRENCIA[o.tipo]} · ${o.titulo}`, usuario);
  return obterOcorrenciaSimples(r.insertId);
}

export async function atualizarOcorrencia(id, d, usuario) {
  await garantirEstruturaJuridico();
  const antes = await obterOcorrenciaSimples(id);
  const o = await dadosOcorrencia(d);
  const campos = Object.keys(o);
  await pool.query(`UPDATE juridico_ocorrencias SET ${campos.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...campos.map((k) => o[k]), antes.id]);
  const dif = diferencas(antes, o);
  if (dif) await auditar(null, 'ocorrencia', antes.id, 'alteracao', dif, usuario);
  return obterOcorrenciaSimples(antes.id);
}

// ── Andamentos (histórico de processos, contratos e ocorrências) ────────────
async function exigirEntidade(entidade, id) {
  if (!ENTIDADES.includes(entidade)) throw erro(400, 'Registro inválido.');
  if (entidade === 'processo') return obterProcessoSimples(id);
  if (entidade === 'contrato') return obterContratoSimples(id);
  return obterOcorrenciaSimples(id);
}

export async function listarAndamentos(entidade, id) {
  const [rows] = await pool.query(
    `SELECT id, ${D('data')}, descricao, usuario_nome, ${DH('criado_em')} FROM juridico_andamentos
      WHERE entidade = ? AND entidade_id = ? ORDER BY data DESC, id DESC`,
    [entidade, Number(id)]
  );
  return rows;
}

export async function adicionarAndamento(entidade, id, d, usuario) {
  await garantirEstruturaJuridico();
  const alvo = await exigirEntidade(entidade, id);
  const descricao = txt(d?.descricao, 10000);
  if (!descricao) throw erro(400, 'Descreva o andamento.');
  const data = dataOuNull(d?.data, 'Data') ?? new Date().toISOString().slice(0, 10);
  const [r] = await pool.query(
    'INSERT INTO juridico_andamentos (entidade, entidade_id, data, descricao, usuario_id, usuario_nome) VALUES (?, ?, ?, ?, ?, ?)',
    [entidade, alvo.id, data, descricao, usuario?.id ?? null, usuario?.nome ?? null]
  );
  await auditar(null, entidade, alvo.id, 'andamento', descricao.slice(0, 300), usuario);
  return { id: r.insertId };
}

// ── Anexos ──────────────────────────────────────────────────────────────────
export const TAMANHO_MAXIMO_ANEXO = 3 * 1024 * 1024; // base64 cabe no limite de 4,5 MB da Vercel
const MIMES = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', txt: 'text/plain',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  eml: 'message/rfc822', msg: 'application/vnd.ms-outlook',
};

export function decodificarAnexo({ nomeArquivo, conteudoBase64 } = {}) {
  const nome = String(nomeArquivo || '').trim().replace(/[\\/]/g, '_').slice(0, 255);
  if (!nome) throw erro(400, 'Selecione o arquivo.');
  const ext = (nome.split('.').pop() || '').toLowerCase();
  if (!MIMES[ext]) throw erro(400, `Tipo de arquivo não aceito. Use: ${Object.keys(MIMES).join(', ')}.`);
  const b64 = String(conteudoBase64 || '').replace(/^data:[^;]+;base64,/, '');
  if (!b64 || !/^[A-Za-z0-9+/=\s]+$/.test(b64)) throw erro(400, 'Conteúdo do arquivo inválido.');
  const buffer = Buffer.from(b64, 'base64');
  if (!buffer.length) throw erro(400, 'O arquivo está vazio.');
  if (buffer.length > TAMANHO_MAXIMO_ANEXO) throw erro(400, 'Arquivo maior que 3 MB.');
  if (ext === 'pdf' && buffer.subarray(0, 5).toString('latin1') !== '%PDF-') throw erro(400, 'O arquivo não é um PDF válido.');
  return { nome, mime: MIMES[ext], buffer, sha256: crypto.createHash('sha256').update(buffer).digest('hex') };
}

export async function listarDocumentos(entidade, id) {
  const [rows] = await pool.query(
    `SELECT id, entidade, entidade_id, descricao, nome_arquivo, mime, tamanho, enviado_por_nome, ${DH('criado_em')}
       FROM juridico_documentos WHERE entidade = ? AND entidade_id = ? ORDER BY id DESC`,
    [entidade, Number(id)]
  );
  return rows;
}

export async function anexarDocumento(entidade, id, d, usuario) {
  await garantirEstruturaJuridico();
  const alvo = await exigirEntidade(entidade, id);
  const arquivo = decodificarAnexo(d?.arquivo ?? d);
  const [[dup]] = await pool.query(
    'SELECT id FROM juridico_documentos WHERE entidade = ? AND entidade_id = ? AND sha256 = ?',
    [entidade, alvo.id, arquivo.sha256]
  );
  if (dup) throw erro(409, 'Este arquivo já está anexado a este registro.');
  const [r] = await pool.query(
    `INSERT INTO juridico_documentos (entidade, entidade_id, descricao, nome_arquivo, mime, tamanho, sha256, conteudo, enviado_por_id, enviado_por_nome)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [entidade, alvo.id, txt(d?.descricao, 200), arquivo.nome, arquivo.mime, arquivo.buffer.length, arquivo.sha256, arquivo.buffer,
      usuario?.id ?? null, usuario?.nome ?? null]
  );
  await auditar(null, entidade, alvo.id, 'anexo', arquivo.nome, usuario);
  return { id: r.insertId, nome_arquivo: arquivo.nome };
}

export async function obterConteudoDocumento(id) {
  await garantirEstruturaJuridico();
  const [[doc]] = await pool.query('SELECT * FROM juridico_documentos WHERE id = ?', [Number(id)]);
  if (!doc) throw erro(404, 'Documento não encontrado.');
  return doc;
}

export async function registrarDownload(doc, usuario) {
  await auditar(null, doc.entidade, doc.entidade_id, 'download', doc.nome_arquivo, usuario);
}

// ── Painel ──────────────────────────────────────────────────────────────────
export async function painelJuridico() {
  await garantirEstruturaJuridico();
  const [[[proc]], [[contr]], [[ocor]], [[prz]], proximos, vencendo, ocorrencias] = await Promise.all([
    pool.query(`SELECT SUM(status IN ('ativo','suspenso')) AS abertos,
                       SUM(status IN ('ativo','suspenso') AND tipo = 'trabalhista') AS trabalhistas,
                       COALESCE(SUM(CASE WHEN status IN ('ativo','suspenso') THEN valor_causa END), 0) AS valor_causa,
                       COALESCE(SUM(CASE WHEN status IN ('ativo','suspenso') THEN valor_provisionado END), 0) AS valor_provisionado,
                       SUM(status IN ('ativo','suspenso') AND risco = 'provavel') AS risco_provavel
                  FROM juridico_processos`),
    pool.query(`SELECT SUM(status IN ('vigente','em_renovacao')) AS vigentes,
                       SUM(status IN ('vigente','em_renovacao') AND data_fim IS NOT NULL AND data_fim <= DATE_ADD(CURDATE(), INTERVAL 60 DAY)) AS vencendo,
                       SUM(status IN ('vigente','em_renovacao') AND data_fim IS NOT NULL AND data_fim < CURDATE()) AS vencidos
                  FROM juridico_contratos`),
    pool.query(`SELECT SUM(status IN ('aberta','em_analise')) AS abertas,
                       SUM(status IN ('aberta','em_analise') AND prazo_resposta IS NOT NULL AND prazo_resposta < CURDATE()) AS atrasadas
                  FROM juridico_ocorrencias`),
    pool.query(`SELECT SUM(status = 'pendente' AND data_limite < CURDATE()) AS vencidos,
                       SUM(status = 'pendente' AND data_limite BETWEEN CURDATE() AND DATE_ADD(CURDATE(), INTERVAL 7 DAY)) AS semana
                  FROM juridico_prazos`),
    listarPrazos({ status: 'pendente', ate: new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10) }),
    listarContratos({ status: 'ativos', vencendoEm: 60 }),
    listarOcorrencias({ status: 'abertas' }),
  ]);
  const n = (v) => Number(v) || 0;
  return {
    processos: { abertos: n(proc.abertos), trabalhistas: n(proc.trabalhistas), valor_causa: n(proc.valor_causa), valor_provisionado: n(proc.valor_provisionado), risco_provavel: n(proc.risco_provavel) },
    contratos: { vigentes: n(contr.vigentes), vencendo: n(contr.vencendo), vencidos: n(contr.vencidos) },
    ocorrencias: { abertas: n(ocor.abertas), atrasadas: n(ocor.atrasadas) },
    prazos: { vencidos: n(prz.vencidos), semana: n(prz.semana) },
    proximosPrazos: proximos.slice(0, 50),
    contratosVencendo: vencendo.slice(0, 30),
    ocorrenciasAbertas: ocorrencias.filter((o) => o.prazo_resposta).slice(0, 30),
  };
}

// ── Dossiê do cooperado (somente leitura) ───────────────────────────────────
/** Reúne o histórico do cooperado para a defesa. Cada consulta fica registrada na auditoria. */
export async function dossieCooperado(candidatoId, usuario, podeVerInterno = false) {
  await garantirEstruturaJuridico();
  const id = idOuNull(candidatoId);
  if (!id) throw erro(400, 'Cooperado não informado.');
  const [[c]] = await pool.query(
    `SELECT id, nome, cpf, email, telefone, matricula, cooperativa, status, tipo_contratacao,
            ${DH('criado_em')}, ${DH('aprovado_em')}, aprovado_por_nome, ${DH('inativado_em')}, motivo_inativacao
       FROM ra_candidatos WHERE id = ?`,
    [id]
  );
  if (!c) throw erro(404, 'Cooperado não encontrado.');
  if (c.tipo_contratacao === 'interno' && !podeVerInterno) throw erro(403, 'Acesso restrito: cooperado interno.');

  const seguro = (p) => p.then(([r]) => r).catch(() => []);
  const [adesao, alocacoes, desligamentos, jornadas, escalas, ajustes, pagamentos, documentos, processos, ocorrencias] = await Promise.all([
    seguro(pool.query(
      `SELECT status_adesao, ${DH('vaga_aceita_em')}, ${DH('video_assistido_em')}, ${DH('declaracao_enviada_em')},
              ${DH('adesao_iniciada_em')}, ${DH('adesao_concluida_em')}, ${DH('homologado_em')}, homologado_por_nome,
              ip_registro, user_agent, latitude, longitude
         FROM ra_proposta_adesao WHERE candidato_id = ?`, [id])),
    seguro(pool.query(
      `SELECT a.id, ${D('a.data_inicio', 'data_inicio')}, ${D('a.data_fim', 'data_fim')}, a.status, a.observacoes,
              a.criado_por_nome, a.encerrado_por_nome, e.nome_empresa, v.cargo, u.nome_unidade
         FROM ra_alocacoes a
         LEFT JOIN empresas e ON e.id = a.empresa_id
         LEFT JOIN parametro_vagas v ON v.id = a.vaga_id
         LEFT JOIN parametro_unidades u ON u.id = a.unidade_id
        WHERE a.candidato_id = ? ORDER BY a.data_inicio DESC, a.id DESC`, [id])),
    seguro(pool.query(
      `SELECT matricula, ${D('data_desligamento', 'data_desligamento')}, motivo_desligamento, desligado_por_nome,
              ${DH('data_recontratacao')}, recontratado_por_nome, matricula_sucessora
         FROM ra_historico_desligamentos WHERE candidato_id = ? ORDER BY id DESC`, [id])),
    seguro(pool.query(
      `SELECT DATE_FORMAT(data_referencia, '%Y-%m') AS competencia, COUNT(DISTINCT data_referencia) AS dias_com_registro,
              COUNT(*) AS batidas, ${D('MIN(data_referencia)', 'primeiro_dia')}, ${D('MAX(data_referencia)', 'ultimo_dia')}
         FROM ra_apontamentos WHERE candidato_id = ? GROUP BY competencia ORDER BY competencia DESC LIMIT 60`, [id])),
    seguro(pool.query(
      `SELECT DATE_FORMAT(data, '%Y-%m') AS competencia, COUNT(*) AS plantoes,
              SUM(status = 'cancelada') AS cancelados
         FROM supervisao_escalas WHERE candidato_id = ? GROUP BY competencia ORDER BY competencia DESC LIMIT 60`, [id])),
    seguro(pool.query(
      `SELECT DATE_FORMAT(data, '%Y-%m') AS competencia, status, COUNT(*) AS dias
         FROM supervisao_ajustes_dia WHERE candidato_id = ? GROUP BY competencia, status ORDER BY competencia DESC`, [id])),
    seguro(pool.query(
      `SELECT codigo, competencia, tipo, valor_creditos, valor_debitos, valor_liquido, situacao, ${D('data_pagamento', 'data_pagamento')}
         FROM cooperado_pagamentos WHERE candidato_id = ? ORDER BY competencia DESC, id DESC LIMIT 120`, [id])),
    seguro(pool.query(
      `SELECT id, tipo, nome_original, mime_type, tamanho_bytes, validado, ${DH('enviado_em')}
         FROM ra_documentos WHERE candidato_id = ? ORDER BY enviado_em DESC, id DESC`, [id])),
    listarProcessos({ candidatoId: id }),
    listarOcorrencias({ candidatoId: id }),
  ]);
  await auditar(null, 'dossie', id, 'consulta', `${c.nome} (${c.matricula ?? 's/ matrícula'})`, usuario);
  return { cooperado: c, adesao: adesao[0] ?? null, alocacoes, desligamentos, jornadas, escalas, ajustes, pagamentos, documentos, processos, ocorrencias };
}

// ── Auditoria ───────────────────────────────────────────────────────────────
export async function listarAuditoria({ entidade, entidadeId, limite } = {}) {
  await garantirEstruturaJuridico();
  let sql = `SELECT id, entidade, entidade_id, acao, detalhe, usuario_nome, usuario_perfil, ip, ${DH('criado_em')} FROM juridico_auditoria WHERE 1=1`;
  const params = [];
  if (entidade) { sql += ' AND entidade = ?'; params.push(String(entidade)); }
  if (idOuNull(entidadeId)) { sql += ' AND entidade_id = ?'; params.push(idOuNull(entidadeId)); }
  sql += ' ORDER BY id DESC LIMIT ?';
  params.push(Math.min(Number(limite) || 300, 2000));
  const [rows] = await pool.query(sql, params);
  return rows;
}
