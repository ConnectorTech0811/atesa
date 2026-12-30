// Remessa e retorno CNAB 240 FEBRABAN (Bradesco, Santander, Sicredi) — dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  gerarRemessa, lerRetorno, dvAgenciaBradesco, problemasContaPagadora, problemasItem, nomeArquivoRemessa,
} from '../src/repositories/bancos/febraban240.js';
import { tipoDoLote } from '../src/repositories/bancos/itauSispag.js';

const CONTA = {
  cnpj: '11222333000181', razao_social: 'COOPERATIVA TESTE', agencia: '0498', conta: '12345', dac: '6',
  endereco: 'RUA TESTE', numero: '10', cidade: 'SAO PAULO', cep: '01001000', uf: 'SP',
};
const fav = (extra = {}) => ({
  titular_nome: 'FULANO DE TAL', titular_documento: '52998224725', codigo_banco: '237', agencia: '693', conta: '17512', digito: '9', tipo_conta: 'corrente', ...extra,
});
const linhas = (buf) => buf.toString('latin1').split('\r\n').filter(Boolean);

test('DV da agência Bradesco (módulo 11, pesos 5-4-3-2)', () => {
  assert.equal(dvAgenciaBradesco('0498'), '7');
  assert.equal(dvAgenciaBradesco('693'), '9');
});

test('Bradesco: crédito em conta no leiaute 089/045 com convênio, DV da agência e segmento B', () => {
  const l = linhas(gerarRemessa({
    banco: '237', lote: { id: 7, modalidade: 'credito_conta' }, itens: [{ item_id: 3, valor: 812.76, favorecido: fav() }],
    conta: { ...CONTA, convenio: '409547' }, dataPagamento: '2026-12-03', nsa: 3400, agora: new Date(2026, 11, 3, 8, 59, 29),
  }));
  assert.equal(l.length, 6);
  l.forEach((x) => assert.equal(x.length, 240));
  assert.equal(l[0].slice(32, 52), '409547'.padEnd(20, ' '));
  assert.equal(l[0].slice(52, 58), '004987');
  assert.equal(l[0].slice(157, 166), '003400089');
  assert.equal(l[1].slice(8, 16), 'C2001045');
  assert.equal(l[1].slice(222, 224), '01');
  assert.equal(l[2].slice(17, 43), '000237006939000000017512' + '9 ');
  assert.equal(l[2].slice(119, 134), '000000000081276');
  assert.equal(l[3][13], 'B');
  assert.equal(l[3].slice(18, 32), '00052998224725');
  assert.equal(l[4].slice(17, 41), '000004000000000000081276');
  assert.equal(l[5].slice(17, 29), '000001000006');
});

test('Santander: crédito em conta (folha 30), TED (fornecedores 20) e convênio 0033 + agência + número', () => {
  const conta = { ...CONTA, agencia: '2200', convenio: '00332200008300491072', tipo_pagamento: '30', tipo_pagamento_outros: '20' };
  assert.deepEqual(problemasContaPagadora(conta, '033'), []);
  assert.ok(problemasContaPagadora({ ...conta, convenio: '12345' }, '033').length > 0);
  const l = linhas(gerarRemessa({
    banco: '033', lote: { id: 1, modalidade: 'credito_conta' }, itens: [{ item_id: 1, valor: 256.01, favorecido: fav({ codigo_banco: '033', agencia: '1682', conta: '1005265', digito: '6' }) }],
    conta, dataPagamento: '2026-12-03', nsa: 11,
  }));
  assert.equal(l[1].slice(8, 16), 'C3001031');
  assert.equal(l[2].slice(23, 43), '01682 0000010052656 ');
  // Críticas da homologação Santander (2026-12-30): densidade 00000 e data real do pagamento preenchida
  assert.equal(l[0].slice(166, 171), '00000');
  assert.equal(l[2].slice(154, 162), '03122026');
  // TED (manual Pagamento a Fornecedores V11.7): tipo 20, forma 41, câmara 018, finalidade 00010
  const ted = linhas(gerarRemessa({
    banco: '033', lote: { id: 2, modalidade: 'ted' }, itens: [{ item_id: 1, valor: 100, favorecido: fav({ codigo_banco: '237', agencia: '1234', conta: '55555', digito: '1' }) }],
    conta, dataPagamento: '2026-12-03', nsa: 12,
  }));
  assert.equal(ted[0].slice(163, 166), '060');
  assert.equal(ted[1].slice(8, 16), 'C2041031');
  assert.equal(ted[2].slice(17, 20), '018');
  assert.equal(ted[2].slice(219, 224), '00010');
  assert.deepEqual(problemasItem('033')(fav({ codigo_banco: '237' }), 'ted'), []);
  assert.ok(problemasItem('033')(fav({ codigo_banco: '033' }), 'ted').length > 0);
});

