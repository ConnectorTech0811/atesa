import React, { useCallback, useEffect, useMemo, useState } from 'react';
import '../monitoramento/Monitoramento.css';
import './ApontamentoInterno.css';
import { useToast } from '../../../components/ToastContext';
import ModalFormulario from '../financeiro/ModalFormulario';
import {
  AjusteHistorico, ContextoApontamentoInterno, DiaApontamentoInterno, MembroEquipe, MesApontamentoInterno,
  ROTULO_MARCACAO_INTERNA, TIPOS_MARCACAO_INTERNA, TipoMarcacaoInterna,
  ajustarDiaApontamento, aplicarStatusDiasApontamento, removerStatusDiasApontamento, formatarMinutos, historicoAjustesDe, horaDaMarca, listarEquipeApontamento,
  listarMarcacoesDe, listarMinhasMarcacoes, mesAtualISO, obterContextoApontamento, registrarMarcacao, textoHorario,
} from '../../../api/apontamentoInternoApi';

// ── Apontamento interno (2026-12-17) ─────────────────────────────────────────
// Cooperados da sede marcam o ponto pelo computador (mesmo padrão do App do Cooperado, sem o Aceite).
// O cooperado interno só marca e visualiza; o gestor da área, Raquel e Edilaine ajustam (aba Equipe).

type Aba = 'marcar' | 'minhas' | 'equipe';

const DIAS_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const diaSemana = (data: string) => DIAS_SEMANA[new Date(`${data}T12:00:00`).getDay()];
const dataBR = (data: string) => data.split('-').reverse().join('/');

/** 'AAAA-MM-DD HH:MM:SS' do servidor (São Paulo) → ms numa escala fictícia em UTC, só para o relógio. */
const msLocal = (s: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(s);
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : Date.now();
};

const CORES_BOTAO: Record<TipoMarcacaoInterna, string> = {
  entrada: '#556b2f', saida_almoco: '#d97706', retorno_almoco: '#556b2f', saida: '#b91c1c',
};

const mascaraHora = (v: string) => {
  const d = v.replace(/\D/g, '').slice(0, 4);
  return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
};

