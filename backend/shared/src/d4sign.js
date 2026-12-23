// ============================================================
// D4Sign: assinatura eletrônica (2026-12-23).
//
// O Caio informou que a cooperativa já usa a D4Sign e mandou a documentação
// (https://docapi.d4sign.com.br). Cada cooperativa tem o seu container com o seu
// .env, então cada uma usa a sua conta. Sem D4SIGN_TOKEN_API e D4SIGN_COFRE_UUID
// a integração fica desligada e o sistema funciona como antes.
//
// Variáveis (.env da cooperativa):
//   D4SIGN_TOKEN_API, D4SIGN_CRYPT_KEY     chave de API (área "Dev API" da conta D4Sign)
//   D4SIGN_COFRE_UUID                     cofre onde os documentos ficam
//   D4SIGN_PASTA_UUID                     (opcional) pasta dentro do cofre
//   D4SIGN_AMBIENTE                       producao (padrão) ou sandbox
//   D4SIGN_SIGNATARIOS_EMPRESA            (opcional) e-mails de quem assina pela cooperativa, separados por vírgula
//   D4SIGN_URL_PUBLICA                    endereço do sistema, para o aviso da D4Sign (ex.: https://sistema.atesa.com.br)
//   D4SIGN_WEBHOOK_SEGREDO                texto aleatório que vai no endereço do aviso
//   D4SIGN_HMAC_SECRET                    (opcional) "Secret Key MAC" da conta, para conferir o cabeçalho Content-Hmac
//   D4SIGN_LIMITE_HORA                    chamadas por hora (padrão 10, o limite padrão da D4Sign)
// ============================================================
import crypto from 'node:crypto';

const URLS = {
  producao: 'https://secure.d4sign.com.br/api/v1',
  sandbox: 'https://sandbox.d4sign.com.br/api/v1',
};

export function configD4sign(env = process.env) {
  const ambiente = String(env.D4SIGN_AMBIENTE || 'producao').trim().toLowerCase() === 'sandbox' ? 'sandbox' : 'producao';
  const tokenAPI = String(env.D4SIGN_TOKEN_API || '').trim();
  const cofre = String(env.D4SIGN_COFRE_UUID || '').trim();
  const signatariosEmpresa = String(env.D4SIGN_SIGNATARIOS_EMPRESA || '')
    .split(/[,;\s]+/).map((e) => e.trim().toLowerCase()).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
  const urlPublica = String(env.D4SIGN_URL_PUBLICA || '').trim().replace(/\/+$/, '');
  const segredo = String(env.D4SIGN_WEBHOOK_SEGREDO || '').trim();
  return {
    ativo: Boolean(tokenAPI && cofre),
    ambiente,
    // D4SIGN_URL_BASE só para teste com um servidor falso; em uso normal fica vazio
    baseUrl: String(env.D4SIGN_URL_BASE || '').trim().replace(/\/+$/, '') || URLS[ambiente],
    tokenAPI,
    cryptKey: String(env.D4SIGN_CRYPT_KEY || '').trim(),
    cofre,
    pasta: String(env.D4SIGN_PASTA_UUID || '').trim(),
    signatariosEmpresa,
    // Aviso automático só com endereço público e segredo de pelo menos 16 caracteres
    webhookUrl: urlPublica && segredo.length >= 16 ? `${urlPublica}/api/d4sign/webhook/${encodeURIComponent(segredo)}` : '',
    segredo,
    hmacSecret: String(env.D4SIGN_HMAC_SECRET || '').trim(),
    limiteHora: Math.max(1, Number(env.D4SIGN_LIMITE_HORA) || 10),
  };
}

export class ErroD4sign extends Error {
  constructor(mensagem, { status = 0, corpo = null, temporario = false } = {}) {
    super(mensagem);
    this.status = status;
    this.corpo = corpo;
    // temporário: vale tentar de novo mais tarde (fora do ar, limite, documento ainda processando)
    this.temporario = temporario;
  }
}

function urlCom(cfg, caminho) {
  const q = new URLSearchParams({ tokenAPI: cfg.tokenAPI });
  if (cfg.cryptKey) q.set('cryptKey', cfg.cryptKey);
  return `${cfg.baseUrl}${caminho}?${q.toString()}`;
}

/** Faz uma chamada à API. `fetchImpl` permite testar sem rede. */
export async function chamarD4sign(cfg, metodo, caminho, { json, form, fetchImpl = fetch, timeoutMs = 60000 } = {}) {
  if (!cfg.ativo) throw new ErroD4sign('D4Sign não configurada nesta cooperativa.');
  const init = { method: metodo, headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) };
  if (json !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(json);
  } else if (form) {
    init.body = form;
  }
  let resp;
  try {
    resp = await fetchImpl(urlCom(cfg, caminho), init);
  } catch (e) {
    throw new ErroD4sign(`Sem resposta da D4Sign: ${e?.message || e}`, { temporario: true });
  }
  const texto = await resp.text();
  let corpo = null;
  try { corpo = texto ? JSON.parse(texto) : null; } catch { corpo = texto; }
  if (!resp.ok) {
    const msg = (corpo && typeof corpo === 'object' && (corpo.message || corpo.mensagem || corpo.error)) || String(texto || '').slice(0, 300);
    throw new ErroD4sign(`D4Sign respondeu ${resp.status}: ${msg || 'sem detalhe'}`, {
      status: resp.status,
      corpo,
      temporario: resp.status === 429 || resp.status >= 500,
    });
  }
  return corpo;
}

