import React, { useCallback, useEffect, useState } from 'react';
import { useToast } from '../../../components/ToastContext';
import { dataLocalISO } from '../../../utils/formatters';
import { OpcoesJuridico, Processo, listarProcessos, obterProcesso, salvarProcesso } from '../../../api/juridicoApi';
import ModalFormulario from '../financeiro/ModalFormulario';
import { Badge, BlocosDoRegistro, Ficha, PropsModal, campoCooperado, campoEmpresa, data, moeda, opcoesDe, valorForm, Prazorelativo } from './juridicoComum';

type Detalhe = Awaited<ReturnType<typeof obterProcesso>>;

/** Formulário de processo (novo ou edição). `fixo` pré-preenche, por exemplo, o cooperado do dossiê. */
export function modalProcesso(opcoes: OpcoesJuridico | null, aoSalvar: (p: Processo) => Promise<unknown> | void, fechar: () => void, p?: Processo, fixo?: Record<string, unknown>): PropsModal {
  return {
    titulo: p ? `Alterar processo ${p.numero ?? ''}` : 'Novo processo',
    campos: [
      { nome: 'numero', rotulo: 'Número do processo', placeholder: '0000000-00.0000.0.00.0000', largura: 'metade' },
      { nome: 'tipo', rotulo: 'Tipo', tipo: 'select', obrigatorio: true, opcoes: opcoesDe(opcoes?.tiposProcesso), largura: 'metade' },
      { nome: 'assunto', rotulo: 'Assunto / pedido', obrigatorio: true, placeholder: 'Ex.: Reconhecimento de vínculo empregatício' },
      { nome: 'polo', rotulo: 'Posição da ATESA', tipo: 'select', obrigatorio: true, opcoes: opcoesDe(opcoes?.polos), largura: 'metade' },
      { nome: 'parte_contraria', rotulo: 'Parte contrária', largura: 'metade' },
      campoCooperado(),
      campoEmpresa(opcoes, false, 'Cliente envolvido'),
      { nome: 'tribunal', rotulo: 'Tribunal', placeholder: 'Ex.: TRT-2', largura: 'metade' },
      { nome: 'vara', rotulo: 'Vara / órgão', largura: 'metade' },
      { nome: 'comarca', rotulo: 'Comarca', largura: 'metade' },
      { nome: 'uf', rotulo: 'UF', largura: 'metade' },
      { nome: 'fase', rotulo: 'Fase', placeholder: 'Ex.: Conhecimento, Recurso, Execução', largura: 'metade' },
      { nome: 'data_distribuicao', rotulo: 'Distribuição', tipo: 'data', largura: 'metade' },
      { nome: 'advogado', rotulo: 'Advogado responsável', largura: 'metade' },
      { nome: 'escritorio', rotulo: 'Escritório', largura: 'metade' },
      { nome: 'valor_causa', rotulo: 'Valor da causa (R$)', tipo: 'numero', largura: 'metade' },
      { nome: 'valor_provisionado', rotulo: 'Valor provisionado (R$)', tipo: 'numero', largura: 'metade' },
      { nome: 'risco', rotulo: 'Risco de perda', tipo: 'select', opcoes: opcoesDe(opcoes?.riscos), largura: 'metade' },
      { nome: 'status', rotulo: 'Situação', tipo: 'select', obrigatorio: true, opcoes: opcoesDe(opcoes?.statusProcesso), largura: 'metade' },
      { nome: 'data_encerramento', rotulo: 'Encerramento', tipo: 'data', largura: 'metade', ajuda: 'Obrigatória para encerrado, arquivado ou acordo.' },
      { nome: 'valor_acordo', rotulo: 'Valor do acordo / condenação (R$)', tipo: 'numero', largura: 'metade' },
      { nome: 'resultado', rotulo: 'Resultado', tipo: 'textarea' },
      { nome: 'observacoes', rotulo: 'Observações', tipo: 'textarea' },
    ],
    valoresIniciais: p ? {
      ...p,
      valor_causa: valorForm(p.valor_causa), valor_provisionado: valorForm(p.valor_provisionado), valor_acordo: valorForm(p.valor_acordo),
      data_distribuicao: p.data_distribuicao ?? '', data_encerramento: p.data_encerramento ?? '', risco: p.risco ?? '', empresa_id: p.empresa_id ?? '',
    } : { tipo: 'trabalhista', polo: 'passivo', status: 'ativo', ...fixo },
    rotuloConfirmar: p ? 'Salvar alterações' : 'Cadastrar processo',
    onConfirmar: async (v) => { const r = await salvarProcesso(v, p?.id); await aoSalvar(r); },
    onClose: fechar,
  };
}

