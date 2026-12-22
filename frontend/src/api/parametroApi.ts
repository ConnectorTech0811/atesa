import { apiGet, apiPatch, apiPost, apiPut } from './httpClient';
import {
  TipoEscala,
  TipoInsalubridade,
  ROTULO_INSALUBRIDADE,
  ROTULO_ESCALA,
} from './executivoApi';

// Re-exporta tipos unificados para uso no módulo Parâmetro
export type { TipoEscala, TipoInsalubridade };
export { ROTULO_INSALUBRIDADE, ROTULO_ESCALA };

// Alias para backward-compat nos componentes existentes
export type TipoEscalaParam = TipoEscala;
export type TipoInsalubridadeParam = TipoInsalubridade;
/** @deprecated use ROTULO_INSALUBRIDADE */
export const ROTULO_INSALUBRIDADE_PARAM = ROTULO_INSALUBRIDADE;

export type StatusEmpresaParametro = 'Cadastrado' | 'Ativo' | 'Inativo' | 'Suspenso';
export type PeriodicidadeParam = 'diario' | 'semanal' | 'quinzenal' | 'mensal';
export type RecebePorParam = 'dia' | 'mes' | 'hora';
export type StatusAgendaParam = 'previsto' | 'confirmado' | 'cancelado' | 'feriado';

export const ROTULO_PERIODICIDADE: Record<PeriodicidadeParam, string> = {
  diario: 'Diário',
  semanal: 'Semanal',
  quinzenal: 'Quinzenal',
  mensal: 'Mensal',
};

export interface EmpresaResumoParametro {
  id: number;
  nome_empresa: string;
  cnpj: string | null;
  cpf: string | null;
  status: string;
  executivo_nome: string | null;
  representante?: string | null;
  supervisor?: string | null;
  regiao_nome: string | null;
  criado_em: string;
  total_unidades: number;
  unidades_ativas: number;
}

export interface VagaParametro {
  id: number;
  unidade_id: number;
  cargo: string;
  cbo?: string | null;
  quantidade: number;
  salario_base: number | null;
  tipo_escala: TipoEscalaParam;
  adicional_noturno: boolean;
  periculosidade: boolean;
  insalubridade: TipoInsalubridadeParam;
  premio_incentivo: number;
  valor_vr_dia: number;
  valor_vt_dia: number;
  dsr_percentual: number;
  periodicidade: PeriodicidadeParam;
  tempo_pausa: number | null;
  tempo_refeicao: number | null;
  desconta_pausa: boolean;
  desconta_refeicao: boolean;
  recebe_por: RecebePorParam;
  data_inicio: string | null;
  perfil_ocupacao?: string | null;
  recursos_associativos?: string | null;
  tipo_atividade?: string | null;
  horario?: string | null;
  intervalo?: string | null;
  /** Valores em R$ informados na vaga (unidade da remuneração). null = o sistema calcula. */
  valor_insalubridade?: number | string | null;
  valor_adicional_noturno?: number | string | null;
  valor_dar?: number | string | null;
  valor_ajuda_custo?: number | string | null;
  ativa: boolean;
  criado_em: string;
  atualizado_em: string;
}

export interface AgendaItem {
  id: number;
  vaga_id: number;
  data_operacao: string;
  status: StatusAgendaParam;
  observacoes: string | null;
  validado_por_nome: string | null;
  validado_em: string | null;
}

export interface AtividadePrimaria {
  id: number;
  cargo: string;
  quantidade: number;
  salario_base: number | null;
  tipo_escala: TipoEscalaParam;
  adicional_noturno: boolean;
  periculosidade: boolean;
  insalubridade: TipoInsalubridadeParam;
  premio_incentivo: number | null;
  vr_dias: number | null;
  vt_dias: number | null;
  /** Valor diário (R$) de VR/VT da proposta: o da atividade ou o padrão da proposta. */
  valor_vr_dia: number | string | null;
  valor_vt_dia: number | string | null;
  trabalho_id: number;
  trabalho_titulo: string;
}

export interface DadosUnidadeForm {
  nomeUnidade: string;
  endereco?: string;
  contatoResponsavel?: string;
  observacoes?: string;
  taxaServico?: string;
  periodoApuracao?: string;
  apresentacaoCliente?: string;
  dataEnvioBoleto?: string;
  apresentacaoFaturamento?: string;
  vencimento?: string;
  repasseCooperado?: string;
  obsFechamento?: string;
  obsFaturamento?: string;
  obsFinanceiro?: string;
  respComercial?: string;
  respComercialTelefone?: string;
  respComercialCelular?: string;
  respComercialEmail?: string;
  respAdministrativo?: string;
  respAdmTelefone?: string;
  respAdmCelular?: string;
  respAdmEmail?: string;
}

