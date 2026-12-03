import test from 'node:test';
import assert from 'node:assert/strict';
import { temPermissao, MODULOS_PADRAO } from '../../shared/src/permissoes.js';
import { exigirDataEditavelEscalista } from '../src/repositories/escalaFaturamentoRepository.js';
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

test('escopo da carteira: null libera; fora do Set recusa', () => {
  assert.doesNotThrow(() => exigirClienteNoEscopo(null, 5));
  assert.doesNotThrow(() => exigirClienteNoEscopo(new Set([5]), 5));
  assert.throws(() => exigirClienteNoEscopo(new Set([5]), 6), (e) => e.status === 403);
  assert.throws(() => exigirClienteNoEscopo(new Set([5]), null), (e) => e.status === 403);
});