test('Sicredi: TED com câmara 018 e finalidade; PIX com câmara 009 e chave no segmento B', () => {
  const conta = { ...CONTA, convenio: '1234' };
  const ted = linhas(gerarRemessa({
    banco: '748', lote: { id: 2, modalidade: 'ted' }, itens: [{ item_id: 5, valor: 100, favorecido: fav({ codigo_banco: '341', agencia: '0061', conta: '99895', digito: '1' }) }],
    conta, dataPagamento: '2026-12-04', nsa: 1,
  }));
  assert.equal(ted[0].slice(163, 166), '082');
  assert.equal(ted[1].slice(8, 16), 'C2041042');
  assert.equal(ted[2].slice(17, 20), '018');
  assert.equal(ted[2].slice(219, 226), '00010CC');
  const pix = linhas(gerarRemessa({
    banco: '748', lote: { id: 2, modalidade: 'pix' }, itens: [{ item_id: 6, valor: 50, favorecido: fav({ tipo_pix: 'email', chave_pix: 'fulano@exemplo.com' }) }],
    conta, dataPagamento: '2026-12-04', nsa: 2,
  }));
  assert.equal(pix[1].slice(8, 13), 'C2045');
  assert.equal(pix[2].slice(17, 20), '009');
  assert.equal(pix[3].slice(14, 17), '02 ');
  assert.equal(pix[3].slice(127, 226).trim(), 'fulano@exemplo.com');
  assert.equal(nomeArquivoRemessa('748', conta, 'LOTE-000002', 1, new Date(2026, 11, 4)), '12340401.REM');
  assert.equal(nomeArquivoRemessa('748', { convenio: '123' }, 'LOTE-1', 0, new Date(2026, 11, 4)), '12304D00.REM');
});

test('Retorno FEBRABAN: pago (00), agendado (BD) e rejeitado; casa pelo seu número', () => {
  const remessa = gerarRemessa({
    banco: '237', lote: { id: 7, modalidade: 'credito_conta' },
    itens: [{ item_id: 3, valor: 10, favorecido: fav() }, { item_id: 4, valor: 20, favorecido: fav() }, { item_id: 5, valor: 30, favorecido: fav() }],
    conta: { ...CONTA, convenio: '409547' }, dataPagamento: '2026-12-03', nsa: 1,
  });
  const ret = linhas(remessa).map((l, i) => {
    let x = l;
    if (i === 0) x = `${x.slice(0, 142)}2${x.slice(143)}`;
    if (x[7] === '3' && x[13] === 'A') {
      const oc = { '00001': '00', '00003': 'BD', '00005': 'AN' }[x.slice(8, 13)] ?? '';
      x = `${x.slice(0, 154)}03122026${x.slice(119, 134)}${x.slice(177, 230)}${oc.padEnd(10, ' ')}`;
    }
    return x;
  }).join('\r\n');
  const r = lerRetorno(Buffer.from(ret, 'latin1'), '237');
  assert.deepEqual(r.erros, []);
  assert.deepEqual(r.pagamentos.map((p) => [p.ref.itemId, p.resultado]), [[3, 'pago'], [4, 'aguardando'], [5, 'rejeitado']]);
  assert.equal(r.pagamentos[0].documento, '00052998224725');
  assert.match(lerRetorno(remessa, '237').erros[0], /remessa/);
});

test('Itaú: Salários (30) só no crédito em conta; TED/PIX usam Fornecedores', () => {
  assert.equal(tipoDoLote({ tipo_pagamento: '30' }, 'credito_conta'), '30');
  assert.equal(tipoDoLote({ tipo_pagamento: '30' }, 'ted'), '20');
  assert.equal(tipoDoLote({ tipo_pagamento: '30', tipo_pagamento_outros: '98' }, 'pix'), '98');
  assert.equal(tipoDoLote({ tipo_pagamento: '20' }, 'ted'), '20');
});