// ── Endpoints usados ─────────────────────────────────────────────────────────

/** Envia o arquivo (PDF por padrão; a D4Sign aceita também DOC/DOCX/JPG/PNG). */
export async function enviarPdf(cfg, { nomeArquivo, pdf, mime = 'application/pdf' }, opts = {}) {
  const form = new FormData();
  form.append('file', new Blob([pdf], { type: mime || 'application/pdf' }), nomeArquivo);
  if (cfg.pasta) form.append('uuid_folder', cfg.pasta);
  const r = await chamarD4sign(cfg, 'POST', `/documents/${encodeURIComponent(cfg.cofre)}/upload`, { ...opts, form });
  const uuid = r?.uuid || r?.uuid_document || r?.[0]?.uuid;
  if (!uuid) throw new ErroD4sign('A D4Sign não devolveu o identificador do documento.', { corpo: r });
  return uuid;
}

/** Signatário com assinatura simples por e-mail (sem certificado ICP, não presencial). */
export function signatarioPorEmail(email, act = '1') {
  return { email, act, foreign: '0', certificadoicpbr: '0', assinatura_presencial: '0' };
}

export function cadastrarSignatarios(cfg, uuid, signatarios, opts = {}) {
  return chamarD4sign(cfg, 'POST', `/documents/${encodeURIComponent(uuid)}/createlist`, { ...opts, json: { signers: signatarios } });
}

export function cadastrarWebhook(cfg, uuid, url, opts = {}) {
  return chamarD4sign(cfg, 'POST', `/documents/${encodeURIComponent(uuid)}/webhooks`, { ...opts, json: { url } });
}

export function enviarParaAssinatura(cfg, uuid, { mensagem } = {}, opts = {}) {
  const json = { skip_email: '0', workflow: '0' };
  if (mensagem) json.message = mensagem;
  return chamarD4sign(cfg, 'POST', `/documents/${encodeURIComponent(uuid)}/sendtosigner`, { ...opts, json });
}

export async function consultarDocumento(cfg, uuid, opts = {}) {
  const r = await chamarD4sign(cfg, 'GET', `/documents/${encodeURIComponent(uuid)}`, opts);
  const doc = Array.isArray(r) ? r[0] : r;
  return { statusId: Number(doc?.statusId) || null, statusNome: doc?.statusName || null, comentario: doc?.statusComment || null };
}

export async function linkDownload(cfg, uuid, opts = {}) {
  const r = await chamarD4sign(cfg, 'POST', `/documents/${encodeURIComponent(uuid)}/download`, { ...opts, json: { type: 'pdf', language: 'pt' } });
  if (!r?.url) throw new ErroD4sign('A D4Sign não devolveu o link do documento assinado.', { corpo: r });
  return r.url;
}

export function cancelarDocumento(cfg, uuid, comentario, opts = {}) {
  return chamarD4sign(cfg, 'POST', `/documents/${encodeURIComponent(uuid)}/cancel`, { ...opts, json: { comment: comentario || 'Cancelado pelo sistema' } });
}

/** Códigos de situação do documento na D4Sign. */
export const STATUS_DOCUMENTO = {
  1: 'Processando', 2: 'Aguardando signatários', 3: 'Aguardando assinaturas',
  4: 'Finalizado', 5: 'Arquivado', 6: 'Cancelado', 7: 'Editando',
};

/** Tipos do aviso (type_post). */
export const TIPO_AVISO = { 1: 'finalizado', 2: 'email_nao_enviado', 3: 'cancelado', 4: 'assinado' };

function iguaisSeguro(a, b) {
  const x = Buffer.from(String(a)); const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** Confere o segredo do endereço do aviso. */
export function segredoConfere(cfg, recebido) {
  return Boolean(cfg.segredo) && cfg.segredo.length >= 16 && iguaisSeguro(cfg.segredo, recebido || '');
}

/**
 * Confere o cabeçalho Content-Hmac (sha256=<hex>) quando D4SIGN_HMAC_SECRET está configurado.
 * A documentação diz "SHA256 do UUID do documento com a Secret Key", sem dizer a forma exata:
 * aceita HMAC-SHA256(chave = segredo, mensagem = uuid) e SHA256(uuid + segredo). A confirmar com um aviso real.
 */
export function hmacConfere(cfg, uuid, cabecalho) {
  if (!cfg.hmacSecret) return true;
  const valor = String(cabecalho || '').replace(/^sha256=/i, '').trim().toLowerCase();
  if (!valor) return false;
  const h1 = crypto.createHmac('sha256', cfg.hmacSecret).update(String(uuid)).digest('hex');
  const h2 = crypto.createHash('sha256').update(String(uuid) + cfg.hmacSecret).digest('hex');
  return iguaisSeguro(valor, h1) || iguaisSeguro(valor, h2);
}