// ── Tabela do mês (usada em "Minhas marcações" e na Equipe) ───────────────────
const TabelaMes: React.FC<{
  mes: MesApontamentoInterno | null;
  carregando: boolean;
  onEditar?: (dia: DiaApontamentoInterno) => void;
  /** Equipe (ajustes): aplica/remove o status dos dias marcados; devolve true se deu certo. */
  onStatus?: (datas: string[], status: string | null, observacao: string) => Promise<boolean>;
}> = ({ mes, carregando, onEditar, onStatus }) => {
  const [filtro, setFiltro] = useState<'todos' | 'registro' | 'incompletos'>('todos');
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [statusEscolhido, setStatusEscolhido] = useState('');
  const [obsStatus, setObsStatus] = useState('');
  const [salvandoStatus, setSalvandoStatus] = useState(false);
  useEffect(() => { setMarcados(new Set()); }, [mes?.usuario.id, mes?.dias[0]?.data]);
  if (carregando && !mes) return <p style={{ padding: 16, color: '#64748b' }}>Carregando marcações...</p>;
  if (!mes) return null;
  const comRegistro = mes.dias.filter((d) => Object.keys(d.marcas).length > 0);
  const incompletos = mes.dias.filter((d) => d.incompleto);
  const saldoMes = mes.dias.reduce((s, d) => s + (d.saldoMin ?? 0), 0);
  const totalMes = mes.dias.reduce((s, d) => s + (d.totalMin ?? 0), 0);
  const dias = filtro === 'registro' ? comRegistro : filtro === 'incompletos' ? incompletos : mes.dias;
  const comSelecao = Boolean(onStatus);
  const todosMarcados = dias.length > 0 && dias.every((d) => marcados.has(d.data));
  const alternar = (data: string) => setMarcados((s) => { const n = new Set(s); if (n.has(data)) n.delete(data); else n.add(data); return n; });
  const executarStatus = async (status: string | null) => {
    if (!onStatus) return;
    setSalvandoStatus(true);
    const ok = await onStatus([...marcados], status, obsStatus.trim());
    setSalvandoStatus(false);
    if (ok) { setMarcados(new Set()); setStatusEscolhido(''); setObsStatus(''); }
  };

  return (
    <>
      <div className="monitoramento-cards-grid apontamento-cartoes">
        <Cartao cor="card-blue" titulo="Dias com registro" valor={comRegistro.length} sub="no mês" />
        <Cartao cor="card-green" titulo="Horas trabalhadas" valor={formatarMinutos(totalMes)} sub={`Previsto por dia: ${formatarMinutos(mes.previstoMin)}`} />
        <Cartao cor={saldoMes < 0 ? 'card-red' : 'card-indigo'} titulo="Saldo do mês" valor={formatarMinutos(saldoMes)} sub="dias completos × horário do cadastro" />
        <Cartao cor={incompletos.length ? 'card-amber' : 'card-green'} titulo="Incompletos" valor={incompletos.length} sub="entrada sem fim do expediente" />
      </div>
      <div style={{ display: 'flex', gap: 8, margin: '0 16px 12px', flexWrap: 'wrap' }}>
        {([['todos', 'Todos'], ['registro', 'Com registro'], ['incompletos', 'Incompletos']] as const).map(([id, rotulo]) => (
          <button key={id} type="button" className={filtro === id ? 'btn-primary-filter' : 'btn-secondary-filter'} onClick={() => setFiltro(id)}>{rotulo}</button>
        ))}
      </div>
      {comSelecao && marcados.size > 0 && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', padding: '10px 12px', margin: '0 16px 12px', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 10 }}>
          <strong style={{ fontSize: 13, color: '#1e3a8a' }}>{marcados.size} dia(s) · {mes.usuario.nome}</strong>
          <select className="form-input" style={{ width: 280 }} value={statusEscolhido} onChange={(e) => setStatusEscolhido(e.target.value)}>
            <option value="">Status do ajuste...</option>
            {(mes.statusOpcoes ?? []).map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
          </select>
          <input className="form-input" style={{ flex: 1, minWidth: 180 }} placeholder="Observação (opcional)" value={obsStatus} maxLength={500} onChange={(e) => setObsStatus(e.target.value)} />
          <button type="button" className="btn-primary-filter" disabled={!statusEscolhido || salvandoStatus} onClick={() => executarStatus(statusEscolhido)}>Aplicar</button>
          <button type="button" className="btn-secondary-filter" disabled={salvandoStatus} onClick={() => executarStatus(null)}>Remover status</button>
          <button type="button" className="btn-secondary-filter" onClick={() => setMarcados(new Set())}>Limpar seleção</button>
        </div>
      )}
      <div className="table-responsive">
        <table className="monitoramento-table apontamento-tabela-mes">
          <thead>
            <tr>
              {comSelecao && (
                <th style={{ width: 32 }}>
                  <input type="checkbox" aria-label="Selecionar todos os dias" checked={todosMarcados}
                    onChange={() => setMarcados(todosMarcados ? new Set() : new Set(dias.map((d) => d.data)))} />
                </th>
              )}
              <th>Data</th><th>Dia</th>
              {TIPOS_MARCACAO_INTERNA.map((t) => <th key={t}>{ROTULO_MARCACAO_INTERNA[t]}</th>)}
              <th>Total</th><th>Saldo</th><th>Status</th><th>Situação</th><th>Observação</th>{onEditar && <th />}
            </tr>
          </thead>
          <tbody>
            {dias.map((d) => (
              <tr key={d.data} style={marcados.has(d.data) ? { background: '#eff6ff' } : undefined}>
                {comSelecao && <td><input type="checkbox" aria-label={`Selecionar ${dataBR(d.data)}`} checked={marcados.has(d.data)} onChange={() => alternar(d.data)} /></td>}
                <td>{dataBR(d.data)}</td>
                <td>{diaSemana(d.data)}</td>
                {TIPOS_MARCACAO_INTERNA.map((t) => <td key={t}>{horaDaMarca(d.marcas[t], d.data) || '—'}</td>)}
                <td>{formatarMinutos(d.totalMin)}</td>
                <td style={{ color: d.saldoMin == null ? undefined : d.saldoMin < 0 ? '#b91c1c' : d.saldoMin > 0 ? '#15803d' : undefined, fontWeight: 600 }}>
                  {formatarMinutos(d.saldoMin)}
                </td>
                <td title={d.status ? [d.status.observacao, d.status.autor_nome].filter(Boolean).join(' — ') || undefined : undefined}>
                  {d.status ? (
                    <span className="badge-status badge-em-atividade"><span className="badge-status-dot" />{d.status.rotulo}</span>
                  ) : '—'}
                </td>
                <td>
                  {d.incompleto ? <span className="badge-status badge-pendente"><span className="badge-status-dot" />Incompleto</span>
                    : d.ajustado ? <span className="badge-status badge-pendente"><span className="badge-status-dot" />Horário ajustado</span>
                      : Object.keys(d.marcas).length ? <span className="badge-status badge-ativo"><span className="badge-status-dot" />Normal</span> : '—'}
                </td>
                <td className="apontamento-obs" style={{ maxWidth: 220 }} title={d.observacao ? `${d.observacao.motivo} — ${d.observacao.autor_nome ?? ''}` : undefined}>
                  {d.observacao ? <>{d.observacao.motivo}<div style={{ fontSize: 11, color: '#64748b' }}>{d.observacao.autor_nome}</div></> : '—'}
                </td>
                {onEditar && (
                  <td>
                    <button type="button" className="btn-secondary-filter" style={{ padding: '4px 10px' }} onClick={() => onEditar(d)} title="Ajustar as marcações do dia">✎</button>
                  </td>
                )}
              </tr>
            ))}
            {!dias.length && <tr><td colSpan={(onEditar ? 12 : 11) + (comSelecao ? 1 : 0)} style={{ textAlign: 'center', color: '#64748b' }}>Nenhum dia neste filtro.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
};

const Cartao: React.FC<{ cor: string; titulo: string; valor: React.ReactNode; sub: string }> = ({ cor, titulo, valor, sub }) => (
  <div className={`metric-card ${cor}`}>
    <div className="metric-card-accent" />
    <div className="metric-card-header"><span className="metric-card-title">{titulo}</span></div>
    <div className="metric-card-value">{valor}</div>
    <div className="metric-card-subtitle">{sub}</div>
  </div>
);

const SeletorMes: React.FC<{ mes: string; onChange: (m: string) => void }> = ({ mes, onChange }) => {
  const mover = (delta: number) => {
    const [a, m] = mes.split('-').map(Number);
    const d = new Date(a, m - 1 + delta, 1);
    onChange(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      <button type="button" className="btn-secondary-filter" onClick={() => mover(-1)} aria-label="Mês anterior">‹</button>
      <input type="month" className="form-input" value={mes} onChange={(e) => e.target.value && onChange(e.target.value)} style={{ width: 170 }} />
      <button type="button" className="btn-secondary-filter" onClick={() => mover(1)} aria-label="Próximo mês">›</button>
    </div>
  );
};

// ── Aba Marcar ponto ──────────────────────────────────────────────────────────
const MarcarPonto: React.FC<{ contexto: ContextoApontamentoInterno; onMarcado: () => Promise<void> }> = ({ contexto, onMarcado }) => {
  const { showToast } = useToast();
  const [registrando, setRegistrando] = useState<TipoMarcacaoInterna | null>(null);
  // Relógio pelo horário do servidor (São Paulo), não pelo do computador
  const [desvio] = useState(() => msLocal(contexto.agora) - Date.now());
  const [agora, setAgora] = useState(() => new Date(Date.now() + desvio));
  useEffect(() => {
    const t = setInterval(() => setAgora(new Date(Date.now() + desvio)), 1000);
    return () => clearInterval(t);
  }, [desvio]);

  const jornada = contexto.jornada;
  const h = contexto.horario;
  const configurado = Boolean(h?.entrada && h?.saida_almoco && h?.retorno_almoco && h?.saida);

  const marcar = async (tipo: TipoMarcacaoInterna) => {
    if (registrando) return;
    setRegistrando(tipo);
    try {
      const r = await registrarMarcacao(tipo);
      showToast(`${ROTULO_MARCACAO_INTERNA[tipo]} registrada às ${r.horario.slice(11, 16)}.`, 'success');
      await onMarcado();
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Erro ao registrar a marcação.', 'error');
      await onMarcado();
    } finally {
      setRegistrando(null);
    }
  };

  const dataExtenso = agora.toLocaleDateString('pt-BR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' });
  const marcasFeitas = jornada ? TIPOS_MARCACAO_INTERNA.filter((t) => jornada.marcas[t]) : [];

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(320px, 460px) minmax(0, 1fr)', gap: 20, alignItems: 'start' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ background: '#556b2f', borderRadius: 16, padding: '18px 22px', color: '#fff' }}>
          <div style={{ fontSize: 14, opacity: 0.9, textTransform: 'capitalize' }}>{dataExtenso}</div>
          <div style={{ fontSize: 40, fontWeight: 900, letterSpacing: 1.5, lineHeight: 1.1 }}>
            {agora.toLocaleTimeString('pt-BR', { timeZone: 'UTC' })}
          </div>
          <div style={{ fontSize: 11, opacity: 0.8, marginTop: 4 }}>Horário oficial do sistema (Brasília)</div>
        </div>

        <div style={{ background: '#fff', borderRadius: 16, padding: '16px 18px', border: '1.5px solid #e8ebe0', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 16, fontWeight: 800, color: '#182210' }}>Jornada</span>
            {jornada?.marcas.entrada && !jornada.marcas.saida && (
              <span style={{ background: '#eaf2d7', color: '#3d5020', fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 12 }}>
                Iniciada às {horaDaMarca(jornada.marcas.entrada)}
              </span>
            )}
            {jornada?.marcas.saida && (
              <span style={{ background: '#f3f4f6', color: '#6b7280', fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 12 }}>Encerrada</span>
            )}
          </div>

          {!configurado && (
            <div style={{ fontSize: 12, color: '#b91c1c', fontWeight: 700, background: '#fef2f2', border: '1px solid #fecaca', padding: '8px 10px', borderRadius: 8 }}>
              Seu horário de trabalho ainda não foi configurado no Cadastro de Usuários. Fale com o administrador.
            </div>
          )}

          {configurado && jornada && jornada.proximas.length === 0 && (
            <div style={{ fontSize: 13, color: '#475569', background: '#f8fafc', padding: '10px 12px', borderRadius: 8 }}>
              Expediente encerrado. As próximas marcações ficam disponíveis no próximo dia de trabalho.
            </div>
          )}

          {configurado && jornada?.proximas.map((p) => (
            <div key={p.tipo} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {p.bloqueio && (
                <div style={{ fontSize: 11.5, color: '#b45309', fontWeight: 600, background: '#fefce8', padding: '6px 10px', borderRadius: 8 }}>
                  {p.bloqueio}
                </div>
              )}
              <button
                type="button"
                onClick={() => marcar(p.tipo)}
                disabled={Boolean(p.bloqueio) || registrando !== null}
                style={{
                  width: '100%', border: 'none', borderRadius: 12, padding: '14px 20px', fontSize: 15, fontWeight: 800,
                  background: p.bloqueio ? '#e2e8d5' : CORES_BOTAO[p.tipo],
                  color: p.bloqueio ? '#839272' : '#fff',
                  cursor: p.bloqueio || registrando ? 'not-allowed' : 'pointer',
                }}
              >
                {registrando === p.tipo ? 'Registrando...' : `Registrar ${p.rotulo.toLowerCase()}`}
              </button>
            </div>
          ))}
        </div>

        <div style={{ background: '#fff', borderRadius: 16, padding: '16px 18px', border: '1.5px solid #e8ebe0' }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: '#182210', marginBottom: 10 }}>
            Marcações desta jornada ({marcasFeitas.length})
            {jornada && jornada.data !== contexto.agora.slice(0, 10) && <span style={{ fontWeight: 500, color: '#64748b' }}> — iniciada em {dataBR(jornada.data)}</span>}
          </div>
          {!marcasFeitas.length ? (
            <p style={{ margin: 0, fontSize: 12, color: '#9ca3af', textAlign: 'center', padding: '10px 0' }}>Nenhuma marcação ainda. Use o botão acima para registrar.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {marcasFeitas.map((t) => (
                <div key={t} style={{ background: '#f8faf7', borderRadius: 8, padding: '8px 10px', display: 'flex', justifyContent: 'space-between', border: '1px solid #e2e8d5' }}>
                  <span style={{ fontSize: 12, fontWeight: 800, color: '#182210' }}>
                    {ROTULO_MARCACAO_INTERNA[t]}
                    {jornada?.origens[t] === 'ajuste' && <span style={{ fontWeight: 500, color: '#b45309' }}> (ajustada)</span>}
                  </span>
                  <span style={{ fontSize: 13, fontWeight: 900, color: '#556b2f' }}>{horaDaMarca(jornada?.marcas[t], jornada?.data)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="monitoramento-table-card">
        <div className="table-card-header"><h3 className="table-card-title">Seu horário</h3></div>
        <div style={{ padding: '4px 4px 8px', fontSize: 14, color: '#334155', lineHeight: 1.8 }}>
          {TIPOS_MARCACAO_INTERNA.map((t) => (
            <div key={t} style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '1px solid #f1f5f9' }}>
              <span>{ROTULO_MARCACAO_INTERNA[t]}</span><strong>{contexto.horario?.[t] ?? '—'}</strong>
            </div>
          ))}
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}>
            <span>Previsto por dia</span><strong>{formatarMinutos(contexto.previstoMin)}</strong>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span>Gestor da área</span><strong>{contexto.gestor_nome ?? '—'}</strong>
          </div>
        </div>
        <p style={{ fontSize: 12, color: '#64748b', margin: '8px 4px 0' }}>
          A entrada fica liberada 15 min antes do seu horário, e o fim do expediente, 60 min depois da entrada.
          A saída e o retorno do almoço são obrigatórios. Marcações erradas ou esquecidas são corrigidas pelo gestor da área, Raquel ou Edilaine.
        </p>
      </div>
    </div>
  );
};

// ── Aba Equipe (ajustes) ──────────────────────────────────────────────────────
const Equipe: React.FC = () => {
  const { showToast } = useToast();
  const [membros, setMembros] = useState<MembroEquipe[]>([]);
  const [busca, setBusca] = useState('');
  const [selecionado, setSelecionado] = useState<MembroEquipe | null>(null);
  const [mes, setMes] = useState(mesAtualISO());
  const [dados, setDados] = useState<MesApontamentoInterno | null>(null);
  const [historico, setHistorico] = useState<AjusteHistorico[]>([]);
  const [carregando, setCarregando] = useState(false);
  const [editando, setEditando] = useState<DiaApontamentoInterno | null>(null);

  useEffect(() => {
    listarEquipeApontamento()
      .then((lista) => { setMembros(lista); setSelecionado((s) => s ?? lista[0] ?? null); })
      .catch((e) => showToast(e instanceof Error ? e.message : 'Erro ao carregar a equipe.', 'error'));
  }, [showToast]);

  const carregar = useCallback(async () => {
    if (!selecionado) return;
    setCarregando(true);
    try {
      const [m, h] = await Promise.all([listarMarcacoesDe(selecionado.id, mes), historicoAjustesDe(selecionado.id, mes)]);
      setDados(m); setHistorico(h);
    } catch (e) {
      showToast(e instanceof Error ? e.message : 'Erro ao carregar as marcações.', 'error');
    } finally {
      setCarregando(false);
    }
  }, [selecionado, mes, showToast]);
  useEffect(() => { setDados(null); carregar(); }, [carregar]);

  const filtrados = useMemo(() => {
    const b = busca.trim().toLowerCase();
    return b ? membros.filter((m) => m.nome.toLowerCase().includes(b)) : membros;
  }, [membros, busca]);

  if (!membros.length) {
    return <p style={{ padding: 16, color: '#64748b' }}>Nenhum cooperado interno com Apontamento liberado está sob sua gestão.</p>;
  }

  return (
    <div className="apontamento-equipe-grid">
      <div className="monitoramento-table-card" style={{ padding: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <strong>Cooperados internos</strong><span style={{ fontSize: 12, color: '#64748b' }}>{membros.length}</span>
        </div>
        <input className="form-input" placeholder="Buscar cooperado..." value={busca} onChange={(e) => setBusca(e.target.value)} style={{ marginBottom: 10 }} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 560, overflowY: 'auto' }}>
          {filtrados.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setSelecionado(m)}
              style={{
                textAlign: 'left', border: 'none', borderRadius: 8, padding: '8px 10px', cursor: 'pointer',
                background: selecionado?.id === m.id ? '#eef2ff' : 'transparent',
                borderLeft: selecionado?.id === m.id ? '3px solid #4f46e5' : '3px solid transparent',
              }}
            >
              <div style={{ fontWeight: 700, fontSize: 13, color: m.ativo ? '#0f172a' : '#94a3b8' }}>{m.nome}{!m.ativo && ' (inativo)'}</div>
              <div style={{ fontSize: 11, color: '#64748b' }}>{textoHorario(m.horario)}</div>
              {m.gestor_nome && <div style={{ fontSize: 11, color: '#64748b' }}>Gestor: {m.gestor_nome}</div>}
            </button>
          ))}
        </div>
      </div>

      <div style={{ minWidth: 0 }}>
        {selecionado && (
          <div className="monitoramento-table-card">
            <div className="table-card-header" style={{ alignItems: 'center' }}>
              <div>
                <h3 className="table-card-title" style={{ margin: 0 }}>{selecionado.nome}</h3>
                <div style={{ fontSize: 12, color: '#64748b' }}>Horário: {textoHorario(selecionado.horario)}</div>
              </div>
              <SeletorMes mes={mes} onChange={setMes} />
            </div>
            <TabelaMes mes={dados} carregando={carregando} onEditar={setEditando} onStatus={async (datas, status, observacao) => {
              try {
                if (status) await aplicarStatusDiasApontamento(selecionado.id, { datas, status, observacao });
                else await removerStatusDiasApontamento(selecionado.id, datas);
                showToast(status ? 'Status aplicado.' : 'Status removido.', 'success');
                await carregar();
                return true;
              } catch (e) {
                showToast(e instanceof Error ? e.message : 'Erro ao salvar o status.', 'error');
                return false;
              }
            }} />
          </div>
        )}

        {historico.length > 0 && (
          <div className="monitoramento-table-card" style={{ marginTop: 20 }}>
            <div className="table-card-header"><h3 className="table-card-title">Histórico de ajustes no mês</h3></div>
            <div className="table-responsive">
              <table className="monitoramento-table" style={{ fontSize: 12 }}>
                <thead><tr><th>Quando</th><th>Dia</th><th>Antes</th><th>Depois</th><th>Motivo</th><th>Autor</th></tr></thead>
                <tbody>
                  {historico.map((h) => (
                    <tr key={h.id}>
                      <td>{new Date(h.criado_em.replace(' ', 'T')).toLocaleString('pt-BR')}</td>
                      <td>{dataBR(h.data)}</td>
                      {'status' in (h.depois ?? {}) ? (
                        <><td colSpan={2}>Status do dia</td></>
                      ) : (
                        <>
                          <td>{TIPOS_MARCACAO_INTERNA.map((t) => horaDaMarca(h.antes[t], h.data) || '—').join(' · ')}</td>
                          <td>{TIPOS_MARCACAO_INTERNA.map((t) => horaDaMarca(h.depois[t], h.data) || '—').join(' · ')}</td>
                        </>
                      )}
                      <td>{h.motivo}</td>
                      <td>{h.autor_nome}{h.autor_perfil ? ` (${h.autor_perfil})` : ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {editando && selecionado && (
        <ModalFormulario
          titulo={`Ajustar ${dataBR(editando.data)} — ${selecionado.nome}`}
          descricao="Horário em HH:MM. Deixe em branco para apagar a marcação. Fim do expediente antes da entrada conta como dia seguinte. No Status do dia, escolha “—” para remover o status."
          campos={[
            ...TIPOS_MARCACAO_INTERNA.map((t) => ({
              nome: t, rotulo: ROTULO_MARCACAO_INTERNA[t], placeholder: 'HH:MM', largura: 'metade' as const, numerico: true,
              formatar: mascaraHora,
            })),
            {
              nome: 'status', rotulo: 'Status do dia', tipo: 'select' as const,
              opcoes: (dados?.statusOpcoes ?? []).map((o) => ({ valor: o.valor, rotulo: o.rotulo })),
            },
            { nome: 'motivo', rotulo: 'Motivo do ajuste', tipo: 'textarea' as const, obrigatorio: true, placeholder: 'Ex.: esqueceu de registrar a entrada' },
          ]}
          valoresIniciais={{
            ...Object.fromEntries(TIPOS_MARCACAO_INTERNA.map((t) => [t, editando.marcas[t]?.slice(11, 16) ?? ''])),
            status: editando.status?.valor ?? '',
          }}
          rotuloConfirmar="Salvar ajuste"
          onClose={() => setEditando(null)}
          onConfirmar={async (v) => {
            // Marcações e status são gravados separadamente; só envia o que mudou (cada um entra no histórico).
            const mudouMarcas = TIPOS_MARCACAO_INTERNA.some((t) => String(v[t] ?? '').trim() !== (editando.marcas[t]?.slice(11, 16) ?? ''));
            const statusNovo = String(v.status ?? '');
            const mudouStatus = statusNovo !== (editando.status?.valor ?? '');
            if (!mudouMarcas && !mudouStatus) throw new Error('Nada foi alterado.');
            if (mudouMarcas) {
              await ajustarDiaApontamento(selecionado.id, editando.data, {
                entrada: v.entrada, saida_almoco: v.saida_almoco, retorno_almoco: v.retorno_almoco, saida: v.saida, motivo: v.motivo,
              });
            }
            if (mudouStatus) {
              if (statusNovo) await aplicarStatusDiasApontamento(selecionado.id, { datas: [editando.data], status: statusNovo, observacao: String(v.motivo ?? '').trim() });
              else await removerStatusDiasApontamento(selecionado.id, [editando.data]);
            }
            setEditando(null);
            showToast(mudouMarcas && mudouStatus ? 'Marcações e status ajustados.' : mudouMarcas ? 'Marcações ajustadas.' : 'Status ajustado.', 'success');
            await carregar();
          }}
        />
      )}
    </div>
  );
};

// ── Página ────────────────────────────────────────────────────────────────────
const ApontamentoInterno: React.FC = () => {
  const { showToast } = useToast();
  const [contexto, setContexto] = useState<ContextoApontamentoInterno | null>(null);
  const [erro, setErro] = useState('');
  const [aba, setAba] = useState<Aba>('marcar');
  const [mes, setMes] = useState(mesAtualISO());
  const [meus, setMeus] = useState<MesApontamentoInterno | null>(null);
  const [carregandoMeus, setCarregandoMeus] = useState(false);

  const carregarContexto = useCallback(async () => {
    try {
      const c = await obterContextoApontamento();
      setContexto(c);
      setErro('');
      setAba((a) => (a === 'marcar' && !c.habilitado && c.podeGerenciar ? 'equipe' : a));
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Erro ao carregar o Apontamento.');
    }
  }, []);

  useEffect(() => {
    carregarContexto();
    // Reavalia as liberações (15 min antes da entrada, 60 min de permanência) a cada minuto
    const t = setInterval(carregarContexto, 60000);
    return () => clearInterval(t);
  }, [carregarContexto]);

  useEffect(() => {
    if (aba !== 'minhas') return;
    setCarregandoMeus(true);
    listarMinhasMarcacoes(mes)
      .then(setMeus)
      .catch((e) => showToast(e instanceof Error ? e.message : 'Erro ao carregar as marcações.', 'error'))
      .finally(() => setCarregandoMeus(false));
  }, [aba, mes, showToast]);

  if (erro && !contexto) return <div style={{ padding: 32, color: '#b91c1c' }}>{erro}</div>;
  if (!contexto) return <div style={{ padding: 32, color: '#666' }}>Carregando...</div>;
  if (!contexto.habilitado && !contexto.podeGerenciar) {
    return <div style={{ padding: 32, color: '#666' }}>O Apontamento não está liberado para o seu usuário. Fale com o administrador.</div>;
  }

  const abas: [Aba, string][] = [
    ...(contexto.habilitado ? [['marcar', 'Marcar ponto'], ['minhas', 'Minhas marcações']] as [Aba, string][] : []),
    ...(contexto.podeGerenciar ? [['equipe', 'Equipe (ajustes)']] as [Aba, string][] : []),
  ];

  return (
    <div className="monitoramento-container">
      <div className="monitoramento-header">
        <div className="monitoramento-title-group">
          <h1>Apontamento</h1>
          <p>Marcação de ponto pelo computador dos cooperados da sede. Ajustes só pelo gestor da área, Raquel ou Edilaine.</p>
        </div>
      </div>

      <div className="monitoramento-tabs-nav">
        {abas.map(([id, rotulo]) => (
          <button key={id} type="button" className={`monitoramento-tab-btn ${aba === id ? 'active' : ''}`} onClick={() => setAba(id)}>{rotulo}</button>
        ))}
      </div>

      {aba === 'marcar' && contexto.habilitado && <MarcarPonto contexto={contexto} onMarcado={carregarContexto} />}

      {aba === 'minhas' && contexto.habilitado && (
        <div className="monitoramento-table-card">
          <div className="table-card-header" style={{ alignItems: 'center' }}>
            <div>
              <h3 className="table-card-title" style={{ margin: 0 }}>Minhas marcações</h3>
              <div style={{ fontSize: 12, color: '#64748b' }}>Somente visualização. Para corrigir um dia, fale com o gestor da área.</div>
            </div>
            <SeletorMes mes={mes} onChange={setMes} />
          </div>
          <TabelaMes mes={meus} carregando={carregandoMeus} />
        </div>
      )}

      {aba === 'equipe' && contexto.podeGerenciar && <Equipe />}
    </div>
  );
};

export default ApontamentoInterno;
