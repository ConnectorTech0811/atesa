// A cópia do cálculo usada pelo servidor (gerada a partir de planilhaValoresFaturamento.ts) precisa estar em dia.
// O esbuild roda em processo separado (não funciona dentro do ambiente jsdom dos testes).
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

describe('cálculo da planilha de valores no servidor', () => {
  it('a cópia gerada está atualizada (rode npm run gerar:calculo)', () => {
    const script = `${process.cwd()}/scripts/gerarCalculoServidor.mjs`; // os testes rodam a partir de frontend/
    expect(() => execFileSync(process.execPath, [script, '--conferir'], { stdio: 'pipe' })).not.toThrow();
  }, 20000);
});
