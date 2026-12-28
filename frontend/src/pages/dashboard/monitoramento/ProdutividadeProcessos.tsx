import React, { useEffect, useRef, useState } from 'react';
import './Monitoramento.css';
import { useToast } from '../../../components/ToastContext';
import { dataLocalISO, formatarDataBR, formatarMoeda } from '../../../utils/formatters';
import {
  ClienteComDados,
  LinhaValoresCliente,
  ModeloPlanilhaCliente,
  OpcoesEscala,
  PlanilhaFaturamento,
  ResultadoImportacao,
  ValorClienteSalvo,
  excluirValoresCliente,
  gerarPlanilhaFaturamento,
  importarValoresCliente,
  listarClientesComDados,
  listarValoresCliente,
  obterModeloPlanilhaCliente,
  obterOpcoesEscala,
  salvarModeloPlanilhaCliente,
} from '../../../api/escalaFaturamentoApi';
import { rotuloTipoUsuario, TipoUsuario } from '../../../api/usuariosApi';
import {
  COLUNAS_MODELO_VALORES,
  ModeloFaturamento,
  ROTULO_MODELO,
  baixarModeloValoresCliente,
  baixarPlanilhaFaturamento,
  colunasDoModelo,
  lerPlanilhaValoresCliente,
  sugerirModelo,
} from '../../../utils/planilhasFaturamento';
import ProcessoFaturamento from './ProcessoFaturamento';
import HorasMensaisCliente from './HorasMensaisCliente';
import { usePermissoes } from '../../../auth/PermissoesContext';
import PlanilhaValoresFaturamento from './PlanilhaValoresFaturamento';

