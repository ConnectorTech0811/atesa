/**
 * Apontamentos (2026-12-03): a aba e a edição são só dos perfis Supervisão e Supervisão Adm
 * (Administrador tem tudo). Mesma regra do servidor (escopoSupervisao.js / exigirMonEditar).
 * Além do perfil, continuam valendo os itens de Permissões e Grupos.
 */
export const PERFIS_APONTAMENTOS = ['administrador', 'supervisao', 'supervisao_adm'];

export const perfilDosApontamentos = (perfil?: string | null) => PERFIS_APONTAMENTOS.includes(perfil ?? '');

export function podeVerApontamentos(perfil: string | null | undefined, temPermissao: (f: string) => boolean) {
  return perfilDosApontamentos(perfil) && temPermissao('monitoramento.apontamentos');
}

export function podeEditarApontamentos(perfil: string | null | undefined, temPermissao: (f: string) => boolean) {
  return perfilDosApontamentos(perfil) && temPermissao('monitoramento.editar');
}
