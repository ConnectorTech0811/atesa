// Gera a cópia em JavaScript do cálculo da planilha de faturamento com valores para o servidor
// (supervisao-service), que congela os valores na aprovação do processo e alimenta o Financeiro.
// Fonte única: src/utils/planilhaValoresFaturamento.ts. Rode `npm run gerar:calculo` depois de mudá-lo;
// o teste calculoServidor.test.ts falha se a cópia estiver desatualizada.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DESTINO = resolve(raiz, '../backend/supervisao-service/src/repositories/gerado/calculoValoresFaturamento.js');

export async function gerarCodigo() {
  const r = await build({
    entryPoints: [resolve(raiz, 'src/utils/planilhaValoresFaturamento.ts')],
    bundle: true, format: 'esm', platform: 'node', write: false, external: ['xlsx'], legalComments: 'none',
  });
  const codigo = r.outputFiles[0].text.replace(/^\/\/ (src|\.\.)\/.*$/gm, '').replace(/\n{3,}/g, '\n\n');
  return `// ARQUIVO GERADO por frontend/scripts/gerarCalculoServidor.mjs — não edite à mão.\n// Fonte: frontend/src/utils/planilhaValoresFaturamento.ts (+ adicionalNoturno.ts)\n${codigo}`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const codigo = await gerarCodigo();
  const atual = (() => { try { return readFileSync(DESTINO, 'utf8'); } catch { return ''; } })();
  if (process.argv.includes('--conferir')) {
    if (atual !== codigo) { console.error('Cópia do cálculo no servidor desatualizada: rode npm run gerar:calculo'); process.exit(1); }
    console.log('Cópia do cálculo no servidor em dia.');
  } else if (atual !== codigo) { writeFileSync(DESTINO, codigo); console.log('Atualizado:', DESTINO); } else console.log('Já atualizado.');
}
