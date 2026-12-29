// ============================================================
// Servidor da VM na OCI (container de uma cooperativa).
//
// Na Vercel, api/index.js roda como função e o frontend é servido pela CDN.
// Na VM, este arquivo faz o papel dos dois: a mesma API (api/index.js, sem
// nenhuma alteração) + os arquivos de frontend/dist, com as mesmas regras do
// vercel.json (cabeçalhos do sw.js e volta para o index.html).
// ============================================================
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import api from '../api/index.js';
import { iniciarFilaD4sign } from '../backend/beneficios-service/src/repositories/assinaturasD4signRepository.js';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(raiz, 'frontend', 'dist');
const porta = Number(process.env.PORT) || 3000;
// Pasta do desafio do Let's Encrypt (montada pela VM), para emitir/renovar o HTTPS.
const acme = process.env.ACME_WEBROOT || '/acme';

const servidor = express();
servidor.disable('x-powered-by');
servidor.set('trust proxy', 1); // balanceador da OCI na frente

servidor.use('/.well-known/acme-challenge', express.static(path.join(acme, '.well-known', 'acme-challenge'), { dotfiles: 'allow' }));

servidor.use(api);

// app.<cooperativa>.com.br abre direto no App do Cooperado (2026-12-28); sistema.<...> segue no login.
servidor.get('/', (req, res, next) => {
  if (/^app\./i.test(req.hostname || '')) return res.redirect(302, '/cooperado/app');
  next();
});

servidor.use(express.static(dist, {
  index: false,
  setHeaders(res, arquivo) {
    if (arquivo.endsWith(`${path.sep}sw.js`)) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Service-Worker-Allowed', '/');
    } else if (arquivo.includes(`${path.sep}assets${path.sep}`)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
  },
}));

// Marca da cooperativa (mesma imagem para todas): MARCA_NOME e MARCA_LOGO no .env da cooperativa.
// Sem MARCA_NOME, o index.html vai como foi gerado (ATESA).
const marca = process.env.MARCA_NOME ? { nome: process.env.MARCA_NOME, logo: process.env.MARCA_LOGO || '' } : null;
let indexHtml = null;
function paginaInicial() {
  if (indexHtml) return indexHtml;
  let html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  if (marca) {
    const json = JSON.stringify(marca).replace(/</g, '\\u003c');
    const titulo = marca.nome.replace(/[<>&"]/g, '');
    html = html.replace(/<title>[^<]*<\/title>/, `<title>${titulo}</title>`)
      .replace('</head>', `<script>window.__MARCA__=${json};</script></head>`);
  }
  indexHtml = html;
  return html;
}

servidor.get('*', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.type('html').send(paginaInicial());
});

const http = servidor.listen(porta, () => {
  console.log(`[oci] ${process.env.COOPERATIVA || 'cooperativa'} ouvindo na porta ${porta} (versão ${process.env.VERSAO || 'local'})`);
  // Assinatura eletrônica: só liga com a chave da D4Sign no .env da cooperativa
  try { iniciarFilaD4sign(); } catch (e) { console.error('[d4sign] não foi possível ligar a fila:', e?.message || e); }
});

// Parada limpa ao atualizar o container (docker stop envia SIGTERM).
for (const sinal of ['SIGTERM', 'SIGINT']) {
  process.on(sinal, () => {
    console.log(`[oci] ${sinal}: encerrando`);
    http.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 10000).unref();
  });
}
