import { permitido } from './regrasPermissao';
/**
 * Acesso à tela de Faturamento — mesma regra do servidor (supervisao-service/src/routes/supervisao.js):
 *  - Perfil Faturamento: liberado por padrão; só bloqueia se "monitoramento.faturamento" for desativado.
 *  - Demais perfis: precisam do módulo "monitoramento" (padrão para Supervisão e Suporte; outros só se
 *    liberados em Permissões e Grupos) e do item "monitoramento.faturamento" não bloqueado.
 *  - Administrador tem acesso total.
 */
export function calcularAcessoFaturamento(perfil: string | undefined, p: Record<string, boolean>): boolean {
  if (perfil === 'escalista') return false; // perfil restrito às Escalas
  // Regra única (regrasPermissao.ts): perfil Faturamento tem o item por padrão
  return permitido(perfil, p, 'monitoramento.faturamento');
}

/** Acesso ao menu Supervisão (módulo Monitoramento) — mesma regra do DashboardLayout e do servidor. */
export function calcularAcessoSupervisao(perfil: string | undefined, p: Record<string, boolean>): boolean {
  if (perfil === 'escalista') return false;
  return permitido(perfil, p, 'monitoramento');
}
