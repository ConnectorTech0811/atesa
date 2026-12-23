// Assinatura eletrônica da ficha de adesão pela D4Sign (2026-12-23), no Suporte à Adesão.
// Só aparece quando a cooperativa tem a chave da D4Sign configurada no servidor.
import React, { useCallback, useEffect, useState } from 'react';
import { SuporteCooperadoDetalhe } from '../../api/raApi';
import { AssinaturaEletronica, listarAssinaturas, enviarFichaParaAssinatura } from '../../api/assinaturaApi';
import { montarHtmlAdesaoParaAssinatura } from '../../utils/pdfAdesaoCooperado';
import { useToast } from '../../components/ToastContext';
import { usePermissoes } from '../../auth/PermissoesContext';
import { CartaoEnvio, emAndamento, useSituacaoD4sign } from './assinaturaD4signComum';

export default function AssinaturaD4sign({ detalhe }: { detalhe: SuporteCooperadoDetalhe }) {
  const { showToast } = useToast();
  const { temPermissao } = usePermissoes();
  const podeUsar = temPermissao('ra') || temPermissao('beneficios');
  const situacao = useSituacaoD4sign(podeUsar);
  const [envios, setEnvios] = useState<AssinaturaEletronica[]>([]);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    try { setEnvios(await listarAssinaturas(detalhe.id)); } catch { /* sem acesso ou falha: fica sem histórico */ }
  }, [detalhe.id]);

  useEffect(() => { if (situacao?.ativo) carregar(); }, [situacao?.ativo, carregar]);

  // Enquanto houver envio a caminho da D4Sign, atualiza a cada 30 s
  const aCaminho = envios.some((e) => emAndamento(e) && e.etapa !== 'aguardando');
  useEffect(() => {
    if (!aCaminho) return undefined;
    const t = setInterval(carregar, 30000);
    return () => clearInterval(t);
  }, [aCaminho, carregar]);

  if (!podeUsar || !situacao?.ativo) return null;

  const ativo = envios.find(emAndamento);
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
          <button type="button" disabled={ocupado || !adesaoConcluida || semEmail} onClick={enviar}
            style={{ padding: '6px 12px', borderRadius: 8, fontSize: 12.5, fontWeight: 700, cursor: 'pointer', border: '1px solid #1d4ed8', background: '#1d4ed8', color: '#fff' }}>
            {ocupado ? 'Enviando...' : 'Enviar ficha para assinatura'}
          </button>
        )}
      </div>
      {envios.slice(0, 3).map((e) => (
        <CartaoEnvio key={e.id} envio={e} onAlterado={carregar}
          onErro={(m) => showToast(m, 'error')} onOk={(m) => showToast(m, 'success')} />
      ))}
    </div>
  );
}
