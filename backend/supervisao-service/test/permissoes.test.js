import test from 'node:test';
import assert from 'node:assert/strict';
import { temPermissao, exigirPermissao, MODULOS_PADRAO } from '../../shared/src/permissoes.js';
import { podeAcessarItemMonitoramento, podeAcessarItemFinanceiro } from '../src/routes/acesso.js';

const req = (tipo, p = {}) => ({
  headers: {
    'x-usuario-id': '7',
    'x-usuario-nome': 'Teste',
    'x-usuario-tipo': tipo,
    'x-usuario-permissoes': encodeURIComponent(JSON.stringify(p)),
  },
});

test('administrador tem tudo, inclusive itens restritos', () => {
  assert.equal(temPermissao(req('administrador', { usuarios: false }), 'usuarios.criar'), true);
  assert.equal(temPermissao(req('administrador'), 'financeiro.excecao_pagamento'), true);
});

test('módulo padrão do perfil: liberado sem nada salvo e bloqueado quando desmarcado', () => {
  for (const [perfil, modulos] of Object.entries(MODULOS_PADRAO)) {
    for (const m of modulos) {
      assert.equal(temPermissao(req(perfil), m), true, `${perfil} deveria ter ${m}`);
      assert.equal(temPermissao(req(perfil, { [m]: false }), m), false, `${perfil} com ${m}=false`);
      assert.equal(temPermissao(req(perfil, { [m]: false }), `${m}.qualquer`), false, `item de ${m} sem o módulo`);
    }
  }
});

test('módulo fora do padrão: só com concessão explícita; itens seguem o módulo', () => {
  assert.equal(temPermissao(req('ra'), 'beneficios'), false);
  assert.equal(temPermissao(req('ra'), 'beneficios.alocar'), false);
  assert.equal(temPermissao(req('ra', { beneficios: true }), 'beneficios.alocar'), true);
  assert.equal(temPermissao(req('ra', { beneficios: true, 'beneficios.alocar': false }), 'beneficios.alocar'), false);
  assert.equal(temPermissao(req('consultor', { 'usuarios.criar': true }), 'usuarios.criar'), false, 'item sem o módulo não vale');
});

test('item desmarcado bloqueia só ele', () => {
  const p = { 'monitoramento.editar': false };
  assert.equal(temPermissao(req('supervisao', p), 'monitoramento.editar'), false);
  assert.equal(temPermissao(req('supervisao', p), 'monitoramento.apontamentos'), true);
});

test('suporte segue as permissões (não é mais acesso total)', () => {
  assert.equal(temPermissao(req('suporte'), 'financeiro.pagamentos'), true);
  assert.equal(temPermissao(req('suporte', { financeiro: false }), 'financeiro.pagamentos'), false);
  assert.equal(temPermissao(req('suporte', { 'usuarios.criar': false }), 'usuarios.criar'), false);
  assert.equal(temPermissao(req('suporte'), 'financeiro.excecao_pagamento'), false, 'restrito exige concessão');
  assert.equal(temPermissao(req('suporte', { 'financeiro.excecao_pagamento': true }), 'financeiro.excecao_pagamento'), true);
});

test('itens padrão sem o módulo: Faturamento e Escalista', () => {
  assert.equal(podeAcessarItemMonitoramento(req('faturamento'), 'monitoramento.faturamento'), true);
  assert.equal(podeAcessarItemMonitoramento(req('faturamento', { 'monitoramento.faturamento': false }), 'monitoramento.faturamento'), false);
  assert.equal(podeAcessarItemMonitoramento(req('faturamento'), 'monitoramento.escalas'), false);
  assert.equal(podeAcessarItemMonitoramento(req('escalista'), 'monitoramento.escalas'), true);
  assert.equal(podeAcessarItemMonitoramento(req('escalista', { monitoramento: true }), 'monitoramento.apontamentos'), false);
});

test('financeiro: restrito exige o item e o módulo', () => {
  assert.equal(podeAcessarItemFinanceiro(req('financeiro'), 'financeiro.pagamentos'), true);
  assert.equal(podeAcessarItemFinanceiro(req('financeiro'), 'financeiro.excecao_pagamento'), false);
  assert.equal(podeAcessarItemFinanceiro(req('financeiro', { 'financeiro.excecao_pagamento': true }), 'financeiro.excecao_pagamento'), true);
  assert.equal(podeAcessarItemFinanceiro(req('ra', { 'financeiro.excecao_pagamento': true }), 'financeiro.excecao_pagamento'), false);
  assert.equal(podeAcessarItemFinanceiro(req('escalista', { financeiro: true }), 'financeiro.pagamentos'), false);
});

test('exigirPermissao responde 401 sem usuário e 403 sem permissão', () => {
  const res = () => ({ code: 0, status(c) { this.code = c; return this; }, json() { return this; } });
  let r = res(); let passou = false;
  exigirPermissao('usuarios.criar')({ headers: {} }, r, () => { passou = true; });
  assert.equal(r.code, 401); assert.equal(passou, false);
  r = res();
  exigirPermissao('usuarios.criar')(req('consultor'), r, () => { passou = true; });
  assert.equal(r.code, 403); assert.equal(passou, false);
  exigirPermissao('usuarios.criar', 'empresas.criar')(req('consultor'), res(), () => { passou = true; });
  assert.equal(passou, true, 'basta uma das funcionalidades');
});
