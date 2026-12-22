/**
 * Checagem de "Permissões e Grupos" no servidor (2026-12-01).
 *
 * Mesma regra do frontend (PermissoesContext.temPermissao + DashboardLayout.podeAcessarRota):
 *  - Administrador: tudo.
 *  - Módulo padrão do perfil: liberado, salvo se a permissão efetiva for false.
 *    Módulo fora do padrão: só se a permissão efetiva for true (grupo ou individual).
 *  - Item (ex.: 'usuarios.criar'): exige o módulo e não pode estar false.
 *  - Itens restritos: só Administrador ou concessão explícita (true).
 *
 * As permissões efetivas chegam em x-usuario-permissoes, carregadas a cada requisição pelo
 * api/index.js (não as do token do login). Manter igual a frontend/src/auth/regrasPermissao.ts.
 * Suporte segue as mesmas regras (o que for desmarcado bloqueia).
 */
import { obterTipo, obterPermissoes, obterUsuarioAutenticado } from './auth.js';

export const MODULOS_PADRAO = {
  consultor: ['empresas', 'parametro'],
  executivo_contas: ['executivo', 'agenda', 'parametro'],
  parametro: ['parametro'],
  ra: ['ra', 'parametro'],
  beneficios: ['beneficios', 'esocial', 'parametro'],
  supervisao: ['monitoramento', 'agenda', 'empresas', 'parametro'],
  // Supervisão Adm (2026-12-03): mesmos módulos; nos Apontamentos vê os clientes de todos os supervisores da região
  supervisao_adm: ['monitoramento', 'agenda', 'empresas', 'parametro'],
  faturamento: ['empresas', 'taxas', 'esocial_fechamento', 'parametro'],
  financeiro: ['taxas', 'financeiro', 'parametro'],
  suporte: ['usuarios', 'empresas', 'executivo', 'agenda', 'permissoes', 'parametro', 'ra', 'beneficios', 'esocial', 'esocial_folha', 'esocial_fechamento', 'monitoramento', 'taxas', 'financeiro', 'juridico'],
  // Jurídico (2026-12-14): processos, prazos, contratos, ocorrências e dossiê do cooperado
  juridico: ['juridico'],
  escalista: [],
};

/** Itens liberados por padrão para o perfil sem o módulo inteiro. */
export const ITENS_PADRAO = {
  faturamento: ['monitoramento.faturamento'],
  escalista: ['monitoramento.escalas'],
};

/** Itens que nenhum perfil recebe por padrão (só Administrador ou concessão explícita). */
export const ITENS_RESTRITOS = ['financeiro.excecao_pagamento', 'financeiro.gestor_nfse'];

/** true se o usuário da requisição pode usar o módulo/item. */
export function temPermissao(req, funcionalidade) {
  const tipo = obterTipo(req);
  if (tipo === 'administrador') return true;
  const p = obterPermissoes(req);
  if (ITENS_RESTRITOS.includes(funcionalidade)) return p[funcionalidade] === true;
  const [modulo] = String(funcionalidade).split('.');
  const ehItem = funcionalidade.includes('.');
  if (ehItem && (ITENS_PADRAO[tipo] ?? []).includes(funcionalidade)) return p[funcionalidade] !== false;
  const moduloPadrao = (MODULOS_PADRAO[tipo] ?? []).includes(modulo);
  const moduloOk = moduloPadrao ? p[modulo] !== false : p[modulo] === true;
  if (!moduloOk) return false;
  return ehItem ? p[funcionalidade] !== false : true;
}

/**
 * Middleware: exige ao menos uma das funcionalidades. Responde 401 sem usuário e 403 sem permissão.
 * Ex.: router.post('/usuarios', exigirPermissao('usuarios.criar'), ...)
 */
export function exigirPermissao(...funcionalidades) {
  return (req, res, next) => {
    if (!obterUsuarioAutenticado(req)) return res.status(401).json({ erro: 'Usuário não identificado.' });
    if (funcionalidades.some((f) => temPermissao(req, f))) return next();
    return res.status(403).json({ erro: 'Seu usuário não tem permissão para esta ação (Permissões e Grupos).' });
  };
}
