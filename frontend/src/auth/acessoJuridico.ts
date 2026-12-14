import { permitido } from './regrasPermissao';
/**
 * Acesso ao módulo Jurídico (2026-12-14) — mesma regra do servidor (supervisao-service/src/routes/juridico.js):
 *  - Perfil Jurídico: liberado por padrão; cada item pode ser bloqueado em Permissões e Grupos.
 *  - Suporte: liberado por padrão. Demais perfis: só com o módulo "juridico" liberado.
 */
export const ITENS_JURIDICO = ['juridico.processos', 'juridico.contratos', 'juridico.ocorrencias', 'juridico.dossie'] as const;
export type ItemJuridico = (typeof ITENS_JURIDICO)[number];

export function calcularAcessoJuridico(perfil: string | undefined, p: Record<string, boolean>, item: ItemJuridico): boolean {
  if (perfil === 'escalista') return false;
  return permitido(perfil, p, item);
}

export function podeVerJuridico(perfil: string | undefined, p: Record<string, boolean>): boolean {
  return ITENS_JURIDICO.some((i) => calcularAcessoJuridico(perfil, p, i));
}
