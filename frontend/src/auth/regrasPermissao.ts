/**
 * Regra única de "Permissões e Grupos" (2026-12-01) — igual à do servidor em
 * backend/shared/src/permissoes.js. Qualquer mudança aqui deve ser feita lá também.
 *
 *  - Administrador: tudo.
 *  - Módulo padrão do perfil: liberado, salvo se a permissão efetiva for false.
 *    Módulo fora do padrão: só se a permissão efetiva for true (grupo ou individual).
 *  - Item (ex.: 'usuarios.criar'): exige o módulo e não pode estar false.
 *  - Itens padrão sem o módulo (ITENS_PADRAO): liberados salvo false.
 *  - Itens restritos: só Administrador ou concessão explícita (true).
 *  - Suporte segue as mesmas regras (tem quase tudo por padrão, mas o que for desmarcado bloqueia).
 */
export type MapaPermissoes = Record<string, boolean>;

export const MODULOS_PADRAO: Record<string, string[]> = {
  consultor: ['empresas', 'parametro'],
  executivo_contas: ['executivo', 'agenda', 'parametro'],
  parametro: ['parametro'],
  ra: ['ra', 'parametro'],
  beneficios: ['beneficios', 'esocial', 'parametro'],
  supervisao: ['monitoramento', 'agenda', 'empresas', 'parametro'],
  supervisao_adm: ['monitoramento', 'agenda', 'empresas', 'parametro'],
  faturamento: ['empresas', 'taxas', 'esocial_fechamento', 'parametro'],
  financeiro: ['taxas', 'financeiro', 'parametro'],
  suporte: ['usuarios', 'empresas', 'executivo', 'agenda', 'permissoes', 'parametro', 'ra', 'beneficios', 'esocial', 'esocial_folha', 'esocial_fechamento', 'monitoramento', 'taxas', 'financeiro', 'juridico'],
  // Jurídico (2026-12-14): processos, prazos, contratos, ocorrências e dossiê do cooperado
  juridico: ['juridico'],
  escalista: [],
};

/** Itens liberados por padrão para o perfil sem o módulo inteiro. */
export const ITENS_PADRAO: Record<string, string[]> = {
  faturamento: ['monitoramento.faturamento'],
  escalista: ['monitoramento.escalas'],
};

/** Itens que nenhum perfil recebe por padrão (só Administrador ou concessão explícita). */
export const ITENS_RESTRITOS = ['financeiro.excecao_pagamento', 'financeiro.gestor_nfse'];

export function moduloPadrao(perfil: string | undefined, modulo: string): boolean {
  return (MODULOS_PADRAO[perfil ?? ''] ?? []).includes(modulo);
}

/** true se o perfil, com as permissões efetivas `p`, pode usar o módulo ou item. */
export function permitido(perfil: string | undefined, p: MapaPermissoes, funcionalidade: string): boolean {
  if (perfil === 'administrador') return true;
  if (ITENS_RESTRITOS.includes(funcionalidade)) return p[funcionalidade] === true;
  const ehItem = funcionalidade.includes('.');
  if (ehItem && (ITENS_PADRAO[perfil ?? ''] ?? []).includes(funcionalidade)) return p[funcionalidade] !== false;
  const [modulo] = funcionalidade.split('.');
  const moduloOk = moduloPadrao(perfil, modulo) ? p[modulo] !== false : p[modulo] === true;
  if (!moduloOk) return false;
  return ehItem ? p[funcionalidade] !== false : true;
}
