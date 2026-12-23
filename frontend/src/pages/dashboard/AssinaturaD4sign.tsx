// Assinatura eletrônica da ficha de adesão pela D4Sign (2026-12-23).
// Só aparece quando a cooperativa tem a chave da D4Sign configurada no servidor.
import React, { useCallback, useEffect, useState } from 'react';
import { SuporteCooperadoDetalhe } from '../../api/raApi';
import {
  AssinaturaEletronica, SituacaoD4sign, ETAPAS_FINAIS,
  obterSituacaoD4sign, listarAssinaturas, enviarFichaParaAssinatura,
  cancelarAssinatura, tentarAssinaturaNovamente, abrirPdfEnviado,
} from '../../api/assinaturaApi';
import { abrirDocumento } from '../../api/beneficiosApi';
import { montarHtmlAdesaoParaAssinatura } from '../../utils/pdfAdesaoCooperado';
import { formatarDataHora } from '../../utils/formatters';
import { useToast } from '../../components/ToastContext';
import { usePermissoes } from '../../auth/PermissoesContext';

const COR_ETAPA: Record<string, { fundo: string; texto: string }> = {
  concluido: { fundo: '#dcfce7', texto: '#166534' },
  cancelado: { fundo: '#f1f5f9', texto: '#475569' },
  erro: { fundo: '#fee2e2', texto: '#991b1b' },
};
const COR_ANDAMENTO = { fundo: '#e0f2fe', texto: '#075985' };

const botao = (cor: string, contorno = false): React.CSSProperties => ({
  padding: '6px 12px', borderRadius: 8, fontSize: 12.5, fontWeight: 700, cursor: 'pointer',
  border: `1px solid ${cor}`, background: contorno ? '#fff' : cor, color: contorno ? cor : '#fff',
});

