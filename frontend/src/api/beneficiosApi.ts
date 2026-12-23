import { apiGet, apiGetBlob, apiPatch, apiPost, apiPut, apiDelete } from './httpClient';
import { otimizarArquivoParaUpload } from '../utils/fileOptimizer';

// ── Tipos ────────────────────────────────────────────────────────────────────

export interface ContatosEmergencia {
  id?: number;
  candidato_id?: number;
  nome_1?: string;
  parentesco_1?: string;
  telefone_1?: string;
  nome_2?: string;
  parentesco_2?: string;
  telefone_2?: string;
}

export interface PropostaAdesao {
  id?: number;
  candidato_id: number;
  vaga_aceita_em?: string | null;
  video_assistido_em: string | null;
  declaracao_enviada_em: string | null;
  ip_registro: string | null;
  user_agent: string | null;
  dados_json: string | null;
  dados_json_parsed?: any;
  status_adesao: 'pendente' | 'vaga_aceita' | 'video_concluido' | 'declaracao_enviada' | 'adesao_preenchida' | 'homologado_100' | 'declinada' | string;
  homologado_em: string | null;
  homologado_por_id: number | null;
  homologado_por_nome: string | null;
  criado_em?: string;
  atualizado_em?: string;
}

export interface DadosSensiveis {
  id?: number;
  candidato_id?: number;
  data_nascimento?: string;
  rg?: string;
  orgao_emissor?: string;
  uf_rg?: string;
  nome_mae?: string;
  nome_pai?: string;
  estado_civil?: 'solteiro' | 'casado' | 'divorciado' | 'viuvo' | 'uniao_estavel' | string;
  naturalidade?: string;
  nacionalidade?: string;
  cep?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  cidade?: string;
  uf?: string;
  pis_pasep?: string;
  titulo_eleitor?: string;
  cnh?: string;
  categoria_cnh?: string;
  cbo?: string;
  qualificacoes?: string;
  nome_social?: string;
  genero?: string;
  nit?: string;
  data_expedicao_rg?: string;
  estado_emissor_rg?: string;
  uf_cnh?: string;
  validade_cnh?: string;
  cor_etnia?: string;
  recebe_beneficio_previdencia?: boolean | number;
  orgaos_classe?: string;
  numero_classe?: string;
  disponibilidade_escala?: string;
  zona?: string;
  telefone_residencial?: string;
  telefone_recado?: string;
  receber_informacoes_projetos?: boolean | number;
  deficiencia_fisica?: boolean | number;
  tipo_deficiencia?: string;
  nome_conjuge?: string;
  nacionalidade_pai?: string;
  nacionalidade_mae?: string;
  nacionalidade_conjuge?: string;
  tem_filhos?: boolean | number;
  tem_dependentes?: boolean | number;
  declara_dependente_irrf?: boolean | number;
  dependentes_json?: any;
  grau_instrucao?: string;
  informatica_json?: any;
  idiomas_json?: any;
  especializacao_curso?: string;
  especializacao_ano?: string;
  experiencias_json?: any;
  estrangeiro_json?: any;
}

export interface DadosBancarios {
  id?: number;
  candidato_id?: number;
  banco?: string;
  codigo_banco?: string;
  agencia?: string;
  conta?: string;
  digito?: string;
  tipo_conta?: 'corrente' | 'poupanca';
  chave_pix?: string;
  tipo_pix?: 'cpf' | 'email' | 'telefone' | 'aleatoria';
}

export type TipoDocumento =
  | 'foto_3x4' | 'rg_frente' | 'rg_verso' | 'cpf' | 'pis'
  | 'comprovante_residencia' | 'comprovante_bancario'
  | 'cnh' | 'certificado' | 'declaracao_adesao' | 'contrato' | 'outro'
  // Gerado pelo sistema quando a D4Sign conclui a assinatura (não é enviado pelo usuário)
  | 'ficha_adesao_assinada'
  | 'folha_apontamento_assinada';

/** Documentos obrigatórios da adesão (mesma lista do servidor em beneficiosRepository.js). */
export const DOCS_OBRIGATORIOS_ADESAO: TipoDocumento[] = [
  'foto_3x4', 'rg_frente', 'rg_verso', 'cpf', 'pis', 'comprovante_residencia', 'comprovante_bancario',
];

