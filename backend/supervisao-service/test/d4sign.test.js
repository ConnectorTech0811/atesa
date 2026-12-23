// D4Sign (2026-12-23): configuração, chamadas, etapas da fila e aviso — sem rede e sem banco.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  configD4sign, chamarD4sign, enviarPdf, ErroD4sign, segredoConfere, hmacConfere,
} from '../../shared/src/d4sign.js';
import { executarEtapa, tratarFalha, interpretarAviso, MAX_TENTATIVAS } from '../../shared/src/d4signFluxo.js';
import { prepararHtml } from '../../shared/src/pdfDeHtml.js';

const ENV = {
  D4SIGN_TOKEN_API: 'live_tok',
  D4SIGN_CRYPT_KEY: 'live_crypt',
  D4SIGN_COFRE_UUID: 'cofre-1',
  D4SIGN_SIGNATARIOS_EMPRESA: 'Diretoria@Coop.com.br; invalido, rh@coop.com.br',
  D4SIGN_URL_PUBLICA: 'https://sistema.coop.com.br/',
  D4SIGN_WEBHOOK_SEGREDO: 'segredo-com-mais-de-16',
};

test('configuração: desligada sem chave; produção por padrão; signatários e aviso', () => {
  assert.equal(configD4sign({}).ativo, false);
  assert.equal(configD4sign({ D4SIGN_TOKEN_API: 'x' }).ativo, false, 'sem cofre continua desligada');
  const cfg = configD4sign(ENV);
  assert.equal(cfg.ativo, true);
  assert.equal(cfg.ambiente, 'producao');
  assert.equal(cfg.baseUrl, 'https://secure.d4sign.com.br/api/v1');
  assert.deepEqual(cfg.signatariosEmpresa, ['diretoria@coop.com.br', 'rh@coop.com.br']);
  assert.equal(cfg.webhookUrl, 'https://sistema.coop.com.br/api/d4sign/webhook/segredo-com-mais-de-16');
  assert.equal(cfg.limiteHora, 10);
  assert.equal(configD4sign({ ...ENV, D4SIGN_AMBIENTE: 'sandbox' }).baseUrl, 'https://sandbox.d4sign.com.br/api/v1');
  assert.equal(configD4sign({ ...ENV, D4SIGN_WEBHOOK_SEGREDO: 'curto' }).webhookUrl, '', 'segredo curto não liga o aviso');
});

test('chamada: chave na query string, JSON no corpo; 5xx/429 são temporários, 4xx não', async () => {
  const cfg = configD4sign(ENV);
  let visto;
  const ok = async (url, init) => { visto = { url, init }; return new Response(JSON.stringify({ ok: 1 }), { status: 200 }); };
  await chamarD4sign(cfg, 'POST', '/documents/abc/sendtosigner', { json: { a: 1 }, fetchImpl: ok });
  const u = new URL(visto.url);
  assert.equal(u.pathname, '/api/v1/documents/abc/sendtosigner');
  assert.equal(u.searchParams.get('tokenAPI'), 'live_tok');
  assert.equal(u.searchParams.get('cryptKey'), 'live_crypt');
  assert.equal(visto.init.headers['Content-Type'], 'application/json');
  assert.equal(visto.init.body, '{"a":1}');

  const falha = (status) => async () => new Response(JSON.stringify({ message: 'x' }), { status });
  await assert.rejects(chamarD4sign(cfg, 'GET', '/x', { fetchImpl: falha(503) }), (e) => e instanceof ErroD4sign && e.temporario);
  await assert.rejects(chamarD4sign(cfg, 'GET', '/x', { fetchImpl: falha(429) }), (e) => e.temporario);
  await assert.rejects(chamarD4sign(cfg, 'GET', '/x', { fetchImpl: falha(400) }), (e) => !e.temporario && e.status === 400);
  await assert.rejects(chamarD4sign(cfg, 'GET', '/x', { fetchImpl: async () => { throw new Error('rede'); } }), (e) => e.temporario);
  await assert.rejects(chamarD4sign(configD4sign({}), 'GET', '/x', { fetchImpl: ok }), /não configurada/);
});

