// Juros e multa na baixa de cobranças (resposta do Caio, 2026-12-22) — percentuais fictícios.
import test from 'node:test';
import assert from 'node:assert/strict';
import { calcularEncargos, diasDeAtraso } from '../src/repositories/encargosCobranca.js';
import { classificarPagamentos } from '../src/repositories/retornoBancario.js';

test('dias de atraso: zero até o vencimento, dias corridos depois', () => {
  assert.equal(diasDeAtraso('2026-12-10', '2026-12-10'), 0);
  assert.equal(diasDeAtraso('2026-12-10', '2026-12-05'), 0);
  assert.equal(diasDeAtraso('2026-12-10', '2026-12-25'), 15);
  assert.equal(diasDeAtraso('2026-02-27', '2026-03-02'), 3);
});

test('sem percentuais configurados nada é cobrado', () => {
  assert.deepEqual(calcularEncargos({ saldo: 1000, vencimento: '2026-12-01', dataPagamento: '2026-12-31' }),
    { dias: 30, multa: 0, juros: 0, total: 0 });
});

test('multa uma vez e juros simples proporcionais aos dias', () => {
  const e = calcularEncargos({ saldo: 1000, vencimento: '2026-12-01', dataPagamento: '2026-12-16', multaPct: 2, jurosMesPct: 1 });
  assert.equal(e.dias, 15);
  assert.equal(e.multa, 20);
  assert.equal(e.juros, 5); // 1000 × 1% ÷ 30 × 15
  assert.equal(e.total, 25);
});

test('pago em dia ou sem saldo: sem encargos', () => {
  assert.equal(calcularEncargos({ saldo: 1000, vencimento: '2026-12-10', dataPagamento: '2026-12-10', multaPct: 2, jurosMesPct: 1 }).total, 0);
  assert.equal(calcularEncargos({ saldo: 0, vencimento: '2026-12-01', dataPagamento: '2026-12-20', multaPct: 2, jurosMesPct: 1 }).total, 0);
});

test('retorno: juros informados pelo banco não deixam a cobrança "a maior"', () => {
  const cob = [{ id: 1, codigo: 'COB-1', banco_codigo: '341', nosso_numero: '123', valor: 1000, valor_recebido: 0, status: 'aberta' }];
  const [l] = classificarPagamentos([{ identificador: 'COB-1', data_pagamento: '2026-12-20', valor_pago: 1025, juros: 25 }], cob);
  assert.equal(l.classificacao, 'integral');
  const [sem] = classificarPagamentos([{ identificador: 'COB-1', data_pagamento: '2026-12-20', valor_pago: 1025 }], cob);
  assert.equal(sem.classificacao, 'a_maior');
});