/**
 * Etapas do fluxo de adesão ainda pendentes para liberar a Homologação 100%
 * (mesma regra do servidor: pendenciasHomologacao em beneficiosRepository.js).
 */
export function pendenciasHomologacaoAdesao(proposta: PropostaAdesao | null, documentos: Pick<Documento, 'tipo'>[]): string[] {
  const st = String(proposta?.status_adesao ?? '');
  if (st === 'declinada') return ['Vaga declinada pelo cooperado'];
  const tipos = new Set(documentos.map((d) => d.tipo));
  const vagaAceita = Boolean(proposta?.vaga_aceita_em || proposta?.video_assistido_em || proposta?.declaracao_enviada_em || (st && st !== 'pendente'));
  const video = vagaAceita && Boolean(proposta?.video_assistido_em);
  const declaracao = video && Boolean(proposta?.declaracao_enviada_em || tipos.has('declaracao_adesao' as TipoDocumento));
  const adesao = declaracao && Boolean(proposta?.dados_json || st === 'adesao_preenchida' || st === 'homologado_100');
  return [
    !vagaAceita && 'Aceite da vaga',
    !video && 'Vídeo institucional assistido',
    !declaracao && 'Declaração de adesão enviada',
    !adesao && 'Proposta de adesão preenchida (12 seções)',
    !DOCS_OBRIGATORIOS_ADESAO.every((t) => tipos.has(t)) && 'Documentos obrigatórios enviados',
  ].filter((p): p is string => Boolean(p));
}

export const ROTULO_TIPO_DOC: Record<TipoDocumento, string> = {
  foto_3x4:               'Foto 3x4 (Fundo Branco)',
  rg_frente:              'RG (Frente)',
  rg_verso:               'RG (Verso)',
  cpf:                    'CPF',
  pis:                    'PIS (Foto)',
  comprovante_residencia: 'Comprovante de Residência (recente)',
  comprovante_bancario:   'Comprovante Bancário (Extrato ou Cartão)',
  cnh:                    'CNH (se aplicável)',
  certificado:            'Certificado / Diploma de Qualificação',
  declaracao_adesao:      'Declaração de Livre Adesão (Manuscrita e Assinada)',
  contrato:               'Contrato',
  outro:                  'Outro Documento',
  ficha_adesao_assinada:  'Ficha de Adesão Assinada (D4Sign)',
  folha_apontamento_assinada: 'Folha de Apontamento Assinada (D4Sign)',
};

/** Tipos que só o sistema grava (não aparecem na lista de envio). */
export const TIPOS_DOC_DO_SISTEMA: TipoDocumento[] = ['ficha_adesao_assinada', 'folha_apontamento_assinada'];

export interface Documento {
  id: number;
  candidato_id: number;
  tipo: TipoDocumento;
  nome_original: string;
  nome_arquivo: string;
  mime_type: string;
  tamanho_bytes: number;
  validado: 0 | 1;
  validado_por_nome: string | null;
  validado_em: string | null;
  rejeitado: 0 | 1;
  motivo_rejeicao: string | null;
  rejeitado_por_nome: string | null;
  rejeitado_em: string | null;
  observacao: string | null;
  enviado_em: string;
  enviado_por_nome: string | null;
  ip_envio?: string | null;
  user_agent?: string | null;
}

export interface RegistroAuditoria {
  id: number;
  candidato_id: number;
  tabela: string;
  campo: string | null;
  acao: 'criacao' | 'edicao' | 'exclusao' | 'validacao' | 'rejeicao' | 'upload' | 'whatsapp' | 'notificacao';
  valor_anterior: string | null;
  valor_novo: string | null;
  observacao: string | null;
  usuario_id: number | null;
  usuario_nome: string | null;
  criado_em: string;
}

export interface QualificacaoCatalogo {
  id: number;
  nome: string;
  categoria: string | null;
  ativo: 0 | 1;
}

export interface CotaMensal {
  id: number;
  candidato_id: number;
  descricao: string;
  tipo: 'seguro_vida' | 'quota_parte' | 'inss' | 'outro';
  valor: number;
  total_parcelas: number | null;
  parcelas_pagas: number;
  recorrente: 0 | 1;
  ativa: 0 | 1;
  observacao: string | null;
  criado_em: string;
  atualizado_em: string;
}

