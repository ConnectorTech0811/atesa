import React, { useCallback, useEffect, useMemo, useState } from 'react';
import './MonitoramentoAjuste.css';
import { useToast } from '../../../components/ToastContext';
import { useAuth } from '../../../auth/AuthContext';
import { usePermissoes } from '../../../auth/PermissoesContext';
import { podeEditarApontamentos } from '../../../auth/acessoApontamentos';
import { dataLocalISO, formatarDataBR, parseDataHoraServidor } from '../../../utils/formatters';
import {
  AjusteDia,
  AlocacaoHorarioAjuste,
  DescontosVagaAjuste,
  ApontamentoDetalhado,
  CooperadoAjuste,
  EscalaDiaAjuste,
  StatusAjusteDia,
  aplicarAjusteDias,
  listarClientesApontamentos,
  listarCooperadosAjuste,
  listarStatusAjuste,
  listarTodosApontamentos,
  obterDiasAjuste,
  removerAjusteDias,
} from '../../../api/monitoramentoApi';
import { addDias, agruparJornadas, ehAjustado, horaDe, LinhaJornada, msDe } from './jornadaApontamentos';
import ModalEdicaoApontamento from './ModalEdicaoApontamento';

// ── Aba Ajuste (2026-12-03) ──────────────────────────────────────────────────
// Visão do mês por cooperado, um dia por linha, para ajustar vários dias (e vários cooperados) de uma vez:
// marca as datas, escolhe o status (folga, DSR, licença...) e aplica. A aba Apontamentos continua igual,
// para o monitoramento e a conferência dos registros.

const DIAS_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

type Situacao = 'ajustado' | 'normal' | 'editado' | 'incompleta' | 'sem_registro' | 'sem_escala';
type FiltroDia = 'todos' | 'com_registro' | 'ajustados' | 'sem_registro';

interface LinhaDia {
  data: string;
  jornada: LinhaJornada | null;
  extras: number; // outras jornadas no mesmo dia
  /** Última jornada do dia (a saída mostrada é a dela). */
  ultima: LinhaJornada | null;
  escalas: EscalaDiaAjuste[];
  ajuste: AjusteDia | null;
  totalMin: number | null;
  situacao: Situacao;
  previsto: HorarioPrevisto | null;
  excedenteMin: number | null;
  atrasoMin: number | null;
}

/** Horário cadastrado do dia: plantão da escala ou, sem plantão, o horário da vaga na alocação. */
interface HorarioPrevisto { texto: string; minutos: number; origem: 'escala' | 'vaga' }

const iniciais = (nome: string) => nome.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
const fmtMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

function diasDoMes(competencia: string): string[] {
  const [a, m] = competencia.split('-').map(Number);
  const total = new Date(a, m, 0).getDate();
  return Array.from({ length: total }, (_, i) => `${competencia}-${String(i + 1).padStart(2, '0')}`);
}

function totalTrabalhado(j: LinhaJornada): number | null {
  if (!j.entrada || !j.saida) return null;
  let min = (msDe(j.saida) - msDe(j.entrada)) / 60000;
  for (const r of j.refeicoes) if (r.ini && r.fim) min -= (msDe(r.fim) - msDe(r.ini)) / 60000;
  return Math.max(0, Math.round(min));
}

const MIN_DIA = 1440;

/** "HH:MM" → minutos do dia. */
function horaMin(h: string | null | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(h ?? '').trim());
  if (!m || +m[1] > 23 || +m[2] > 59) return null;
  return +m[1] * 60 + +m[2];
}

/** Horário da vaga em texto livre ("07:00 às 19:00", "19h - 07h"): mesma leitura da apuração de jornadas. */
function lerHorarioVaga(texto: string | null | undefined): { ini: number; fim: number } | null {
  const ler = (re: RegExp) => Array.from(String(texto ?? '').matchAll(re))
    .map((m) => ({ hh: +m[1], mm: +(m[2] || 0) }))
    .filter((h) => h.hh <= 23 && h.mm <= 59);
  let horas = ler(/(\d{1,2})\s*:\s*(\d{2})/g);
  if (horas.length < 2) horas = ler(/(\d{1,2})\s*(?::|h)\s*(\d{2})?/gi);
  if (horas.length < 2) return null;
  return { ini: horas[0].hh * 60 + horas[0].mm, fim: horas[1].hh * 60 + horas[1].mm };
}

