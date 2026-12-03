import React, { useEffect, useState } from 'react';
import { AlocacaoVinculo, listarAlocacoesParaVinculo, vincularApontamentosAlocacao } from '../../../api/monitoramentoApi';
import { useToast } from '../../../components/ToastContext';
import { formatarDataBR } from '../../../utils/formatters';

/**
 * Vincular marcações "Não alocado" a uma alocação do cooperado (2026-12-03).
 * A marcação guarda a alocação do momento em que foi feita; quando o cooperado ainda não estava alocado,
 * ela ficava sem cliente. Aqui a Supervisão escolhe a alocação (sugerida pelo plantão lançado no dia).
 */
interface Props {
  candidatoId: number;
  candidatoNome: string;
  data: string; // AAAA-MM-DD da jornada
  apontamentoIds: number[];
  onClose: () => void;
  onSuccess: () => void;
}

const rotuloAlocacao = (a: AlocacaoVinculo) => {
  const partes = [a.nome_empresa || 'Cliente não informado', a.nome_unidade, a.cargo].filter(Boolean).join(' — ');
  const periodo = a.data_inicio ? ` · desde ${formatarDataBR(a.data_inicio)}` : '';
  const situacao = a.status === 'ativa' ? '' : ` (${a.status}${a.data_fim ? ` em ${formatarDataBR(a.data_fim)}` : ''})`;
  return `${partes}${periodo}${situacao}`;
};

export const ModalVinculoAlocacao: React.FC<Props> = ({ candidatoId, candidatoNome, data, apontamentoIds, onClose, onSuccess }) => {
  const { showToast } = useToast();
  const [alocacoes, setAlocacoes] = useState<AlocacaoVinculo[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [alocacaoId, setAlocacaoId] = useState<number | ''>('');
  const [sugerida, setSugerida] = useState<number | null>(null);
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    let ativo = true;
    listarAlocacoesParaVinculo(candidatoId, data)
      .then((r) => {
        if (!ativo) return;
        setAlocacoes(r.alocacoes);
        setSugerida(r.sugeridaId);
        if (r.sugeridaId) setAlocacaoId(r.sugeridaId);
        else if (r.alocacoes.length === 1) setAlocacaoId(r.alocacoes[0].id);
      })
      .catch((e: any) => ativo && setErro(e?.message || 'Erro ao carregar as alocações do cooperado.'))
      .finally(() => ativo && setCarregando(false));
    return () => { ativo = false; };
  }, [candidatoId, data]);

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro('');
    if (!alocacaoId) { setErro('Escolha a alocação.'); return; }
    if (!motivo.trim()) { setErro('Informe o motivo (fica registrado na auditoria).'); return; }
    setSalvando(true);
    try {
      const r = await vincularApontamentosAlocacao({ apontamentoIds, alocacaoId: Number(alocacaoId), motivo: motivo.trim() });
      showToast(`${r.vinculadas} marcação(ões) vinculada(s) a ${r.destino}.`, 'success');
      onSuccess();
      onClose();
    } catch (err: any) {
      setErro(err?.message || 'Erro ao vincular as marcações.');
    } finally {
      setSalvando(false);
    }
  };

  return (
    <div className="modal-overlay-custom" onClick={onClose}>
      <div className="modal-dialog-custom" onClick={(e) => e.stopPropagation()}>
        <div className="modal-dialog-header">
          <h3>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
              <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
            </svg>
            Vincular a uma alocação
          </h3>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Fechar">✕</button>
        </div>

        <form onSubmit={salvar}>
          <div className="modal-dialog-body">
            <div style={{ background: '#f8fafc', padding: 12, borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 13 }}>
              <div><strong>Cooperado:</strong> {candidatoNome}</div>
              <div style={{ marginTop: 4, color: '#475569' }}>
                <strong>Jornada de {formatarDataBR(data)}:</strong> {apontamentoIds.length} marcação(ões) sem alocação
              </div>
            </div>

            {erro && (
              <div style={{ padding: '10px 14px', background: '#fee2e2', color: '#991b1b', borderRadius: 8, fontSize: 13 }}>{erro}</div>
            )}

            <div className="modal-form-group">
              <label>Alocação do cooperado</label>
              <select value={alocacaoId} onChange={(e) => setAlocacaoId(e.target.value ? Number(e.target.value) : '')} disabled={carregando}>
                <option value="">{carregando ? 'Carregando...' : '-- Selecione a alocação --'}</option>
                {alocacoes.map((a) => (
                  <option key={a.id} value={a.id}>
                    {rotuloAlocacao(a)}{a.id === sugerida ? '  ★ escala do dia' : ''}
                  </option>
                ))}
              </select>
              {!carregando && alocacoes.length === 0 && (
                <small style={{ color: '#b45309' }}>
                  Este cooperado não tem alocação. Faça a alocação em Benefícios → Alocações (ou pelo RA) e volte aqui para vincular.
                </small>
              )}
              {sugerida && (
                <small style={{ color: '#475569' }}>★ Sugerida pela escala lançada para o cooperado nesta data.</small>
              )}
            </div>

            <div className="modal-form-group">
              <label>Motivo * (fica registrado na auditoria)</label>
              <textarea rows={3} placeholder="Ex.: marcação feita antes da alocação ser registrada" value={motivo} onChange={(e) => setMotivo(e.target.value)} />
            </div>
          </div>

          <div className="modal-dialog-footer">
            <button type="button" className="btn-cancel" onClick={onClose} disabled={salvando}>Cancelar</button>
            <button type="submit" className="btn-save-ajuste" disabled={salvando || carregando || !alocacoes.length}>
              {salvando ? 'Vinculando...' : 'Vincular'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ModalVinculoAlocacao;