export interface Descontos {
  id?: number;
  candidato_id?: number;
  inss_percentual?: number;
  seguro_vida_percentual?: number;
  quota_parte_valor?: number;
  quota_parcelada?: boolean | 0 | 1;
  quota_total_cotas?: number | null;
  quota_cotas_pagas?: number;
  rateio_percentual?: number;
  outras_descricao?: string;
  outras_valor?: number;
  outros_descontos?: OutroDesconto[];
}

export interface OutroDesconto {
  descricao: string;
  /** Pode vir como string durante a edição; normalizado para número ao salvar. */
  valor: number | string;
}

export interface AlertaBeneficio {
  id: number;
  candidato_id: number;
  candidato_nome: string;
  matricula: string | null;
  tipo: string;
  mensagem: string;
  lido: 0 | 1;
  criado_em: string;
}

const RAW_API = import.meta.env.VITE_API_URL || '/api';
const API_BASE = RAW_API === '/api' ? '/api' : RAW_API.replace(/\/api\/?$/, '') + '/api';

// ── Dados Sensíveis ───────────────────────────────────────────────────────────

export function obterDadosSensiveis(candidatoId: number): Promise<DadosSensiveis> {
  return apiGet(`/beneficios/candidatos/${candidatoId}/dados-sensiveis`);
}

export function salvarDadosSensiveis(candidatoId: number, dados: DadosSensiveis): Promise<{ ok: boolean }> {
  return apiPut(`/beneficios/candidatos/${candidatoId}/dados-sensiveis`, dados);
}

// ── Dados Bancários ───────────────────────────────────────────────────────────

export function obterDadosBancarios(candidatoId: number): Promise<DadosBancarios> {
  return apiGet(`/beneficios/candidatos/${candidatoId}/dados-bancarios`);
}

export function salvarDadosBancarios(candidatoId: number, dados: DadosBancarios): Promise<{ ok: boolean }> {
  return apiPut(`/beneficios/candidatos/${candidatoId}/dados-bancarios`, dados);
}

// ── Documentos ────────────────────────────────────────────────────────────────

export function listarDocumentos(candidatoId: number): Promise<Documento[]> {
  return apiGet(`/beneficios/candidatos/${candidatoId}/documentos`);
}

/** Upload via FormData — NÃO usa apiPost pois é multipart */
export async function enviarDocumento(
  candidatoId: number,
  tipo: TipoDocumento,
  arquivo: File,
  token: string,
): Promise<{ id: number; nomeArquivo: string }> {
  const arquivoOtimizado = await otimizarArquivoParaUpload(arquivo);
  const form = new FormData();
  form.append('tipo', tipo);
  form.append('arquivo', arquivoOtimizado);
  const resp = await fetch(
    `${API_BASE}/beneficios/candidatos/${candidatoId}/documentos`,
    { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form }
  );
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error((err as { erro?: string }).erro ?? 'Erro ao enviar documento.');
  }
  return resp.json();
}

export function urlDownloadDocumento(docId: number): string {
  return `${API_BASE}/beneficios/documentos/${docId}/download`;
}

/**
 * Abre o documento em nova aba. O download exige o token do usuário, que um link
 * direto (<a href>) não envia; por isso o arquivo é baixado e aberto como blob.
 */
export async function abrirDocumento(docId: number): Promise<void> {
  // A aba é aberta já no clique para não ser barrada pelo bloqueador de pop-ups
  const janela = window.open('', '_blank');
  try {
    const arquivo = await apiGetBlob(`/beneficios/documentos/${docId}/download`);
    const url = URL.createObjectURL(arquivo);
    if (janela) janela.location.href = url;
    else window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) {
    janela?.close();
    throw e;
  }
}

export function validarDocumento(docId: number): Promise<{ ok: boolean }> {
  return apiPatch(`/beneficios/documentos/${docId}/validar`, {});
}

export function rejeitarDocumento(docId: number, motivo: string): Promise<{ ok: boolean }> {
  return apiPatch(`/beneficios/documentos/${docId}/rejeitar`, { motivo });
}

export function removerDocumento(docId: number): Promise<{ ok: boolean }> {
  return apiDelete(`/beneficios/documentos/${docId}`);
}

