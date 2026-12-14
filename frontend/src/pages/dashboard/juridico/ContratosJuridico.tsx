import React, { useCallback, useEffect, useState } from 'react';
import { useToast } from '../../../components/ToastContext';
import { Contrato, OpcoesJuridico, listarContratos, obterContrato, salvarContrato } from '../../../api/juridicoApi';
import ModalFormulario from '../financeiro/ModalFormulario';
import { Badge, BlocosDoRegistro, Ficha, PropsModal, Prazorelativo, campoEmpresa, data, moeda, opcoesDe, valorForm } from './juridicoComum';

type Detalhe = Awaited<ReturnType<typeof obterContrato>>;

function modalContrato(opcoes: OpcoesJuridico | null, aoSalvar: (c: Contrato) => Promise<unknown> | void, fechar: () => void, c?: Contrato): PropsModal {
  return {
    titulo: c ? 'Alterar contrato' : 'Novo contrato de cliente',
    campos: [
      campoEmpresa(opcoes, true),
      { nome: 'numero', rotulo: 'Número / identificação', largura: 'metade' },
      { nome: 'status', rotulo: 'Situação', tipo: 'select', obrigatorio: true, opcoes: opcoesDe(opcoes?.statusContrato), largura: 'metade' },
      { nome: 'objeto', rotulo: 'Objeto', obrigatorio: true, placeholder: 'Ex.: Prestação de serviços de enfermagem — unidade X' },
      { nome: 'data_inicio', rotulo: 'Início da vigência', tipo: 'data', largura: 'metade' },
      { nome: 'data_fim', rotulo: 'Fim da vigência', tipo: 'data', largura: 'metade' },
      { nome: 'renovacao_automatica', rotulo: 'Renovação', tipo: 'checkbox', placeholder: 'Renova automaticamente', largura: 'metade' },
      { nome: 'aviso_previo_dias', rotulo: 'Aviso prévio (dias)', numerico: true, largura: 'metade' },
      { nome: 'indice_reajuste', rotulo: 'Índice de reajuste', placeholder: 'Ex.: IPCA, IGP-M, dissídio', largura: 'metade' },
      { nome: 'data_reajuste', rotulo: 'Próximo reajuste', tipo: 'data', largura: 'metade' },
      { nome: 'valor_mensal', rotulo: 'Valor mensal estimado (R$)', tipo: 'numero', largura: 'metade' },
      { nome: 'responsavel', rotulo: 'Responsável', largura: 'metade' },
      { nome: 'observacoes', rotulo: 'Observações (cláusulas relevantes, multas, garantias)', tipo: 'textarea' },
    ],
    valoresIniciais: c ? {
      ...c, renovacao_automatica: !!Number(c.renovacao_automatica), valor_mensal: valorForm(c.valor_mensal),
      aviso_previo_dias: c.aviso_previo_dias ?? '', data_inicio: c.data_inicio ?? '', data_fim: c.data_fim ?? '', data_reajuste: c.data_reajuste ?? '',
    } : { status: 'vigente' },
    rotuloConfirmar: c ? 'Salvar alterações' : 'Cadastrar contrato',
    onConfirmar: async (v) => { const r = await salvarContrato(v, c?.id); await aoSalvar(r); },
    onClose: fechar,
  };
}

