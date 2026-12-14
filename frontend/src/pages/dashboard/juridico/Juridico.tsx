import React, { useCallback, useEffect, useState } from 'react';
import '../monitoramento/Monitoramento.css';
import { useToast } from '../../../components/ToastContext';
import { useAuth } from '../../../auth/AuthContext';
import { usePermissoes } from '../../../auth/PermissoesContext';
import { ItemJuridico, calcularAcessoJuridico } from '../../../auth/acessoJuridico';
import { AuditoriaJuridico, PainelJuridico, Prazo, listarAuditoriaJuridico, listarPrazos, obterPainelJuridico } from '../../../api/juridicoApi';
import ModalFormulario from '../financeiro/ModalFormulario';
import { Badge, PropsModal, Prazorelativo, TabelaPrazos, data, dataHora, modalPrazo, moeda, opcoesDe, useOpcoesJuridico } from './juridicoComum';
import ProcessosJuridico from './ProcessosJuridico';
import ContratosJuridico from './ContratosJuridico';
import OcorrenciasJuridico from './OcorrenciasJuridico';
import DossieCooperado from './DossieCooperado';

// ── Módulo Jurídico (2026-12-14) ─────────────────────────────────────────────
// Processos e prazos, contratos de clientes, notificações/ocorrências e dossiê do cooperado.

type Aba = 'painel' | 'processos' | 'prazos' | 'contratos' | 'ocorrencias' | 'dossie' | 'auditoria';
// Aba → itens que a liberam (qualquer um)
const ABAS: [Aba, string, ItemJuridico[]][] = [
  ['painel', 'Painel', ['juridico.processos', 'juridico.contratos', 'juridico.ocorrencias']],
  ['processos', 'Processos', ['juridico.processos']],
  ['prazos', 'Prazos e audiências', ['juridico.processos', 'juridico.contratos', 'juridico.ocorrencias']],
  ['contratos', 'Contratos de clientes', ['juridico.contratos']],
  ['ocorrencias', 'Notificações e ocorrências', ['juridico.ocorrencias']],
  ['dossie', 'Dossiê do cooperado', ['juridico.dossie']],
  ['auditoria', 'Auditoria', ['juridico.processos', 'juridico.contratos', 'juridico.ocorrencias', 'juridico.dossie']],
];

const ROTULO_ENTIDADE: Record<string, string> = { processo: 'Processo', contrato: 'Contrato', ocorrencia: 'Ocorrência', prazo: 'Prazo', dossie: 'Dossiê' };
const ROTULO_ACAO: Record<string, string> = {
  criacao: 'Cadastro', alteracao: 'Alteração', andamento: 'Andamento', anexo: 'Anexo', download: 'Download', consulta: 'Consulta',
  status_cumprido: 'Prazo cumprido', status_cancelado: 'Prazo cancelado', status_pendente: 'Prazo reaberto',
};

const Cartao: React.FC<{ cor: string; titulo: string; valor: React.ReactNode; sub: string; icone: string; onClick?: () => void }> = ({ cor, titulo, valor, sub, icone, onClick }) => (
  <div className={`metric-card ${cor}`} onClick={onClick} style={onClick ? { cursor: 'pointer' } : undefined}>
    <div className="metric-card-accent" />
    <div className="metric-card-header"><span className="metric-card-title">{titulo}</span><div className="metric-card-icon">{icone}</div></div>
    <div className="metric-card-value">{valor}</div>
    <div className="metric-card-subtitle">{sub}</div>
  </div>
);