// ── Descontos ─────────────────────────────────────────────────────────────────

export function obterDescontos(candidatoId: number): Promise<Descontos> {
  return apiGet(`/beneficios/candidatos/${candidatoId}/descontos`);
}

export function salvarDescontos(candidatoId: number, dados: Descontos): Promise<{ ok: boolean }> {
  const outros_descontos = dados.outros_descontos?.map((d) => ({ ...d, valor: parseFloat(String(d.valor)) || 0 }));
  return apiPut(`/beneficios/candidatos/${candidatoId}/descontos`, { ...dados, outros_descontos });
}

// ── Alertas ───────────────────────────────────────────────────────────────────

export function listarAlertas(filtro?: boolean | { lido?: boolean | number; tipo?: string; busca?: string }): Promise<AlertaBeneficio[]> {
  if (typeof filtro === 'boolean') {
    return apiGet(`/beneficios/alertas?lido=${filtro ? '1' : '0'}`);
  }
  const params = new URLSearchParams();
  if (filtro?.lido !== undefined) params.set('lido', String(filtro.lido ? 1 : 0));
  if (filtro?.tipo && filtro.tipo !== 'Todos') params.set('tipo', filtro.tipo);
  if (filtro?.busca) params.set('busca', filtro.busca);
  const qs = params.toString();
  return apiGet(`/beneficios/alertas${qs ? `?${qs}` : ''}`);
}

export function marcarAlertaLido(alertaId: number): Promise<{ ok: boolean }> {
  return apiPatch(`/beneficios/alertas/${alertaId}/lido`, {});
}

export function marcarTodosLidos(): Promise<{ ok: boolean }> {
  return apiPatch('/beneficios/alertas/marcar-todos-lidos', {});
}

// ── Auditoria ─────────────────────────────────────────────────────────────────

export function listarAuditoria(candidatoId: number, limite = 100): Promise<RegistroAuditoria[]> {
  return apiGet(`/beneficios/candidatos/${candidatoId}/auditoria?limite=${limite}`);
}

// ── Qualificações ─────────────────────────────────────────────────────────────

export function listarQualificacoesCatalogo(): Promise<QualificacaoCatalogo[]> {
  return apiGet('/beneficios/qualificacoes');
}

export function criarQualificacaoCatalogo(nome: string, categoria?: string): Promise<{ id: number }> {
  return apiPost('/beneficios/qualificacoes', { nome, categoria });
}

export function obterQualificacoesCandidato(candidatoId: number): Promise<QualificacaoCatalogo[]> {
  return apiGet(`/beneficios/candidatos/${candidatoId}/qualificacoes`);
}

export function salvarQualificacoesCandidato(candidatoId: number, ids: number[]): Promise<{ ok: boolean }> {
  return apiPut(`/beneficios/candidatos/${candidatoId}/qualificacoes`, { ids });
}

// ── Cotas Mensais ─────────────────────────────────────────────────────────────

export function listarCotasMensais(candidatoId: number): Promise<CotaMensal[]> {
  return apiGet(`/beneficios/candidatos/${candidatoId}/cotas-mensais`);
}

export function criarCotaMensal(candidatoId: number, dados: Partial<CotaMensal>): Promise<{ id: number }> {
  return apiPost(`/beneficios/candidatos/${candidatoId}/cotas-mensais`, dados);
}

export function atualizarCotaMensal(cotaId: number, dados: Partial<CotaMensal>): Promise<{ ok: boolean }> {
  return apiPut(`/beneficios/cotas-mensais/${cotaId}`, dados);
}

export function removerCotaMensal(cotaId: number): Promise<{ ok: boolean }> {
  return apiDelete(`/beneficios/cotas-mensais/${cotaId}`);
}

// ── WhatsApp ──────────────────────────────────────────────────────────────────

export function enviarWhatsApp(candidatoId: number): Promise<{
  ok: boolean;
  enviado: boolean;
  link: string;
  telefone: string;
  mensagem?: string;
  whatsappWebUrl?: string;
  erroEnvio?: string;
}> {
  const origem = typeof window !== 'undefined' ? window.location.origin : undefined;
  return apiPost(`/beneficios/candidatos/${candidatoId}/notificar-whatsapp`, { origem });
}

