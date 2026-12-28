import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apurarAlocacoes, resolverAlocacao } from '../src/repositories/apuracaoFaturamento.js';

const periodo = { inicio: '2026-10-01', fim: '2026-10-31' };
const vagaNoturna = { horario: '19:00 às 07:00', adicional_noturno: 1, desconta_refeicao: 0 };
const aloc = (id, extra = {}) => ({ id, candidato_id: 1, empresa_id: 100, vaga_id: 5, data_inicio: '2026-01-01', data_fim: null, vaga_params: vagaNoturna, ...extra });
const bat = (tipo, ts, extra = {}) => ({ candidato_id: 1, alocacao_id: 10, vaga_id: 5, tipo_evento: tipo, timestamp_dispositivo: ts, data_referencia: ts.slice(0, 10), ...extra });
const base = { alocacoes: [aloc(10)], todasAlocacoes: [aloc(10)], escalas: [], complementos: [], periodo, hoje: '2026-11-05', empresaId: 100 };

test('noturno 12x36: horas, adicional noturno e plantões', () => {
  const r = apurarAlocacoes({ ...base, apontamentos: [
    bat('jornada_inicio', '2026-10-01 19:00:00'), bat('jornada_fim', '2026-10-02 07:00:00'),
    bat('jornada_inicio', '2026-10-03 19:00:00'), bat('jornada_fim', '2026-10-04 07:00:00'),
  ] }).get(10);
  assert.equal(r.minutos_trabalhados / 60, 24);
  assert.equal(r.minutos_ad_noturno / 60, 14);
  assert.equal(r.pl_noturno, 2);
  assert.equal(r.dias.size, 2);
  assert.equal(r.minutos_extra, 0);
  assert.equal(r.inconsistencias.length, 0);
});

test('plantão que começa no último dia entra no mês; o que começou no mês anterior não', () => {
  const r = apurarAlocacoes({ ...base, apontamentos: [
    bat('jornada_inicio', '2026-09-30 19:00:00'), bat('jornada_fim', '2026-10-01 07:00:00'),
    bat('jornada_inicio', '2026-10-31 19:00:00'), bat('jornada_fim', '2026-11-01 07:00:00'),
  ] }).get(10);
  assert.equal(r.minutos_trabalhados / 60, 12);
  assert.deepEqual([...r.dias], ['2026-10-31']);
  assert.equal(r.inconsistencias.length, 0);
});

test('escala: prevista sem batida vira falta e inconsistência; realizada conta; futura ignora', () => {
  const escalas = [
    { candidato_id: 1, alocacao_id: 10, data: '2026-10-05', hora_inicio: '19:00:00', duracao_minutos: 720, status: 'prevista' },
    { candidato_id: 1, alocacao_id: 10, data: '2026-10-07', hora_inicio: '19:00:00', duracao_minutos: 720, status: 'realizada' },
    { candidato_id: 1, alocacao_id: 10, data: '2026-10-30', hora_inicio: '19:00:00', duracao_minutos: 720, status: 'prevista' },
  ];
  const r = apurarAlocacoes({ ...base, hoje: '2026-10-20', escalas, apontamentos: [] }).get(10);
  assert.equal(r.minutos_falta / 60, 12);
  assert.equal(r.minutos_trabalhados / 60, 12);
  assert.equal(r.minutos_escala / 60, 36);
  assert.deepEqual(r.inconsistencias.map((i) => i.tipo), ['plantao_sem_apontamento']);
  assert.equal(r.avisos[0].tipo, 'realizada_sem_apontamento');
});