const duracao = (ini: number, fim: number) => (fim <= ini ? fim + MIN_DIA : fim) - ini;

/** Tempo de refeição/pausa que a vaga desconta do horário cadastrado (null = vaga sem esse parâmetro). */
function descontoVaga(v: DescontosVagaAjuste): number | null {
  if (v.desconta_refeicao == null && v.desconta_pausa == null) return null;
  return (Number(v.desconta_refeicao) ? Number(v.tempo_refeicao) || 0 : 0) + (Number(v.desconta_pausa) ? Number(v.tempo_pausa) || 0 : 0);
}

const minutosRefeicaoRegistrada = (j: LinhaJornada) =>
  j.refeicoes.reduce((s, r) => s + (r.ini && r.fim ? Math.max(0, (msDe(r.fim) - msDe(r.ini)) / 60000) : 0), 0);

function horarioPrevisto(data: string, escalasDia: EscalaDiaAjuste[], alocacoes: AlocacaoHorarioAjuste[], jornada: LinhaJornada | null): HorarioPrevisto | null {
  // Sem parâmetro de intervalo na vaga, o intervalo registrado no App faz parte do horário cadastrado
  const intervalo = (v: DescontosVagaAjuste | null) => {
    const d = v ? descontoVaga(v) : null;
    return d ?? (jornada ? Math.round(minutosRefeicaoRegistrada(jornada)) : 0);
  };
  const plantoes = escalasDia
    .map((e) => ({ e, ini: horaMin(e.hora_inicio), fim: horaMin(e.hora_fim) }))
    .filter((p): p is { e: EscalaDiaAjuste; ini: number; fim: number } => p.ini != null && p.fim != null);
  if (plantoes.length) {
    const bruto = plantoes.reduce((s, p) => s + duracao(p.ini, p.fim), 0);
    return { texto: plantoes.map((p) => `${p.e.hora_inicio}–${p.e.hora_fim}`).join(', '), minutos: Math.max(0, bruto - intervalo(plantoes[0].e)), origem: 'escala' };
  }
  for (const a of alocacoes) {
    if ((a.data_inicio && a.data_inicio > data) || (a.data_fim && a.data_fim < data)) continue;
    const h = lerHorarioVaga(a.horario);
    if (!h) continue;
    return { texto: `${fmtMin(h.ini)}–${fmtMin(h.fim)}`, minutos: Math.max(0, duracao(h.ini, h.fim) - intervalo(a)), origem: 'vaga' };
  }
  return null;
}

const ROTULO_SITUACAO: Record<Exclude<Situacao, 'ajustado'>, { texto: string; classe: string }> = {
  normal: { texto: 'Normal', classe: 'aj-sit-normal' },
  editado: { texto: 'Horário ajustado', classe: 'aj-sit-editado' },
  incompleta: { texto: 'Incompleta', classe: 'aj-sit-incompleta' },
  sem_registro: { texto: 'Sem registro', classe: 'aj-sit-sem' },
  sem_escala: { texto: '—', classe: 'aj-sit-vazio' },
};