export const ContratosJuridico: React.FC<{ opcoes: OpcoesJuridico | null; abrirId?: number | null }> = ({ opcoes, abrirId }) => {
  const { showToast } = useToast();
  const [filtro, setFiltro] = useState('ativos');
  const [busca, setBusca] = useState('');
  const [lista, setLista] = useState<Contrato[]>([]);
  const [detalhe, setDetalhe] = useState<Detalhe | null>(null);
  const [modal, setModal] = useState<PropsModal | null>(null);
  const erro = (m: string) => showToast(m, 'error');

  const carregar = useCallback(async () => {
    try {
      const f = filtro === 'vencendo' ? { status: 'ativos', vencendoEm: 60 } : { status: filtro };
      setLista(await listarContratos({ ...f, busca: busca.trim() || undefined }));
    } catch (e: any) { erro(e?.message || 'Erro ao listar contratos.'); }
  }, [filtro]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { carregar(); }, [carregar]);

  const abrir = async (id: number) => {
    try { setDetalhe(await obterContrato(id)); } catch (e: any) { erro(e?.message || 'Erro ao abrir o contrato.'); }
  };
  useEffect(() => { if (abrirId) abrir(abrirId); }, [abrirId]); // eslint-disable-line react-hooks/exhaustive-deps
  const recarregarDetalhe = async () => {
    if (detalhe) setDetalhe(await obterContrato(detalhe.contrato.id));
    await carregar();
  };

  if (detalhe) {
    const c = detalhe.contrato;
    return (
      <div className="monitoramento-table-card">
        <div className="table-card-header">
          <div>
            <button type="button" className="btn-action-obs" onClick={() => setDetalhe(null)}>← Voltar à lista</button>
            <h3 className="table-card-title" style={{ marginTop: 8 }}>{c.nome_empresa} — {c.objeto}</h3>
            <div style={{ marginTop: 4 }}><Badge valor={c.status} rotulos={opcoes?.statusContrato} /></div>
          </div>
          <button type="button" className="btn-primary-filter" onClick={() => setModal(modalContrato(opcoes, recarregarDetalhe, () => setModal(null), c))}>Alterar</button>
        </div>
        <div style={{ padding: '0 24px 24px' }}>
          <Ficha itens={[
            ['Número', c.numero], ['Início', data(c.data_inicio)],
            ['Fim da vigência', <>{data(c.data_fim)}<Prazorelativo dias={c.dias_para_vencer} concluido={!['vigente', 'em_renovacao'].includes(c.status)} /></>],
            ['Renovação automática', Number(c.renovacao_automatica) ? 'Sim' : 'Não'], ['Aviso prévio', c.aviso_previo_dias != null ? `${c.aviso_previo_dias} dias` : null],
            ['Reajuste', [c.indice_reajuste, c.data_reajuste ? data(c.data_reajuste) : null].filter(Boolean).join(' · ')],
            ['Valor mensal', moeda(c.valor_mensal)], ['Responsável', c.responsavel], ['Observações', c.observacoes],
          ]} />
          <BlocosDoRegistro entidade="contrato" id={c.id} prazos={detalhe.prazos} andamentos={detalhe.andamentos} documentos={detalhe.documentos}
            opcoes={opcoes} setModal={setModal} onAlterado={recarregarDetalhe} onErro={erro} />
        </div>
        {modal && <ModalFormulario {...modal} />}
      </div>
    );
  }

  return (
    <div className="monitoramento-table-card">
      <div className="table-card-header">
        <h3 className="table-card-title">Contratos de clientes</h3>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <select className="filter-select" value={filtro} onChange={(e) => setFiltro(e.target.value)}>
            <option value="ativos">Vigentes, em renovação e minutas</option>
            <option value="vencendo">Vencendo em até 60 dias</option>
            {opcoesDe(opcoes?.statusContrato).map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
            <option value="">Todos</option>
          </select>
          <input className="filter-input" placeholder="Cliente, número ou objeto" value={busca} onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && carregar()} />
          <button type="button" className="btn-secondary-filter" onClick={carregar}>Buscar</button>
          <button type="button" className="btn-primary-filter" onClick={() => setModal(modalContrato(opcoes, async (r) => { await carregar(); await abrir(r.id); }, () => setModal(null)))}>+ Novo contrato</button>
        </div>
      </div>
      <div className="table-responsive">
        <table className="monitoramento-table" style={{ fontSize: 12 }}>
          <thead><tr><th>Cliente</th><th>Número</th><th>Objeto</th><th>Vigência</th><th>Renovação</th><th>Reajuste</th><th style={{ textAlign: 'right' }}>Valor mensal</th><th>Situação</th></tr></thead>
          <tbody>
            {lista.length === 0 ? (
              <tr><td colSpan={8} style={{ textAlign: 'center', padding: 24, color: '#94a3b8' }}>Nenhum contrato.</td></tr>
            ) : lista.map((c) => (
              <tr key={c.id} style={{ cursor: 'pointer' }} onClick={() => abrir(c.id)}>
                <td><strong>{c.nome_empresa}</strong></td>
                <td>{c.numero ?? '—'}</td>
                <td>{c.objeto}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{data(c.data_inicio)} a {data(c.data_fim)}<Prazorelativo dias={c.dias_para_vencer} concluido={!['vigente', 'em_renovacao'].includes(c.status)} /></td>
                <td>{Number(c.renovacao_automatica) ? 'Automática' : 'Manual'}{c.aviso_previo_dias != null ? ` · aviso ${c.aviso_previo_dias}d` : ''}</td>
                <td>{c.indice_reajuste ?? '—'}{c.data_reajuste ? ` · ${data(c.data_reajuste)}` : ''}</td>
                <td style={{ textAlign: 'right' }}>{moeda(c.valor_mensal)}</td>
                <td><Badge valor={c.status} rotulos={opcoes?.statusContrato} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {modal && <ModalFormulario {...modal} />}
    </div>
  );
};

export default ContratosJuridico;
