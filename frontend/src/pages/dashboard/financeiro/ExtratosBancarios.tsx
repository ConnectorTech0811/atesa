import React, { useEffect, useRef, useState } from 'react';
import '../monitoramento/Monitoramento.css';
import { useToast } from '../../../components/ToastContext';
import { formatarDataBR, formatarMoeda } from '../../../utils/formatters';
import {
  CandidatoConciliacao, ExtratoBancario, LancamentoExtrato, baixarDocumentoFinanceiro, candidatosConciliacao, conciliarLancamento,
  confirmarSugestoesExtrato, desfazerConciliacao, importarExtrato, lerArquivoBase64, listarExtratos, listarLancamentosExtrato,
} from '../../../api/financeiroApi';
import ModalFormulario from './ModalFormulario';

type Modal = React.ComponentProps<typeof ModalFormulario> | null;
const moeda = (v: string | number | null | undefined) => (v === null || v === undefined ? '—' : formatarMoeda(Number(v)));
const ROTULO_TIPO: Record<string, string> = { recebimento: 'Recebimento', lote: 'Lote de pagamento', conta_pagar: 'Conta a pagar', manual: 'Justificado' };
const rotuloCandidato = (c: CandidatoConciliacao) => `${ROTULO_TIPO[c.tipo]} #${c.id} · ${moeda(c.valor)} · ${c.data ? formatarDataBR(c.data) : '—'} · ${c.descricao}`;

/**
 * Extrato bancário OFX e conciliação (resposta do Caio, 2026-12-22: "OFX para todos os bancos").
 * Entradas do extrato conciliam com recebimentos; saídas com lotes de pagamento ou contas a pagar;
 * tarifas e transferências entre contas são justificadas. O sistema só sugere; o usuário confirma.
 */