test('batida sem alocação: cooperado com um posto é atribuída; com dois postos ativos, não fatura', () => {
  const semAloc = [bat('jornada_inicio', '2026-10-01 19:00:00', { alocacao_id: null, vaga_id: null }), bat('jornada_fim', '2026-10-02 07:00:00', { alocacao_id: null, vaga_id: null })];
  assert.equal(apurarAlocacoes({ ...base, apontamentos: semAloc }).get(10).minutos_trabalhados, 720);

  const outro = { id: 20, candidato_id: 1, empresa_id: 200, vaga_id: 9, data_inicio: '2026-01-01', data_fim: null };
  const r = apurarAlocacoes({ ...base, todasAlocacoes: [aloc(10), outro], apontamentos: semAloc }).get(10);
  assert.equal(r.minutos_trabalhados, 0);
  assert.equal(r.inconsistencias[0].tipo, 'sem_alocacao');
});

test('batida de outro cliente não entra', () => {
  const outro = { id: 20, candidato_id: 1, empresa_id: 200, vaga_id: 9, data_inicio: '2026-01-01', data_fim: null };
  const r = apurarAlocacoes({ ...base, todasAlocacoes: [aloc(10), outro], apontamentos: [
    bat('jornada_inicio', '2026-10-01 19:00:00', { alocacao_id: 20 }), bat('jornada_fim', '2026-10-02 07:00:00', { alocacao_id: 20 }),
    bat('jornada_inicio', '2026-10-09 07:00:00', { alocacao_id: 20 }),
  ] }).get(10);
  assert.equal(r.minutos_trabalhados, 0);
  assert.equal(r.inconsistencias.length, 0);
});

test('extra automática + complemento no mesmo dia sinaliza possível duplicidade', () => {
  const r = apurarAlocacoes({
    ...base,
    apontamentos: [bat('jornada_inicio', '2026-10-01 19:00:00'), bat('jornada_fim', '2026-10-02 09:00:00')],
    complementos: [{ candidato_id: 1, alocacao_id: 10, data_referencia: '2026-10-01', tipo: 'hora_extra', quantidade_minutos: 120 }],
  }).get(10);
  assert.equal(r.minutos_extra, 120);
  assert.equal(r.minutos_extra_manual, 120);
  assert.equal(r.inconsistencias[0].tipo, 'possivel_extra_duplicado');
});

test('resolverAlocacao usa vaga e período', () => {
  const lista = [
    { id: 1, empresa_id: 100, vaga_id: 5, data_inicio: '2026-01-01', data_fim: '2026-06-30' },
    { id: 2, empresa_id: 100, vaga_id: 6, data_inicio: '2026-07-01', data_fim: null },
  ];
  assert.equal(resolverAlocacao({}, lista, '2026-03-10'), 1);
  assert.equal(resolverAlocacao({}, lista, '2026-08-10'), 2);
  assert.equal(resolverAlocacao({ alocacao_id: 7 }, lista, '2026-08-10'), 7);
});

test('cooperado só com plantão na escala do cliente (cobertura) entra na linha "sem alocação" com as batidas', () => {
  const linhaEscala = { id: -2, sem_alocacao: true, candidato_id: 2, empresa_id: 100, vaga_id: 5, vaga_params: vagaNoturna };
  // O cooperado 2 é alocado em OUTRO cliente: a batida perto do plantão deste cliente fica aqui
  const outra = { id: 77, candidato_id: 2, empresa_id: 999, vaga_id: 9, data_inicio: '2026-01-01', data_fim: null };
  const r = apurarAlocacoes({
    ...base,
    alocacoes: [aloc(10), linhaEscala],
    todasAlocacoes: [aloc(10), outra],
    escalas: [{ candidato_id: 2, alocacao_id: null, empresa_id_efetiva: 100, vaga_id: 5, data: '2026-10-05', hora_inicio: '19:00:00', duracao_minutos: 720, status: 'prevista' }],
    apontamentos: [
      bat('jornada_inicio', '2026-10-05 19:05:00', { candidato_id: 2, alocacao_id: 77, vaga_id: 9 }),
      bat('jornada_fim', '2026-10-06 07:00:00', { candidato_id: 2, alocacao_id: 77, vaga_id: 9 }),
    ],
  }).get(-2);
  assert.equal(r.minutos_escala, 720);
  assert.equal(Math.round(r.minutos_trabalhados), 715);
  assert.equal(r.pl_noturno, 1);
  assert.ok(r.inconsistencias.some((i) => i.tipo === 'escala_sem_alocacao'));
});