// ── Fechamento Mensal de Quotas ──────────────────────────────────────────────

export function processarFechamentoMensal(candidatoId: number): Promise<{
  ok: boolean;
  cotasPagasAnteriores: number;
  novasCotasPagas: number;
  totalCotas: number | null;
  quitado: boolean;
}> {
  return apiPost(`/beneficios/candidatos/${candidatoId}/fechamento-mensal`, {});
}

// ── Portal do Cooperado (Público via Token) ───────────────────────────────────

export interface StatusGeralPortal {
  vagaAceita?: boolean;
  videoAssistido: boolean;
  declaracaoEnviada: boolean;
  adesaoPreenchida: boolean;
  todosObrigatoriosEnviados: boolean;
  todosObrigatoriosValidados: boolean;
  homologado100: boolean;
  vagaDeclinada?: boolean;
  progressoPercentual: number;
}

export interface AlocacaoDetalhada {
  id: number;
  candidato_id: number;
  vaga_id: number;
  unidade_id: number;
  empresa_id: number;
  data_inicio: string;
  data_fim?: string | null;
  status: 'ativa' | 'encerrada' | 'recusada' | 'pendente_aceite' | string;
  observacoes: string | null;
  cargo: string;
  cbo: string | null;
  nome_empresa: string;
  nome_unidade: string;
  salario_base: number | null;
  tipo_escala: '12x36' | 'plantao' | 'mensal' | 'por_procedimento' | string;
  periodicidade: string;
  /** Horário da vaga no Parâmetro (texto livre, ex.: "07:00 às 19:00"). */
  horario?: string | null;
  tempo_pausa?: number | null;
  tempo_refeicao?: number | null;
  desconta_pausa?: number | boolean | null;
  desconta_refeicao?: number | boolean | null;
  adicional_noturno?: number | boolean | null;
  periculosidade?: number | boolean | null;
  insalubridade?: 'sem_risco' | 'pre' | 'media' | 'maxima' | string | null;
  premio_incentivo?: number | null;
  valor_vr_dia?: number | null;
  valor_vt_dia?: number | null;
  dsr_percentual?: number | null;
  recebe_por?: 'dia' | 'mes' | string | null;
  vaga_data_inicio?: string | null;
  vaga_quantidade?: number | null;
}

export interface ApontamentoRegistro {
  id?: number;
  localId?: string;
  candidatoId?: number;
  alocacaoId?: number | null;
  vagaId?: number | null;
  dataReferencia: string;
  tipoEvento: 'jornada_inicio' | 'jornada_fim' | 'refeicao_inicio' | 'refeicao_fim' | 'pausa_inicio' | 'pausa_fim' | 'deslocamento_inicio' | 'a_caminho';
  timestampDispositivo: string;
  timestampServidor?: string;
  latitude?: number | null;
  longitude?: number | null;
  precisaoMetros?: number | null;
  enderecoAproximado?: string | null;
  parIndice?: number;
  observacao?: string | null;
  sincronizado: boolean;
  criadoLocalEm?: string;
}

export interface DadosPortalCooperado {
  candidato: {
    id: number;
    nome: string;
    cpf: string;
    email: string | null;
    telefone: string | null;
    whatsapp: string | null;
    cooperativa: string;
    matricula: string | null;
    status: number;
    tipo_contratacao: 'interno' | 'externo';
  };
  dadosSensiveis: DadosSensiveis | null;
  dadosBancarios: DadosBancarios | null;
  contatosEmergencia: ContatosEmergencia | null;
  propostaAdesao: PropostaAdesao | null;
  documentos: Documento[];
  alocacaoAtual: AlocacaoDetalhada | null;
  alocacoes: AlocacaoDetalhada[];
  geolocalizacoes?: any[];
  /** Plantões lançados nas Escalas (ontem a amanhã), para a janela de entrada no App. */
  escalasPrevistas?: { data: string; hora_inicio: string; hora_fim: string; duracao_minutos: number | null }[];
  statusGeral?: StatusGeralPortal;
}

// Rotas do portal/app do cooperado: a sessão (emitida no login ou no validar-acesso)
// vai no cabeçalho Authorization, nunca na URL.
const URL_SESSAO_PORTAL = `${API_BASE}/beneficios/portal/cooperado/sessao`;

