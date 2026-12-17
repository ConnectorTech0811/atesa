import { apiGet, apiPatch, apiPost, apiPut, apiDelete } from './httpClient';

export type TipoUsuario =
  | 'administrador'
  | 'consultor'
  | 'executivo_contas'
  | 'parametro'
  | 'ra'
  | 'beneficios'
  | 'supervisao'
  | 'supervisao_adm'
  | 'faturamento'
  | 'financeiro'
  | 'suporte'
  | 'juridico'
  | 'escalista'
  | 'cooperado';

export const TIPOS_USUARIO: { valor: TipoUsuario; rotulo: string }[] = [
  { valor: 'administrador', rotulo: 'Administrador' },
  { valor: 'consultor', rotulo: 'Consultor' },
  { valor: 'executivo_contas', rotulo: 'Executivo de Contas' },
  { valor: 'parametro', rotulo: 'Parâmetro' },
  { valor: 'ra', rotulo: 'RA' },
  { valor: 'beneficios', rotulo: 'Benefícios' },
  { valor: 'supervisao', rotulo: 'Supervisão' },
  { valor: 'supervisao_adm', rotulo: 'Supervisão Adm' },
  { valor: 'faturamento', rotulo: 'Faturamento' },
  { valor: 'financeiro', rotulo: 'Financeiro' },
  { valor: 'suporte', rotulo: 'Suporte' },
  { valor: 'juridico', rotulo: 'Jurídico' },
  { valor: 'escalista', rotulo: 'Escalista (somente Escalas)' },
];

export function rotuloTipoUsuario(tipo: TipoUsuario): string {
  return TIPOS_USUARIO.find((t) => t.valor === tipo)?.rotulo ?? tipo;
}

export interface Usuario {
  id: number;
  nome: string;
  email: string;
  cpf: string;
  telefone: string | null;
  tipo_usuario: TipoUsuario;
  eh_executivo: boolean;
  ativo: boolean;
  trocar_senha: boolean;
  regiao_id: number;
  criado_em: string;
  // Apontamento interno (2026-12-17)
  apontamento_interno?: number | boolean;
  horario_entrada?: string | null;
  horario_saida_almoco?: string | null;
  horario_retorno_almoco?: string | null;
  horario_saida?: string | null;
  gestor_apontamento_id?: number | null;
}

/** Liberação do menu Apontamento, horário de trabalho ('HH:MM') e gestor da área que ajusta as marcações. */
export interface ApontamentoInternoUsuario {
  habilitado: boolean;
  entrada: string;
  saida_almoco: string;
  retorno_almoco: string;
  saida: string;
  gestorId: number | '';
}

export const APONTAMENTO_INTERNO_VAZIO: ApontamentoInternoUsuario = {
  habilitado: false, entrada: '', saida_almoco: '', retorno_almoco: '', saida: '', gestorId: '',
};

export function apontamentoInternoDe(u: Usuario): ApontamentoInternoUsuario {
  const h = (v?: string | null) => (v ? v.slice(0, 5) : '');
  return {
    habilitado: Boolean(Number(u.apontamento_interno ?? 0)),
    entrada: h(u.horario_entrada),
    saida_almoco: h(u.horario_saida_almoco),
    retorno_almoco: h(u.horario_retorno_almoco),
    saida: h(u.horario_saida),
    gestorId: u.gestor_apontamento_id ?? '',
  };
}

export interface NovoUsuario {
  nome: string;
  email: string;
  cpf: string;
  telefone: string;
  senha: string;
  tipoUsuario: TipoUsuario;
  ehExecutivo: boolean;
  regiaoId: number;
  apontamentoInterno?: ApontamentoInternoUsuario;
}

export function listarUsuarios(): Promise<Usuario[]> {
  return apiGet<Usuario[]>('/usuarios');
}

export interface EdicaoUsuario {
  nome: string;
  email: string;
  telefone: string;
  tipoUsuario: TipoUsuario;
  ehExecutivo: boolean;
  regiaoId: number;
  ativo: boolean;
  apontamentoInterno?: ApontamentoInternoUsuario;
}

export function criarUsuario(dados: NovoUsuario): Promise<{ id: number }> {
  return apiPost<{ id: number }>('/usuarios', dados);
}

export function editarUsuario(id: number, dados: EdicaoUsuario): Promise<{ ok: boolean }> {
  return apiPut<{ ok: boolean }>(`/usuarios/${id}`, dados);
}

export function forcarTrocaSenha(id: number): Promise<{ ok: boolean }> {
  return apiPatch<{ ok: boolean }>(`/usuarios/${id}/forcar-troca-senha`, {});
}

export function excluirUsuario(id: number): Promise<{ ok: boolean; mensagem?: string }> {
  return apiDelete<{ ok: boolean; mensagem?: string }>(`/usuarios/${id}`);
}
