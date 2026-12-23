import { apiGet, apiGetBlob, apiPost, apiPut } from './httpClient';

// Módulo Jurídico (2026-12-14): processos, prazos, contratos, notificações/ocorrências e dossiê do cooperado.
const J = '/supervisao/juridico';

type Dominio = Record<string, string>;
export interface OpcoesJuridico {
  empresas: { id: number; nome_empresa: string }[];
  tiposProcesso: Dominio; polos: Dominio; riscos: Dominio; statusProcesso: Dominio;
  tiposPrazo: Dominio; statusPrazo: Dominio; statusContrato: Dominio;
  tiposOcorrencia: Dominio; statusOcorrencia: Dominio;
}

export interface CooperadoBusca {
  id: number; nome: string; cpf: string | null; matricula: string | null; cooperativa: string | null;
  status: number | null; tipo_contratacao: string | null; inativado_em: string | null;
}

export interface Processo {
  id: number; numero: string | null; tipo: string; polo: string; assunto: string; parte_contraria: string | null;
  candidato_id: number | null; empresa_id: number | null; cooperado_nome: string | null; cooperado_matricula: string | null; nome_empresa: string | null;
  tribunal: string | null; vara: string | null; comarca: string | null; uf: string | null; fase: string | null;
  advogado: string | null; escritorio: string | null;
  valor_causa: string | null; valor_provisionado: string | null; valor_acordo: string | null;
  risco: string | null; status: string; data_distribuicao: string | null; data_encerramento: string | null;
  resultado: string | null; observacoes: string | null; proximo_prazo: string | null; prazos_vencidos: number;
  criado_por_nome: string | null; criado_em: string; atualizado_em: string;
}

export interface Prazo {
  id: number; processo_id: number | null; contrato_id: number | null; ocorrencia_id: number | null;
  tipo: string; titulo: string; data_limite: string; hora: string | null; local: string | null; responsavel: string | null;
  status: string; observacao: string | null; dias_restantes: number | null; concluido_por_nome: string | null; concluido_em: string | null;
  processo_numero: string | null; processo_assunto: string | null; ocorrencia_titulo: string | null;
  contrato_objeto: string | null; contrato_empresa: string | null; criado_por_nome: string | null;
}

export interface Contrato {
  id: number; empresa_id: number; nome_empresa: string; numero: string | null; objeto: string;
  data_inicio: string | null; data_fim: string | null; renovacao_automatica: number; aviso_previo_dias: number | null;
  indice_reajuste: string | null; data_reajuste: string | null; valor_mensal: string | null; status: string;
  responsavel: string | null; observacoes: string | null; dias_para_vencer: number | null; dias_para_reajuste: number | null;
}

export interface Ocorrencia {
  id: number; tipo: string; titulo: string; descricao: string | null; data_ocorrencia: string | null; prazo_resposta: string | null;
  candidato_id: number | null; empresa_id: number | null; processo_id: number | null;
  cooperado_nome: string | null; cooperado_matricula: string | null; nome_empresa: string | null;
  processo_numero: string | null; processo_assunto: string | null;
  responsavel: string | null; status: string; conclusao: string | null; dias_para_resposta: number | null; criado_por_nome: string | null;
}

export interface Andamento { id: number; data: string; descricao: string; usuario_nome: string | null; criado_em: string }
export interface DocumentoJuridico { id: number; descricao: string | null; nome_arquivo: string; mime?: string; tamanho: number; enviado_por_nome: string | null; criado_em: string }

export interface PainelJuridico {
  processos: { abertos: number; trabalhistas: number; valor_causa: number; valor_provisionado: number; risco_provavel: number };
  contratos: { vigentes: number; vencendo: number; vencidos: number };
  ocorrencias: { abertas: number; atrasadas: number };
  prazos: { vencidos: number; semana: number };
  proximosPrazos: Prazo[];
  contratosVencendo: Contrato[];
  ocorrenciasAbertas: Ocorrencia[];
}

export interface Dossie {
  cooperado: {
    id: number; nome: string; cpf: string | null; email: string | null; telefone: string | null; matricula: string | null;
    cooperativa: string | null; status: number | null; tipo_contratacao: string | null; criado_em: string | null;
    aprovado_em: string | null; aprovado_por_nome: string | null; inativado_em: string | null; motivo_inativacao: string | null;
  };
  adesao: Record<string, string | null> | null;
  alocacoes: { id: number; data_inicio: string | null; data_fim: string | null; status: string; observacoes: string | null; nome_empresa: string | null; cargo: string | null; nome_unidade: string | null; criado_por_nome: string | null; encerrado_por_nome: string | null }[];
  desligamentos: { matricula: string | null; data_desligamento: string | null; motivo_desligamento: string | null; desligado_por_nome: string | null; data_recontratacao: string | null; recontratado_por_nome: string | null; matricula_sucessora: string | null }[];
  jornadas: { competencia: string; dias_com_registro: number; batidas: number; primeiro_dia: string; ultimo_dia: string }[];
  escalas: { competencia: string; plantoes: number; cancelados: number }[];
  ajustes: { competencia: string; status: string; dias: number }[];
  pagamentos: { codigo: string | null; competencia: string; tipo: string; valor_creditos: string; valor_debitos: string; valor_liquido: string; situacao: string; data_pagamento: string | null }[];
  documentos: { id: number; tipo: string; nome_original: string; validado: number; enviado_em: string | null }[];
  processos: Processo[];
  ocorrencias: Ocorrencia[];
}

