import React, { useCallback, useEffect, useState } from 'react';
import { useToast } from '../../../components/ToastContext';
import { dataLocalISO } from '../../../utils/formatters';
import { Ocorrencia, OpcoesJuridico, Processo, listarOcorrencias, listarProcessos, obterOcorrencia, salvarOcorrencia } from '../../../api/juridicoApi';
import ModalFormulario from '../financeiro/ModalFormulario';
import { Badge, BlocosDoRegistro, Ficha, PropsModal, Prazorelativo, campoCooperado, campoEmpresa, data, opcoesDe } from './juridicoComum';

type Detalhe = Awaited<ReturnType<typeof obterOcorrencia>>;

/** Formulário de notificação/ocorrência. `fixo` pré-preenche, por exemplo, o cooperado do dossiê. */
export function modalOcorrencia(
  opcoes: OpcoesJuridico | null, processos: Processo[], aoSalvar: (o: Ocorrencia) => Promise<unknown> | void, fechar: () => void,
  o?: Ocorrencia, fixo?: Record<string, unknown>,
): PropsModal {
  return {
    titulo: o ? 'Alterar registro' : 'Nova notificação ou ocorrência',
    campos: [
      { nome: 'tipo', rotulo: 'Tipo', tipo: 'select', obrigatorio: true, opcoes: opcoesDe(opcoes?.tiposOcorrencia), largura: 'metade' },
      { nome: 'data_ocorrencia', rotulo: 'Data', tipo: 'data', largura: 'metade' },
      { nome: 'titulo', rotulo: 'Título', obrigatorio: true, placeholder: 'Ex.: Notificação extrajudicial do cliente X sobre falta de cobertura' },
      { nome: 'descricao', rotulo: 'Descrição / fatos', tipo: 'textarea' },
      campoCooperado(),
      campoEmpresa(opcoes, false, 'Cliente envolvido'),
      {
        nome: 'processo_id', rotulo: 'Processo vinculado', tipo: 'select',
        opcoes: processos.map((p) => ({ valor: p.id, rotulo: `${p.numero ?? `#${p.id}`} · ${p.assunto}` })),
      },
      { nome: 'prazo_resposta', rotulo: 'Prazo para resposta', tipo: 'data', largura: 'metade' },
      { nome: 'responsavel', rotulo: 'Responsável', largura: 'metade' },
      { nome: 'status', rotulo: 'Situação', tipo: 'select', obrigatorio: true, opcoes: opcoesDe(opcoes?.statusOcorrencia), largura: 'metade' },
      { nome: 'conclusao', rotulo: 'Conclusão / resposta', tipo: 'textarea', ajuda: 'Obrigatória para encerrar.' },
    ],
    valoresIniciais: o ? {
      ...o, data_ocorrencia: o.data_ocorrencia ?? '', prazo_resposta: o.prazo_resposta ?? '', empresa_id: o.empresa_id ?? '', processo_id: o.processo_id ?? '',
    } : { tipo: 'notificacao_recebida', status: 'aberta', data_ocorrencia: dataLocalISO(), ...fixo },
    rotuloConfirmar: o ? 'Salvar alterações' : 'Cadastrar',
    onConfirmar: async (v) => { const r = await salvarOcorrencia(v, o?.id); await aoSalvar(r); },
    onClose: fechar,
  };
}

export const OcorrenciasJuridico: React.FC<{ opcoes: OpcoesJuridico | null; abrirId?: number | null; podeVerProcessos: boolean }> = ({ opcoes, abrirId, podeVerProcessos }) => {
  const { showToast } = useToast();
  const [filtroStatus, setFiltroStatus] = useState('abertas');
  const [filtroTipo, setFiltroTipo] = useState('');
  const [busca, setBusca] = useState('');
  const [lista, setLista] = useState<Ocorrencia[]>([]);
  const [processos, setProcessos] = useState<Processo[]>([]);
  const [detalhe, setDetalhe] = useState<Detalhe | null>(null);
  const [modal, setModal] = useState<PropsModal | null>(null);
  const erro = (m: string) => showToast(m, 'error');

  const carregar = useCallback(async () => {
    try { setLista(await listarOcorrencias({ status: filtroStatus, tipo: filtroTipo, busca: busca.trim() || undefined })); }
    catch (e: any) { erro(e?.message || 'Erro ao listar registros.'); }
  }, [filtroStatus, filtroTipo]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { carregar(); }, [carregar]);
  useEffect(() => { if (podeVerProcessos) listarProcessos({ status: '' }).then(setProcessos).catch(() => setProcessos([])); }, [podeVerProcessos]);

  const abrir = async (id: number) => {
    try { setDetalhe(await obterOcorrencia(id)); } catch (e: any) { erro(e?.message || 'Erro ao abrir o registro.'); }
  };
  useEffect(() => { if (abrirId) abrir(abrirId); }, [abrirId]); // eslint-disable-line react-hooks/exhaustive-deps
  const recarregarDetalhe = async () => {
    if (detalhe) setDetalhe(await obterOcorrencia(detalhe.ocorrencia.id));
    await carregar();
  };

  if (detalhe) {
    const o = detalhe.ocorrencia;
    const aberta = ['aberta', 'em_analise'].includes(o.status);
    return (
      <div className="monitoramento-table-card">
        <div className="table-card-header">
          <div>
            <button type="button" className="btn-action-obs" onClick={() => setDetalhe(null)}>← Voltar à lista</button>
            <h3 className="table-card-title" style={{ marginTop: 8 }}>{o.titulo}</h3>
            <div style={{ marginTop: 4, display: 'flex', gap: 8, alignItems: 'center' }}>
              <span style={{ fontSize: 13, color: '#64748b' }}>{opcoes?.tiposOcorrencia[o.tipo] ?? o.tipo}</span>
              <Badge valor={o.status} rotulos={opcoes?.statusOcorrencia} />
            </div>
          </div>
          <button type="button" className="btn-primary-filter" onClick={() => setModal(modalOcorrencia(opcoes, processos, recarregarDetalhe, () => setModal(null), o))}>Alterar</button>
        </div>
        <div style={{ padding: '0 24px 24px' }}>
          <Ficha itens={[
            ['Data', data(o.data_ocorrencia)],
            ['Prazo para resposta', <>{data(o.prazo_resposta)}<Prazorelativo dias={o.dias_para_resposta} concluido={!aberta} /></>],
            ['Responsável', o.responsavel],
            ['Cooperado', o.cooperado_nome ? `${o.cooperado_nome} (mat. ${o.cooperado_matricula ?? '—'})` : null], ['Cliente', o.nome_empresa],
            ['Processo', o.processo_id ? `${o.processo_numero ?? `#${o.processo_id}`} · ${o.processo_assunto ?? ''}` : null],
            ['Descrição', o.descricao], ['Conclusão', o.conclusao], ['Cadastrado por', o.criado_por_nome],
          ]} />
          <BlocosDoRegistro entidade="ocorrencia" id={o.id} prazos={detalhe.prazos} andamentos={detalhe.andamentos} documentos={detalhe.documentos}
            opcoes={opcoes} setModal={setModal} onAlterado={recarregarDetalhe} onErro={erro} />
        </div>
        {modal && <ModalFormulario {...modal} />}
      </div>
    );
  }

  return (
    <div className="monitoramento-table-card">
      <div className="table-card-header">
        <h3 className="table-card-title">Notificações e ocorrências</h3>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <select className="filter-select" value={filtroStatus} onChange={(e) => setFiltroStatus(e.target.value)}>
            <option value="abertas">Abertas / em análise</option>
            {opcoesDe(opcoes?.statusOcorrencia).map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
            <option value="">Todas</option>
          </select>
          <select className="filter-select" value={filtroTipo} onChange={(e) => setFiltroTipo(e.target.value)}>
            <option value="">Todos os tipos</option>
            {opcoesDe(opcoes?.tiposOcorrencia).map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
          </select>
          <input className="filter-input" placeholder="Título, descrição, cooperado, cliente" value={busca} onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && carregar()} />
          <button type="button" className="btn-secondary-filter" onClick={carregar}>Buscar</button>
          <button type="button" className="btn-primary-filter" onClick={() => setModal(modalOcorrencia(opcoes, processos, async (r) => { await carregar(); await abrir(r.id); }, () => setModal(null)))}>+ Novo registro</button>
        </div>
      </div>
      <div className="table-responsive">
        <table className="monitoramento-table" style={{ fontSize: 12 }}>
          <thead><tr><th>Data</th><th>Tipo</th><th>Título</th><th>Cooperado / Cliente</th><th>Prazo de resposta</th><th>Responsável</th><th>Situação</th></tr></thead>
          <tbody>
            {lista.length === 0 ? (
              <tr><td colSpan={7} style={{ textAlign: 'center', padding: 24, color: '#94a3b8' }}>Nenhum registro.</td></tr>
            ) : lista.map((o) => (
              <tr key={o.id} style={{ cursor: 'pointer' }} onClick={() => abrir(o.id)}>
                <td>{data(o.data_ocorrencia)}</td>
                <td>{opcoes?.tiposOcorrencia[o.tipo] ?? o.tipo}</td>
                <td><strong>{o.titulo}</strong></td>
                <td>{[o.cooperado_nome, o.nome_empresa].filter(Boolean).join(' · ') || '—'}</td>
                <td style={{ whiteSpace: 'nowrap' }}>{data(o.prazo_resposta)}<Prazorelativo dias={o.dias_para_resposta} concluido={!['aberta', 'em_analise'].includes(o.status)} /></td>
                <td>{o.responsavel ?? '—'}</td>
                <td><Badge valor={o.status} rotulos={opcoes?.statusOcorrencia} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {modal && <ModalFormulario {...modal} />}
    </div>
  );
};

export default OcorrenciasJuridico;
