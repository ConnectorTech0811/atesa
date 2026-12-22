// ============================================================
// Servidor da VM na OCI (container de uma cooperativa).
//
// Na Vercel, api/index.js roda como função e o frontend é servido pela CDN.
// Na VM, este arquivo faz o papel dos dois: a mesma API (api/index.js, sem
// nenhuma alteração) + os arquivos de frontend/dist, com as mesmas regras do
// vercel.json (cabeçalhos do sw.js e volta para o index.html).
// ============================================================
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import api from '../api/index.js';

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

servidor.get('*', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(dist, 'index.html'));
});

const http = servidor.listen(porta, () => {
  console.log(`[oci] ${process.env.COOPERATIVA || 'cooperativa'} ouvindo na porta ${porta} (versão ${process.env.VERSAO || 'local'})`);
});

// Parada limpa ao atualizar o container (docker stop envia SIGTERM).
for (const sinal of ['SIGTERM', 'SIGINT']) {
  process.on(sinal, () => {
    console.log(`[oci] ${sinal}: encerrando`);
    http.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 10000).unref();
  });
}