function cabecalhosSessaoPortal(token: string, json = false): Record<string, string> {
  return {
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    Authorization: `Bearer ${token}`,
  };
}

export async function obterPortalCooperado(token: string): Promise<DadosPortalCooperado> {
  const resp = await fetch(URL_SESSAO_PORTAL, { headers: cabecalhosSessaoPortal(token) });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    // status permite à tela distinguir sessão expirada (401) de outros erros
    throw Object.assign(new Error((err as { erro?: string }).erro ?? 'Erro ao carregar dados do cooperado.'), { status: resp.status });
  }
  return resp.json();
}

export async function aceitarVagaPortal(token: string, observacoes?: string): Promise<{ ok: boolean }> {
  const resp = await fetch(`${URL_SESSAO_PORTAL}/aceitar-vaga`, {
    method: 'POST',
    headers: cabecalhosSessaoPortal(token, true),
    body: JSON.stringify({ observacoes }),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error((err as { erro?: string }).erro ?? 'Erro ao aceitar vaga.');
  }
  return resp.json();
}

export async function registrarVideoConcluidoPortal(token: string): Promise<{ ok: boolean }> {
  const resp = await fetch(`${URL_SESSAO_PORTAL}/video-concluido`, {
    method: 'POST',
    headers: cabecalhosSessaoPortal(token, true),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error((err as { erro?: string }).erro ?? 'Erro ao registrar conclusão do vídeo.');
  }
  return resp.json();
}

export async function salvarAdesaoCompletaPortal(token: string, dados: {
  dadosSensiveis?: Partial<DadosSensiveis>;
  dadosBancarios?: Partial<DadosBancarios>;
  contatosEmergencia?: Partial<ContatosEmergencia>;
  dadosJson?: any;
  latitude?: string;
  longitude?: string;
}): Promise<{ ok: boolean }> {
  const resp = await fetch(`${URL_SESSAO_PORTAL}/adesao-completa`, {
    method: 'POST',
    headers: cabecalhosSessaoPortal(token, true),
    body: JSON.stringify(dados),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error((err as { erro?: string }).erro ?? 'Erro ao salvar formulário de adesão.');
  }
  return resp.json();
}

export async function registrarInicioELocalizacaoPortal(token: string, dados: {
  latitude?: string;
  longitude?: string;
}): Promise<{ ok: boolean }> {
  const resp = await fetch(`${URL_SESSAO_PORTAL}/iniciar-localizacao`, {
    method: 'POST',
    headers: cabecalhosSessaoPortal(token, true),
    body: JSON.stringify(dados),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error((err as { erro?: string }).erro ?? 'Erro ao registrar geolocalização.');
  }
  return resp.json();
}

export async function registrarProgressoSecaoPortal(token: string, dados: {
  secaoAtual: number;
  secaoNome?: string;
}): Promise<{ ok: boolean }> {
  const resp = await fetch(`${URL_SESSAO_PORTAL}/progresso-secao`, {
    method: 'POST',
    headers: cabecalhosSessaoPortal(token, true),
    body: JSON.stringify(dados),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error((err as { erro?: string }).erro ?? 'Erro ao registrar progresso de seção.');
  }
  return resp.json();
}

export async function salvarDadosPortal(token: string, dados: {
  dadosSensiveis?: DadosSensiveis;
  dadosBancarios?: DadosBancarios;
  contatosEmergencia?: ContatosEmergencia;
}): Promise<{ ok: boolean }> {
  const resp = await fetch(`${URL_SESSAO_PORTAL}/dados`, {
    method: 'POST',
    headers: cabecalhosSessaoPortal(token, true),
    body: JSON.stringify(dados),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error((err as { erro?: string }).erro ?? 'Erro ao salvar dados.');
  }
  return resp.json();
}

export async function enviarDocumentoPortal(
  token: string,
  tipo: TipoDocumento,
  arquivo: File
): Promise<{ id: number; nomeArquivo: string }> {
  const arquivoOtimizado = await otimizarArquivoParaUpload(arquivo);
  const form = new FormData();
  form.append('tipo', tipo);
  form.append('arquivo', arquivoOtimizado);
  const resp = await fetch(
    `${URL_SESSAO_PORTAL}/documentos`,
    { method: 'POST', headers: cabecalhosSessaoPortal(token), body: form }
  );
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error((err as { erro?: string }).erro ?? 'Erro ao enviar documento.');
  }
  return resp.json();
}

export async function declinarVagaPortal(
  token: string,
  motivo?: string,
  alocacaoId?: number
): Promise<{ ok: boolean; mensagem: string }> {
  const resp = await fetch(`${URL_SESSAO_PORTAL}/declinar-vaga`, {
    method: 'POST',
    headers: cabecalhosSessaoPortal(token, true),
    body: JSON.stringify({ motivo, alocacaoId }),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error((err as { erro?: string }).erro ?? 'Erro ao declinar vaga.');
  }
  return resp.json();
}

export async function definirSenhaPortal(
  token: string,
  senha: string
): Promise<{ ok: boolean; mensagem: string }> {
  const resp = await fetch(`${URL_SESSAO_PORTAL}/definir-senha`, {
    method: 'POST',
    headers: cabecalhosSessaoPortal(token, true),
    body: JSON.stringify({ senha }),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error((err as { erro?: string }).erro ?? 'Erro ao definir senha.');
  }
  return resp.json();
}

export async function sincronizarApontamentosPortal(
  token: string,
  batidas: ApontamentoRegistro[]
): Promise<{ ok: boolean; inseridos: number; recusadas?: { tipoEvento: string; timestampDispositivo: string | null; motivo: string }[] }> {
  const resp = await fetch(`${URL_SESSAO_PORTAL}/apontamentos/sincronizar`, {
    method: 'POST',
    headers: cabecalhosSessaoPortal(token, true),
    body: JSON.stringify({ batidas }),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error((err as { erro?: string }).erro ?? 'Erro ao sincronizar apontamentos.');
  }
  return resp.json();
}

/** Plantão do cooperado (Escalas), para consulta no App — somente leitura. */
export interface EscalaCooperado {
  id: number;
  data: string;
  hora_inicio: string;
  hora_fim: string;
  duracao_minutos: number | null;
  turno: 'diurno' | 'noturno' | null;
  status: 'prevista' | 'realizada' | 'cancelada';
  nome_empresa: string | null;
  paciente_nome: string | null;
  paciente_tipo: 'paciente' | 'local' | null;
  paciente_endereco: string | null;
}

export async function obterEscalasPortal(token: string, params?: { diasPassados?: number; diasFuturos?: number }): Promise<EscalaCooperado[]> {
  const query = new URLSearchParams();
  if (params?.diasPassados) query.append('diasPassados', String(params.diasPassados));
  if (params?.diasFuturos) query.append('diasFuturos', String(params.diasFuturos));
  const resp = await fetch(`${URL_SESSAO_PORTAL}/escalas?${query.toString()}`, { headers: cabecalhosSessaoPortal(token) });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error((err as { erro?: string }).erro ?? 'Erro ao carregar as escalas.');
  }
  const dados = await resp.json().catch(() => []);
  return Array.isArray(dados) ? dados : [];
}

export async function obterHistoricoApontamentosPortal(
  token: string,
  params?: { dataInicio?: string; dataFim?: string; limite?: number }
): Promise<any[]> {
  const query = new URLSearchParams();
  if (params?.dataInicio) query.append('dataInicio', params.dataInicio);
  if (params?.dataFim) query.append('dataFim', params.dataFim);
  if (params?.limite) query.append('limite', String(params.limite));

  const resp = await fetch(`${URL_SESSAO_PORTAL}/apontamentos/historico?${query.toString()}`, { headers: cabecalhosSessaoPortal(token) });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error((err as { erro?: string }).erro ?? 'Erro ao carregar histórico de apontamentos.');
  }
  return resp.json();
}

export async function solicitarCorrecaoDadosPortal(
  token: string,
  dados: {
    dadosSensiveis?: Partial<DadosSensiveis>;
    dadosBancarios?: Partial<DadosBancarios>;
    contatosEmergencia?: Partial<ContatosEmergencia>;
    motivo?: string;
  }
): Promise<{ ok: boolean; mensagem: string }> {
  const resp = await fetch(`${URL_SESSAO_PORTAL}/solicitar-correcao`, {
    method: 'POST',
    headers: cabecalhosSessaoPortal(token, true),
    body: JSON.stringify(dados),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error((err as { erro?: string }).erro ?? 'Erro ao solicitar correção cadastral.');
  }
  return resp.json();
}

// ── Funções Administrativas de Proposta & Homologação 100% ────────────────────

export function obterPropostaAdesaoAdmin(candidatoId: number): Promise<{
  proposta: PropostaAdesao | null;
  contatos: ContatosEmergencia | null;
}> {
  return apiGet(`/beneficios/candidatos/${candidatoId}/proposta-adesao`);
}

export function homologarAdesao100Admin(candidatoId: number): Promise<{
  ok: boolean;
  matricula: string;
}> {
  return apiPost(`/beneficios/candidatos/${candidatoId}/homologar-100`, {});
}

export async function loginCooperadoApp(
  login: string,
  senha: string
): Promise<{
  ok: boolean;
  token: string;
  redirecionarParaAdesao?: boolean;
  homologado100?: boolean;
  candidato: { id: number; nome: string; cpf?: string; email?: string; matricula?: string; cooperativa?: string };
}> {
  const resp = await fetch(`${API_BASE}/beneficios/portal/cooperado/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login, senha }),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error((err as { erro?: string }).erro ?? 'Erro ao realizar login no App do Cooperado.');
  }
  return resp.json();
}

/** Troca o convite do link (WhatsApp) + CPF/E-mail e senha por uma sessão do portal. */
export async function validarAcessoPortalCooperado(
  convite: string,
  login: string,
  senha: string,
  geo?: { latitude?: string; longitude?: string }
): Promise<{ ok: boolean; sessao: string; candidato: { id: number; nome: string; cpf?: string; email?: string; cooperativa?: string } }> {
  const resp = await fetch(`${API_BASE}/beneficios/portal/cooperado/convite/validar-acesso`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ convite, login, senha, latitude: geo?.latitude, longitude: geo?.longitude }),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error((err as { erro?: string }).erro ?? 'Erro ao validar autenticação de acesso.');
  }
  return resp.json();
}

export interface ResultadoVerificacaoSenha {
  ok: boolean;
  status: 'senha_atualizada' | 'aguardando_senha_portal' | 'adesao_em_andamento' | 'nao_encontrado';
  candidatoId?: number;
  nome?: string;
  primeiroNome?: string;
  emailMascarado?: string;
  telMascarado?: string;
  mensagem?: string;
}

export async function verificarStatusSenhaCooperado(identificador: string): Promise<ResultadoVerificacaoSenha> {
  const resp = await fetch(`${API_BASE}/beneficios/portal/cooperado/verificar-status-senha`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identificador }),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error((err as { erro?: string }).erro ?? 'Erro ao verificar status do cooperado.');
  }
  return resp.json();
}

export async function solicitarCodigoResetApp(identificador: string): Promise<{
  ok: boolean;
  status: string;
  emailMascarado?: string;
  telMascarado?: string;
  mensagem: string;
  codigoDev?: string;
}> {
  const resp = await fetch(`${API_BASE}/beneficios/portal/cooperado/solicitar-codigo-reset`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identificador }),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error((err as { erro?: string }).erro ?? 'Erro ao solicitar código de recuperação.');
  }
  return resp.json();
}

export async function validarTokenResetApp(token: string): Promise<{
  valido: boolean;
  usuario?: {
    id: number;
    nome: string;
    email: string;
    cpf?: string;
    dataNascimento?: string | null;
  };
  erro?: string;
}> {
  const resp = await fetch(`${API_BASE}/beneficios/portal/cooperado/validar-token-reset`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    return { valido: false, erro: (err as { erro?: string }).erro ?? 'Erro ao validar link de recuperação.' };
  }
  return resp.json();
}

export async function redefinirSenhaApp(
  identificador: string,
  codigo: string,
  novaSenha: string,
  tokenReset?: string
): Promise<{ ok: boolean; mensagem: string }> {
  const resp = await fetch(`${API_BASE}/beneficios/portal/cooperado/redefinir-senha`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identificador, codigo, tokenReset, novaSenha }),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error((err as { erro?: string }).erro ?? 'Erro ao redefinir senha.');
  }
  return resp.json();
}