test('upload: multipart com o campo file no cofre configurado', async () => {
  const cfg = configD4sign({ ...ENV, D4SIGN_PASTA_UUID: 'pasta-9' });
  let visto;
  const uuid = await enviarPdf(cfg, { nomeArquivo: 'f.pdf', pdf: Buffer.from('%PDF-1.4 teste') }, {
    fetchImpl: async (url, init) => { visto = { url, init }; return new Response('{"uuid":"doc-1"}', { status: 200 }); },
  });
  assert.equal(uuid, 'doc-1');
  assert.match(visto.url, /\/documents\/cofre-1\/upload\?/);
  assert.ok(visto.init.body instanceof FormData);
  assert.equal(visto.init.body.get('uuid_folder'), 'pasta-9');
  assert.equal(visto.init.body.get('file').name, 'f.pdf');
});

function apiFalsa() {
  const chamadas = [];
  const reg = (nome, ret) => async (...args) => { chamadas.push([nome, ...args.slice(1, 3)]); return ret; };
  return {
    chamadas,
    api: {
      enviarPdf: reg('upload', 'doc-1'),
      signatarioPorEmail: (email) => ({ email, act: '1', foreign: '0', certificadoicpbr: '0', assinatura_presencial: '0' }),
      cadastrarSignatarios: reg('signatarios'),
      cadastrarWebhook: reg('webhook'),
      enviarParaAssinatura: reg('enviar'),
      consultarDocumento: async () => ({ statusId: 4, statusNome: 'Finalizado' }),
      linkDownload: reg('download', 'https://d4/arquivo'),
      cancelarDocumento: reg('cancelar'),
    },
  };
}

test('etapas: do envio do PDF ao documento assinado, uma chamada por etapa', async () => {
  const cfg = configD4sign(ENV);
  const { api, chamadas } = apiFalsa();
  const deps = { d4: api, baixarArquivo: async () => Buffer.from('%PDF-1.7 assinado.......................................................................................') };
  let reg = { etapa: 'enviar_pdf', nome_arquivo: 'f.pdf', pdf_original: Buffer.from('%PDF'), signatarios_json: '["coop@x.com","diretoria@coop.com.br"]' };
  const ordem = [];
  for (let i = 0; i < 6 && reg.etapa !== 'concluido'; i++) {
    const r = await executarEtapa(reg, cfg, deps);
    ordem.push(r.etapa);
    reg = { ...reg, ...r, d4sign_uuid: r.d4sign_uuid || reg.d4sign_uuid };
    if (r.etapa === 'aguardando') reg.etapa = 'consultar';
  }
  assert.deepEqual(ordem, ['signatarios', 'webhook', 'enviar_assinatura', 'aguardando', 'baixar', 'concluido']);
  assert.equal(chamadas.length, 5);
  const sig = chamadas.find((c) => c[0] === 'signatarios');
  assert.equal(sig[1], 'doc-1');
  assert.deepEqual(sig[2].map((s) => s.email), ['coop@x.com', 'diretoria@coop.com.br']);
  assert.equal(chamadas.find((c) => c[0] === 'webhook')[2], cfg.webhookUrl);
  assert.ok(reg.documentoAssinado.length > 100);
});

test('etapas: sem aviso configurado pula o webhook; download inválido é temporário; cancelar', async () => {
  const { api } = apiFalsa();
  const cfgSemAviso = configD4sign({ ...ENV, D4SIGN_WEBHOOK_SEGREDO: '' });
  const r = await executarEtapa({ etapa: 'signatarios', d4sign_uuid: 'd', signatarios_json: '["a@b.com"]' }, cfgSemAviso, { d4: api });
  assert.equal(r.etapa, 'enviar_assinatura');
  await assert.rejects(
    executarEtapa({ etapa: 'baixar', d4sign_uuid: 'd' }, cfgSemAviso, { d4: api, baixarArquivo: async () => Buffer.from('<html>') }),
    (e) => e.temporario
  );
  const c = await executarEtapa({ etapa: 'cancelar', d4sign_uuid: null }, cfgSemAviso, { d4: api });
  assert.equal(c.etapa, 'cancelado');
  const cancelada = await executarEtapa({ etapa: 'conferir_cancelamento', d4sign_uuid: 'd' }, cfgSemAviso, {
    d4: { ...api, consultarDocumento: async () => ({ statusId: 6, statusNome: 'Cancelado', comentario: 'pelo signatário' }) },
  });
  assert.equal(cancelada.etapa, 'cancelado');
  const segue = await executarEtapa({ etapa: 'conferir_cancelamento', d4sign_uuid: 'd' }, cfgSemAviso, {
    d4: { ...api, consultarDocumento: async () => ({ statusId: 3 }) },
  });
  assert.equal(segue.etapa, 'aguardando', 'aviso de cancelamento sem confirmação na API não cancela');
});

