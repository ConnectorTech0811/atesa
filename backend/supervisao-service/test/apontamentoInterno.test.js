// Apontamento interno (2026-12-17): regras de marcação, horário do cadastro e quem ajusta (sem banco).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  continuaJornadaDeOntem,
  agoraSaoPaulo, validarHorarioCadastro, minutosPrevistos, totaisDoDia, proximasMarcacoes,
  motivoBloqueio, podeAjustar, somarDias,
} from '../src/repositories/apontamentoInternoRepository.js';
import { rotaPermitidaParaPerfil } from '../../shared/src/restricoesPerfil.js';

const HORARIO = { entrada: '08:00', saida_almoco: '12:00', retorno_almoco: '13:00', saida: '17:00' };
const agora = (dataHora) => ({ data: dataHora.slice(0, 10), hora: dataHora.slice(11), dataHora });

test('hora do servidor em São Paulo (UTC−3), não a do computador', () => {
  const a = agoraSaoPaulo(new Date('2026-12-17T02:30:00Z'));
  assert.deepEqual(a, { data: '2026-12-16', hora: '23:30:00', dataHora: '2026-12-16 23:30:00' });
});

test('horário do cadastro: os 4 horários são obrigatórios (almoço também) e o almoço fica dentro do expediente', () => {
  assert.equal(validarHorarioCadastro(HORARIO).ok, true);
  assert.deepEqual(validarHorarioCadastro({ ...HORARIO, entrada: '8:00' }).horario, HORARIO);
  assert.match(validarHorarioCadastro({ entrada: '08:00', saida: '17:00' }).erro, /4 horários/);
  assert.equal(validarHorarioCadastro({ entrada: '08:00' }).ok, false);
  assert.equal(validarHorarioCadastro({ entrada: '18:00', saida: '17:00' }).ok, false);
  assert.equal(validarHorarioCadastro({ ...HORARIO, retorno_almoco: '' }).ok, false);
  assert.equal(validarHorarioCadastro({ ...HORARIO, saida_almoco: '07:00' }).ok, false);
  assert.equal(validarHorarioCadastro({ ...HORARIO, entrada: '25:00' }).ok, false);
});

test('previsto desconta o almoço; total e saldo do dia', () => {
  assert.equal(minutosPrevistos(HORARIO), 480);
  const dia = {
    entrada: '2026-12-17 07:55:00', saida_almoco: '2026-12-17 12:00:00',
    retorno_almoco: '2026-12-17 13:10:00', saida: '2026-12-17 17:05:00',
  };
  assert.deepEqual(totaisDoDia(dia, 480), { totalMin: 480, saldoMin: 0 });
  assert.deepEqual(totaisDoDia({ ...dia, saida: "2026-12-17 16:30:00" }, 480), { totalMin: 445, saldoMin: -35 });
  assert.deepEqual(totaisDoDia({ entrada: dia.entrada }, 480), { totalMin: null, saldoMin: null });
  // Sem almoço registrado não desconta nada
  assert.equal(totaisDoDia({ entrada: dia.entrada, saida: dia.saida }, 480).totalMin, 550);
});

test('ordem das marcações: entrada, almoço, retorno e fim, sem pular o almoço', () => {
  assert.deepEqual(proximasMarcacoes({}), ['entrada']);
  assert.deepEqual(proximasMarcacoes({ entrada: 'x' }), ['saida_almoco']);
  assert.deepEqual(proximasMarcacoes({ entrada: 'x', saida_almoco: 'x' }), ['retorno_almoco']);
  assert.deepEqual(proximasMarcacoes({ entrada: 'x', saida_almoco: 'x', retorno_almoco: 'x' }), ['saida']);
  assert.deepEqual(proximasMarcacoes({ entrada: 'x', saida: 'x' }), []);
});

