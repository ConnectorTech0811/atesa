import test from 'node:test';
import assert from 'node:assert/strict';
import { temPermissao, MODULOS_PADRAO } from '../../shared/src/permissoes.js';
import { exigirDataEditavelEscalista, exigirAlteracaoPassadaEscalista, escolherAlocacao } from '../src/repositories/escalaFaturamentoRepository.js';
import { exigirClienteNoEscopo, PERFIS_APONTAMENTOS } from '../src/repositories/escopoSupervisao.js';
import { dataLocalISO } from '../../shared/src/datas.js';

const req = (tipo) => ({ headers: { 'x-usuario-id': '7', 'x-usuario-nome': 'T', 'x-usuario-tipo': tipo, 'x-usuario-permissoes': '%7B%7D' } });
const somar = (iso, n) => { const [a, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(a, m - 1, d + n)).toISOString().slice(0, 10); };

test('Supervisão Adm tem os mesmos módulos padrão da Supervisão', () => {
  assert.deepEqual(MODULOS_PADRAO.supervisao_adm, MODULOS_PADRAO.supervisao);
  assert.equal(temPermissao(req('supervisao_adm'), 'monitoramento.apontamentos'), true);
  assert.deepEqual(PERFIS_APONTAMENTOS, ['administrador', 'supervisao', 'supervisao_adm']);
});

test('Escalista não altera plantão de data passada; hoje e futuro liberados', () => {
  const hoje = dataLocalISO();
  const esc = { tipoUsuario: 'escalista' };
  assert.throws(() => exigirDataEditavelEscalista(esc, [somar(hoje, -1)]), (e) => e.status === 403);
  assert.doesNotThrow(() => exigirDataEditavelEscalista(esc, [hoje, somar(hoje, 5)]));
  assert.doesNotThrow(() => exigirDataEditavelEscalista({ tipoUsuario: 'supervisao' }, [somar(hoje, -30)]));
});

test('Escalista corrige horário de plantão passado, sem trocar cooperado, cliente ou data (2026-12-09)', () => {
  const hoje = dataLocalISO();
  const esc = { tipoUsuario: 'escalista' };
  const ontem = somar(hoje, -1);
  assert.doesNotThrow(() => exigirAlteracaoPassadaEscalista(esc, { dataAnterior: ontem, dataNova: ontem, mudouPessoa: false }));
  assert.throws(() => exigirAlteracaoPassadaEscalista(esc, { dataAnterior: ontem, dataNova: ontem, mudouPessoa: true }), (e) => e.status === 403);
  assert.throws(() => exigirAlteracaoPassadaEscalista(esc, { dataAnterior: ontem, dataNova: hoje, mudouPessoa: false }), (e) => e.status === 403);
  assert.doesNotThrow(() => exigirAlteracaoPassadaEscalista(esc, { dataAnterior: hoje, dataNova: somar(hoje, 2), mudouPessoa: true }));
  assert.doesNotThrow(() => exigirAlteracaoPassadaEscalista({ tipoUsuario: 'supervisao' }, { dataAnterior: somar(hoje, -30), dataNova: hoje, mudouPessoa: true }));
});

test('escopo da carteira: null libera; fora do Set recusa', () => {
  assert.doesNotThrow(() => exigirClienteNoEscopo(null, 5));
  assert.doesNotThrow(() => exigirClienteNoEscopo(new Set([5]), 5));
  assert.throws(() => exigirClienteNoEscopo(new Set([5]), 6), (e) => e.status === 403);
  assert.throws(() => exigirClienteNoEscopo(new Set([5]), null), (e) => e.status === 403);
});

test('Escala vincula a alocação ativa do cooperado no cliente da escala, nunca de outro cliente', () => {
  const ativas = [
    { id: 1, empresa_id: 10, unidade_id: 100, vaga_id: 1000 }, // ATESA
    { id: 2, empresa_id: 20, unidade_id: 200, vaga_id: 2000 }, // GRALAB
    { id: 3, empresa_id: 20, unidade_id: 201, vaga_id: 2001 },
  ];
  assert.equal(escolherAlocacao(ativas, { empresaId: 20, vagaId: 2001 }).id, 3);
  assert.equal(escolherAlocacao(ativas, { empresaId: 20, unidadeId: 200 }).id, 2);
  assert.equal(escolherAlocacao(ativas, { empresaId: 20 }).id, 2);
  assert.equal(escolherAlocacao(ativas, { empresaId: 30 }), null);
  // Alocação informada de outro cliente não vale
  assert.equal(escolherAlocacao(ativas, { empresaId: 20, alocacaoId: 1 }).id, 2);
  // Única alocação ativa de outro cliente não é mais usada (caso "Não alocado"/cliente errado)
  assert.equal(escolherAlocacao([ativas[0]], { empresaId: 20 }), null);
  assert.equal(escolherAlocacao([ativas[0]], {}).id, 1);
});