export default function AssinaturaD4sign({ detalhe }: { detalhe: SuporteCooperadoDetalhe }) {
  const { showToast } = useToast();
  const { temPermissao } = usePermissoes();
  const podeUsar = temPermissao('ra') || temPermissao('beneficios');
  const [situacao, setSituacao] = useState<SituacaoD4sign | null>(null);
  const [envios, setEnvios] = useState<AssinaturaEletronica[]>([]);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    try {
      setEnvios(await listarAssinaturas(detalhe.id));
    } catch { /* sem acesso ou falha: o bloco fica sem histórico */ }
  }, [detalhe.id]);

  useEffect(() => {
    if (!podeUsar) return;
    obterSituacaoD4sign().then((s) => { setSituacao(s); if (s.ativo) carregar(); }).catch(() => setSituacao(null));
  }, [podeUsar, carregar]);

  // Enquanto houver envio em andamento, atualiza a cada 30 s
  const emAndamento = envios.some((e) => !ETAPAS_FINAIS.includes(e.etapa) && e.etapa !== 'aguardando');
  useEffect(() => {
    if (!emAndamento) return undefined;
    const t = setInterval(carregar, 30000);
    return () => clearInterval(t);
  }, [emAndamento, carregar]);

  if (!podeUsar || !situacao?.ativo) return null;

  const ativo = envios.find((e) => !ETAPAS_FINAIS.includes(e.etapa));
  const adesaoConcluida = ['adesao_preenchida', 'homologado_100'].includes(String(detalhe.status_adesao || ''));
  const semEmail = !detalhe.email;

  const enviar = async () => {
    const confirma = window.confirm(
      `Enviar a ficha de adesão de ${detalhe.nome} para assinatura eletrônica na D4Sign?\n\n`
      + `O cooperado recebe o pedido de assinatura no e-mail ${detalhe.email}`
      + `${situacao.signatariosEmpresa ? ` e ${situacao.signatariosEmpresa} pessoa(s) assinam pela cooperativa` : ''}.\n`
      + `${situacao.ambiente === 'producao' ? 'Ambiente de PRODUÇÃO: o documento tem validade jurídica e usa os créditos da conta.' : 'Ambiente de teste (sandbox): sem validade jurídica.'}`
    );
    if (!confirma) return;
    setOcupado(true);
    try {
      showToast('Montando a ficha e gerando o PDF...', 'info');
      const html = await montarHtmlAdesaoParaAssinatura(detalhe);
      await enviarFichaParaAssinatura(detalhe.id, html);
      showToast('Ficha na fila de envio à D4Sign. A situação atualiza nesta tela.', 'success');
      await carregar();
    } catch (e: any) {
      showToast(e?.message || 'Erro ao enviar para assinatura.', 'error');
    } finally {
      setOcupado(false);
    }
  };

  const cancelar = async (envio: AssinaturaEletronica) => {
    const motivo = window.prompt('Motivo do cancelamento (fica registrado e vai para a D4Sign):');
    if (motivo === null) return;
    if (motivo.trim().length < 5) { showToast('Informe o motivo do cancelamento.', 'error'); return; }
    setOcupado(true);
    try {
      await cancelarAssinatura(envio.id, motivo.trim());
      showToast('Cancelamento registrado.', 'success');
      await carregar();
    } catch (e: any) {
      showToast(e?.message || 'Erro ao cancelar.', 'error');
    } finally {
      setOcupado(false);
    }
  };

  const tentar = async (envio: AssinaturaEletronica) => {
    setOcupado(true);
    try {
      await tentarAssinaturaNovamente(envio.id);
      showToast('Nova tentativa na fila.', 'success');
      await carregar();
    } catch (e: any) {
      showToast(e?.message || 'Erro ao tentar de novo.', 'error');
    } finally {
      setOcupado(false);
    }
  };

  const abrir = (fn: () => Promise<void>) => fn().catch((e: any) => showToast(e?.message || 'Erro ao abrir o PDF.', 'error'));

  return (
    <div style={{ borderBottom: '1px solid #e2e8f0', padding: '10px 24px', background: '#fff' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontWeight: 800, fontSize: 13, color: '#111827' }}>
            Assinatura eletrônica (D4Sign)
            {situacao.ambiente === 'sandbox' && <span style={{ marginLeft: 8, fontSize: 11, color: '#b45309' }}>ambiente de teste</span>}
          </div>
          {!ativo && (
            <div style={{ fontSize: 12, color: '#6b7280' }}>
              {!adesaoConcluida ? 'Disponível quando o cooperado concluir o preenchimento da ficha.'
                : semEmail ? 'O cooperado não tem e-mail no cadastro.'
                  : 'Envia a ficha de adesão para o cooperado assinar pelo e-mail.'}
            </div>
          )}
        </div>
        {!ativo && (
          <button type="button" style={botao('#1d4ed8')} disabled={ocupado || !adesaoConcluida || semEmail} onClick={enviar}>
            {ocupado ? 'Enviando...' : 'Enviar ficha para assinatura'}
          </button>
        )}
      </div>

      {envios.slice(0, 3).map((e) => {
        const cor = COR_ETAPA[e.etapa] || COR_ANDAMENTO;
        return (
          <div key={e.id} style={{ marginTop: 8, padding: '8px 10px', border: '1px solid #e5e7eb', borderRadius: 8, fontSize: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ padding: '2px 8px', borderRadius: 999, background: cor.fundo, color: cor.texto, fontWeight: 700 }}>{e.rotulo}</span>
              <span style={{ color: '#6b7280' }}>
                Pedido em {formatarDataHora(e.criado_em)}{e.criado_por_nome ? ` por ${e.criado_por_nome}` : ''}
                {e.concluido_em ? ` · assinado em ${formatarDataHora(e.concluido_em)}` : ''}
                {e.cancelado_em ? ` · cancelado em ${formatarDataHora(e.cancelado_em)}` : ''}
              </span>
              <span style={{ flex: 1 }} />
              <button type="button" style={botao('#475569', true)} onClick={() => abrir(() => abrirPdfEnviado(e.id))}>PDF enviado</button>
              {e.documento_assinado_id && (
                <button type="button" style={botao('#166534')} onClick={() => abrir(() => abrirDocumento(e.documento_assinado_id!))}>PDF assinado</button>
              )}
              {e.etapa === 'erro' && <button type="button" style={botao('#1d4ed8', true)} disabled={ocupado} onClick={() => tentar(e)}>Tentar de novo</button>}
              {!['concluido', 'cancelado', 'cancelar'].includes(e.etapa) && (
                <button type="button" style={botao('#b91c1c', true)} disabled={ocupado} onClick={() => cancelar(e)}>Cancelar</button>
              )}
            </div>
            <div style={{ marginTop: 4, color: '#374151' }}>
              Assinam: {e.signatarios.map((s) => `${s}${e.assinados.some((a) => a.email.toLowerCase() === s.toLowerCase()) ? ' ✓' : ''}`).join(', ')}
            </div>
            {e.ultimo_erro && <div style={{ marginTop: 4, color: '#b91c1c' }}>{e.ultimo_erro}</div>}
            {e.motivo_cancelamento && <div style={{ marginTop: 4, color: '#6b7280' }}>Motivo do cancelamento: {e.motivo_cancelamento}</div>}
          </div>
        );
      })}
    </div>
  );
}