test('entrada liberada só 15 min antes do horário; fim só 60 min depois da entrada', () => {
  assert.match(motivoBloqueio('entrada', { horario: HORARIO, agora: agora('2026-12-17 07:44:00') }), /07:45/);
  assert.equal(motivoBloqueio('entrada', { horario: HORARIO, agora: agora('2026-12-17 07:45:00') }), null);
  assert.equal(motivoBloqueio('entrada', { horario: HORARIO, agora: agora('2026-12-17 10:00:00') }), null);
  const marcas = { entrada: '2026-12-17 08:00:00' };
  const comAlmoco = { ...marcas, saida_almoco: '2026-12-17 08:10:00', retorno_almoco: '2026-12-17 08:20:00' };
  assert.match(motivoBloqueio('saida', { marcas: comAlmoco, horario: HORARIO, agora: agora('2026-12-17 08:30:00') }), /faltam 30 min/);
  assert.equal(motivoBloqueio('saida', { marcas: comAlmoco, horario: HORARIO, agora: agora('2026-12-17 09:00:00') }), null);
  assert.match(motivoBloqueio('saida', { marcas, horario: HORARIO, agora: agora('2026-12-17 17:00:00') }), /Saída para almoço/);
  assert.match(motivoBloqueio('retorno_almoco', { marcas, horario: HORARIO, agora: agora('2026-12-17 12:00:00') }), /Saída para almoço/);
  assert.match(motivoBloqueio('entrada', { marcas, horario: HORARIO, agora: agora('2026-12-17 12:00:00') }), /próxima marcação/);
  assert.match(motivoBloqueio('saida', { marcas: { ...marcas, saida: 'x' }, horario: HORARIO, agora: agora('2026-12-17 18:00:00') }), /encerrado/);
  assert.equal(motivoBloqueio('aceite', { horario: HORARIO, agora: agora('2026-12-17 08:00:00') }), 'Tipo de marcação inválido.');
});

test('ajuste: gestor da área, Raquel/Edilaine e Administrador; o cooperado só visualiza as próprias', () => {
  const alvo = { id: 10, gestor_apontamento_id: 5 };
  assert.equal(podeAjustar({ solicitante: { id: 5 }, alvo }), true);
  assert.equal(podeAjustar({ solicitante: { id: 6 }, alvo }), false);
  assert.equal(podeAjustar({ solicitante: { id: 6 }, alvo, gerenteGeral: true }), true);
  assert.equal(podeAjustar({ solicitante: { id: 10 }, alvo }), false);
  assert.equal(podeAjustar({ solicitante: { id: 10 }, alvo, gerenteGeral: true }), false);
  assert.equal(podeAjustar({ solicitante: { id: 10 }, alvo, ehAdministrador: true }), true);
});

test('virada de mês e de ano nas datas', () => {
  assert.equal(somarDias('2026-12-31', 1), '2027-01-01');
  assert.equal(somarDias('2026-03-01', -1), '2026-02-28');
});

test('escalista que for cooperada interna alcança as rotas do Apontamento', () => {
  assert.equal(rotaPermitidaParaPerfil('escalista', 'POST', '/api/supervisao/apontamento-interno/marcar', 1), true);
  assert.equal(rotaPermitidaParaPerfil('escalista', 'GET', '/api/supervisao/apontamentos', 1), false);
});

test('ciclo recomeça no dia seguinte mesmo com o dia anterior incompleto; só horário noturno continua', () => {
  const diurno = { entrada: '08:30', saida_almoco: '12:00', retorno_almoco: '13:00', saida: '17:30' };
  const noturno = { entrada: '19:00', saida_almoco: '00:00', retorno_almoco: '01:00', saida: '07:00' };
  const agora = { data: '2026-12-23', hora: '08:55:00', dataHora: '2026-12-23 08:55:00' };
  // Caso do Matheus: entrada às 17:30 de ontem, sem as demais marcações → hoje começa jornada nova
  assert.equal(continuaJornadaDeOntem({ entrada: '2026-12-22 17:30:00' }, diurno, agora), false);
  assert.equal(continuaJornadaDeOntem({ entrada: '2026-12-22 19:00:00' }, noturno, { ...agora, dataHora: '2026-12-23 03:00:00' }), true);
  assert.equal(continuaJornadaDeOntem({ entrada: '2026-12-22 19:00:00' }, noturno, { ...agora, dataHora: '2026-12-23 16:00:00' }), false);
  assert.equal(continuaJornadaDeOntem({ entrada: '2026-12-22 19:00:00', saida: '2026-12-23 07:00:00' }, noturno, agora), false);
});