export interface AuditoriaJuridico { id: number; entidade: string; entidade_id: number | null; acao: string; detalhe: string | null; usuario_nome: string | null; usuario_perfil: string | null; criado_em: string }

const q = (filtros: Record<string, unknown> = {}) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(filtros)) if (v !== undefined && v !== null && v !== '') p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const obterOpcoesJuridico = () => apiGet<OpcoesJuridico>(`${J}/opcoes`);
export const obterPainelJuridico = () => apiGet<PainelJuridico>(`${J}/painel`);
export const buscarCooperadosJuridico = (busca: string) => apiGet<CooperadoBusca[]>(`${J}/cooperados${q({ busca })}`);

export const listarProcessos = (f: { status?: string; tipo?: string; busca?: string } = {}) => apiGet<Processo[]>(`${J}/processos${q(f)}`);
export const obterProcesso = (id: number) => apiGet<{ processo: Processo; prazos: Prazo[]; andamentos: Andamento[]; documentos: DocumentoJuridico[]; ocorrencias: Pick<Ocorrencia, 'id' | 'tipo' | 'titulo' | 'status' | 'data_ocorrencia'>[] }>(`${J}/processos/${id}`);
export const salvarProcesso = (dados: Record<string, unknown>, id?: number) => (id ? apiPut<Processo>(`${J}/processos/${id}`, dados) : apiPost<Processo>(`${J}/processos`, dados));

export const listarPrazos = (f: { status?: string; tipo?: string } = {}) => apiGet<Prazo[]>(`${J}/prazos${q(f)}`);
export const salvarPrazo = (dados: Record<string, unknown>, id?: number) => (id ? apiPut<Prazo>(`${J}/prazos/${id}`, dados) : apiPost<Prazo>(`${J}/prazos`, dados));
export const mudarStatusPrazo = (id: number, status: string, observacao?: string) => apiPost<Prazo>(`${J}/prazos/${id}/status`, { status, observacao });

export const listarContratos = (f: { status?: string; busca?: string; vencendoEm?: number } = {}) => apiGet<Contrato[]>(`${J}/contratos${q(f)}`);
export const obterContrato = (id: number) => apiGet<{ contrato: Contrato; prazos: Prazo[]; andamentos: Andamento[]; documentos: DocumentoJuridico[] }>(`${J}/contratos/${id}`);
export const salvarContrato = (dados: Record<string, unknown>, id?: number) => (id ? apiPut<Contrato>(`${J}/contratos/${id}`, dados) : apiPost<Contrato>(`${J}/contratos`, dados));

export const listarOcorrencias = (f: { status?: string; tipo?: string; busca?: string } = {}) => apiGet<Ocorrencia[]>(`${J}/ocorrencias${q(f)}`);
export const obterOcorrencia = (id: number) => apiGet<{ ocorrencia: Ocorrencia; prazos: Prazo[]; andamentos: Andamento[]; documentos: DocumentoJuridico[] }>(`${J}/ocorrencias/${id}`);
export const salvarOcorrencia = (dados: Record<string, unknown>, id?: number) => (id ? apiPut<Ocorrencia>(`${J}/ocorrencias/${id}`, dados) : apiPost<Ocorrencia>(`${J}/ocorrencias`, dados));

export type EntidadeJuridico = 'processo' | 'contrato' | 'ocorrencia';
export const adicionarAndamento = (entidade: EntidadeJuridico, id: number, dados: { data?: string; descricao: string }) => apiPost(`${J}/${entidade}/${id}/andamentos`, dados);
export const anexarDocumentoJuridico = (entidade: EntidadeJuridico, id: number, dados: { descricao?: string; arquivo: { nomeArquivo: string; conteudoBase64: string } }) =>
  apiPost(`${J}/${entidade}/${id}/documentos`, dados);

export async function baixarDocumentoJuridico(id: number, nome: string) {
  const blob = await apiGetBlob(`${J}/documentos/${id}`);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export const obterDossie = (candidatoId: number) => apiGet<Dossie>(`${J}/dossie/${candidatoId}`);
export const listarAuditoriaJuridico = (f: { entidade?: string; entidadeId?: number } = {}) => apiGet<AuditoriaJuridico[]>(`${J}/auditoria${q(f)}`);
