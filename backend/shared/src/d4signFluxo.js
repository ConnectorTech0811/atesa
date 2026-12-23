// ============================================================
// Etapas de um documento enviado à D4Sign (2026-12-23), sem banco de dados.
//
// Cada etapa faz no máximo uma chamada à API, para respeitar o limite por hora
// da conta (10 por padrão). A fila (assinaturasD4signRepository.js) guarda a
// etapa no banco, chama executarEtapa e grava o que ela devolve.
//
//   enviar_pdf → signatarios → webhook → enviar_assinatura → aguardando
//   aguardando --(aviso "finalizado" ou consulta)--> baixar → concluido
//   aguardando --(aviso "cancelado")--> conferir_cancelamento → cancelado
//   qualquer etapa --(cancelar pelo sistema)--> cancelar → cancelado
//   erro: depois de MAX_TENTATIVAS falhas seguidas
// ============================================================
import * as d4 from './d4sign.js';

export const ETAPAS_ATIVAS = ['enviar_pdf', 'signatarios', 'webhook', 'enviar_assinatura', 'baixar', 'conferir_cancelamento', 'consultar', 'cancelar'];
export const ETAPAS_FINAIS = ['concluido', 'cancelado', 'erro'];
export const MAX_TENTATIVAS = 6;

export const ROTULO_ETAPA = {
  enviar_pdf: 'Na fila para envio à D4Sign',
  signatarios: 'Cadastrando quem assina',
  webhook: 'Configurando o aviso de assinatura',
  enviar_assinatura: 'Enviando para assinatura',
  aguardando: 'Aguardando assinaturas',
  consultar: 'Aguardando assinaturas',
  baixar: 'Assinado — baixando o documento',
  conferir_cancelamento: 'Conferindo cancelamento',
  cancelar: 'Cancelando na D4Sign',
  concluido: 'Assinado',
  cancelado: 'Cancelado',
  erro: 'Erro no envio',
};

// Espera depois da falha n (1ª, 2ª, ...): 2 min, 10 min, 30 min, 1 h, 3 h
const ESPERAS_MIN = [2, 10, 30, 60, 180];

export function esperaAposFalha(tentativas) {
  return ESPERAS_MIN[Math.min(Math.max(tentativas, 1), ESPERAS_MIN.length) - 1];
}

/**
 * Executa a etapa do registro. Devolve as mudanças a gravar:
 * { etapa, d4sign_uuid?, esperarSeg?, situacao?, documentoAssinado? (Buffer), statusD4sign? }
 * `deps`: { d4 (funções da API), baixarArquivo(url) → Buffer, opts (fetchImpl) }
 */
export async function executarEtapa(registro, cfg, deps = {}) {
  const api = deps.d4 || d4;
  const opts = deps.opts || {};
  const uuid = registro.d4sign_uuid;
  switch (registro.etapa) {
    case 'enviar_pdf': {
      const novo = await api.enviarPdf(cfg, { nomeArquivo: registro.nome_arquivo || 'documento.pdf', pdf: registro.pdf_original, mime: registro.mime || 'application/pdf' }, opts);
      // A D4Sign processa o arquivo em segundo plano: espera antes de cadastrar os signatários
      return { etapa: 'signatarios', d4sign_uuid: novo, esperarSeg: 30 };
    }
    case 'signatarios': {
      const emails = JSON.parse(registro.signatarios_json || '[]');
      if (!emails.length) throw new d4.ErroD4sign('Nenhum signatário informado.');
      await api.cadastrarSignatarios(cfg, uuid, emails.map((e) => api.signatarioPorEmail(e)), opts);
      return { etapa: cfg.webhookUrl ? 'webhook' : 'enviar_assinatura' };
    }
    case 'webhook': {
      if (cfg.webhookUrl) await api.cadastrarWebhook(cfg, uuid, cfg.webhookUrl, opts);
      return { etapa: 'enviar_assinatura' };
    }
    case 'enviar_assinatura': {
      await api.enviarParaAssinatura(cfg, uuid, { mensagem: registro.mensagem || '' }, opts);
      return { etapa: 'aguardando' };
    }
    case 'consultar':
    case 'conferir_cancelamento': {
      const st = await api.consultarDocumento(cfg, uuid, opts);
      if (st.statusId === 4) return { etapa: 'baixar', statusD4sign: st };
      if (st.statusId === 6) return { etapa: 'cancelado', statusD4sign: st, situacao: st.comentario || 'Cancelado na D4Sign' };
      return { etapa: 'aguardando', statusD4sign: st };
    }
    case 'baixar': {
      const url = await api.linkDownload(cfg, uuid, opts);
      const arquivo = await deps.baixarArquivo(url);
      if (!arquivo || arquivo.length < 100 || arquivo.subarray(0, 5).toString() !== '%PDF-') {
        throw new d4.ErroD4sign('O arquivo assinado baixado da D4Sign não é um PDF válido.', { temporario: true });
      }
      return { etapa: 'concluido', documentoAssinado: arquivo };
    }
    case 'cancelar': {
      if (uuid) await api.cancelarDocumento(cfg, uuid, registro.motivo_cancelamento, opts);
      return { etapa: 'cancelado' };
    }
    default:
      throw new d4.ErroD4sign(`Etapa desconhecida: ${registro.etapa}`);
  }
}

/** O que fazer com a falha: tentar de novo mais tarde ou parar com erro. */
export function tratarFalha(registro, erro) {
  const tentativas = (Number(registro.tentativas) || 0) + 1;
  const mensagem = String(erro?.message || erro).slice(0, 1000);
  // Cancelamento que falha não vira "erro" do documento: volta a aguardar
  if (registro.etapa === 'cancelar' && tentativas >= MAX_TENTATIVAS) {
    return { etapa: 'aguardando', tentativas: 0, ultimo_erro: `Não foi possível cancelar na D4Sign: ${mensagem}` };
  }
  if (tentativas >= MAX_TENTATIVAS) return { etapa: 'erro', tentativas, ultimo_erro: mensagem };
  return { etapa: registro.etapa, tentativas, ultimo_erro: mensagem, esperarSeg: esperaAposFalha(tentativas) * 60 };
}

/** Lê o e-mail do aviso (v1: campo email; v2: signer em JSON). */
function emailDoAviso(corpo) {
  if (corpo.email) return String(corpo.email);
  let s = corpo.signer;
  if (typeof s === 'string') { try { s = JSON.parse(s); } catch { return ''; } }
  return String(s?.email || '');
}

/**
 * Interpreta o aviso da D4Sign (type_post) para o registro na etapa atual.
 * Devolve { etapa?, assinadoPor?, ultimo_erro? } ou null quando não muda nada.
 */
export function interpretarAviso(registro, corpo) {
  const tipo = d4.TIPO_AVISO[String(corpo?.type_post ?? '').trim()];
  if (!tipo) return null;
  const finalizado = ETAPAS_FINAIS.includes(registro.etapa);
  if (tipo === 'assinado') return { assinadoPor: emailDoAviso(corpo) || 'signatário' };
  if (tipo === 'email_nao_enviado') return { ultimo_erro: `A D4Sign não conseguiu entregar o e-mail para ${emailDoAviso(corpo) || 'um signatário'}.` };
  if (finalizado) return null;
  // O aviso só adianta a etapa; o download (finalizado) e a consulta (cancelado) confirmam na API
  if (tipo === 'finalizado') return { etapa: 'baixar' };
  if (tipo === 'cancelado') return { etapa: 'conferir_cancelamento' };
  return null;
}