const ExtratosBancarios: React.FC = () => {
  const { showToast } = useToast();
  const [extratos, setExtratos] = useState<ExtratoBancario[]>([]);
  const [aberto, setAberto] = useState<ExtratoBancario | null>(null);
  const [lancamentos, setLancamentos] = useState<LancamentoExtrato[]>([]);
  const [soPendentes, setSoPendentes] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erros, setErros] = useState<{ mensagem: string; detalhes: string[] } | null>(null);
  const [modal, setModal] = useState<Modal>(null);
  const input = useRef<HTMLInputElement>(null);

  const carregar = () => listarExtratos().then(setExtratos).catch((e) => showToast(e?.message || 'Erro ao listar extratos.', 'error'));
  const carregarLancamentos = (ext = aberto) => ext
    ? listarLancamentosExtrato({ extratoId: ext.id, pendentes: soPendentes }).then(setLancamentos).catch((e) => showToast(e?.message || 'Erro.', 'error'))
    : Promise.resolve();
  useEffect(() => { carregar(); }, []);
  useEffect(() => { carregarLancamentos(); }, [aberto, soPendentes]);

  const executar = async (acao: () => Promise<unknown>, sucesso: string) => {
    setOcupado(true);
    try { await acao(); showToast(sucesso, 'success'); await carregarLancamentos(); }
    catch (e: any) { showToast(e?.message || 'Não foi possível concluir.', 'error'); }
    finally { setOcupado(false); }
  };

  const handleArquivo = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const f = ev.target.files?.[0];
    ev.target.value = '';
    if (!f) return;
    setOcupado(true); setErros(null);
    try {
      const r = await importarExtrato(await lerArquivoBase64(f));
      showToast(`Extrato importado: ${r.lancamentos} lançamento(s)${r.repetidos ? `, ${r.repetidos} já existiam de outro extrato` : ''}.`, 'success');
      const lista = await listarExtratos();
      setExtratos(lista);
      setAberto(lista.find((x) => x.id === r.id) ?? null);
    } catch (e: any) {
      setErros({ mensagem: e?.message || 'Erro ao importar.', detalhes: e?.detalhes ?? [] });
    } finally { setOcupado(false); }
  };

  const abrirConciliacao = async (l: LancamentoExtrato) => {
    let cands: CandidatoConciliacao[] = [];
    try { cands = await candidatosConciliacao(l.id); } catch { /* só justificativa */ }
    setModal({
      titulo: `Conciliar ${l.tipo === 'credito' ? 'entrada' : 'saída'} de ${moeda(l.valor)}`,
      descricao: <>{formatarDataBR(l.data)} · {l.descricao ?? '—'}{l.documento ? ` · doc. ${l.documento}` : ''}. {l.tipo === 'credito'
        ? 'Entradas conciliam com recebimentos.' : 'Saídas conciliam com lotes de pagamento de cooperados ou contas a pagar.'} Sem item correspondente
        (ex.: tarifa, transferência entre contas), deixe em branco e escreva a justificativa.</>,
      campos: [
        { nome: 'item', rotulo: 'Item do sistema', tipo: 'select', opcoes: cands.map((c) => ({ valor: `${c.tipo}:${c.id}`, rotulo: rotuloCandidato(c) })) },
        { nome: 'observacao', rotulo: 'Observação / justificativa (obrigatória sem item ou com valor diferente)', tipo: 'textarea' },
      ],
      valoresIniciais: { item: l.sugestao ? `${l.sugestao.tipo}:${l.sugestao.id}` : '' },
      onConfirmar: async (v) => {
        const [tipo, id] = String(v.item || '').split(':');
        await conciliarLancamento(l.id, tipo ? { tipo: tipo as CandidatoConciliacao['tipo'], refId: Number(id), observacao: v.observacao } : { tipo: 'manual', observacao: v.observacao });
        showToast('Lançamento conciliado.', 'success');
        await carregarLancamentos();
      },
      onClose: () => setModal(null),
    });
  };

  const pedirDesfazer = (l: LancamentoExtrato) => setModal({
    titulo: 'Desfazer conciliação',
    campos: [{ nome: 'motivo', rotulo: 'Motivo', tipo: 'textarea', obrigatorio: true }],
    onConfirmar: async (v) => { await desfazerConciliacao(l.id, v.motivo); showToast('Conciliação desfeita.', 'success'); await carregarLancamentos(); },
    onClose: () => setModal(null),
  });

  const entradas = lancamentos.filter((l) => l.tipo === 'credito').reduce((s, l) => s + Number(l.valor), 0);
  const saidas = lancamentos.filter((l) => l.tipo === 'debito').reduce((s, l) => s + Number(l.valor), 0);
  const pendentes = lancamentos.filter((l) => !Number(l.conciliado)).length;
  const comSugestao = lancamentos.filter((l) => !Number(l.conciliado) && l.sugestao).length;

  return (
    <>
      <div className="monitoramento-table-card">
        <div className="table-card-header">
          <div>
            <h3 className="table-card-title">Extratos bancários (OFX)</h3>
            <p style={{ margin: '4px 0 0 0', fontSize: 13, color: '#64748b' }}>
              Importe o extrato OFX de cada conta para conciliar o saldo. Lançamentos repetidos em extratos de períodos sobrepostos entram uma vez só.
              O sistema sugere o item correspondente quando há um único com o mesmo valor e data até 3 dias; a conciliação é sempre confirmada por você.
            </p>
          </div>
          <div>
            <button type="button" className="btn-primary-filter" disabled={ocupado} onClick={() => input.current?.click()}>{ocupado ? 'Importando...' : '⬆ Importar OFX'}</button>
            <input ref={input} type="file" accept=".ofx" style={{ display: 'none' }} onChange={handleArquivo} />
          </div>
        </div>
        {erros && (
          <div style={{ padding: '12px 24px', background: '#fef2f2', color: '#991b1b', fontSize: 13 }}>
            <strong>{erros.mensagem}</strong>
            {erros.detalhes.length > 0 && <ul style={{ margin: '6px 0 0 18px' }}>{erros.detalhes.map((d, i) => <li key={i}>{d}</li>)}</ul>}
          </div>
        )}
        <div className="table-wrapper">
          <table className="monitoramento-table">
            <thead><tr><th>#</th><th>Conta</th><th>Período</th><th style={{ textAlign: 'right' }}>Saldo final</th><th style={{ textAlign: 'right' }}>Lançamentos</th><th>Importado</th><th /></tr></thead>
            <tbody>
              {extratos.length === 0 && <tr><td colSpan={7} style={{ textAlign: 'center', color: '#64748b' }}>Nenhum extrato importado.</td></tr>}
              {extratos.map((e) => (
                <tr key={e.id} style={{ cursor: 'pointer', background: aberto?.id === e.id ? '#f0fdf4' : undefined }} onClick={() => setAberto(e)}>
                  <td>{e.id}</td>
                  <td>Banco {e.banco_codigo ?? '—'} · ag. {e.agencia ?? '—'} · cc {e.conta ?? '—'}</td>
                  <td>{e.data_inicio ? formatarDataBR(e.data_inicio) : '—'} a {e.data_fim ? formatarDataBR(e.data_fim) : '—'}</td>
                  <td style={{ textAlign: 'right' }}>{moeda(e.saldo_final)}{e.saldo_data && <div style={{ color: '#64748b', fontSize: 12 }}>em {formatarDataBR(e.saldo_data)}</div>}</td>
                  <td style={{ textAlign: 'right' }}>{e.total_lancamentos}{e.novos_lancamentos !== e.total_lancamentos && <div style={{ color: '#64748b', fontSize: 12 }}>{e.novos_lancamentos} novos</div>}</td>
                  <td>{e.importado_por_nome ?? '—'}<div style={{ color: '#64748b', fontSize: 12 }}>{String(e.importado_em).slice(0, 16).replace('T', ' ')}</div></td>
                  <td>{e.documento_id && <button type="button" className="btn-action-view" onClick={(x) => { x.stopPropagation(); baixarDocumentoFinanceiro(e.documento_id!, e.nome_arquivo).catch((er) => showToast(er?.message || 'Erro.', 'error')); }}>⬇</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {aberto && (
        <div className="monitoramento-table-card" style={{ marginTop: 16 }}>
          <div className="table-card-header">
            <div>
              <h3 className="table-card-title">Lançamentos do extrato #{aberto.id}</h3>
              <p style={{ margin: '4px 0 0 0', fontSize: 13, color: '#64748b' }}>
                Entradas {moeda(entradas)} · saídas {moeda(saidas)} · {pendentes} pendente(s) de conciliação{comSugestao ? ` · ${comSugestao} com sugestão` : ''}
              </p>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <label style={{ fontSize: 13 }}><input type="checkbox" checked={soPendentes} onChange={(e) => setSoPendentes(e.target.checked)} /> Só pendentes</label>
              {comSugestao > 0 && (
                <button type="button" className="btn-primary-filter" disabled={ocupado}
                  onClick={() => window.confirm(`Conciliar os ${comSugestao} lançamento(s) com a sugestão mostrada?`) && executar(() => confirmarSugestoesExtrato(aberto.id), 'Sugestões conciliadas.')}>
                  Confirmar sugestões
                </button>
              )}
            </div>
          </div>
          <div className="table-wrapper">
            <table className="monitoramento-table">
              <thead><tr><th>Data</th><th>Descrição</th><th style={{ textAlign: 'right' }}>Entrada</th><th style={{ textAlign: 'right' }}>Saída</th><th>Conciliação</th><th /></tr></thead>
              <tbody>
                {lancamentos.length === 0 && <tr><td colSpan={6} style={{ textAlign: 'center', color: '#64748b' }}>Nenhum lançamento.</td></tr>}
                {lancamentos.map((l) => (
                  <tr key={l.id}>
                    <td>{formatarDataBR(l.data)}</td>
                    <td>{l.descricao ?? '—'}{l.documento && <div style={{ color: '#64748b', fontSize: 12 }}>doc. {l.documento}</div>}</td>
                    <td style={{ textAlign: 'right', color: '#15803d' }}>{l.tipo === 'credito' ? moeda(l.valor) : ''}</td>
                    <td style={{ textAlign: 'right', color: '#b91c1c' }}>{l.tipo === 'debito' ? moeda(l.valor) : ''}</td>
                    <td>
                      {Number(l.conciliado)
                        ? <><strong>{ROTULO_TIPO[l.conciliacao_tipo ?? 'manual']}{l.conciliacao_ref_id ? ` #${l.conciliacao_ref_id}` : ''}</strong>
                          <div style={{ color: '#64748b', fontSize: 12 }}>{l.conciliado_por_nome ?? ''}{l.conciliacao_obs ? ` · ${l.conciliacao_obs}` : ''}</div></>
                        : l.sugestao ? <span style={{ color: '#a16207' }}>Sugestão: {rotuloCandidato(l.sugestao)}</span> : <span style={{ color: '#64748b' }}>Pendente</span>}
                    </td>
                    <td>
                      {Number(l.conciliado)
                        ? <button type="button" className="btn-action-obs" disabled={ocupado} onClick={() => pedirDesfazer(l)}>Desfazer</button>
                        : <button type="button" className="btn-action-view" disabled={ocupado} onClick={() => abrirConciliacao(l)}>Conciliar</button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {modal && <ModalFormulario {...modal} />}
    </>
  );
};

export default ExtratosBancarios;
