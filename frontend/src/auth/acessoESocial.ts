import { useAuth } from './AuthContext';
import { usePermissoes } from './PermissoesContext';
import { permitido } from './regrasPermissao';

/**
 * Acesso ao eSocial — mesma regra do servidor (beneficios-service/src/routes/esocial.js):
 *  - Módulo "esocial": padrão para Benefícios; outros perfis só se liberados em Permissões e Grupos.
 *    Itens "esocial.enviar", "esocial.importar" e "esocial.configurar" podem ser bloqueados.
 *  - Módulo "esocial_fechamento": padrão para Faturamento; outros perfis só se liberados.
 *    Item "esocial_fechamento.reabrir" controla a reabertura.
 *  - Módulo "esocial_folha" (área reservada: Folha mensal S-1200/S-1210 e Lotes enviados):
 *    ninguém por padrão; liberado por usuário em Permissões e Grupos.
 *  - Administrador e Suporte têm acesso total.
 */
export function calcularAcessoESocial(perfil: string | undefined, p: Record<string, boolean>) {
  // Regra única (regrasPermissao.ts); Suporte segue as permissões como os demais (2026-12-01)
  const modulo = permitido(perfil, p, 'esocial');
  const folha = permitido(perfil, p, 'esocial_folha');
  const total = perfil === 'administrador';
  const item = (id: string) => total || ((modulo || folha) && p[id] !== false);
  const fechamento = permitido(perfil, p, 'esocial_fechamento');
  return {
    podeVer: modulo,
    podeFolha: folha,
    podeEnviar: item('esocial.enviar'),
    podeImportar: item('esocial.importar'),
    podeConfigurar: item('esocial.configurar'),
    podeFechar: fechamento,
    podeReabrir: permitido(perfil, p, 'esocial_fechamento.reabrir'),
  };
}

export function useAcessoESocial() {
  const { usuario } = useAuth();
  const { permissoes } = usePermissoes();
  return calcularAcessoESocial(usuario?.perfil, permissoes);
}
