// Retorno de cobrança CNAB 240 (Itaú e Bradesco, segmentos T/U) — arquivo fictício montado pelos manuais.
import test from 'node:test';
import assert from 'node:assert/strict';
import { analisarArquivoRetorno } from '../src/repositories/retornoBancario.js';

const linha = () => Array(240).fill(' ');
const pos = (l, de, txt) => { [...String(txt)].forEach((c, i) => { l[de - 1 + i] = c; }); return l; };
const num = (v, n) => String(Math.round(v * 100)).padStart(n, '0');

function arquivo(banco, detalhes) {
  const h = pos(pos(pos(linha(), 1, banco), 4, '00000'), 143, '2');
  const linhas = [h.join('')];
  for (const d of detalhes) {
    const t = pos(pos(pos(pos(linha(), 1, banco), 4, '00013'), 14, 'T'), 16, d.mov);
    pos(t, d.nnPos, d.nn);
    pos(t, 106, d.uso ?? '');
    pos(t, 133, '2'); pos(t, 134, '000011222333000181'.slice(-15)); pos(t, 149, d.nome);
    const u = pos(pos(pos(pos(linha(), 1, banco), 4, '00013'), 14, 'U'), 16, d.mov);
    pos(u, 18, num(d.juros, 15)); pos(u, 33, num(0, 15)); pos(u, 48, num(0, 15)); pos(u, 78, num(d.pago, 15));
    pos(u, 138, d.data); pos(u, 146, d.data);
    linhas.push(t.join(''), u.join(''));
  }
  const tr = pos(pos(linha(), 1, banco), 4, '99999');
  pos(tr, 24, String(linhas.length + 1).padStart(6, '0'));
  linhas.push(tr.join(''));
  return Buffer.from(linhas.join('\r\n'), 'latin1');
}

test('Itaú: só liquidações (06/08), nosso número 41-48, juros do segmento U', () => {
  const r = analisarArquivoRetorno(arquivo('341', [
    { mov: '02', nnPos: 41, nn: '00000099', nome: 'ENTRADA CONFIRMADA', juros: 0, pago: 0, data: '20122026' },
    { mov: '06', nnPos: 41, nn: '00012345', nome: 'CLIENTE EXEMPLO LTDA', juros: 12.5, pago: 1012.5, data: '21122026' },
  ]));
  assert.equal(r.ok, true, r.erros?.join());
  assert.equal(r.registros.length, 1);
  const [p] = r.registros;
  assert.equal(p.identificador, '12345');
  assert.equal(p.valor_pago, 1012.5);
  assert.equal(p.juros, 12.5);
  assert.equal(p.data_pagamento, '2026-12-21');
  assert.equal(p.pagador_nome, 'CLIENTE EXEMPLO LTDA');
  assert.equal(p.pagador_documento, '11222333000181');
});

test('Bradesco: liquidação 06 e 17, nosso número 46-56, código da cobrança no uso da empresa', () => {
  const r = analisarArquivoRetorno(arquivo('237', [
    { mov: '17', nnPos: 46, nn: '00000004567', nome: 'OUTRO CLIENTE', juros: 0, pago: 300, data: '22122026', uso: 'COB-202612-000007' },
    { mov: '06', nnPos: 46, nn: '00000004568', nome: 'CLIENTE', juros: 0, pago: 150, data: '22122026' },
  ]));
  assert.equal(r.ok, true, r.erros?.join());
  assert.deepEqual(r.registros.map((x) => x.identificador), ['COB-202612-000007', '4568']);
});

test('arquivo sem liquidação é recusado com mensagem clara', () => {
  const r = analisarArquivoRetorno(arquivo('341', [{ mov: '02', nnPos: 41, nn: '1', nome: 'X', juros: 0, pago: 0, data: '20122026' }]));
  assert.equal(r.ok, false);
  assert.match(r.erros[0], /nenhuma liquidação/);
});