export interface UnidadeParametro {
  id: number;
  empresa_id: number;
  nome_unidade: string;
  endereco: string | null;
  contato_responsavel: string | null;
  observacoes: string | null;
  taxa_servico?: string | null;
  periodo_apuracao?: string | null;
  apresentacao_cliente?: string | null;
  data_envio_boleto?: string | null;
  apresentacao_faturamento?: string | null;
  vencimento?: string | null;
  repasse_cooperado?: string | null;
  obs_fechamento?: string | null;
  obs_faturamento?: string | null;
  obs_financeiro?: string | null;
  resp_comercial?: string | null;
  resp_comercial_telefone?: string | null;
  resp_comercial_celular?: string | null;
  resp_comercial_email?: string | null;
  resp_administrativo?: string | null;
  resp_adm_telefone?: string | null;
  resp_adm_celular?: string | null;
  resp_adm_email?: string | null;
  ativa: boolean;
  criado_por_nome: string;
  criado_em: string;
  atualizado_em: string;
  vagas: VagaParametro[];
}

export interface EmpresaDetalheParametro {
  id: number;
  nome_empresa: string;
  cnpj: string | null;
  cpf: string | null;
  status: string;
  executivo_nome: string | null;
  /** Supervisor responsável pelo pós-venda (ajustes de apontamento e reconferência das escalas). */
  supervisor_id: number | null;
  supervisor: string | null;
  regiao_id: number | null;
  regiao_nome: string | null;
  email_empresa: string;
  telefone_empresa: string | null;
  whatsapp: string | null;
  representante: string | null;
  criado_em: string;
  unidades: UnidadeParametro[];
  /** Condições de cobrança da proposta comercial (preenchem a ficha automaticamente). */
  proposta?: CondicoesPropostaParametro | null;
}

export interface CondicoesPropostaParametro {
  trabalho_id: number;
  titulo: string;
  status: string;
  executivo_nome: string | null;
  executivo_email: string | null;
  executivo_telefone: string | null;
  fat_taxa_servico: string | number | null;
  fat_impostos: number | boolean | null;
  fat_apresentacao_cliente: number | null;
  fat_periodo_apuracao: string | number | null;
  fat_data_envio_boleto: number | null;
  fat_apresentacao_faturamento: number | null;
  fat_vencimento: number | null;
  fat_repasse_cooperado: number | null;
  fat_tera_adiantamento: number | boolean | null;
  fat_vencimento_adiantamento: number | null;
  fat_repasse_adiantamento: number | null;
  fat_obs_faturamento: string | null;
  fat_obs_financeiro: string | null;
}

export interface LogAcao {
  id: number;
  empresa_id: number;
  unidade_id: number | null;
  vaga_id: number | null;
  usuario_id: number;
  usuario_nome: string;
  acao: string;
  descricao: string;
  dados_anteriores: Record<string, unknown> | null;
  dados_novos: Record<string, unknown> | null;
  criado_em: string;
}

export interface NovaVaga {
  cargo: string;
  cbo?: string;
  quantidade: number;
  salarioBase?: number;
  tipoEscala: TipoEscalaParam;
  adicionalNoturno: boolean;
  periculosidade: boolean;
  insalubridade: TipoInsalubridadeParam;
  premioIncentivo?: number;
  valorVrDia?: number;
  valorVtDia?: number;
  dsrPercentual?: number;
  periodicidade: PeriodicidadeParam;
  tempoPausa?: number;
  tempoRefeicao?: number;
  descontaPausa?: boolean;
  descontaRefeicao?: boolean;
  recebePor?: RecebePorParam;
  dataInicio?: string;
  perfilOcupacao?: string;
  recursosAssociativos?: string;
  tipoAtividade?: string;
  horario?: string;
  intervalo?: string;
  /** R$ por plantão/dia/mês. null = vazio (o sistema calcula); enviado como null para limpar. */
  valorInsalubridade?: number | null;
  valorAdicionalNoturno?: number | null;
  valorDar?: number | null;
  valorAjudaCusto?: number | null;
}

export interface Incremento {
  id: number;
  vaga_id: number;
  quantidade_anterior: number;
  quantidade_nova: number;
  motivo: string | null;
  registrado_por_nome: string;
  data_incremento: string;
  criado_em: string;
}

// ── Empresas ──────────────────────────────────────────────────────────────────

export function listarEmpresasParametro(): Promise<EmpresaResumoParametro[]> {
  return apiGet<EmpresaResumoParametro[]>('/parametro/empresas');
}

export function obterEmpresaParametro(id: number): Promise<EmpresaDetalheParametro> {
  return apiGet<EmpresaDetalheParametro>(`/parametro/empresas/${id}`);
}

