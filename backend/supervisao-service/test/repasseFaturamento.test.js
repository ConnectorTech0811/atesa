// Repasse aos cooperados pela apuração do faturamento (respostas da ATESA, 2026-12-22)
import test from 'node:test';
import assert from 'node:assert/strict';
import { lancamentosDoItemFaturamento, calcularPendencias, proximaCompetencia } from '../src/repositories/pagamentosCooperadosRepository.js';
import { calcularLinhaValores } from '../src/repositories/gerado/calculoValoresFaturamento.js';

const item = { processo_id: 7, chave_item: 'A37' };

test('item aprovado vira créditos por rubrica e descontos do cliente', () => {
  const l = lancamentosDoItemFaturamento(item, {
    remuneracao: 786.21, periculosidade: 0, hora_excedente: 10, hora_excedente_100: 5, dsr_folga: 0,
    ad_noturno: 89.26, insalubridade: 91.27, vt: 40, vr: 0, ajuda_custo: 0, bonificacao: 0, reembolso: 0,
    desc_refeicao: 12.5, desc_estacionamento: 0, desc_farmacia: 0,
  });
  const por = Object.fromEntries(l.map((x) => [x.categoria, x]));
  assert.equal(por.remuneracao.rubrica, '1010');
  assert.equal(por.remuneracao.valor, 801.21); // remuneração + horas excedentes
  assert.equal(por.adicional_noturno.rubrica, '1020');
  assert.equal(por.insalubridade.rubrica, '1021');
  assert.equal(por.auxilio_transporte.rubrica, '2027');
  assert.equal(por.desconto_cliente.tipo, 'debito');
  assert.equal(por.auxilio_refeicao, undefined); // zero não gera lançamento
  assert.equal(new Set(l.map((x) => x.chave)).size, l.length);
});

test('cálculo do servidor: hora da HSM (14,30 + 1,66 insal.; ad. noturno 3,19/h)', () => {
  const v = calcularLinhaValores(
    { total_horas: 54.98, ad_noturno: 27.98, dias_trabalhados: 4, pl_diurno: 1, pl_noturno: 4, hora_excedente: 3, unidade_id: 15 },
    { id: 45, salario_base: 14.3, tipo_escala: 'plantao', recebe_por: 'hora', insalubridade: 'media', periculosidade: false,
      adicional_noturno: true, valor_vr_dia: 0, valor_vt_dia: 0, horario: '', valor_insalubridade: 1.66, valor_adicional_noturno: 3.19 },
    { taxaAdmPorUnidade: new Map([[15, 11.5]]), taxaAdmPadrao: null, issPercentual: 2, issRetido: true, irrf: 1.5, pis: 0.65, cofins: 3, dar: 100 / 12, salarioMinimo: 1621 },
  );
  assert.equal(v.unidade, 'hora');
  assert.equal(v.remuneracao, 786.21); // 14,30 × 54,98
  assert.equal(v.insalubridade, 91.27); // 1,66 × 54,98
  assert.equal(v.ad_noturno, 89.26); // 3,19 × 27,98
  assert.equal(v.hora_excedente, 0); // na vaga por hora as horas já estão no total
});

test('inativo/desligado com dias faturados não fica retido; sem trabalho, fica', () => {
  const base = { cooperado: { status: 2, cpf: '' }, bloqueiosAtivos: [], dadosBancarios: null, liquido: 100, recebimento: { confirmado: true } };
  assert.ok(calcularPendencias(base).some((p) => p.codigo === 'situacao_cadastral'));
  assert.ok(!calcularPendencias({ ...base, temTrabalhoFaturado: true }).some((p) => p.codigo === 'situacao_cadastral'));
});

test('saldo negativo vai para a competência seguinte', () => {
  assert.equal(proximaCompetencia('2026-11'), '2026-12');
  assert.equal(proximaCompetencia('2026-12'), '2027-01');
});