// Competência padrão: mês anterior (o cliente envia os valores após o fechamento)
const competenciaPadrao = (() => {
  const [a, m] = dataLocalISO().split('-').map(Number);
  const d = new Date(a, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
})();

const formatarCelula = (v: unknown) => {
  if (v === null || v === undefined || v === '') return '';
  if (v instanceof Date) return formatarDataBR(dataLocalISO(v));
  if (typeof v === 'number') return v.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  return String(v);
};

/**
 * Produtividade e processos de faturamento: aba da Supervisão (ao lado de Apontamentos, Relatórios etc.).
 * Antes era a 1ª aba do Faturamento; quem tem Faturamento mas não a Supervisão continua vendo a aba lá.
 * `embutido`: sem o cabeçalho de página (dentro das abas).
 */
export const ProdutividadeProcessos: React.FC<{ embutido?: boolean }> = ({ embutido = false }) => {
  const { showToast } = useToast();
  const { temPermissao } = usePermissoes();
  const [opcoes, setOpcoes] = useState<OpcoesEscala>({ cooperados: [], empresas: [], alocacoes: [], vagas: [] });
  const [empresaId, setEmpresaId] = useState<number | ''>('');
  const [competencia, setCompetencia] = useState(competenciaPadrao);

  const [linhasLidas, setLinhasLidas] = useState<LinhaValoresCliente[] | null>(null);
  const [nomeArquivo, setNomeArquivo] = useState('');
  const [importando, setImportando] = useState(false);
  const [resultado, setResultado] = useState<ResultadoImportacao | null>(null);
  const [valoresSalvos, setValoresSalvos] = useState<ValorClienteSalvo[]>([]);
  const inputArquivo = useRef<HTMLInputElement>(null);

  const [planilha, setPlanilha] = useState<PlanilhaFaturamento | null>(null);
  const [modelo, setModelo] = useState<ModeloFaturamento>('horista');
  // Modelo de planilha vinculado ao cliente (cada cliente tem um serviço e recebe a planilha no seu modelo)
  const [modeloCliente, setModeloCliente] = useState<ModeloPlanilhaCliente | null>(null);
  const [salvandoModelo, setSalvandoModelo] = useState(false);
  const [gerando, setGerando] = useState(false);
  const [baixando, setBaixando] = useState(false);
  // Clientes com informações na competência: libera "Gerar planilha" e "Criar processo" (2026-12-01)
  const [dadosClientes, setDadosClientes] = useState<Map<number, ClienteComDados> | null>(null);
  const [erroDados, setErroDados] = useState('');
  const [avisoGerar, setAvisoGerar] = useState('');
  const [linhaAberta, setLinhaAberta] = useState<string | null>(null);

  const carregarDadosClientes = async () => {
    setDadosClientes(null);
    setErroDados('');
    if (!/^\d{4}-\d{2}$/.test(competencia)) return;
    try {
      const lista = await listarClientesComDados(competencia);
      setDadosClientes(new Map(lista.map((c) => [c.empresa_id, c])));
    } catch (e) {
      setErroDados(e instanceof Error ? e.message : 'Erro ao verificar os clientes com informações.');
    }
  };

  useEffect(() => { carregarDadosClientes(); }, [competencia]);

  useEffect(() => {
    obterOpcoesEscala().then(setOpcoes).catch((e) => showToast(e?.message || 'Erro ao carregar empresas.', 'error'));
  }, []);

  const carregarValores = async () => {
    if (!/^\d{4}-\d{2}$/.test(competencia)) return;
    try {
      setValoresSalvos(await listarValoresCliente({ competencia, empresaId: empresaId || undefined }));
    } catch {
      setValoresSalvos([]);
    }
  };

  useEffect(() => {
    carregarValores();
    setPlanilha(null);
    setAvisoGerar('');
  }, [competencia, empresaId]);

  useEffect(() => {
    setModeloCliente(null);
    if (!empresaId) return;
    obterModeloPlanilhaCliente(Number(empresaId))
      .then((m) => { setModeloCliente(m); if (m.modelo) setModelo(m.modelo); })
      .catch(() => setModeloCliente(null));
  }, [empresaId]);

  const vincularModelo = async () => {
    if (!empresaId) return;
    setSalvandoModelo(true);
    try {
      setModeloCliente(await salvarModeloPlanilhaCliente(Number(empresaId), modelo));
      showToast(`Modelo "${ROTULO_MODELO[modelo]}" vinculado a ${opcoes.empresas.find((e) => e.id === empresaId)?.nome_empresa}.`, 'success');
    } catch (err: any) {
      showToast(err?.message || 'Erro ao vincular o modelo ao cliente.', 'error');
    } finally {
      setSalvandoModelo(false);
    }
  };

  const handleArquivo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const arq = e.target.files?.[0];
    e.target.value = '';
    if (!arq) return;
    setResultado(null);
    try {
      const { linhas } = await lerPlanilhaValoresCliente(arq);
      if (linhas.length === 0) throw new Error('Nenhuma linha com matrícula encontrada na planilha.');
      setLinhasLidas(linhas);
      setNomeArquivo(arq.name);
    } catch (err: any) {
      setLinhasLidas(null);
      showToast(err?.message || 'Não foi possível ler a planilha.', 'error');
    }
  };

  const handleImportar = async () => {
    if (!linhasLidas) return;
    if (!empresaId && !window.confirm('Nenhuma empresa selecionada. Os valores serão importados para a competência e aplicados ao cooperado em qualquer cliente em que ele estiver alocado. Continuar?')) return;
    setImportando(true);
    try {
      const r = await importarValoresCliente({ competencia, empresaId: empresaId || undefined, linhas: linhasLidas });
      setResultado(r);
      setLinhasLidas(null);
      showToast(`${r.importados} cooperado(s) importado(s)${r.erros.length ? ` · ${r.erros.length} linha(s) com erro` : ''}.`, r.erros.length ? 'warning' : 'success');
      await carregarValores();
      setPlanilha(null);
    } catch (err: any) {
      showToast(err?.message || 'Erro ao importar.', 'error');
    } finally {
      setImportando(false);
    }
  };

  const handleLimpar = async () => {
    if (!window.confirm(`Remover todos os valores importados da competência ${competencia}${empresaId ? ' para esta empresa' : ' (sem empresa)'}?`)) return;
    try {
      const r = await excluirValoresCliente({ competencia, empresaId: empresaId || undefined });
      showToast(`${r.removidos} registro(s) removido(s).`, 'success');
      setResultado(null);
      carregarValores();
      setPlanilha(null);
    } catch (err: any) {
      showToast(err?.message || 'Erro ao remover.', 'error');
    }
  };

  const handleGerar = async () => {
    if (!empresaId) {
      setAvisoGerar('Não foi possível gerar a planilha: selecione um cliente com informações (marcado com ✓) na lista de clientes.');
      showToast('Selecione um cliente com informações.', 'warning');
      return;
    }
    if (!clienteLiberado) {
      setAvisoGerar(`Não foi possível gerar a planilha: ${motivoBloqueio} Selecione um cliente marcado com ✓ (com informações) na lista de clientes.`);
      showToast(motivoBloqueio, 'warning');
      return;
    }
    setAvisoGerar('');
    setGerando(true);
    try {
      const p = await gerarPlanilhaFaturamento({ empresaId: Number(empresaId), competencia });
      setPlanilha(p);
      // O modelo vinculado ao cliente tem prioridade; sem vínculo, sugere pelo tipo de escala
      setModelo(modeloCliente?.modelo ?? sugerirModelo(p.linhas));
      if (p.linhas.length === 0) showToast('Nenhum cooperado alocado nesta empresa na competência.', 'warning');
    } catch (err: any) {
      showToast(err?.message || 'Erro ao gerar planilha.', 'error');
    } finally {
      setGerando(false);
    }
  };

  const handleBaixar = async () => {
    if (!planilha) return;
    setBaixando(true);
    try {
      await baixarPlanilhaFaturamento(planilha, modelo);
    } catch (err: any) {
      showToast(err?.message || 'Erro ao gerar o arquivo .xlsx.', 'error');
    } finally {
      setBaixando(false);
    }
  };

  const cols = colunasDoModelo(modelo);
  const nomeCliente = opcoes.empresas.find((e) => e.id === empresaId)?.nome_empresa;
  const dadosCliente = empresaId && dadosClientes ? dadosClientes.get(Number(empresaId)) : undefined;
  const clienteLiberado = !!empresaId && !!dadosCliente?.tem_dados;
  const competenciaBR = /^\d{4}-\d{2}$/.test(competencia) ? competencia.split('-').reverse().join('/') : competencia;
  const empresasComDados = opcoes.empresas.filter((em) => dadosClientes?.get(em.id)?.tem_dados);
  const empresasSemDados = opcoes.empresas.filter((em) => !dadosClientes?.get(em.id)?.tem_dados);
  const motivoBloqueio = !empresaId
    ? 'Selecione um cliente com informações para liberar.'
    : erroDados ? 'Não foi possível verificar as informações do cliente.'
      : !dadosClientes ? 'Verificando as informações do cliente...'
        : !clienteLiberado ? `${nomeCliente ?? 'Este cliente'} não tem informações na competência ${competenciaBR}.` : '';
  const descreverDados = (c?: ClienteComDados) => {
    if (!c) return 'nenhuma jornada, nenhum plantão e nenhum cooperado alocado';
    return `${c.jornadas} jornada(s) apontada(s) no App, ${c.plantoes} plantão(ões) na escala${c.horas_mensais ? `, ${c.horas_mensais} cooperado(s) com horas do mês importadas` : ''}, ${c.cooperados_alocados} cooperado(s) alocado(s)`;
  };
  const totalValores = (k: keyof ValorClienteSalvo) => valoresSalvos.reduce((s, v) => s + (Number(v[k]) || 0), 0);

  return (
    <div className={embutido ? undefined : 'monitoramento-container'}>
      {!embutido && (<>
      <div className="monitoramento-header">
        <div className="monitoramento-title-group">
          <h1>
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#4a9e4f" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
              <line x1="8" y1="13" x2="16" y2="13" />
              <line x1="8" y1="17" x2="16" y2="17" />
            </svg>
            Produtividade e Processos
          </h1>
          <p>Importe os valores enviados pelo cliente (por matrícula) e gere a planilha de produtividade/faturamento no modelo do cliente.</p>
        </div>
      </div>
      </>)}

      <div className="monitoramento-filters-card">
        <div className="filter-item" style={{ flex: 2, minWidth: 240 }}>
          <label>Cliente (empresa)</label>
          <select className="filter-select" value={empresaId} onChange={(e) => setEmpresaId(e.target.value ? Number(e.target.value) : '')}>
            <option value="">— Selecione —</option>
            {dadosClientes ? (
              <>
                <optgroup label={`✓ Com informações em ${competenciaBR} (${empresasComDados.length})`}>
                  {empresasComDados.map((em) => <option key={em.id} value={em.id}>✓ {em.nome_empresa}</option>)}
                </optgroup>
                <optgroup label={`✕ Sem informações em ${competenciaBR} (${empresasSemDados.length})`}>
                  {empresasSemDados.map((em) => <option key={em.id} value={em.id}>✕ {em.nome_empresa} (sem informações)</option>)}
                </optgroup>
              </>
            ) : opcoes.empresas.map((em) => <option key={em.id} value={em.id}>{em.nome_empresa}</option>)}
          </select>
        </div>
        <div className="filter-item" style={{ minWidth: 160 }}>
          <label>Competência</label>
          <input type="month" className="filter-input" value={competencia} onChange={(e) => setCompetencia(e.target.value)} />
        </div>
      </div>

      {/* Aviso: só cliente com informações na competência libera Gerar planilha e Criar processo */}
      {(() => {
        const caixa = (cor: 'info' | 'erro' | 'ok', conteudo: React.ReactNode) => {
          const estilos = {
            info: { background: '#eff6ff', border: '1px solid #93c5fd', color: '#1e3a8a' },
            erro: { background: '#fef2f2', border: '1px solid #fca5a5', color: '#991b1b' },
            ok: { background: '#f0fdf4', border: '1px solid #86efac', color: '#166534' },
          }[cor];
          return <div role={cor === 'erro' ? 'alert' : 'status'} style={{ ...estilos, borderRadius: 10, padding: '12px 16px', margin: '0 0 16px', fontSize: 13.5, lineHeight: 1.5 }}>{conteudo}</div>;
        };
        if (erroDados) {
          return caixa('erro', <>
            <strong>⚠ Não foi possível verificar quais clientes têm informações:</strong> {erroDados}{' '}
            <button type="button" className="btn-secondary-filter" style={{ marginLeft: 8 }} onClick={carregarDadosClientes}>Tentar novamente</button>
            <div>Gerar planilha e Criar processo ficam bloqueados até a verificação funcionar.</div>
          </>);
        }
        if (!dadosClientes) return caixa('info', <>Verificando quais clientes têm informações na competência {competenciaBR}...</>);
        if (!empresaId) {
          return caixa('info', <>
            <strong>🔒 Selecione um cliente com informações para liberar os botões "Gerar planilha" e "Criar processo".</strong>
            <div>
              Na competência {competenciaBR}, {empresasComDados.length} cliente(s) têm informações (marcados com ✓ na lista)
              e {empresasSemDados.length} não têm (marcados com ✕). Cliente com informações = tem jornadas apontadas no App ou plantões lançados na escala.
            </div>
          </>);
        }
        if (!clienteLiberado) {
          return caixa('erro', <>
            <strong>✕ O cliente {nomeCliente} não tem informações na competência {competenciaBR}.</strong>
            <div>Encontrado: {descreverDados(dadosCliente)}. Sem jornadas apontadas no App nem plantões na escala, não há o que apurar.</div>
            <div><strong>Gerar planilha e Criar processo estão bloqueados.</strong> Selecione um cliente marcado com ✓ ou troque a competência.</div>
          </>);
        }
        return caixa('ok', <>
          <strong>✓ {nomeCliente} tem informações na competência {competenciaBR}:</strong> {descreverDados(dadosCliente)}.
          <div>Gerar planilha e Criar processo liberados.</div>
        </>);
      })()}

      {/* ── 1. Valores do cliente ── */}
      <div className="monitoramento-table-card">
        <div className="table-card-header">
          <div>
            <h3 className="table-card-title">1. Valores enviados pelo cliente</h3>
            <p style={{ margin: '4px 0 0 0', fontSize: 13, color: '#64748b' }}>
              Colunas: {COLUNAS_MODELO_VALORES.join(' · ')}. O cooperado é identificado pela matrícula.
              Também aceita a planilha de produtividade do cliente (ex.: HSM).
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn-secondary-filter" onClick={() => baixarModeloValoresCliente().catch(() => showToast('Erro ao gerar modelo.', 'error'))}>
              ⬇ Baixar planilha modelo
            </button>
            <button type="button" className="btn-primary-filter" onClick={() => inputArquivo.current?.click()}>
              ⬆ Selecionar planilha (.xlsx / .csv)
            </button>
            <input ref={inputArquivo} type="file" accept=".xlsx,.xls,.csv" style={{ display: 'none' }} onChange={handleArquivo} />
          </div>
        </div>

        {linhasLidas && (
          <div style={{ padding: '14px 24px', background: '#f0f9ff', borderBottom: '1px solid #e0f2fe', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <span style={{ fontSize: 13 }}>
              <strong>{nomeArquivo}</strong>: {linhasLidas.length} linha(s) lida(s) para a competência <strong>{competencia.split('-').reverse().join('/')}</strong>
              {empresaId ? <> · cliente <strong>{opcoes.empresas.find((e) => e.id === empresaId)?.nome_empresa}</strong></> : ' · sem empresa'}.
              {' '}Uma nova importação substitui os valores já importados do mesmo cooperado.
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn-cancel" onClick={() => setLinhasLidas(null)} disabled={importando}>Cancelar</button>
              <button type="button" className="btn-save-ajuste" onClick={handleImportar} disabled={importando}>{importando ? 'Importando...' : 'Confirmar importação'}</button>
            </div>
          </div>
        )}

        {resultado && (resultado.erros.length > 0 || resultado.avisos.length > 0) && (
          <div style={{ padding: '14px 24px', borderBottom: '1px solid #f1f5f9', fontSize: 13 }}>
            {resultado.erros.length > 0 && (
              <>
                <strong style={{ color: '#b91c1c' }}>Linhas não importadas ({resultado.erros.length}):</strong>
                <ul style={{ margin: '6px 0 10px 18px', color: '#7f1d1d' }}>
                  {resultado.erros.map((e, i) => <li key={i}>Linha {e.linha}{e.matricula ? ` · Mat. ${e.matricula}` : ''}{e.nome ? ` · ${e.nome}` : ''}: {e.motivo}</li>)}
                </ul>
              </>
            )}
            {resultado.avisos.length > 0 && (
              <>
                <strong style={{ color: '#b45309' }}>Avisos ({resultado.avisos.length}):</strong>
                <ul style={{ margin: '6px 0 0 18px', color: '#78350f' }}>
                  {resultado.avisos.map((e, i) => <li key={i}>Linha {e.linha} · Mat. {e.matricula}: {e.motivo}</li>)}
                </ul>
              </>
            )}
          </div>
        )}

        <div className="table-responsive">
          <table className="monitoramento-table">
            <thead>
              <tr>
                <th>Cooperado</th>
                <th>Matrícula</th>
                <th style={{ textAlign: 'right' }}>Desc. Refeição</th>
                <th style={{ textAlign: 'right' }}>Bonificação</th>
                <th style={{ textAlign: 'right' }}>Desc. Estacionamento</th>
                <th style={{ textAlign: 'right' }}>Desc. Farmácia</th>
                <th style={{ textAlign: 'right' }}>Reembolso</th>
              </tr>
            </thead>
            <tbody>
              {valoresSalvos.length === 0 ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', padding: 28, color: '#94a3b8' }}>Nenhum valor importado para esta competência{empresaId ? ' e empresa' : ''}.</td></tr>
              ) : (
                <>
                  {valoresSalvos.map((v) => (
                    <tr key={v.id}>
                      <td><strong>{v.cooperado_nome}</strong></td>
                      <td>{v.matricula}</td>
                      <td style={{ textAlign: 'right' }}>{formatarMoeda(v.desc_refeicao)}</td>
                      <td style={{ textAlign: 'right' }}>{formatarMoeda(v.bonificacao)}</td>
                      <td style={{ textAlign: 'right' }}>{formatarMoeda(v.desc_estacionamento)}</td>
                      <td style={{ textAlign: 'right' }}>{formatarMoeda(v.desc_farmacia)}</td>
                      <td style={{ textAlign: 'right' }}>{formatarMoeda(v.reembolso)}</td>
                    </tr>
                  ))}
                  <tr style={{ background: '#f8fafc', fontWeight: 700 }}>
                    <td colSpan={2}>Total ({valoresSalvos.length})</td>
                    <td style={{ textAlign: 'right' }}>{formatarMoeda(totalValores('desc_refeicao'))}</td>
                    <td style={{ textAlign: 'right' }}>{formatarMoeda(totalValores('bonificacao'))}</td>
                    <td style={{ textAlign: 'right' }}>{formatarMoeda(totalValores('desc_estacionamento'))}</td>
                    <td style={{ textAlign: 'right' }}>{formatarMoeda(totalValores('desc_farmacia'))}</td>
                    <td style={{ textAlign: 'right' }}>{formatarMoeda(totalValores('reembolso'))}</td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        </div>
        {valoresSalvos.length > 0 && (
          <div style={{ padding: '10px 24px', textAlign: 'right' }}>
            <button type="button" onClick={handleLimpar} style={{ color: '#dc2626', background: 'transparent', border: 'none', cursor: 'pointer', fontWeight: 600, fontSize: 13 }}>
              ✕ Remover valores importados desta competência
            </button>
          </div>
        )}
      </div>

      {/* ── Horas do mês enviadas pelo cliente (sem batidas por dia) ── */}
      <HorasMensaisCliente
        competencia={competencia}
        empresaId={empresaId}
        nomeCliente={opcoes.empresas.find((e) => e.id === empresaId)?.nome_empresa}
        podeEditar={temPermissao('monitoramento.faturamento')}
        onAlterado={() => { setPlanilha(null); carregarDadosClientes(); }}
      />

      {/* ── 2. Planilha de faturamento ── */}
      <div className="monitoramento-table-card">
        <div className="table-card-header">
          <div>
            <h3 className="table-card-title">2. Planilha de Faturamento / Produtividade</h3>
            <p style={{ margin: '4px 0 0 0', fontSize: 13, color: '#64748b' }}>
              Uma linha por alocação (cooperado × atividade × local), com as horas apuradas das batidas do App (validadas contra a escala e a vaga), complementos da supervisão e os valores do cliente.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {/* Bloqueado continua clicável para explicar o motivo (botão disabled não reage ao clique) */}
            <button type="button" className="btn-primary-filter" onClick={handleGerar} disabled={gerando}
              aria-disabled={!clienteLiberado} title={motivoBloqueio || undefined}
              style={!clienteLiberado ? { opacity: 0.55, cursor: 'not-allowed' } : undefined}>
              {!clienteLiberado && '🔒 '}
              {gerando ? 'Gerando...' : planilha ? '↻ Atualizar' : 'Gerar planilha'}
            </button>
            {planilha && (
              <>
                <select className="filter-select" value={modelo} onChange={(e) => setModelo(e.target.value as ModeloFaturamento)} style={{ minWidth: 220 }}>
                  {(Object.keys(ROTULO_MODELO) as ModeloFaturamento[]).map((m) => <option key={m} value={m}>Modelo: {ROTULO_MODELO[m]}</option>)}
                </select>
                {modelo !== modeloCliente?.modelo && (
                  <button type="button" className="btn-secondary-filter" onClick={vincularModelo} disabled={salvandoModelo}
                    title="Este cliente passa a gerar a planilha sempre neste modelo">
                    {salvandoModelo ? 'Vinculando...' : '🔗 Vincular modelo ao cliente'}
                  </button>
                )}
                <button type="button" className="btn-save-ajuste" onClick={handleBaixar} disabled={baixando || planilha.linhas.length === 0}>
                  {baixando ? 'Gerando...' : '⬇ Baixar .xlsx'}
                </button>
              </>
            )}
          </div>
        </div>

        {(avisoGerar || (!clienteLiberado && dadosClientes)) && (
          <div role="alert" style={{ padding: '10px 24px', background: '#fef2f2', color: '#991b1b', fontSize: 13, fontWeight: 600, borderBottom: '1px solid #fecaca' }}>
            🔒 {avisoGerar || `Gerar planilha bloqueado: ${motivoBloqueio}`}
          </div>
        )}
        {empresaId && (
          <div style={{ padding: '8px 24px', fontSize: 12.5, color: '#475569', borderBottom: '1px solid #f1f5f9' }}>
            {modeloCliente?.modelo ? (
              <>Modelo de planilha deste cliente: <strong>{ROTULO_MODELO[modeloCliente.modelo]}</strong>
                {modeloCliente.atualizado_por_nome && <> · definido por {modeloCliente.atualizado_por_nome}
                  {modeloCliente.atualizado_por_perfil && ` (${rotuloTipoUsuario(modeloCliente.atualizado_por_perfil as TipoUsuario).replace(/ \(.*\)$/, '')})`}</>}.
              </>
            ) : (
              <>Este cliente ainda não tem modelo de planilha vinculado — o sistema sugere pelo tipo de escala das vagas. Gere a planilha, escolha o modelo e clique em <strong>Vincular modelo ao cliente</strong>.</>
            )}
          </div>
        )}

        {planilha?.avisos.map((a, i) => (
          <div key={i} style={{ padding: '10px 24px', background: '#fffbeb', color: '#92400e', fontSize: 13, borderBottom: '1px solid #fde68a' }}>⚠ {a}</div>
        ))}

        {planilha && (
          <div className="table-responsive">
            <table className="monitoramento-table" style={{ fontSize: 12 }}>
              <thead>
                <tr><th title="Ver as jornadas e plantões que entraram na conta">Conferir</th>{cols.map((c) => <th key={c.titulo} style={{ whiteSpace: 'nowrap' }}>{c.titulo}</th>)}</tr>
              </thead>
              <tbody>
                {planilha.linhas.length === 0 ? (
                  <tr><td colSpan={cols.length + 1} style={{ textAlign: 'center', padding: 28, color: '#94a3b8' }}>Nenhum cooperado alocado nesta empresa na competência.</td></tr>
                ) : planilha.linhas.map((l, i) => {
                  const chave = `${l.alocacao_id ?? 'v'}-${l.candidato_id}-${i}`;
                  const aberto = linhaAberta === chave;
                  const det = l.detalhe ?? [];
                  return (
                  <React.Fragment key={chave}>
                  <tr
                    style={l.origem === 'escala' ? { background: '#fffbeb' } : undefined}
                    title={l.origem === 'escala' ? 'Plantões na escala deste cliente sem alocação ativa do cooperado no período (ex.: cobertura de falta). Confira antes de faturar.' : undefined}>
                    <td>
                      {det.length > 0 && (
                        <button type="button" className="btn-action-view" onClick={() => setLinhaAberta(aberto ? null : chave)}
                          title="Ver as jornadas do App e os plantões da escala que entraram na conta desta linha">
                          {aberto ? '▾' : '▸'} {det.length}
                        </button>
                      )}
                    </td>
                    {cols.map((c) => <td key={c.titulo} style={{ whiteSpace: 'nowrap' }}>{formatarCelula(c.valor(l))}</td>)}
                  </tr>
                  {aberto && (
                    <tr><td colSpan={cols.length + 1} style={{ background: '#f8fafc', padding: '10px 24px' }}>
                      <strong style={{ fontSize: 12.5 }}>O que entrou na conta de {l.cooperado}:</strong>
                      <table style={{ fontSize: 12, marginTop: 6, borderCollapse: 'collapse' }}>
                        <thead><tr>{['Data', 'Origem', 'Início', 'Fim', 'Horas', 'Turno', 'Na escala?'].map((t) => <th key={t} style={{ textAlign: 'left', padding: '3px 12px 3px 0', color: '#475569' }}>{t}</th>)}</tr></thead>
                        <tbody>
                          {det.map((d, k) => (
                            <tr key={k}>
                              <td style={{ padding: '3px 12px 3px 0' }}>{d.origem === 'planilha_mensal' ? 'Mês' : formatarDataBR(d.data)}</td>
                              <td style={{ padding: '3px 12px 3px 0' }}>{d.origem === 'app' ? 'Batidas do App' : d.origem === 'planilha_mensal' ? `Horas do mês enviadas pelo cliente (${d.dias ?? 0} dia(s)${d.atividade ? ` · ${d.atividade}` : ''}${d.folga || d.dsr || d.nao_exerceu ? ` · folga ${d.folga ?? 0}, DSR ${d.dsr ?? 0}, não exerceu ${d.nao_exerceu ?? 0} (só conferência)` : ''})` : 'Plantão marcado como realizado na escala (sem batida)'}</td>
                              <td style={{ padding: '3px 12px 3px 0' }}>{d.inicio ?? '—'}</td>
                              <td style={{ padding: '3px 12px 3px 0' }}>{d.fim ? `${d.fim}${d.fim_data && d.fim_data !== d.data ? ` (${formatarDataBR(d.fim_data)})` : ''}` : '—'}</td>
                              <td style={{ padding: '3px 12px 3px 0' }}>{(d.minutos / 60).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}</td>
                              <td style={{ padding: '3px 12px 3px 0' }}>{d.turno === 'diurno' ? 'Diurno' : d.turno === 'noturno' ? 'Noturno' : '—'}</td>
                              <td style={{ padding: '3px 12px 3px 0' }}>{d.com_escala ? 'Sim' : 'Não'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 6 }}>
                        Cada linha acima conta como 1 plantão/dia na planilha. Compare com os apontamentos do cooperado no Monitoramento.
                      </div>
                    </td></tr>
                  )}
                  </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {planilha && (
          <p style={{ padding: '10px 24px', margin: 0, fontSize: 12, color: '#64748b' }}>
            Colunas sem fonte no sistema (ex.: Ajuda de Custo Extra, DAR, Não Exerceu Atividade, Folga, D.S.R) saem em branco no arquivo para preenchimento.
            Linhas em amarelo: cooperado com plantões na escala deste cliente, mas sem alocação ativa nele no período (cobertura, alocação encerrada ou não feita no RA).
            Total de horas = jornadas apontadas no App + plantões marcados como realizados na escala. Plantão previsto sem batida conta como falta. Hora excedente e ad. noturno incluem os complementos da Supervisão.
          </p>
        )}
      </div>

      {planilha && planilha.total_inconsistencias > 0 && (
        <div style={{ padding: '10px 16px', margin: '0 0 16px', background: '#fffbeb', color: '#92400e', fontSize: 13, border: '1px solid #fde68a', borderRadius: 8 }}>
          ⚠ {planilha.total_inconsistencias} problema(s) de jornada nesta competência. A conferência detalhada fica em <strong>Monitoramento → Jornadas</strong>.
        </div>
      )}

      {/* ── 3. Planilha de faturamento com valores (R$) ── */}
      <PlanilhaValoresFaturamento empresaId={empresaId} planilha={planilha} />

      {/* ── 4. Processo de faturamento ── */}
      <ProcessoFaturamento empresaId={empresaId} competencia={competencia} nomeEmpresa={nomeCliente}
        bloqueioCriacao={clienteLiberado ? '' : motivoBloqueio} />
    </div>
  );
};

export default ProdutividadeProcessos;