test('falhas: espera crescente e erro depois do limite; cancelamento que falha volta a aguardar', () => {
  const f1 = tratarFalha({ etapa: 'signatarios', tentativas: 0 }, new Error('x'));
  assert.equal(f1.etapa, 'signatarios');
  assert.equal(f1.esperarSeg, 120);
  const f2 = tratarFalha({ etapa: 'signatarios', tentativas: 1 }, new Error('x'));
  assert.equal(f2.esperarSeg, 600);
  const fim = tratarFalha({ etapa: 'signatarios', tentativas: MAX_TENTATIVAS - 1 }, new Error('fora'));
  assert.equal(fim.etapa, 'erro');
  assert.equal(fim.ultimo_erro, 'fora');
  const canc = tratarFalha({ etapa: 'cancelar', tentativas: MAX_TENTATIVAS - 1 }, new Error('x'));
  assert.equal(canc.etapa, 'aguardando');
});

test('aviso: finalizado e cancelado só adiantam a etapa; assinado e e-mail registram', () => {
  assert.deepEqual(interpretarAviso({ etapa: 'aguardando' }, { type_post: '1' }), { etapa: 'baixar' });
  assert.deepEqual(interpretarAviso({ etapa: 'aguardando' }, { type_post: '3' }), { etapa: 'conferir_cancelamento' });
  assert.equal(interpretarAviso({ etapa: 'concluido' }, { type_post: '1' }), null);
  assert.deepEqual(interpretarAviso({ etapa: 'aguardando' }, { type_post: '4', email: 'a@b.com' }), { assinadoPor: 'a@b.com' });
  assert.deepEqual(interpretarAviso({ etapa: 'aguardando' }, { type_post: '4', signer: '{"email":"c@d.com"}' }), { assinadoPor: 'c@d.com' });
  assert.match(interpretarAviso({ etapa: 'aguardando' }, { type_post: '2', email: 'x@y.com' }).ultimo_erro, /x@y\.com/);
  assert.equal(interpretarAviso({ etapa: 'aguardando' }, { type_post: '9' }), null);
});

test('aviso: segredo e Content-Hmac', () => {
  const cfg = configD4sign({ ...ENV, D4SIGN_HMAC_SECRET: 'mac' });
  assert.equal(segredoConfere(cfg, 'segredo-com-mais-de-16'), true);
  assert.equal(segredoConfere(cfg, 'outro'), false);
  assert.equal(segredoConfere(configD4sign({ ...ENV, D4SIGN_WEBHOOK_SEGREDO: '' }), ''), false);
  const h = crypto.createHmac('sha256', 'mac').update('doc-1').digest('hex');
  assert.equal(hmacConfere(cfg, 'doc-1', `sha256=${h}`), true);
  assert.equal(hmacConfere(cfg, 'doc-1', 'sha256=00'), false);
  assert.equal(hmacConfere(cfg, 'doc-1', ''), false);
  assert.equal(hmacConfere(configD4sign(ENV), 'doc-1', ''), true, 'sem segredo MAC configurado não confere');
});

test('PDF: tira scripts e bloqueia endereços externos com CSP', () => {
  const html = prepararHtml('<html><head><title>x</title><meta http-equiv="refresh" content="0;url=http://a"></head><body><script>alert(1)</script><img src="http://169.254.169.254/x"></body></html>');
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /http-equiv="refresh"/i);
  assert.match(html, /<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:/);
  assert.match(prepararHtml('<p>só corpo</p>'), /^<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy"/);
});