export const MonitoramentoAjuste: React.FC = () => {
  const { showToast } = useToast();
  const { usuario } = useAuth();
  const { temPermissao } = usePermissoes();
  const podeEditar = podeEditarApontamentos(usuario?.perfil, temPermissao);
  const hoje = dataLocalISO();

  const [competencia, setCompetencia] = useState(hoje.slice(0, 7));
  const [clientes, setClientes] = useState<{ id: number; nome_empresa: string }[]>([]);
  const [empresaId, setEmpresaId] = useState<number | ''>('');
  const [busca, setBusca] = useState('');
  const [statusOpcoes, setStatusOpcoes] = useState<StatusAjusteDia[]>([]);

  const [cooperados, setCooperados] = useState<CooperadoAjuste[]>([]);
  const [carregandoCoops, setCarregandoCoops] = useState(false);
  const [marcados, setMarcados] = useState<Set<number>>(new Set());
  const [focoId, setFocoId] = useState<number | null>(null);

  const [apontamentos, setApontamentos] = useState<ApontamentoDetalhado[]>([]);
  const [ajustes, setAjustes] = useState<AjusteDia[]>([]);
  const [escalas, setEscalas] = useState<EscalaDiaAjuste[]>([]);
  const [alocacoes, setAlocacoes] = useState<AlocacaoHorarioAjuste[]>([]);
  const [carregandoDias, setCarregandoDias] = useState(false);
  const [filtroDia, setFiltroDia] = useState<FiltroDia>('todos');
  const [datasSel, setDatasSel] = useState<Set<string>>(new Set());

  const [statusLote, setStatusLote] = useState('');
  const [obsLote, setObsLote] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [edicao, setEdicao] = useState<LinhaJornada | null>(null);

  useEffect(() => {
    listarClientesApontamentos().then(setClientes).catch(() => setClientes([]));
    listarStatusAjuste().then(setStatusOpcoes).catch(() => setStatusOpcoes([]));
  }, []);

  // Lista lateral (com atraso na busca)
  useEffect(() => {
    let cancelado = false;
    const t = setTimeout(async () => {
      setCarregandoCoops(true);
      try {
        const lista = await listarCooperadosAjuste({ competencia, empresaId, busca: busca.trim() || undefined });
        if (cancelado) return;
        setCooperados(lista);
        setFocoId((atual) => (atual && lista.some((c) => c.id === atual) ? atual : lista[0]?.id ?? null));
        setMarcados((prev) => new Set([...prev].filter((id) => lista.some((c) => c.id === id))));
      } catch (e: any) {
        if (!cancelado) { setCooperados([]); showToast(e?.message || 'Erro ao carregar os cooperados.', 'error'); }
      } finally {
        if (!cancelado) setCarregandoCoops(false);
      }
    }, 300);
    return () => { cancelado = true; clearTimeout(t); };
  }, [competencia, empresaId, busca]); // eslint-disable-line react-hooks/exhaustive-deps

  const dias = useMemo(() => diasDoMes(competencia), [competencia]);

  const carregarDias = useCallback(async () => {
    if (!focoId) { setApontamentos([]); setAjustes([]); setEscalas([]); setAlocacoes([]); return; }
    setCarregandoDias(true);
    try {
      const [aps, info] = await Promise.all([
        // Um dia a mais no fim: plantão que vira a noite fica na data da entrada
        listarTodosApontamentos({ candidatoId: focoId, dataInicio: dias[0], dataFim: addDias(dias[dias.length - 1], 1), limite: 2000 }),
        obterDiasAjuste(focoId, competencia),
      ]);
      setApontamentos(aps);
      setAjustes(info.ajustes);
      setEscalas(info.escalas);
      setAlocacoes(info.alocacoes ?? []);
    } catch (e: any) {
      showToast(e?.message || 'Erro ao carregar os dias do cooperado.', 'error');
    } finally {
      setCarregandoDias(false);
    }
  }, [focoId, competencia, dias]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { carregarDias(); setDatasSel(new Set()); }, [carregarDias]);

  const linhas: LinhaDia[] = useMemo(() => {
    const porDia = new Map<string, LinhaJornada[]>();
    for (const j of agruparJornadas(apontamentos)) {
      if (!porDia.has(j.data)) porDia.set(j.data, []);
      porDia.get(j.data)!.push(j);
    }
    const ajustePorDia = new Map(ajustes.map((a) => [a.data, a]));
    return dias.map((data) => {
      const js = (porDia.get(data) ?? []).sort((a, b) => msDe(a.entrada ?? a.batidas[0]) - msDe(b.entrada ?? b.batidas[0]));
      const jornada = js.find((j) => j.entrada) ?? js[0] ?? null;
      const escalasDia = escalas.filter((e) => e.data === data);
      const ajuste = ajustePorDia.get(data) ?? null;
      let situacao: Situacao;
      if (ajuste) situacao = 'ajustado';
      else if (jornada && jornada.entrada && jornada.saida) situacao = jornada.batidas.some(ehAjustado) ? 'editado' : 'normal';
      else if (jornada) situacao = 'incompleta';
      else if (escalasDia.length && data < hoje) situacao = 'sem_registro';
      else situacao = 'sem_escala';
      // Dobra/plantões seguidos: o total do dia soma todas as jornadas (não só a primeira)
      const totais = js.map(totalTrabalhado).filter((t): t is number => t != null);
      const totalMin = totais.length ? totais.reduce((a, b) => a + b, 0) : (jornada ? totalTrabalhado(jornada) : null);
      const ultima = [...js].reverse().find((j) => j.saida) ?? jornada;
      const previsto = horarioPrevisto(data, escalasDia, alocacoes, jornada);
      // Regra do cliente (2026-12-14): o que passar do horário cadastrado é excedente; o que ficar abaixo, atraso
      const dif = totalMin != null && previsto ? totalMin - previsto.minutos : null;
      return {
        data, jornada, ultima, extras: Math.max(0, js.length - 1), escalas: escalasDia, ajuste, totalMin, situacao, previsto,
        excedenteMin: dif == null ? null : Math.max(0, dif),
        atrasoMin: dif == null ? null : Math.max(0, -dif),
      };
    });
  }, [apontamentos, ajustes, escalas, alocacoes, dias, hoje]);

  const resumo = useMemo(() => !focoId ? { registros: 0, normais: 0, ajustados: 0, semRegistro: 0 } : ({
    registros: linhas.filter((l) => l.jornada).length,
    normais: linhas.filter((l) => l.situacao === 'normal' || l.situacao === 'editado').length,
    ajustados: linhas.filter((l) => l.situacao === 'ajustado').length,
    semRegistro: linhas.filter((l) => l.situacao === 'sem_registro' || l.situacao === 'incompleta').length,
  }), [linhas, focoId]);

  const linhasVisiveis = linhas.filter((l) => {
    if (filtroDia === 'com_registro') return !!l.jornada;
    if (filtroDia === 'ajustados') return l.situacao === 'ajustado';
    if (filtroDia === 'sem_registro') return l.situacao === 'sem_registro' || l.situacao === 'incompleta';
    return true;
  });

  const foco = cooperados.find((c) => c.id === focoId) ?? null;
  // O ajuste vale sempre para o cooperado aberto na tela, mais os marcados à esquerda (2026-12-09).
  // Antes, havendo marcado, valia só para os marcados: a Supervisão via um cooperado e gravava em outro.
  const alvos = [...new Set([...(focoId ? [focoId] : []), ...marcados])];
  const nomeDe = (id: number) => cooperados.find((c) => c.id === id)?.nome ?? `#${id}`;
  const nomesAlvos = alvos.length <= 3 ? alvos.map(nomeDe).join(', ') : `${nomeDe(alvos[0])} e mais ${alvos.length - 1} cooperado(s)`;
  /**
   * Dia sem nenhuma batida (2026-12-08): jornada vazia para o modal lançar os horários.
   * A alocação vem do plantão do dia na escala ou, sem plantão, do primeiro plantão do mês.
   */
  const jornadaVazia = (l: LinhaDia): LinhaJornada | null => {
    if (!foco) return null;
    const esc = l.escalas.find((e) => e.alocacao_id) ?? escalas.find((e) => e.alocacao_id) ?? l.escalas[0] ?? null;
    const referencia = {
      id: 0, candidato_id: foco.id, candidato_nome: foco.nome, candidato_matricula: foco.matricula ?? undefined,
      alocacao_id: esc?.alocacao_id ?? null, vaga_id: null,
      empresa_nome: esc?.nome_empresa ?? (foco.clientes && !foco.clientes.includes(',') ? foco.clientes : null),
      data_referencia: l.data, tipo_evento: '', timestamp_dispositivo: `${l.data} 00:00:00`, timestamp_servidor: '',
      status: 'normal', ajustado: 0,
    } as ApontamentoDetalhado;
    return {
      chave: `vazia-${foco.id}-${l.data}`, candidatoId: foco.id, data: l.data, referencia,
      deslocamento: null, entrada: null, refeicoes: [], pausas: [], saida: null, batidas: [],
    };
  };
  const rotuloStatus = (v: string) => statusOpcoes.find((s) => s.valor === v)?.rotulo ?? v;

  const alternarMarcado = (id: number) => setMarcados((prev) => {
    const n = new Set(prev);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });
  const alternarData = (d: string) => setDatasSel((prev) => {
    const n = new Set(prev);
    if (n.has(d)) n.delete(d); else n.add(d);
    return n;
  });
  const todasVisiveisMarcadas = linhasVisiveis.length > 0 && linhasVisiveis.every((l) => datasSel.has(l.data));

  const recarregarTudo = async () => {
    await carregarDias();
    try { setCooperados(await listarCooperadosAjuste({ competencia, empresaId, busca: busca.trim() || undefined })); } catch { /* mantém a lista */ }
  };

  const aplicar = async () => {
    if (!statusLote) { showToast('Selecione o status do ajuste.', 'warning'); return; }
    if (!datasSel.size || !alvos.length) return;
    const total = datasSel.size * alvos.length;
    if (!window.confirm(`Aplicar "${rotuloStatus(statusLote)}" em ${datasSel.size} dia(s) para ${nomesAlvos} (${total} lançamento(s))?`)) return;
    setSalvando(true);
    try {
      await aplicarAjusteDias({ candidatoIds: alvos, datas: [...datasSel].sort(), status: statusLote, observacao: obsLote.trim() || undefined });
      showToast(`Ajuste aplicado em ${total} dia(s).`, 'success');
      setDatasSel(new Set());
      setObsLote('');
      await recarregarTudo();
    } catch (e: any) {
      showToast(e?.message || 'Erro ao aplicar o ajuste.', 'error');
    } finally {
      setSalvando(false);
    }
  };

  const remover = async () => {
    if (!datasSel.size || !alvos.length) return;
    if (!window.confirm(`Remover o status de ${datasSel.size} dia(s) para ${nomesAlvos}? Os dias voltam a ser avaliados pelos apontamentos.`)) return;
    setSalvando(true);
    try {
      const r = await removerAjusteDias({ candidatoIds: alvos, datas: [...datasSel].sort() });
      showToast(r.removidos ? `${r.removidos} status removido(s).` : 'Nenhum dos dias selecionados tinha status.', r.removidos ? 'success' : 'warning');
      setDatasSel(new Set());
      await recarregarTudo();
    } catch (e: any) {
      showToast(e?.message || 'Erro ao remover o ajuste.', 'error');
    } finally {
      setSalvando(false);
    }
  };

  const [anoSel, mesSel] = competencia.split('-').map(Number);
  const mudarMes = (delta: number) => {
    const d = new Date(anoSel, mesSel - 1 + delta, 1);
    setCompetencia(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };

  return (
    <div className="aj-container">
      {/* ── Coluna dos cooperados ── */}
      <aside className="aj-lateral">
        <div className="aj-lateral-cab">
          <h3>Cooperados</h3>
          <span className="aj-contador">{cooperados.length}</span>
        </div>
        <input className="aj-input" placeholder="Buscar cooperado..." value={busca} onChange={(e) => setBusca(e.target.value)} />
        <select className="aj-input" value={empresaId} onChange={(e) => setEmpresaId(e.target.value ? Number(e.target.value) : '')}>
          <option value="">Todos os clientes</option>
          {clientes.map((c) => <option key={c.id} value={c.id}>{c.nome_empresa}</option>)}
        </select>
        {marcados.size > 0 && (
          <div className="aj-marcados">
            {marcados.size} marcado(s) para receber o mesmo ajuste do cooperado aberto
            <button type="button" onClick={() => setMarcados(new Set())}>limpar</button>
          </div>
        )}
        <div className="aj-lista">
          {carregandoCoops && cooperados.length === 0 ? (
            <div className="aj-vazio">Carregando...</div>
          ) : cooperados.length === 0 ? (
            <div className="aj-vazio">Nenhum cooperado alocado ou na escala de cliente da sua carteira neste mês.</div>
          ) : cooperados.map((c) => (
            <div key={c.id} className={`aj-coop ${c.id === focoId ? 'aj-coop-foco' : ''}`} onClick={() => setFocoId(c.id)}>
              <input
                type="checkbox"
                checked={marcados.has(c.id)}
                onClick={(e) => e.stopPropagation()}
                onChange={() => alternarMarcado(c.id)}
                aria-label={`Marcar ${c.nome} para o ajuste em massa`}
                title="Marcar para aplicar o mesmo ajuste a vários cooperados"
              />
              <span className="aj-avatar">{iniciais(c.nome)}</span>
              <span className="aj-coop-nome">
                {c.nome}
                <small>{c.matricula ? `Mat. ${c.matricula}` : ''}{c.clientes ? ` · ${c.clientes}` : ''}</small>
              </span>
              {c.dias_ajustados > 0 && <span className="aj-ponto" title={`${c.dias_ajustados} dia(s) com status no mês`} />}
            </div>
          ))}
        </div>
      </aside>

      {/* ── Mês do cooperado ── */}
      <section className="aj-principal">
        <div className="aj-cab">
          <div>
            <h2>{foco?.nome ?? 'Selecione um cooperado'}</h2>
            <p>Apontamentos · {MESES[mesSel - 1]} de {anoSel}{foco?.matricula ? ` · Mat. ${foco.matricula}` : ''}</p>
          </div>
          <div className="aj-mes">
            <button type="button" onClick={() => mudarMes(-1)} aria-label="Mês anterior">‹</button>
            <input type="month" value={competencia} onChange={(e) => e.target.value && setCompetencia(e.target.value)} aria-label="Mês" />
            <button type="button" onClick={() => mudarMes(1)} aria-label="Próximo mês">›</button>
          </div>
        </div>

        <div className="aj-cards">
          <div className="aj-card"><span>Dias com registro</span><strong>{resumo.registros}</strong></div>
          <div className="aj-card aj-card-ok"><span>Dias normais</span><strong>{resumo.normais}</strong></div>
          <div className="aj-card aj-card-ajuste"><span>Dias com status</span><strong>{resumo.ajustados}</strong></div>
          <div className="aj-card aj-card-alerta"><span>Sem registro / incompletos</span><strong>{resumo.semRegistro}</strong></div>
        </div>

        <div className="aj-filtros">
          {([['todos', 'Todos'], ['com_registro', 'Com registro'], ['ajustados', 'Com status'], ['sem_registro', 'Sem registro']] as [FiltroDia, string][]).map(([v, r]) => (
            <button key={v} type="button" className={`aj-chip ${filtroDia === v ? 'aj-chip-ativo' : ''}`} onClick={() => setFiltroDia(v)}>{r}</button>
          ))}
        </div>

        {podeEditar && datasSel.size > 0 && (
          <div className="aj-lote">
            <strong>
              {datasSel.size} dia(s) · {nomesAlvos}
            </strong>
            <select className="aj-input" value={statusLote} onChange={(e) => setStatusLote(e.target.value)} aria-label="Status do ajuste">
              <option value="">Status do ajuste...</option>
              {statusOpcoes.map((s) => <option key={s.valor} value={s.valor}>{s.rotulo}</option>)}
            </select>
            <input className="aj-input aj-input-obs" placeholder="Observação (opcional)" value={obsLote} onChange={(e) => setObsLote(e.target.value)} />
            <button type="button" className="aj-btn aj-btn-primario" onClick={aplicar} disabled={salvando || !statusLote}>
              {salvando ? 'Salvando...' : 'Aplicar'}
            </button>
            <button type="button" className="aj-btn" onClick={remover} disabled={salvando}>Remover status</button>
            <button type="button" className="aj-btn aj-btn-link" onClick={() => setDatasSel(new Set())}>Limpar seleção</button>
          </div>
        )}

        <div className="aj-tabela-wrap">
          <table className="aj-tabela">
            <thead>
              <tr>
                {podeEditar && (
                  <th style={{ width: 32 }}>
                    <input
                      type="checkbox"
                      aria-label="Selecionar todos os dias visíveis"
                      checked={todasVisiveisMarcadas}
                      onChange={(e) => setDatasSel((prev) => {
                        const n = new Set(prev);
                        linhasVisiveis.forEach((l) => (e.target.checked ? n.add(l.data) : n.delete(l.data)));
                        return n;
                      })}
                    />
                  </th>
                )}
                <th>Data</th><th>Dia</th><th>Escala</th><th>Entrada</th><th>Saída refeição</th><th>Volta refeição</th><th>Saída</th>
                <th>Total</th>
                <th title="Tempo trabalhado além do horário cadastrado (escala do dia ou horário da vaga)">Excedente</th>
                <th title="Tempo que faltou para completar o horário cadastrado (escala do dia ou horário da vaga)">Atraso</th>
                <th>Situação</th><th>Observação</th>{podeEditar && <th />}
              </tr>
            </thead>
            <tbody>
              {!foco ? (
                <tr><td colSpan={14} className="aj-vazio">Selecione um cooperado na lista.</td></tr>
              ) : carregandoDias && apontamentos.length === 0 && ajustes.length === 0 ? (
                <tr><td colSpan={14} className="aj-vazio">Carregando...</td></tr>
              ) : linhasVisiveis.length === 0 ? (
                <tr><td colSpan={14} className="aj-vazio">Nenhum dia neste filtro.</td></tr>
              ) : linhasVisiveis.map((l) => {
                const j = l.jornada;
                const ref = j?.refeicoes[0];
                const dow = new Date(`${l.data}T12:00:00`).getDay();
                const sit = l.situacao === 'ajustado' ? null : ROTULO_SITUACAO[l.situacao];
                return (
                  <tr key={l.data} className={`${datasSel.has(l.data) ? 'aj-linha-sel' : ''} ${dow === 0 || dow === 6 ? 'aj-linha-fds' : ''}`}>
                    {podeEditar && (
                      <td><input type="checkbox" checked={datasSel.has(l.data)} onChange={() => alternarData(l.data)} aria-label={`Selecionar ${formatarDataBR(l.data)}`} /></td>
                    )}
                    <td>{formatarDataBR(l.data)}</td>
                    <td>{DIAS_SEMANA[dow]}</td>
                    <td className="aj-sub aj-escala" title={l.previsto?.origem === 'vaga' ? 'Sem plantão na escala: horário cadastrado na vaga' : undefined}>
                      {l.escalas.length ? l.escalas.map((e, i) => <div key={i}>{`${e.hora_inicio}–${e.hora_fim}`}</div>)
                        : l.previsto ? <i>{l.previsto.texto}</i> : '—'}
                    </td>
                    <td>{j?.entrada ? horaDe(j.entrada) : '—'}</td>
                    <td>{ref?.ini ? horaDe(ref.ini) : '—'}</td>
                    <td>{ref?.fim ? horaDe(ref.fim) : '—'}</td>
                    <td title="(+1) = saída no dia seguinte">{(() => {
                      const u = l.ultima;
                      if (!u?.saida) return '—';
                      const d = parseDataHoraServidor(u.saida.timestamp_dispositivo);
                      const dataSaida = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                      const diaSeguinte = dataSaida > l.data;
                      return <>{horaDe(u.saida)}{diaSeguinte ? <small className="aj-sub"> (+1)</small> : null}</>;
                    })()}</td>
                    <td>{l.totalMin != null ? fmtMin(l.totalMin) : '—'}</td>
                    <td className={l.excedenteMin ? 'aj-excedente' : 'aj-sub'}>{l.excedenteMin != null ? fmtMin(l.excedenteMin) : '—'}</td>
                    <td className={l.atrasoMin ? 'aj-atraso' : 'aj-sub'}>{l.atrasoMin != null ? fmtMin(l.atrasoMin) : '—'}</td>
                    <td>
                      {l.ajuste ? (
                        <span className="aj-sit aj-sit-status" title={`Por ${l.ajuste.usuario_nome ?? '—'} em ${parseDataHoraServidor(l.ajuste.atualizado_em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}`}>
                          {rotuloStatus(l.ajuste.status)}
                        </span>
                      ) : sit && <span className={`aj-sit ${sit.classe}`}>{sit.texto}</span>}
                      {l.extras > 0 && <small className="aj-sub"> +{l.extras} jornada(s)</small>}
                    </td>
                    <td className="aj-obs">
                      {(() => {
                        const obs = l.ajuste?.observacao || (j?.batidas.find((b) => b.motivo_ajuste)?.motivo_ajuste ?? '');
                        return obs ? <span className="aj-obs-texto" title={obs}>{obs}</span> : <span className="aj-sub">—</span>;
                      })()}
                    </td>
                    {podeEditar && (
                      <td>
                        <button
                          type="button"
                          className="aj-icone"
                          title={j ? 'Editar os horários desta jornada' : 'Lançar os horários deste dia (sem registro do cooperado)'}
                          onClick={() => setEdicao(j ?? jornadaVazia(l))}
                        >
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" /></svg>
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="aj-rodape">
          Marque os dias para lançar o status no cooperado aberto. Para lançar o mesmo status em outros cooperados ao mesmo tempo, marque-os à esquerda.
          O lápis edita os horários da jornada, como na aba Apontamentos — e, em dia sem registro, lança os horários.
          Excedente e Atraso comparam o total do dia com o horário cadastrado — o plantão da escala ou, sem plantão, o horário da vaga (em itálico):
          o que passar entra como excedente; o que faltar, como atraso.
        </div>
      </section>

      {edicao && (
        <ModalEdicaoApontamento
          jornada={edicao}
          onClose={() => setEdicao(null)}
          onSuccess={() => { setEdicao(null); carregarDias(); }}
        />
      )}
    </div>
  );
};

export default MonitoramentoAjuste;
