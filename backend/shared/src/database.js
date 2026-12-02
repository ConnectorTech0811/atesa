import mysql from 'mysql2/promise';

// O MySQL (HostGator) grava e lê DATETIME no horário de Brasília (-03). Sem isto,
// na Vercel (fuso UTC) os horários vindos do app eram gravados 3h adiantados.
process.env.TZ = 'America/Sao_Paulo';

const POOL_KEY = '__atesa_mysql_pool';
const isServerless = !!process.env.VERCEL;

// Limite de conexões por processo. Em desenvolvimento cada um dos 9 serviços é um processo com
// pool próprio; com 10 conexões cada (até 90) e o mesmo usuário MySQL da produção, o local
// esgotava o max_user_connections da HostGator e derrubava também a Vercel (2026-12-01).
// Ajustável por DB_CONNECTION_LIMIT.
const LIMITE_PADRAO = isServerless ? 3 : 2;
const limiteConexoes = Math.max(1, Number(process.env.DB_CONNECTION_LIMIT) || LIMITE_PADRAO);

// Na Vercel a função é cortada em 15 s (vercel.json). Com o banco fora (2026-12-02), 10 s de conexão
// × 5 tentativas passava disso e o usuário via FUNCTION_INVOCATION_TIMEOUT em vez do 503.
// Lá: conexão em 4 s, no máximo 2 tentativas e sem repetir timeout de conexão (falha em ~4–8 s).
const TENTATIVAS = isServerless ? 2 : 5;
const CONNECT_TIMEOUT_MS = isServerless ? 4000 : 10000;

/**
 * Detecta se o erro retornado pelo MySQL é transitório / por limite de conexões simultâneas.
 */
function isRetryableDbError(err) {
  if (!err) return false;
  const code = err.code || '';
  const message = String(err.message || '');
  return (
    code === 'ER_USER_LIMIT_REACHED' ||
    code === 'ER_TOO_MANY_USER_CONNECTIONS' ||
    code === 'ER_CON_COUNT_ERROR' ||
    code === 'PROTOCOL_CONNECTION_LOST' ||
    code === 'ECONNRESET' ||
    (code === 'ETIMEDOUT' && !isServerless) ||
    message.includes('max_user_connections') ||
    message.includes('Too many connections') ||
    message.includes('Connection lost') ||
    message.includes('Resource temporarily unavailable')
  );
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Executa uma operação no pool com retentativas automáticas e backoff exponencial com jitter
 * em caso de exaustão transitória de conexões no MySQL.
 */
async function executeWithRetry(operation, maxAttempts = TENTATIVAS, label = 'DB') {
  let attempt = 0;
  while (true) {
    attempt++;
    try {
      return await operation();
    } catch (err) {
      if (attempt < maxAttempts && isRetryableDbError(err)) {
        // Backoff progressivo: ~150ms -> ~350ms -> ~750ms -> ~1,3s
        const jitter = Math.floor(Math.random() * 100);
        const delay = Math.floor(150 * Math.pow(2, attempt - 1)) + jitter;
        console.warn(`[${label}] Limite/falha transitória de conexão DB (${err.code || err.message}). Tentativa ${attempt}/${maxAttempts} em ${delay}ms...`);
        await sleep(delay);
        continue;
      }
      throw err;
    }
  }
}

/**
 * Cria ou recupera o pool global único, encapsulado com retentativas automáticas.
 *
 * @param {object} env - Configuração de ambiente contendo db { host, port, user, password, database }
 */
export function getDatabasePool(env) {
  if (!global[POOL_KEY]) {
    const rawPool = mysql.createPool({
      host: env.db.host,
      port: env.db.port,
      user: env.db.user,
      password: env.db.password,
      database: env.db.database,
      waitForConnections: true,
      dateStrings: true,
      // No ambiente serverless (Vercel), cada instância/lambda recebe conexões suficientes para transações
      // sem gerar deadlock e mantendo o consumo total baixo contra o max_user_connections.
      connectionLimit: limiteConexoes,
      maxIdle: Math.min(isServerless ? 2 : 1, limiteConexoes),
      queueLimit: isServerless ? 20 : 100,
      // Libera conexões ociosas rapidamente para devolver slots livres ao servidor
      idleTimeout: 3000,
      enableKeepAlive: true,
      keepAliveInitialDelay: 5000,
      connectTimeout: CONNECT_TIMEOUT_MS,
    });

    // Proxy para interceptar chamadas a query, execute e getConnection com auto-retry
    const wrappedPool = new Proxy(rawPool, {
      get(target, prop, receiver) {
        if (prop === 'query') {
          return function (...args) {
            return executeWithRetry(() => target.query(...args), TENTATIVAS, 'pool.query');
          };
        }
        if (prop === 'execute') {
          return function (...args) {
            return executeWithRetry(() => target.execute(...args), TENTATIVAS, 'pool.execute');
          };
        }
        if (prop === 'getConnection') {
          return function (...args) {
            return executeWithRetry(() => target.getConnection(), TENTATIVAS, 'pool.getConnection');
          };
        }
        const val = Reflect.get(target, prop, receiver);
        if (typeof val === 'function') {
          return val.bind(target);
        }
        return val;
      },
    });

    global[POOL_KEY] = wrappedPool;
  }

  return global[POOL_KEY];
}

/**
 * Testa a conectividade com o banco de dados.
 */
export async function testarConexao(poolInstance) {
  const poolToUse = poolInstance || global[POOL_KEY];
  if (!poolToUse) {
    throw new Error('Pool de conexão não inicializado.');
  }
  const conexao = await poolToUse.getConnection();
  try {
    await conexao.ping();
    return true;
  } finally {
    conexao.release();
  }
}