export const ProcessosJuridico: React.FC<{ opcoes: OpcoesJuridico | null; abrirId?: number | null }> = ({ opcoes, abrirId }) => {
  const { showToast } = useToast();
  const [filtroStatus, setFiltroStatus] = useState('abertos');
  const [filtroTipo, setFiltroTipo] = useState('');
  const [busca, setBusca] = useState('');
  const [lista, setLista] = useState<Processo[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [detalhe, setDetalhe] = useState<Detalhe | null>(null);
  const [modal, setModal] = useState<PropsModal | null>(null);
  const erro = (m: string) => showToast(m, 'error');

  const carregar = useCallback(async () => {
    setCarregando(true);
    try { setLista(await listarProcessos({ status: filtroStatus, tipo: filtroTipo, busca: busca.trim() || undefined })); }
    catch (e: any) { erro(e?.message || 'Erro ao listar processos.'); }
    finally { setCarregando(false); }
  }, [filtroStatus, filtroTipo]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { carregar(); }, [carregar]);

  const abrir = async (id: number) => {
    try { setDetalhe(await obterProcesso(id)); } catch (e: any) { erro(e?.message || 'Erro ao abrir o processo.'); }
  };
  useEffect(() => { if (abrirId) abrir(abrirId); }, [abrirId]); // eslint-disable-line react-hooks/exhaustive-deps

  const recarregarDetalhe = async () => {
    if (detalhe) setDetalhe(await obterProcesso(detalhe.processo.id));
    await carregar();
  };

  if (detalhe) {
    const p = detalhe.processo;
    return (
      <div className="monitoramento-table-card">
        <div className="table-card-header">
          <div>
            <button type="button" className="btn-action-obs" onClick={() => setDetalhe(null)}>← Voltar à lista</button>
            <h3 className="table-card-title" style={{ marginTop: 8 }}>{p.numero ?? 'Processo sem número'} — {p.assunto}</h3>
            <div style={{ display: 'flex', gap: 8, marginTop: 4 }}><Badge valor={p.status} rotulos={opcoes?.statusProcesso} /><Badge valor={p.risco} rotulos={opcoes?.riscos} /></div>
          </div>
          <button type="button" className="btn-primary-filter" onClick={() => setModal(modalProcesso(opcoes, recarregarDetalhe, () => setModal(null), p))}>Alterar</button>
        </div>
        <div style={{ padding: '0 24px 24px' }}>
          <Ficha itens={[
            ['Tipo', opcoes?.tiposProcesso[p.tipo] ?? p.tipo], ['Posição da ATESA', opcoes?.polos[p.polo] ?? p.polo], ['Parte contrária', p.parte_contraria],
            ['Cooperado', p.cooperado_nome ? `${p.cooperado_nome} (mat. ${p.cooperado_matricula ?? '—'})` : null], ['Cliente', p.nome_empresa],
            ['Tribunal / vara', [p.tribunal, p.vara].filter(Boolean).join(' · ')], ['Comarca', [p.comarca, p.uf].filter(Boolean).join('/')], ['Fase', p.fase],
            ['Distribuição', data(p.data_distribuicao)], ['Encerramento', data(p.data_encerramento)],
            ['Advogado', [p.advogado, p.escritorio].filter(Boolean).join(' · ')],
            ['Valor da causa', moeda(p.valor_causa)], ['Provisionado', moeda(p.valor_provisionado)], ['Acordo / condenação', moeda(p.valor_acordo)],
            ['Resultado', p.resultado], ['Observações', p.observacoes], ['Cadastrado por', `${p.criado_por_nome ?? '—'} em ${data(p.criado_em?.slice(0, 10))}`],
          ]} />
          {detalhe.ocorrencias.length > 0 && (
            <p style={{ fontSize: 13, marginTop: 12 }}>
              <strong>Notificações/ocorrências vinculadas:</strong> {detalhe.ocorrencias.map((o) => o.titulo).join('; ')}
            </p>
          )}
          <BlocosDoRegistro entidade="processo" id={p.id} prazos={detalhe.prazos} andamentos={detalhe.andamentos} documentos={detalhe.documentos}
            opcoes={opcoes} setModal={setModal} onAlterado={recarregarDetalhe} onErro={erro} />
        </div>
        {modal && <ModalFormulario {...modal} />}
      </div>
    );
  }

  return (
    <div className="monitoramento-table-card">
      <div className="table-card-header">
        <h3 className="table-card-title">Processos</h3>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <select className="filter-select" value={filtroStatus} onChange={(e) => setFiltroStatus(e.target.value)}>
            <option value="abertos">Em andamento / suspensos</option>
            {opcoesDe(opcoes?.statusProcesso).map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
            <option value="">Todos</option>
          </select>
          <select className="filter-select" value={filtroTipo} onChange={(e) => setFiltroTipo(e.target.value)}>
            <option value="">Todos os tipos</option>
            {opcoesDe(opcoes?.tiposProcesso).map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
          </select>
          <input className="filter-input" placeholder="Número, assunto, parte, cooperado, cliente" value={busca} onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && carregar()} />
          <button type="button" className="btn-secondary-filter" onClick={carregar}>Buscar</button>
          <button type="button" className="btn-primary-filter" onClick={() => setModal(modalProcesso(opcoes, async (r) => { await carregar(); await abrir(r.id); }, () => setModal(null)))}>+ Novo processo</button>
        </div>
      </div>
      <div className="table-responsive">
        <table className="monitoramento-table" style={{ fontSize: 12 }}>
          <thead><tr><th>Número</th><th>Tipo</th><th>Assunto</th><th>Cooperado / Cliente</th><th>Fase</th><th style={{ textAlign: 'right' }}>Valor da causa</th><th>Risco</th><th>Próximo prazo</th><th>Situação</th></tr></thead>
          <tbody>
            {carregando && lista.length === 0 ? (
              <tr><td colSpan={9} style={{ textAlign: 'center', padding: 24, color: '#94a3b8' }}>Carregando...</td></tr>
            ) : lista.length === 0 ? (
              <tr><td colSpan={9} style={{ textAlign: 'center', padding: 24, color: '#94a3b8' }}>Nenhum processo.</td></tr>
            ) : lista.map((p) => (
              <tr key={p.id} style={{ cursor: 'pointer' }} onClick={() => abrir(p.id)}>
                <td><strong>{p.numero ?? `#${p.id}`}</strong></td>
                <td>{opcoes?.tiposProcesso[p.tipo] ?? p.tipo}</td>
                <td>{p.assunto}{p.parte_contraria && <div style={{ color: '#64748b' }}>x {p.parte_contraria}</div>}</td>
                <td>{p.cooperado_nome ?? ''}{p.cooperado_nome && p.nome_empresa ? ' · ' : ''}{p.nome_empresa ?? ''}{!p.cooperado_nome && !p.nome_empresa ? '—' : ''}</td>
                <td>{p.fase ?? '—'}</td>
                <td style={{ textAlign: 'right' }}>{moeda(p.valor_causa)}</td>
                <td><Badge valor={p.risco} rotulos={opcoes?.riscos} /></td>
                <td style={{ whiteSpace: 'nowrap', color: p.prazos_vencidos > 0 ? '#b91c1c' : undefined }}>
                  {p.prazos_vencidos > 0 ? `${p.prazos_vencidos} vencido(s)` : data(p.proximo_prazo)}
                  {p.proximo_prazo && !p.prazos_vencidos && <Prazorelativo dias={Math.round((Date.parse(`${p.proximo_prazo}T12:00:00`) - Date.parse(`${dataLocalISO()}T12:00:00`)) / 86400000)} />}
                </td>
                <td><Badge valor={p.status} rotulos={opcoes?.statusProcesso} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {modal && <ModalFormulario {...modal} />}
    </div>
  );
};

export default ProcessosJuridico;