export const Juridico: React.FC = () => {
  const { showToast } = useToast();
  const { usuario } = useAuth();
  const { permissoes } = usePermissoes();
  const pode = (item: ItemJuridico) => calcularAcessoJuridico(usuario?.perfil, permissoes, item);
  const abas = ABAS.filter(([, , itens]) => itens.some(pode));
  const [aba, setAba] = useState<Aba>(abas[0]?.[0] ?? 'painel');
  const [abrir, setAbrir] = useState<{ processo?: number; contrato?: number; ocorrencia?: number }>({});
  const opcoes = useOpcoesJuridico();
  const erro = (m: string) => showToast(m, 'error');

  // Painel
  const [painel, setPainel] = useState<PainelJuridico | null>(null);
  // Prazos
  const [filtroPrazo, setFiltroPrazo] = useState('pendente');
  const [filtroTipoPrazo, setFiltroTipoPrazo] = useState('');
  const [prazos, setPrazos] = useState<Prazo[]>([]);
  const [modal, setModal] = useState<PropsModal | null>(null);
  // Auditoria
  const [auditoria, setAuditoria] = useState<AuditoriaJuridico[]>([]);

  const carregarPainel = useCallback(async () => {
    try { setPainel(await obterPainelJuridico()); } catch (e: any) { erro(e?.message || 'Erro ao carregar o painel.'); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const carregarPrazos = useCallback(async () => {
    try { setPrazos(await listarPrazos({ status: filtroPrazo, tipo: filtroTipoPrazo })); } catch (e: any) { erro(e?.message || 'Erro ao listar prazos.'); }
  }, [filtroPrazo, filtroTipoPrazo]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (aba === 'painel') carregarPainel();
    if (aba === 'prazos') carregarPrazos();
    if (aba === 'auditoria') listarAuditoriaJuridico().then(setAuditoria).catch((e) => erro(e?.message || 'Erro ao carregar a auditoria.'));
  }, [aba, carregarPainel, carregarPrazos]); // eslint-disable-line react-hooks/exhaustive-deps

  const ir = (destino: Aba, abrirRegistro?: typeof abrir) => { setAbrir(abrirRegistro ?? {}); setAba(destino); };

  if (!abas.length) {
    return <div style={{ padding: 32, color: '#666' }}>Seu acesso ao Jurídico foi bloqueado em Permissões e Grupos. Fale com o administrador.</div>;
  }

  return (
    <div className="monitoramento-container">
      <div className="monitoramento-header">
        <div className="monitoramento-title-group">
          <h1>Jurídico</h1>
          <p>Processos e prazos, contratos de clientes, notificações e ocorrências, e o dossiê de cada cooperado para a defesa.</p>
        </div>
      </div>

      <div className="monitoramento-tabs-nav">
        {abas.map(([id, rotulo]) => (
          <button key={id} type="button" className={`monitoramento-tab-btn ${aba === id ? 'active' : ''}`} onClick={() => ir(id)}>{rotulo}</button>
        ))}
      </div>

      {aba === 'painel' && painel && (
        <>
          <div className="monitoramento-cards-grid" style={{ marginBottom: 20 }}>
            {pode('juridico.processos') && <Cartao cor="card-blue" icone="⚖️" titulo="Processos em andamento" valor={painel.processos.abertos}
              sub={`${painel.processos.trabalhistas} trabalhista(s) · ${painel.processos.risco_provavel} com risco provável`} onClick={() => ir('processos')} />}
            {pode('juridico.processos') && <Cartao cor="card-purple" icone="💰" titulo="Valor em discussão" valor={moeda(painel.processos.valor_causa)}
              sub={`Provisionado: ${moeda(painel.processos.valor_provisionado)}`} />}
            <Cartao cor={painel.prazos.vencidos ? 'card-red' : 'card-green'} icone="⏰" titulo="Prazos vencidos" valor={painel.prazos.vencidos}
              sub={`${painel.prazos.semana} nos próximos 7 dias`} onClick={() => { setFiltroPrazo(painel.prazos.vencidos ? 'vencidos' : 'pendente'); ir('prazos'); }} />
            {pode('juridico.contratos') && <Cartao cor={painel.contratos.vencidos ? 'card-red' : 'card-amber'} icone="📄" titulo="Contratos vencendo" valor={painel.contratos.vencendo}
              sub={`Em 60 dias · ${painel.contratos.vencidos} já vencido(s) · ${painel.contratos.vigentes} vigente(s)`} onClick={() => ir('contratos')} />}
            {pode('juridico.ocorrencias') && <Cartao cor={painel.ocorrencias.atrasadas ? 'card-red' : 'card-indigo'} icone="📨" titulo="Notificações abertas" valor={painel.ocorrencias.abertas}
              sub={`${painel.ocorrencias.atrasadas} com resposta atrasada`} onClick={() => ir('ocorrencias')} />}
          </div>

          <div className="monitoramento-table-card">
            <div className="table-card-header">
              <h3 className="table-card-title">Agenda dos próximos 15 dias (e vencidos)</h3>
              <button type="button" className="btn-secondary-filter" onClick={() => ir('prazos')}>Ver todos os prazos</button>
            </div>
            <TabelaPrazos prazos={painel.proximosPrazos} opcoes={opcoes} setModal={setModal} onAlterado={carregarPainel} mostrarOrigem onErro={erro} />
          </div>

          {pode('juridico.contratos') && painel.contratosVencendo.length > 0 && (
            <div className="monitoramento-table-card" style={{ marginTop: 20 }}>
              <div className="table-card-header"><h3 className="table-card-title">Contratos que vencem em até 60 dias</h3></div>
              <div className="table-responsive">
                <table className="monitoramento-table" style={{ fontSize: 12 }}>
                  <thead><tr><th>Cliente</th><th>Objeto</th><th>Fim da vigência</th><th>Renovação</th><th>Situação</th></tr></thead>
                  <tbody>
                    {painel.contratosVencendo.map((c) => (
                      <tr key={c.id} style={{ cursor: 'pointer' }} onClick={() => ir('contratos', { contrato: c.id })}>
                        <td><strong>{c.nome_empresa}</strong></td><td>{c.objeto}</td>
                        <td>{data(c.data_fim)}<Prazorelativo dias={c.dias_para_vencer} /></td>
                        <td>{Number(c.renovacao_automatica) ? 'Automática' : 'Manual'}{c.aviso_previo_dias != null ? ` · aviso ${c.aviso_previo_dias}d` : ''}</td>
                        <td><Badge valor={c.status} rotulos={opcoes?.statusContrato} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {pode('juridico.ocorrencias') && painel.ocorrenciasAbertas.length > 0 && (
            <div className="monitoramento-table-card" style={{ marginTop: 20 }}>
              <div className="table-card-header"><h3 className="table-card-title">Notificações e ocorrências com prazo de resposta</h3></div>
              <div className="table-responsive">
                <table className="monitoramento-table" style={{ fontSize: 12 }}>
                  <thead><tr><th>Prazo</th><th>Tipo</th><th>Título</th><th>Cooperado / Cliente</th><th>Situação</th></tr></thead>
                  <tbody>
                    {painel.ocorrenciasAbertas.map((o) => (
                      <tr key={o.id} style={{ cursor: 'pointer' }} onClick={() => ir('ocorrencias', { ocorrencia: o.id })}>
                        <td style={{ whiteSpace: 'nowrap' }}>{data(o.prazo_resposta)}<Prazorelativo dias={o.dias_para_resposta} /></td>
                        <td>{opcoes?.tiposOcorrencia[o.tipo] ?? o.tipo}</td><td>{o.titulo}</td>
                        <td>{[o.cooperado_nome, o.nome_empresa].filter(Boolean).join(' · ') || '—'}</td>
                        <td><Badge valor={o.status} rotulos={opcoes?.statusOcorrencia} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {aba === 'processos' && <ProcessosJuridico opcoes={opcoes} abrirId={abrir.processo} />}
      {aba === 'contratos' && <ContratosJuridico opcoes={opcoes} abrirId={abrir.contrato} />}
      {aba === 'ocorrencias' && <OcorrenciasJuridico opcoes={opcoes} abrirId={abrir.ocorrencia} podeVerProcessos={pode('juridico.processos')} />}
      {aba === 'dossie' && (
        <DossieCooperado opcoes={opcoes} podeProcessos={pode('juridico.processos')} podeOcorrencias={pode('juridico.ocorrencias')}
          abrirProcesso={(id) => ir('processos', { processo: id })} abrirOcorrencia={(id) => ir('ocorrencias', { ocorrencia: id })} />
      )}

      {aba === 'prazos' && (
        <div className="monitoramento-table-card">
          <div className="table-card-header">
            <div>
              <h3 className="table-card-title">Prazos e audiências</h3>
              <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>Todos os prazos dos processos, contratos e notificações. Prazo avulso: cadastre aqui sem vínculo.</p>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <select className="filter-select" value={filtroPrazo} onChange={(e) => setFiltroPrazo(e.target.value)}>
                <option value="pendente">Pendentes</option>
                <option value="vencidos">Vencidos</option>
                <option value="cumprido">Cumpridos</option>
                <option value="cancelado">Cancelados</option>
                <option value="todos">Todos</option>
              </select>
              <select className="filter-select" value={filtroTipoPrazo} onChange={(e) => setFiltroTipoPrazo(e.target.value)}>
                <option value="">Todos os tipos</option>
                {opcoesDe(opcoes?.tiposPrazo).map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
              </select>
              <button type="button" className="btn-primary-filter" onClick={() => setModal(modalPrazo(opcoes, {}, carregarPrazos, () => setModal(null)))}>+ Prazo avulso</button>
            </div>
          </div>
          <TabelaPrazos prazos={prazos} opcoes={opcoes} setModal={setModal} onAlterado={carregarPrazos} mostrarOrigem onErro={erro} />
        </div>
      )}

      {aba === 'auditoria' && (
        <div className="monitoramento-table-card">
          <div className="table-card-header">
            <div>
              <h3 className="table-card-title">Auditoria do Jurídico</h3>
              <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>Cadastros, alterações, anexos, downloads e consultas de dossiê (últimos 300 registros).</p>
            </div>
          </div>
          <div className="table-responsive">
            <table className="monitoramento-table" style={{ fontSize: 12 }}>
              <thead><tr><th>Quando</th><th>Usuário</th><th>Registro</th><th>Ação</th><th>Detalhe</th></tr></thead>
              <tbody>
                {auditoria.length === 0 ? (
                  <tr><td colSpan={5} style={{ textAlign: 'center', padding: 24, color: '#94a3b8' }}>Nenhum registro.</td></tr>
                ) : auditoria.map((a) => (
                  <tr key={a.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{dataHora(a.criado_em)}</td>
                    <td>{a.usuario_nome ?? '—'}<div style={{ color: '#64748b' }}>{a.usuario_perfil}</div></td>
                    <td>{ROTULO_ENTIDADE[a.entidade] ?? a.entidade} #{a.entidade_id}</td>
                    <td>{ROTULO_ACAO[a.acao] ?? a.acao}</td>
                    <td style={{ maxWidth: 480, whiteSpace: 'pre-wrap' }}>{a.detalhe ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {modal && <ModalFormulario {...modal} />}
    </div>
  );
};

export default Juridico;
