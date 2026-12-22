// Extrato OFX (SGML 1.x e XML 2.x) e sugestão de conciliação — dados fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import { lerOfx, sugerirConciliacao } from '../src/repositories/extratoOfx.js';

const SGML = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
CHARSET:1252

<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>BRL
<BANKACCTFROM><BANKID>0341<BRANCHID>0061<ACCTID>998985<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST><DTSTART>20261201<DTEND>20261221
<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261210120000[-3:BRT]<TRNAMT>1500.00<FITID>A1<MEMO>TED RECEBIDA CLIENTE</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261211<TRNAMT>-740,27<FITID>A2<CHECKNUM>123<MEMO>SISPAG FORNECEDORES</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261211<TRNAMT>-12.50<FITID>A3<MEMO>TARIFA</STMTTRN>
</BANKTRANLIST><LEDGERBAL><BALAMT>10747.23<DTASOF>20261221</LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

test('OFX 1.x (SGML): conta, período, saldo e lançamentos', () => {
  const r = lerOfx(Buffer.from(SGML, 'latin1'));
  assert.equal(r.ok, true, r.erros.join());
  assert.deepEqual(r.conta, { banco_codigo: '341', agencia: '0061', conta: '998985' });
  assert.deepEqual(r.periodo, { inicio: '2026-12-01', fim: '2026-12-21' });
  assert.deepEqual(r.saldo, { valor: 10747.23, data: '2026-12-21' });
  assert.equal(r.lancamentos.length, 3);
  assert.deepEqual(r.lancamentos.map((l) => [l.tipo, l.valor, l.data]), [['credito', 1500, '2026-12-10'], ['debito', 740.27, '2026-12-11'], ['debito', 12.5, '2026-12-11']]);
  assert.equal(r.lancamentos[1].documento, '123');
});

test('OFX 2.x (XML) com tags de fechamento', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?><?OFX OFXHEADER="200" VERSION="220"?><OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS>
<BANKACCTFROM><BANKID>237</BANKID><BRANCHID>355</BRANCHID><ACCTID>99641</ACCTID></BANKACCTFROM><BANKTRANLIST>
<STMTTRN><TRNTYPE>CREDIT</TRNTYPE><DTPOSTED>20261215</DTPOSTED><TRNAMT>300.00</TRNAMT><FITID>X9</FITID><NAME>Pagador São Paulo</NAME></STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
  const r = lerOfx(Buffer.from(xml, 'utf8'));
  assert.equal(r.ok, true, r.erros.join());
  assert.equal(r.conta.banco_codigo, '237');
  assert.equal(r.lancamentos[0].descricao, 'Pagador São Paulo');
});

test('arquivo que não é OFX é recusado', () => {
  assert.equal(lerOfx(Buffer.from('banco;data;valor')).ok, false);
});

test('sugestão só com um candidato de mesmo valor, sentido e data até 3 dias', () => {
  const l = { tipo: 'credito', valor: 1500, data: '2026-12-10' };
  const c = [
    { tipo: 'recebimento', id: 1, valor: 1500, data: '2026-12-09', sentido: 'entrada' },
    { tipo: 'lote', id: 2, valor: 1500, data: '2026-12-10', sentido: 'saida' },
    { tipo: 'recebimento', id: 3, valor: 1500, data: '2026-12-20', sentido: 'entrada' },
  ];
  assert.equal(sugerirConciliacao(l, c)?.id, 1);
  assert.equal(sugerirConciliacao(l, [...c, { tipo: 'recebimento', id: 4, valor: 1500, data: '2026-12-11', sentido: 'entrada' }]), null);
});
