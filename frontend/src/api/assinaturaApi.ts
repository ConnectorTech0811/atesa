// Assinatura eletrônica da ficha de adesão pela D4Sign (2026-12-23).
import { apiGet, apiGetBlob, apiPost } from './httpClient';

export interface SituacaoD4sign {
  ativo: boolean;
  ambiente: 'producao' | 'sandbox';
  avisoAutomatico: boolean;
  signatariosEmpresa: number;
  limiteHora: number;
}

export interface AssinaturaEletronica {
  id: number;
  candidato_id: number | null;
  documento: 'ficha_adesao' | 'folha_apontamento' | 'contrato';
  titulo: string | null;
  empresa_id: number | null;
  periodo_inicio: string | null;
  periodo_fim: string | null;
  referencia_id: number | null;
  mime: string | null;
  etapa: string;
  rotulo: string;
  d4sign_uuid: string | null;
  situacao: string | null;
  nome_arquivo: string | null;
  signatarios: string[];
  assinados: { email: string; em: string }[];
  tentativas: number;
  ultimo_erro: string | null;
  proxima_tentativa_em: string | null;
  documento_assinado_id: number | null;
  criado_por_nome: string | null;
  criado_em: string;
  enviado_em: string | null;
  concluido_em: string | null;
  cancelado_em: string | null;
  cancelado_por_nome: string | null;
  motivo_cancelamento: string | null;
}

export const ETAPAS_FINAIS = ['concluido', 'cancelado', 'erro'];

export function obterSituacaoD4sign(): Promise<SituacaoD4sign> {
  return apiGet('/beneficios/d4sign/situacao');
}

export function listarAssinaturas(candidatoId: number): Promise<AssinaturaEletronica[]> {
  return apiGet(`/beneficios/candidatos/${candidatoId}/assinaturas`);
}

export function enviarFichaParaAssinatura(candidatoId: number, html: string): Promise<AssinaturaEletronica> {
  return apiPost(`/beneficios/candidatos/${candidatoId}/assinaturas/ficha-adesao`, { html });
}

// Folha de apontamento: um envio por cooperado
export function listarFolhasAssinatura(empresaId: number, inicio: string, fim: string): Promise<AssinaturaEletronica[]> {
  return apiGet(`/beneficios/assinaturas/folhas?empresaId=${empresaId}&inicio=${inicio}&fim=${fim}`);
}

export function enviarFolhaParaAssinatura(dados: { candidatoId: number; empresaId: number; inicio: string; fim: string; html: string }): Promise<AssinaturaEletronica> {
  return apiPost('/beneficios/assinaturas/folha', dados);
}

// Contratos do Jurídico: anexo do contrato
export function listarAssinaturasContratos(documentoIds: number[]): Promise<AssinaturaEletronica[]> {
  if (!documentoIds.length) return Promise.resolve([]);
  return apiGet(`/beneficios/assinaturas/contratos?documentos=${documentoIds.join(',')}`);
}

export function enviarContratoParaAssinatura(documentoId: number, emails: string[], incluirCooperativa: boolean): Promise<AssinaturaEletronica> {
  return apiPost('/beneficios/assinaturas/contrato', { documentoId, emails, incluirCooperativa });
}

/** Chamadas à D4Sign por documento (upload, signatários, aviso, envio e download). */
export const CHAMADAS_POR_DOCUMENTO = 5;

export function cancelarAssinatura(id: number, motivo: string): Promise<AssinaturaEletronica> {
  return apiPost(`/beneficios/assinaturas/${id}/cancelar`, { motivo });
}

export function tentarAssinaturaNovamente(id: number): Promise<AssinaturaEletronica> {
  return apiPost(`/beneficios/assinaturas/${id}/tentar-novamente`, {});
}

/** Abre o PDF que foi mandado à D4Sign (para conferir o que o cooperado recebeu). */
export async function abrirPdfEnviado(id: number): Promise<void> {
  const janela = window.open('', '_blank');
  try {
    const arquivo = await apiGetBlob(`/beneficios/assinaturas/${id}/pdf-enviado`);
    const url = URL.createObjectURL(arquivo);
    if (janela) janela.location.href = url;
    else window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) {
    janela?.close();
    throw e;
  }
}
