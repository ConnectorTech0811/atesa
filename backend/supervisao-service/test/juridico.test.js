// Módulo Jurídico (2026-12-14): perfil, permissões e conversões do repositório (sem banco).
import test from 'node:test';
import assert from 'node:assert/strict';
import { MODULOS_PADRAO, temPermissao } from '../../shared/src/permissoes.js';
import { valorOuNull, decodificarAnexo } from '../src/repositories/juridicoRepository.js';

const req = (tipo, permissoes = {}) => ({
  headers: {
    'x-usuario-id': '1', 'x-usuario-nome': 'Teste', 'x-usuario-tipo': tipo,
    'x-usuario-permissoes': encodeURIComponent(JSON.stringify(permissoes)),
  },
});

test('perfil Jurídico tem o módulo por padrão; Suporte também', () => {
  assert.deepEqual(MODULOS_PADRAO.juridico, ['juridico']);
  assert.ok(MODULOS_PADRAO.suporte.includes('juridico'));
  assert.equal(temPermissao(req('juridico'), 'juridico.processos'), true);
  assert.equal(temPermissao(req('juridico'), 'juridico.dossie'), true);
  assert.equal(temPermissao(req('suporte'), 'juridico.contratos'), true);
});

test('itens do Jurídico podem ser bloqueados e outros perfis só entram com o módulo liberado', () => {
  assert.equal(temPermissao(req('juridico', { 'juridico.dossie': false }), 'juridico.dossie'), false);
  assert.equal(temPermissao(req('juridico', { juridico: false }), 'juridico.processos'), false);
  assert.equal(temPermissao(req('financeiro'), 'juridico.processos'), false);
  assert.equal(temPermissao(req('financeiro', { juridico: true }), 'juridico.processos'), true);
  assert.equal(temPermissao(req('juridico'), 'financeiro.recebimentos'), false);
});

test('valores em reais aceitam formato brasileiro e recusam negativos', () => {
  assert.equal(valorOuNull('1.234,56', 'v'), 1234.56);
  assert.equal(valorOuNull('R$ 10', 'v'), 10);
  assert.equal(valorOuNull('1234.5', 'v'), 1234.5);
  assert.equal(valorOuNull('', 'v'), null);
  assert.throws(() => valorOuNull('-5', 'v'), /valor inválido/);
  assert.throws(() => valorOuNull('abc', 'v'), /valor inválido/);
});

test('anexo: aceita PDF válido, recusa extensão e PDF falso', () => {
  const pdf = Buffer.from('%PDF-1.4 teste').toString('base64');
  assert.equal(decodificarAnexo({ nomeArquivo: 'peticao.pdf', conteudoBase64: pdf }).mime, 'application/pdf');
  assert.throws(() => decodificarAnexo({ nomeArquivo: 'x.exe', conteudoBase64: pdf }), /não aceito/);
  assert.throws(() => decodificarAnexo({ nomeArquivo: 'x.pdf', conteudoBase64: Buffer.from('oi').toString('base64') }), /PDF válido/);
});