test('horas do mês da planilha do cliente: somam horas, dias, HE 50% e AN na linha da mesma atividade', () => {
  const a1 = aloc(10, { cargo: 'AUXILIAR DE ENFERMAGEM' });
  const a2 = aloc(11, { cargo: 'ENFERMEIRO', vaga_id: 6 });
  const r = apurarAlocacoes({
    ...base, alocacoes: [a1, a2], todasAlocacoes: [a1, a2], apontamentos: [],
    horasMensais: [
      { candidato_id: 1, atividade: 'AUXILIAR DE ENFERMAGEM', dias: 22, total_horas: 175.55, he50_horas: 3.11, an_horas: 153.55 },
      { candidato_id: 1, atividade: 'COBERTURA - AUXILIAR DE ENFERMAGEM', dias: 2, total_horas: 16.66, he50_horas: 0, an_horas: 0 },
      { candidato_id: 1, atividade: 'ENFERMEIRA', dias: 1, total_horas: 8, he50_horas: 0, an_horas: 0 },
    ],
  });
  const aux = r.get(10);
  assert.equal(aux.minutos_trabalhados, Math.round(175.55 * 60) + Math.round(16.66 * 60));
  assert.equal(aux.dias_mensais, 24);
  assert.equal(aux.minutos_extra_manual, Math.round(3.11 * 60));
  assert.equal(aux.minutos_ad_noturno_manual, Math.round(153.55 * 60));
  assert.equal(aux.inconsistencias.length, 0);
  assert.equal(r.get(11).minutos_trabalhados, 480);
  assert.equal(r.get(11).dias_mensais, 1);
});

test('horas do mês sem alocação ativa viram divergência', () => {
  const linha = { id: -1, sem_alocacao: true, candidato_id: 1, empresa_id: 100, cargo: 'CUIDADOR' };
  const r = apurarAlocacoes({
    ...base, alocacoes: [linha], todasAlocacoes: [], apontamentos: [],
    horasMensais: [{ candidato_id: 1, atividade: 'CUIDADOR', dias: 15, total_horas: 180, he50_horas: 0, an_horas: 0 }],
  }).get(-1);
  assert.equal(r.minutos_trabalhados, 180 * 60);
  assert.equal(r.inconsistencias[0].tipo, 'escala_sem_alocacao');
});

test('horas do mês: dias viram plantões pelo turno da vaga e somam folga, DSR e não exerceu', () => {
  const noturna = aloc(10, { cargo: 'AUXILIAR DE LABORATÓRIO NOTURNO', vaga_params: { horario: '20:00 às 05:00 (seg a sex) / 20:00 às 23:00 (sáb)' } });
  const diurna = aloc(11, { cargo: 'AUXILIAR DE LABORATÓRIO DIURNO 2', vaga_id: 6, vaga_params: { horario: '11:00 às 20:00' } });
  const r = apurarAlocacoes({
    ...base, alocacoes: [noturna, diurna], todasAlocacoes: [noturna, diurna], apontamentos: [],
    horasMensais: [
      { candidato_id: 1, atividade: 'AUXILIAR DE LABORATÓRIO NOTURNO', dias: 20, total_horas: 177.97, he50_horas: 2.76, an_horas: 134, nao_exerceu: 2, folga: 5, dsr: 4 },
      { candidato_id: 1, atividade: 'AUXILIAR DE LABORATÓRIO DIURNO 2', dias: 3, total_horas: 27, he50_horas: 0, an_horas: 0 },
    ],
  });
  const n = r.get(10);
  assert.equal(n.pl_noturno, 20);
  assert.equal(n.pl_diurno, 0);
  assert.equal(n.folga_mensal, 5);
  assert.equal(n.dsr_mensal, 4);
  assert.equal(n.nao_exerceu_mensal, 2);
  assert.equal(r.get(11).pl_diurno, 3);
});
