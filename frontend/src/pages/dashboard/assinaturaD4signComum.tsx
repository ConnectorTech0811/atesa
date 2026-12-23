// Peças comuns da assinatura eletrônica D4Sign (2026-12-23): situação da integração,
// selo da etapa, ações de um envio (PDF enviado/assinado, cancelar, tentar de novo) e cartão completo.
import React, { useEffect, useState } from 'react';
import {
  AssinaturaEletronica, SituacaoD4sign, ETAPAS_FINAIS,
  obterSituacaoD4sign, cancelarAssinatura, tentarAssinaturaNovamente, abrirPdfEnviado,
} from '../../api/assinaturaApi';
import { abrirDocumento } from '../../api/beneficiosApi';
import { baixarDocumentoJuridico } from '../../api/juridicoApi';
import { formatarDataHora } from '../../utils/formatters';

/** Situação da D4Sign nesta cooperativa; null enquanto carrega ou sem permissão. */
export function useSituacaoD4sign(habilitado = true): SituacaoD4sign | null {
  const [situacao, setSituacao] = useState<SituacaoD4sign | null>(null);
  useEffect(() => {
    if (!habilitado) return;
    obterSituacaoD4sign().then(setSituacao).catch(() => setSituacao(null));
  }, [habilitado]);
  return situacao;
}

export const emAndamento = (e: AssinaturaEletronica) => !ETAPAS_FINAIS.includes(e.etapa);

const COR_ETAPA: Record<string, { fundo: string; texto: string }> = {
  concluido: { fundo: '#dcfce7', texto: '#166534' },
  cancelado: { fundo: '#f1f5f9', texto: '#475569' },
  erro: { fundo: '#fee2e2', texto: '#991b1b' },
};
const COR_ANDAMENTO = { fundo: '#e0f2fe', texto: '#075985' };

export const BadgeEnvio: React.FC<{ envio: AssinaturaEletronica }> = ({ envio }) => {
  const cor = COR_ETAPA[envio.etapa] || COR_ANDAMENTO;
  return (
    <span style={{ padding: '2px 8px', borderRadius: 999, background: cor.fundo, color: cor.texto, fontWeight: 700, fontSize: 12, whiteSpace: 'nowrap' }}>
      {envio.rotulo}
    </span>
  );
};

const botao = (cor: string, contorno = false): React.CSSProperties => ({
  padding: '4px 10px', borderRadius: 8, fontSize: 12, fontWeight: 700, cursor: 'pointer',
  border: `1px solid ${cor}`, background: contorno ? '#fff' : cor, color: contorno ? cor : '#fff',
});

/** Abre o PDF assinado: ficha/folha ficam nos documentos do cooperado; contrato, nos anexos do contrato. */
function abrirAssinado(envio: AssinaturaEletronica): Promise<void> {
  if (!envio.documento_assinado_id) return Promise.resolve();
  if (envio.documento === 'contrato') {
    const nome = String(envio.nome_arquivo || 'contrato').replace(/\.[a-z0-9]+$/i, '') + '_assinado.pdf';
    return baixarDocumentoJuridico(envio.documento_assinado_id, nome);
  }
  return abrirDocumento(envio.documento_assinado_id);
}

/** Botões de um envio. `onErro`/`onOk` mostram a mensagem; `onAlterado` recarrega a lista. */
export const AcoesEnvio: React.FC<{
  envio: AssinaturaEletronica;
  onAlterado: () => void | Promise<unknown>;
  onErro: (msg: string) => void;
  onOk?: (msg: string) => void;
}> = ({ envio, onAlterado, onErro, onOk }) => {
  const [ocupado, setOcupado] = useState(false);
  const executar = async (fn: () => Promise<unknown>, ok?: string) => {
    setOcupado(true);
    try { await fn(); if (ok) onOk?.(ok); await onAlterado(); } catch (e: any) { onErro(e?.message || 'Erro na assinatura eletrônica.'); } finally { setOcupado(false); }
  };
  const cancelar = () => {
    const motivo = window.prompt('Motivo do cancelamento (fica registrado e vai para a D4Sign):');
    if (motivo === null) return;
    if (motivo.trim().length < 5) { onErro('Informe o motivo do cancelamento.'); return; }
    executar(() => cancelarAssinatura(envio.id, motivo.trim()), 'Cancelamento registrado.');
  };
  return (
    <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
      <button type="button" style={botao('#475569', true)} onClick={() => abrirPdfEnviado(envio.id).catch((e) => onErro(e?.message || 'Erro ao abrir.'))}>Enviado</button>
      {envio.documento_assinado_id && (
        <button type="button" style={botao('#166534')} onClick={() => abrirAssinado(envio).catch((e) => onErro(e?.message || 'Erro ao abrir.'))}>Assinado</button>
      )}
      {envio.etapa === 'erro' && (
        <button type="button" style={botao('#1d4ed8', true)} disabled={ocupado} onClick={() => executar(() => tentarAssinaturaNovamente(envio.id), 'Nova tentativa na fila.')}>Tentar de novo</button>
      )}
      {!['concluido', 'cancelado', 'cancelar'].includes(envio.etapa) && (
        <button type="button" style={botao('#b91c1c', true)} disabled={ocupado} onClick={cancelar}>Cancelar</button>
      )}
    </span>
  );
};

/** Quem assina, com ✓ para quem já assinou. */
export function textoSignatarios(e: AssinaturaEletronica): string {
  return e.signatarios.map((s) => `${s}${e.assinados.some((a) => a.email.toLowerCase() === s.toLowerCase()) ? ' ✓' : ''}`).join(', ');
}

/** Cartão completo de um envio (ficha de adesão e contratos). */
export const CartaoEnvio: React.FC<{
  envio: AssinaturaEletronica;
  onAlterado: () => void | Promise<unknown>;
  onErro: (msg: string) => void;
  onOk?: (msg: string) => void;
  mostrarTitulo?: boolean;
}> = ({ envio: e, onAlterado, onErro, onOk, mostrarTitulo }) => (
  <div style={{ marginTop: 8, padding: '8px 10px', border: '1px solid #e5e7eb', borderRadius: 8, fontSize: 12, background: '#fff' }}>
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <BadgeEnvio envio={e} />
      <span style={{ color: '#6b7280' }}>
        {mostrarTitulo && e.titulo ? `${e.titulo} · ` : ''}
        Pedido em {formatarDataHora(e.criado_em)}{e.criado_por_nome ? ` por ${e.criado_por_nome}` : ''}
        {e.concluido_em ? ` · assinado em ${formatarDataHora(e.concluido_em)}` : ''}
        {e.cancelado_em ? ` · cancelado em ${formatarDataHora(e.cancelado_em)}` : ''}
      </span>
      <span style={{ flex: 1 }} />
      <AcoesEnvio envio={e} onAlterado={onAlterado} onErro={onErro} onOk={onOk} />
    </div>
    <div style={{ marginTop: 4, color: '#374151' }}>Assinam: {textoSignatarios(e)}</div>
    {e.ultimo_erro && <div style={{ marginTop: 4, color: '#b91c1c' }}>{e.ultimo_erro}</div>}
    {e.motivo_cancelamento && <div style={{ marginTop: 4, color: '#6b7280' }}>Motivo do cancelamento: {e.motivo_cancelamento}</div>}
  </div>
);