export function alterarStatusEmpresaParametro(id: number, status: string): Promise<{ ok: boolean }> {
  return apiPatch<{ ok: boolean }>(`/parametro/empresas/${id}/status`, { status });
}

export function listarLogEmpresa(id: number): Promise<LogAcao[]> {
  return apiGet<LogAcao[]>(`/parametro/empresas/${id}/log`);
}

// ── Unidades ──────────────────────────────────────────────────────────────────

export function criarUnidade(
  empresaId: number,
  dados: DadosUnidadeForm
): Promise<{ id: number }> {
  return apiPost<{ id: number }>(`/parametro/empresas/${empresaId}/unidades`, dados);
}

export function atualizarUnidade(
  unidadeId: number,
  empresaId: number,
  dados: DadosUnidadeForm
): Promise<{ ok: boolean }> {
  return apiPut<{ ok: boolean }>(`/parametro/unidades/${unidadeId}`, { ...dados, empresaId });
}

export function alternarAtivacaoUnidade(unidadeId: number, empresaId: number, ativa: boolean): Promise<{ ok: boolean }> {
  return apiPatch<{ ok: boolean }>(`/parametro/unidades/${unidadeId}/ativacao`, { ativa, empresaId });
}

// ── Vagas ─────────────────────────────────────────────────────────────────────

export function criarVaga(unidadeId: number, empresaId: number, dados: NovaVaga): Promise<{ id: number }> {
  return apiPost<{ id: number }>(`/parametro/unidades/${unidadeId}/vagas`, { ...dados, empresaId });
}

export function atualizarVaga(vagaId: number, unidadeId: number, empresaId: number, dados: NovaVaga): Promise<{ ok: boolean }> {
  return apiPut<{ ok: boolean }>(`/parametro/vagas/${vagaId}`, { ...dados, empresaId, unidadeId });
}

export function registrarIncremento(
  vagaId: number,
  unidadeId: number,
  empresaId: number,
  dados: { delta: number; motivo?: string; dataIncremento: string }
): Promise<{ quantidadeAnterior: number; quantidadeNova: number }> {
  return apiPost(`/parametro/vagas/${vagaId}/incremento`, { ...dados, empresaId, unidadeId });
}

export function listarIncrementos(vagaId: number): Promise<Incremento[]> {
  return apiGet<Incremento[]>(`/parametro/vagas/${vagaId}/incrementos`);
}

export function alternarAtivacaoVaga(vagaId: number, unidadeId: number, empresaId: number, ativa: boolean): Promise<{ ok: boolean }> {
  return apiPatch<{ ok: boolean }>(`/parametro/vagas/${vagaId}/ativacao`, { ativa, empresaId, unidadeId });
}

// ── Agenda ────────────────────────────────────────────────────────────────────

export function listarAgendaVaga(vagaId: number): Promise<AgendaItem[]> {
  return apiGet<AgendaItem[]>(`/parametro/vagas/${vagaId}/agenda`);
}

export function atualizarStatusAgenda(agendaId: number, status: StatusAgendaParam, observacoes?: string): Promise<{ ok: boolean }> {
  return apiPatch<{ ok: boolean }>(`/parametro/agenda/${agendaId}/status`, { status, observacoes });
}

export function regerarAgendaVaga(vagaId: number, unidadeId: number, empresaId: number, tipoEscala: TipoEscalaParam, dataInicio: string): Promise<{ ok: boolean; total: number }> {
  return apiPost(`/parametro/vagas/${vagaId}/agenda/regerar`, { unidadeId, empresaId, tipoEscala, dataInicio });
}

// ── Cadastro primário ─────────────────────────────────────────────────────────

export function listarAtividadesPrimarias(empresaId: number): Promise<AtividadePrimaria[]> {
  return apiGet<AtividadePrimaria[]>(`/parametro/empresas/${empresaId}/atividades-primarias`);
}

export function alterarExecutivoEmpresaParametro(
  empresaId: number,
  executivoId: number | null,
  executivoNome: string | null
): Promise<{ ok: boolean }> {
  return apiPatch<{ ok: boolean }>(`/parametro/empresas/${empresaId}/executivo`, {
    executivoId,
    executivoNome,
  });
}

export function alterarSupervisorEmpresaParametro(
  empresaId: number,
  supervisorId: number | null
): Promise<{ ok: boolean; supervisorId: number | null; supervisor: string | null }> {
  return apiPatch<{ ok: boolean; supervisorId: number | null; supervisor: string | null }>(`/parametro/empresas/${empresaId}/supervisor`, {
    supervisorId,
  });
}

export function alterarRepresentanteEmpresaParametro(
  empresaId: number,
  representante: string | null
): Promise<{ ok: boolean; representante: string | null }> {
  return apiPatch<{ ok: boolean; representante: string | null }>(`/parametro/empresas/${empresaId}/representante`, {
    representante,
  });
}


