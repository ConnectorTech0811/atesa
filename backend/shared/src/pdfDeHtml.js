// ============================================================
// Converte HTML em PDF com o Chromium da imagem (2026-12-23), para mandar a ficha
// de adesão à D4Sign com o mesmo layout da impressão.
//
// O HTML vem do navegador do usuário. Para o Chromium não acessar nada fora do
// arquivo, entra uma política de segurança (CSP) que bloqueia scripts e qualquer
// endereço externo: só imagens e fontes embutidas (data:) carregam.
// ============================================================
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const CSP = "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'";

export function caminhoChromium(env = process.env) {
  return env.CHROMIUM_PATH || '/usr/bin/chromium-browser';
}

/** Tira scripts e põe a CSP no começo do <head>. */
export function prepararHtml(html) {
  let s = String(html || '');
  s = s.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '').replace(/<script\b[^>]*\/?>/gi, '');
  // Remove meta CSP/refresh que viessem no HTML
  s = s.replace(/<meta\b[^>]*http-equiv\s*=\s*["']?(content-security-policy|refresh)["']?[^>]*>/gi, '');
  const meta = `<meta http-equiv="Content-Security-Policy" content="${CSP}">`;
  if (/<head\b[^>]*>/i.test(s)) return s.replace(/<head\b[^>]*>/i, (m) => `${m}${meta}`);
  return `<!DOCTYPE html><html><head><meta charset="utf-8">${meta}</head><body>${s}</body></html>`;
}

export async function htmlParaPdf(html, { timeoutMs = 90000, execFileImpl = execFile, env = process.env } = {}) {
  const pasta = await fs.mkdtemp(path.join(os.tmpdir(), 'pdf-'));
  const entrada = path.join(pasta, 'documento.html');
  const saida = path.join(pasta, 'documento.pdf');
  try {
    await fs.writeFile(entrada, prepararHtml(html), 'utf8');
    const args = [
      '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
      '--disable-extensions', '--no-first-run', '--no-default-browser-check',
      // Scripts ficam bloqueados pela CSP (--blink-settings=scriptEnabled=false impede o Chromium de gerar o PDF)
      '--no-pdf-header-footer',
      `--user-data-dir=${path.join(pasta, 'perfil')}`,
      `--print-to-pdf=${saida}`,
      `file://${entrada}`,
    ];
    await new Promise((resolve, reject) => {
      execFileImpl(caminhoChromium(env), args, { timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024 }, (erro, _out, err) => {
        if (erro) reject(new Error(`Falha ao gerar o PDF: ${erro.message}${err ? ` — ${String(err).slice(0, 300)}` : ''}`));
        else resolve();
      });
    });
    const pdf = await fs.readFile(saida);
    if (pdf.length < 100 || pdf.subarray(0, 5).toString() !== '%PDF-') throw new Error('O PDF gerado está vazio ou inválido.');
    return pdf;
  } finally {
    await fs.rm(pasta, { recursive: true, force: true }).catch(() => {});
  }
}
