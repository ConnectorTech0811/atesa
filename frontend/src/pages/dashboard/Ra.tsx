import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { IonButton } from '@ionic/react';
import {
  IconChart, IconUsers, IconBuilding, IconSearch, IconEdit,
  IconCheck, IconX, IconPlus, IconMail, IconPhone, IconPin,
  IconAlert, IconBell, IconFile, IconTrash,
} from '../../components/Icons';
import {
  Candidato, VagaRA, Alocacao, MetricasRA, NovoCandidato, TipoContratacao, StatusCandidato, HistoricoNota,
  obterMetricasRA, listarCandidatos, buscarCandidatos, cadastrarCandidato,
  atualizarCandidato, avaliarCandidato, aprovarPreCadastro, reprovarPreCadastro, inativarCandidato, reativarCandidato, removerCandidato, excluirCandidato,
  listarVagasRA, fecharVagaRA, fecharVagaComCandidatoEncontrado, listarAlocacoesPorVaga, alocarCandidato, encerrarAlocacao,
  verificarNomeCandidato, verificarCpfCandidato, verificarEmailCandidato, obterCandidato, listarHistoricoNotas,
} from '../../api/raApi';
import {
  listarAlertas, marcarAlertaLido, marcarTodosLidos, AlertaBeneficio,
  listarQualificacoesCatalogo, obterQualificacoesCandidato, criarQualificacaoCatalogo, QualificacaoCatalogo,
} from '../../api/beneficiosApi';
import { listarEmpresas, Empresa } from '../../api/empresasApi';
import { formatarCPF, formatarTelefone, formatarDataBR, dataHoje, validarCPF, formatarMoeda } from '../../utils/formatters';
import { useToast } from '../../components/ToastContext';
import { usePermissoes } from '../../auth/PermissoesContext';
import { useAuth } from '../../auth/AuthContext';

// ── Helpers ──────────────────────────────────────────────────────────────────

type Aba = 'dashboard' | 'candidatos' | 'vagas';

const COR_STATUS: Record<number, { bg: string; color: string; label: string }> = {
  0: { bg: '#fff8e1', color: '#e65100', label: 'Pré-cadastro' },
  1: { bg: '#e8f5e9', color: '#2e7d32', label: 'Aprovado' },
  2: { bg: '#f5f5f5', color: '#616161', label: 'Inativo' },
  3: { bg: '#ffebee', color: '#c62828', label: 'Reprovado' },
  4: { bg: '#ffebee', color: '#b71c1c', label: 'Desligado' },
};

const COR_TIPO: Record<TipoContratacao, { bg: string; color: string; label: string }> = {
  interno: { bg: '#ede7f6', color: '#512da8', label: 'Interno' },
  externo: { bg: '#e0f2f1', color: '#00695c', label: 'Externo' },
  hibrido: { bg: '#fff3e0', color: '#e65100', label: 'Híbrido' },
};

/** Status que fecha a vaga vinculando um candidato (pré-cadastro ou aprovado). */
export const STATUS_CANDIDATO_ENCONTRADO = 'Candidato Encontrado';

export const MOTIVOS_CANCELAMENTO_VAGA = [
  STATUS_CANDIDATO_ENCONTRADO,
  'Redução de demanda',
  'Encerramento de contrato',
  'Alteração operacional do cliente',
  'Cliente optou por outro prestador',
  'Redução de quadro',
] as const;

export const CATEGORIAS_QUALIFICACOES = [
  { key: 'PERFIL', label: 'PERFIL', cor: '#1d4ed8', bg: '#eff6ff', border: '#bfdbfe', icon: '👤' },
  { key: 'COMPLEXIDADE', label: 'COMPLEXIDADE', cor: '#b45309', bg: '#fffbeb', border: '#fde68a', icon: '🩺' },
  { key: 'EXPERIÊNCIA', label: 'EXPERIÊNCIA', cor: '#15803d', bg: '#f0fdf4', border: '#bbf7d0', icon: '🏥' },
  { key: 'DISPOSITIVOS', label: 'DISPOSITIVOS', cor: '#7e22ce', bg: '#faf5ff', border: '#e9d5ff', icon: '💉' },
] as const;

export function obterEstiloQualificacao(nomeOuCat?: string): { cor: string; bg: string; border: string; icon: string } {
  if (!nomeOuCat) return { cor: '#4b5563', bg: '#f3f4f6', border: '#e5e7eb', icon: '🏷️' };
  const str = nomeOuCat.toUpperCase();
  if (['ADULTO', 'RN', 'INFANTIL', 'GERIATRIA', 'PERFIL'].some(k => str.includes(k))) {
    return { cor: '#1d4ed8', bg: '#eff6ff', border: '#bfdbfe', icon: '👤' };
  }
  if (['ALTA', 'MÉDIA', 'MEDIA', 'BAIXA', 'COMPLEXIDADE'].some(k => str.includes(k))) {
    return { cor: '#b45309', bg: '#fffbeb', border: '#fde68a', icon: '🩺' };
  }
  if (['TQT', 'SNE', 'SNG', 'GTT', 'SVA', 'SVD', 'PICC', 'PORT-A-CATH', 'AVF', 'AVP', 'HIPODERMÓCLISE', 'VÁCUO', 'VACUO', 'BOMBA', 'COLOSTOMIA', 'BIPAP', 'DISPOSITIVOS'].some(k => str.includes(k))) {
    return { cor: '#7e22ce', bg: '#faf5ff', border: '#e9d5ff', icon: '💉' };
  }
  return { cor: '#15803d', bg: '#f0fdf4', border: '#bbf7d0', icon: '🏥' };
}

function podeVerCooperadoInterno(user: any) {
  if (!user) return false;
  if (user.perfil === 'administrador' || user.perfil === 'suporte') return true;
  const nome = (user.nome || '').toLowerCase();
  const email = (user.email || '').toLowerCase();
  return nome.includes('edilaine') || nome.includes('raquel') || email.includes('edilaine') || email.includes('raquel');
}

const CANDIDATO_VAZIO: NovoCandidato = {
  nome: '', cpf: '', email: '', telefone: '', whatsapp: '', cooperativa: 'ATESA', tipo_contratacao: 'externo', observacoes: '', latitude: '', longitude: '',
};

function formatarCpfInput(v: string) {
  const d = v.replace(/\D/g, '').slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

function OcupacaoBar({ ocupadas, total }: { ocupadas: number; total: number }) {
  const pct = total > 0 ? Math.min((ocupadas / total) * 100, 100) : 0;
  const cor = pct >= 100 ? '#c62828' : pct >= 80 ? '#e65100' : '#2e7d32';
  return (
    <div style={{ marginTop: 6 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#777', marginBottom: 3 }}>
        <span>{ocupadas}/{total} ocupadas</span>
        <span style={{ color: cor, fontWeight: 700 }}>{Math.round(pct)}%</span>
      </div>
      <div style={{ height: 6, background: '#eee', borderRadius: 4, overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: cor, borderRadius: 4, transition: 'width 0.3s' }} />
      </div>
    </div>
  );
}

// ── Componente principal ──────────────────────────────────────────────────────

const Ra: React.FC = () => {
  const { showToast } = useToast();
  const { temPermissao } = usePermissoes();
  const { usuario } = useAuth();
  // Só Administrador: 'ra.candidatos_excluir' e 'admin' não existem em Permissões e Grupos e temPermissao
  // devolve true para chave ausente, o que mostrava "Excluir permanentemente" a todos (2026-12-01)
  const ehAdmin = usuario?.perfil === 'administrador';
  const podeAvaliarStatus = usuario?.perfil === 'administrador' || temPermissao('ra.candidatos_avaliar');
  // Central de notificações (alertas): mesma liberação do servidor
  const podeVerAlertas = temPermissao('ra') || temPermissao('beneficios.alertas');
  const podeEditarNotaAprovado = podeAvaliarStatus;
  const formCandRef = useRef<HTMLDivElement | null>(null);
  const [aba, setAba] = useState<Aba>('dashboard');
  const [erro, setErro] = useState('');

  // ── Dashboard ──────────────────────────────────────────────────────────────
  const [metricas, setMetricas] = useState<MetricasRA | null>(null);
  const [carregandoMetricas, setCarregandoMetricas] = useState(true);

  type FiltroDash = 'total' | 'pre_cadastro' | 'ativos' | 'reprovados' | 'inativos' | 'desligados' | 'alocacoes' | 'alocados';
  const [filtroDash, setFiltroDash] = useState<FiltroDash | null>(null);
  const [candidatosDash, setCandidatosDash] = useState<Candidato[]>([]);
  const [carregandoDash, setCarregandoDash] = useState(false);

  // ── Candidatos ─────────────────────────────────────────────────────────────
  const [candidatos, setCandidatos] = useState<Candidato[]>([]);
  const [carregandoCand, setCarregandoCand] = useState(false);
  const [filtroCandStatus, setFiltroCandStatus] = useState('');
  const [filtroCandTipo, setFiltroCandTipo] = useState('');
  const [filtroCandBusca, setFiltroCandBusca] = useState('');
  const [showFormCand, setShowFormCand] = useState(false);
  const [editandoCand, setEditandoCand] = useState<Candidato | null>(null);
  const [formCand, setFormCand] = useState<NovoCandidato>(CANDIDATO_VAZIO);
  const [salvandoCand, setSalvandoCand] = useState(false);
  const [erroForm, setErroForm] = useState('');

  // Qualificações no formulário de Cooperado
  const [catalogoQual, setCatalogoQual] = useState<QualificacaoCatalogo[]>([]);
  const [qualSelecionadas, setQualSelecionadas] = useState<number[]>([]);
  const [novaQual, setNovaQual] = useState('');
  const [salvandoNovaQual, setSalvandoNovaQual] = useState(false);

  // Modal de aprovação de pré-cadastro
  const [modalAprovarPre, setModalAprovarPre] = useState<{
    aberto: boolean;
    candidato: Candidato | null;
    observacao: string;
    salvando: boolean;
  }>({
    aberto: false,
    candidato: null,
    observacao: '',
    salvando: false,
  });

  // Modal de reprovação de pré-cadastro
  const [modalReprovarPre, setModalReprovarPre] = useState<{
    aberto: boolean;
    candidato: Candidato | null;
    motivo: string;
    salvando: boolean;
  }>({
    aberto: false,
    candidato: null,
    motivo: '',
    salvando: false,
  });

  // Modal de avaliação (nota da prova 0.0 a 10.0)
  const [modalAvaliacao, setModalAvaliacao] = useState<{
    aberto: boolean;
    candidato: Candidato | null;
    nota: string;
    observacao: string;
    salvando: boolean;
    historico: HistoricoNota[];
    carregandoHistorico: boolean;
  }>({
    aberto: false,
    candidato: null,
    nota: '',
    observacao: '',
    salvando: false,
    historico: [],
    carregandoHistorico: false,
  });

  // Modal de inativação
  const [modalInativar, setModalInativar] = useState<{
    aberto: boolean;
    candidato: Candidato | null;
    motivo: string;
    salvando: boolean;
  }>({
    aberto: false,
    candidato: null,
    motivo: '',
    salvando: false,
  });

  // Modal de exclusão definitiva (apenas Administrador)
  const [modalExcluir, setModalExcluir] = useState<{
    aberto: boolean;
    candidato: Candidato | null;
    salvando: boolean;
  }>({
    aberto: false,
    candidato: null,
    salvando: false,
  });

  // Verificação de duplicatas no formulário
  const [nomesParecidos, setNomesParecidos] = useState<{ id: number; nome: string; cpf: string; matricula: string | null; status: StatusCandidato }[]>([]);
  const [cpfDuplicado, setCpfDuplicado] = useState<{ nome: string; matricula?: string | null; tipo: 'cooperado' | 'usuario'; perfil?: string } | null>(null);
  const [cpfInvalido, setCpfInvalido] = useState(false);
  const [emailDuplicado, setEmailDuplicado] = useState<{ nome: string; matricula?: string | null; tipo: 'cooperado' | 'usuario'; perfil?: string } | null>(null);
  const [emailInvalido, setEmailInvalido] = useState(false);
  const nomeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cpfTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const emailTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Alertas e Notificações de Documentos / Sistema ────────────────────────
  const [alertasPendentes, setAlertasPendentes] = useState<AlertaBeneficio[]>([]);
  const [carregandoAlertas, setCarregandoAlertas] = useState(false);
  const [showModalNotificacoes, setShowModalNotificacoes] = useState(false);

  const carregarAlertasPendentes = useCallback(async () => {
    if (!podeVerAlertas) { setAlertasPendentes([]); return; }
    setCarregandoAlertas(true);
    try {
      const lista = await listarAlertas({ lido: 0 });
      setAlertasPendentes(lista.filter((a) => a.lido === 0));
    } catch {
      /* silencioso */
    } finally {
      setCarregandoAlertas(false);
    }
  }, [podeVerAlertas]);

  const handleMarcarAlertaLido = async (alertaId: number) => {
    try {
      await marcarAlertaLido(alertaId);
      setAlertasPendentes((prev) => prev.filter((a) => a.id !== alertaId));
      showToast('Notificação marcada como lida.', 'success');
    } catch {
      showToast('Erro ao marcar notificação.', 'error');
    }
  };

  const handleMarcarTodosAlertasLidos = async () => {
    try {
      await marcarTodosLidos();
      setAlertasPendentes([]);
      showToast('Todas as notificações foram marcadas como lidas.', 'success');
    } catch {
      showToast('Erro ao marcar notificações.', 'error');
    }
  };

  const visualizarAlerta = (alerta: AlertaBeneficio) => {
    setShowModalNotificacoes(false);
    setAba('candidatos');
    if (alerta.candidato_nome) {
      setFiltroCandBusca(alerta.candidato_nome);
    }
  };

  // ── Vagas / Alocação ───────────────────────────────────────────────────────
  const [vagas, setVagas] = useState<VagaRA[]>([]);
  const [carregandoVagas, setCarregandoVagas] = useState(false);
  const [empresasTomadores, setEmpresasTomadores] = useState<Empresa[]>([]);
  const [filtroVagaCargo, setFiltroVagaCargo] = useState('');
  const [filtroVagaTomador, setFiltroVagaTomador] = useState('');
  const [filtroVagaStatus, setFiltroVagaStatus] = useState<'abertas' | 'fechadas' | 'todas'>('abertas');
  const [vagaSel, setVagaSel] = useState<VagaRA | null>(null);
  const [alocacoes, setAlocacoes] = useState<Alocacao[]>([]);
  const [carregandoAloc, setCarregandoAloc] = useState(false);

  // Modal fechar vaga → "Candidato Encontrado": busca e vínculo do candidato
  type CandidatoBusca = Pick<Candidato, 'id' | 'nome' | 'cpf' | 'matricula' | 'status'>;
  const [buscaCandEncontrado, setBuscaCandEncontrado] = useState('');
  const [resultadosCandEncontrado, setResultadosCandEncontrado] = useState<CandidatoBusca[]>([]);
  const [buscandoCandEncontrado, setBuscandoCandEncontrado] = useState(false);
  const [candEncontrado, setCandEncontrado] = useState<CandidatoBusca | null>(null);
  const [inicioCandEncontrado, setInicioCandEncontrado] = useState(dataHoje());

  // Modal fechar / reabrir vaga
  const [modalFecharVaga, setModalFecharVaga] = useState<{
    aberto: boolean;
    vaga: VagaRA | null;
    ativa: boolean;
    statusCancelamento: string;
    motivo: string;
    salvando: boolean;
  }>({
    aberto: false,
    vaga: null,
    ativa: false,
    statusCancelamento: '',
    motivo: '',
    salvando: false,
  });

  // Qualificações agrupadas pelas 4 categorias oficiais
  const qualificacoesAgrupadas = useMemo(() => {
    const grupos: Record<string, QualificacaoCatalogo[]> = {
      'PERFIL': [],
      'COMPLEXIDADE': [],
      'EXPERIÊNCIA': [],
      'DISPOSITIVOS': [],
      'OUTROS': [],
    };
    for (const q of catalogoQual) {
      const cat = (q.categoria || '').toUpperCase();
      if (grupos[cat]) {
        grupos[cat].push(q);
      } else {
        const estilo = obterEstiloQualificacao(q.nome);
        if (estilo.icon === '👤') grupos['PERFIL'].push(q);
        else if (estilo.icon === '🩺') grupos['COMPLEXIDADE'].push(q);
        else if (estilo.icon === '💉') grupos['DISPOSITIVOS'].push(q);
        else grupos['EXPERIÊNCIA'].push(q);
      }
    }
    return grupos;
  }, [catalogoQual]);

  // Modal de alocação
  const [showModalAlocar, setShowModalAlocar] = useState(false);
  const [buscaAlocar, setBuscaAlocar] = useState('');
  const [resultadosBusca, setResultadosBusca] = useState<Candidato[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [candAlocar, setCandAlocar] = useState<Pick<Candidato, 'id' | 'nome' | 'cpf' | 'matricula' | 'qualificacoes'> | null>(null);
  const [dataInicioAlocar, setDataInicioAlocar] = useState(dataHoje());
  const [obsAlocar, setObsAlocar] = useState('');
  const [alocando, setAlocando] = useState(false);
  const [erroAlocar, setErroAlocar] = useState('');

  // ── Carregamento ───────────────────────────────────────────────────────────

  const carregarMetricas = useCallback(async () => {
    setCarregandoMetricas(true);
    try {
      const m = await obterMetricasRA();
      setMetricas(m);
    } catch (e) { setErro(e instanceof Error && e.message ? `Erro ao carregar métricas: ${e.message}` : 'Erro ao carregar métricas.'); }
    finally { setCarregandoMetricas(false); }
  }, []);

  const aplicarFiltroDash = useCallback(async (novo: FiltroDash | null) => {
    const proximo = filtroDash === novo ? null : novo;
    setFiltroDash(proximo);
    if (!proximo) { setCandidatosDash([]); return; }
    setCarregandoDash(true);
    try {
      const status = proximo === 'pre_cadastro' ? '0'
        : proximo === 'reprovados' ? '3'
          : proximo === 'inativos' ? '2'
            : proximo === 'desligados' ? '4'
              : proximo === 'total' ? ''
                : '1'; // ativos, alocacoes, alocados
      const lista = await listarCandidatos({ status });
      const filtrados = (proximo === 'alocacoes' || proximo === 'alocados')
        ? lista.filter((c) => c.alocacoes_ativas > 0)
        : lista;
      setCandidatosDash(filtrados);
    } catch (e) { setErro(e instanceof Error && e.message ? `Erro ao carregar lista: ${e.message}` : 'Erro ao carregar lista.'); }
    finally { setCarregandoDash(false); }
  }, [filtroDash]);

  const carregarCandidatos = useCallback(async () => {
    setCarregandoCand(true);
    try {
      const lista = await listarCandidatos({
        status: filtroCandStatus,
        tipo_contratacao: filtroCandTipo,
        busca: filtroCandBusca,
      });
      setCandidatos(lista);
    } catch (e) { setErro(e instanceof Error && e.message ? `Erro ao carregar candidatos: ${e.message}` : 'Erro ao carregar candidatos.'); }
    finally { setCarregandoCand(false); }
  }, [filtroCandStatus, filtroCandTipo, filtroCandBusca]);

  const carregarTomadores = useCallback(async () => {
    try {
      const emps = await listarEmpresas();
      setEmpresasTomadores(emps);
    } catch { /* silencioso */ }
  }, []);

  const carregarVagas = useCallback(async () => {
    setCarregandoVagas(true);
    setErro('');
    try {
      const lista = await listarVagasRA({
        cargo: filtroVagaCargo,
        tomador: filtroVagaTomador,
        status: filtroVagaStatus,
      });
      setVagas(lista);
      setVagaSel((prev) => {
        if (!prev) return lista[0] ?? null;
        const atualizada = lista.find((x) => x.id === prev.id);
        return atualizada ?? lista[0] ?? null;
      });
    } catch (e) { setErro(e instanceof Error && e.message ? `Erro ao carregar vagas: ${e.message}` : 'Erro ao carregar vagas.'); }
    finally { setCarregandoVagas(false); }
  }, [filtroVagaCargo, filtroVagaTomador, filtroVagaStatus]);

  const candidatoEncontradoSelecionado = !modalFecharVaga.ativa && modalFecharVaga.statusCancelamento === STATUS_CANDIDATO_ENCONTRADO;

  // Limpa a busca do candidato ao abrir/fechar o modal ou trocar o status.
  useEffect(() => {
    setBuscaCandEncontrado('');
    setResultadosCandEncontrado([]);
    setCandEncontrado(null);
    setInicioCandEncontrado(dataHoje());
  }, [modalFecharVaga.aberto, modalFecharVaga.statusCancelamento]);

  useEffect(() => {
    if (!candidatoEncontradoSelecionado || buscaCandEncontrado.trim().length < 2) { setResultadosCandEncontrado([]); return; }
    let cancelado = false;
    const timer = setTimeout(async () => {
      setBuscandoCandEncontrado(true);
      try {
        const r = await buscarCandidatos(buscaCandEncontrado.trim(), [0, 1]);
        if (!cancelado) setResultadosCandEncontrado(r);
      } catch {
        if (!cancelado) setResultadosCandEncontrado([]);
      } finally {
        if (!cancelado) setBuscandoCandEncontrado(false);
      }
    }, 300);
    return () => { cancelado = true; clearTimeout(timer); };
  }, [buscaCandEncontrado, candidatoEncontradoSelecionado]);

  const handleConfirmarFecharVaga = async () => {
    if (!modalFecharVaga.vaga) return;
    if (!modalFecharVaga.ativa && !modalFecharVaga.statusCancelamento) {
      showToast('Por favor, selecione o STATUS DA VAGA CANCELADA.', 'warning');
      return;
    }
    if (candidatoEncontradoSelecionado && !candEncontrado) {
      showToast('Selecione o candidato encontrado para vincular à vaga.', 'warning');
      return;
    }
    if (candidatoEncontradoSelecionado && !inicioCandEncontrado) {
      showToast('Informe a data de início do candidato na vaga.', 'warning');
      return;
    }
    setModalFecharVaga((prev) => ({ ...prev, salvando: true }));
    try {
      if (candidatoEncontradoSelecionado && candEncontrado) {
        const vagaId = modalFecharVaga.vaga.id;
        await fecharVagaComCandidatoEncontrado(vagaId, {
          candidatoId: candEncontrado.id,
          dataInicio: inicioCandEncontrado,
          motivo: `${STATUS_CANDIDATO_ENCONTRADO}${modalFecharVaga.motivo.trim() ? ` — ${modalFecharVaga.motivo.trim()}` : ''}`,
        });
        showToast(`Vaga fechada e ${candEncontrado.nome} vinculado(a) à vaga.`, 'success');
        setModalFecharVaga({ aberto: false, vaga: null, ativa: false, statusCancelamento: '', motivo: '', salvando: false });
        if (vagaSel && vagaSel.id === vagaId) setVagaSel((prev) => prev ? { ...prev, ativa: false } : null);
        await carregarVagas();
        await carregarMetricas();
        return;
      }

      const motivoFinal = modalFecharVaga.ativa
        ? (modalFecharVaga.motivo.trim() || 'Reabertura de vaga')
        : `${modalFecharVaga.statusCancelamento}${modalFecharVaga.motivo.trim() ? ` — ${modalFecharVaga.motivo.trim()}` : ''}`;

      await fecharVagaRA(modalFecharVaga.vaga.id, modalFecharVaga.ativa, motivoFinal);
      showToast(modalFecharVaga.ativa ? 'Vaga reaberta com sucesso!' : 'Vaga fechada com sucesso!', 'success');
      const vagaId = modalFecharVaga.vaga.id;
      const novaAtiva = modalFecharVaga.ativa;
      setModalFecharVaga({ aberto: false, vaga: null, ativa: false, statusCancelamento: '', motivo: '', salvando: false });
      if (vagaSel && vagaSel.id === vagaId) {
        setVagaSel((prev) => prev ? { ...prev, ativa: novaAtiva } : null);
      }
      await carregarVagas();
      await carregarMetricas();
    } catch (e: any) {
      showToast(e?.message || 'Erro ao alterar ativação da vaga.', 'error');
      setModalFecharVaga((prev) => ({ ...prev, salvando: false }));
    }
  };

  const carregarAlocacoes = useCallback(async (vagaId: number) => {
    setCarregandoAloc(true);
    try {
      const lista = await listarAlocacoesPorVaga(vagaId);
      setAlocacoes(lista);
    } catch { }
    finally { setCarregandoAloc(false); }
  }, []);

  useEffect(() => {
    carregarMetricas();
    carregarTomadores();
    carregarAlertasPendentes();
  }, [carregarMetricas, carregarTomadores, carregarAlertasPendentes]);
  useEffect(() => { if (aba === 'candidatos') carregarCandidatos(); }, [aba, carregarCandidatos]);
  useEffect(() => { if (aba === 'vagas') carregarVagas(); }, [aba, carregarVagas]);

  // ── Busca de candidatos para alocação ──────────────────────────────────────

  useEffect(() => {
    if (buscaAlocar.length < 2) { setResultadosBusca([]); return; }
    const timer = setTimeout(async () => {
      setBuscando(true);
      try {
        const r = await buscarCandidatos(buscaAlocar);
        setResultadosBusca(r as Candidato[]);
      } catch { }
      finally { setBuscando(false); }
    }, 300);
    return () => clearTimeout(timer);
  }, [buscaAlocar]);

  // ── Handlers de candidatos ─────────────────────────────────────────────────

  const limparAvisosDuplicata = () => {
    setNomesParecidos([]);
    setCpfDuplicado(null);
    setCpfInvalido(false);
    setEmailDuplicado(null);
    setEmailInvalido(false);
  };

  const rolarAteFormulario = () => {
    setTimeout(() => {
      if (formCandRef.current) {
        formCandRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }, 60);
  };

  const carregarCatalogoQualificacoes = async () => {
    try {
      const cats = await listarQualificacoesCatalogo();
      setCatalogoQual(cats || []);
      return cats || [];
    } catch (e) {
      console.error('Erro ao carregar qualificações:', e);
      return [];
    }
  };

  useEffect(() => {
    carregarCatalogoQualificacoes();
  }, []);

  const toggleQualificacao = (id: number) => {
    setQualSelecionadas((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleCriarNovaQualificacao = async () => {
    const nome = novaQual.trim();
    if (!nome) return;
    setSalvandoNovaQual(true);
    try {
      const r = await criarQualificacaoCatalogo(nome);
      const nova: QualificacaoCatalogo = { id: r.id, nome, categoria: null, ativo: 1 };
      setCatalogoQual((prev) => [...prev, nova]);
      setQualSelecionadas((prev) => [...prev, r.id]);
      setNovaQual('');
      showToast(`Qualificação "${nome}" adicionada e selecionada!`, 'success');
    } catch {
      showToast('Essa qualificação já existe ou ocorreu um erro ao salvar.', 'error');
    } finally {
      setSalvandoNovaQual(false);
    }
  };

  const abrirNovoCandidato = () => {
    setEditandoCand(null);
    setFormCand(CANDIDATO_VAZIO);
    setQualSelecionadas([]);
    setNovaQual('');
    setErroForm('');
    limparAvisosDuplicata();
    carregarCatalogoQualificacoes();
    setShowFormCand(true);
    rolarAteFormulario();
  };

  const abrirEditarCandidato = async (c: Candidato) => {
    setEditandoCand(c);
    setFormCand({
      nome: (c.nome ?? '').toLocaleUpperCase('pt-BR'),
      cpf: formatarCPF(c.cpf),
      email: c.email ?? '',
      telefone: formatarTelefone(c.telefone ?? ''),
      whatsapp: formatarTelefone(c.whatsapp ?? ''),
      cooperativa: c.cooperativa,
      tipo_contratacao: c.tipo_contratacao === 'interno' ? 'interno' : 'externo',
      observacoes: c.observacoes ?? '',
      latitude: c.latitude ?? '',
      longitude: c.longitude ?? '',
    });
    setNovaQual('');
    setErroForm('');
    limparAvisosDuplicata();
    setShowFormCand(true);
    rolarAteFormulario();

    try {
      const [cats, quals] = await Promise.all([
        carregarCatalogoQualificacoes(),
        obterQualificacoesCandidato(c.id).catch(() => []),
      ]);
      let ids = (quals as QualificacaoCatalogo[]).map((q) => q.id);
      if (ids.length === 0 && c.qualificacoes) {
        const nomes = c.qualificacoes.split(',').map((s) => s.trim().toLowerCase());
        ids = (cats as QualificacaoCatalogo[]).filter((cat) => nomes.includes(cat.nome.trim().toLowerCase())).map((cat) => cat.id);
      }
      setQualSelecionadas(ids);
    } catch {
      setQualSelecionadas([]);
    }
  };

  const handleNomeCandChange = (digitado: string) => {
    // Nome completo sempre em caixa alta
    const valor = digitado.toLocaleUpperCase('pt-BR');
    setFormCand((p) => ({ ...p, nome: valor }));
    if (nomeTimerRef.current) clearTimeout(nomeTimerRef.current);
    if (valor.trim().length < 3) { setNomesParecidos([]); return; }
    nomeTimerRef.current = setTimeout(async () => {
      try { setNomesParecidos(await verificarNomeCandidato(valor, editandoCand?.id)); }
      catch { setNomesParecidos([]); }
    }, 400);
  };

  const handleCpfCandChange = (valor: string) => {
    const formatado = formatarCpfInput(valor);
    setFormCand((p) => ({ ...p, cpf: formatado }));
    setCpfDuplicado(null);
    setCpfInvalido(false);
    if (cpfTimerRef.current) clearTimeout(cpfTimerRef.current);
    const limpo = formatado.replace(/\D/g, '');
    if (limpo.length !== 11) return;
    if (!validarCPF(formatado)) { setCpfInvalido(true); return; }
    cpfTimerRef.current = setTimeout(async () => {
      try {
        const { existe, candidato, usuario: usuarioColab } = await verificarCpfCandidato(limpo, editandoCand?.id);
        if (existe) {
          if (candidato) {
            setCpfDuplicado({ nome: candidato.nome, matricula: candidato.matricula, tipo: 'cooperado' });
          } else if (usuarioColab) {
            setCpfDuplicado({ nome: usuarioColab.nome, matricula: null, tipo: 'usuario', perfil: usuarioColab.tipo_usuario });
          }
        }
      } catch { /* silencioso */ }
    }, 300);
  };

  const handleEmailCandChange = (valor: string) => {
    setFormCand((p) => ({ ...p, email: valor }));
    setEmailDuplicado(null);
    setEmailInvalido(false);
    if (emailTimerRef.current) clearTimeout(emailTimerRef.current);
    const emailTrim = valor.trim();
    if (!emailTrim) return;
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (emailTrim.length >= 5 && !emailRegex.test(emailTrim)) {
      setEmailInvalido(true);
    }
    if (emailTrim.length < 5 || !emailTrim.includes('@')) return;
    emailTimerRef.current = setTimeout(async () => {
      try {
        const { existe, cooperado, usuario: usuarioColab } = await verificarEmailCandidato(emailTrim, editandoCand?.id);
        if (existe) {
          if (cooperado) {
            setEmailDuplicado({ nome: cooperado.nome, matricula: cooperado.matricula, tipo: 'cooperado' });
          } else if (usuarioColab) {
            setEmailDuplicado({ nome: usuarioColab.nome, tipo: 'usuario', perfil: usuarioColab.tipo_usuario });
          }
        }
      } catch { /* silencioso */ }
    }, 400);
  };

  const handleSalvarCandidato = async () => {
    const estaAlocado = !!editandoCand && (Number(editandoCand.total_alocacoes || 0) > 0 || Number(editandoCand.alocacoes_ativas || 0) > 0);

    if (!estaAlocado) {
      if (!formCand.nome || !formCand.cpf || !formCand.cooperativa) { setErroForm('Nome, CPF e cooperativa são obrigatórios.'); return; }
      if (!editandoCand && cpfInvalido) { setErroForm('CPF inválido. Verifique os dígitos.'); return; }
      if (cpfDuplicado) {
        setErroForm(
          cpfDuplicado.tipo === 'usuario'
            ? `Este CPF já pertence ao usuário (${cpfDuplicado.perfil ?? 'colaborador'}) ${cpfDuplicado.nome} do sistema.`
            : `Já existe um cooperado cadastrado com este CPF (${cpfDuplicado.nome}).`
        );
        return;
      }
      if (emailInvalido) { setErroForm('Formato de e-mail inválido.'); return; }
      if (emailDuplicado) {
        setErroForm(
          emailDuplicado.tipo === 'usuario'
            ? `Este e-mail já pertence ao usuário (${emailDuplicado.perfil ?? 'colaborador'}) ${emailDuplicado.nome} do sistema.`
            : `Já existe um cooperado cadastrado com este e-mail (${emailDuplicado.nome}).`
        );
        return;
      }
      if (!editandoCand && !validarCPF(formCand.cpf)) { setErroForm('CPF inválido. Verifique os dígitos.'); return; }
    }

    const cpfLimpo = formCand.cpf.replace(/\D/g, '');
    setSalvandoCand(true);
    setErroForm('');
    try {
      if (editandoCand) {
        await atualizarCandidato(editandoCand.id, {
          nome: formCand.nome,
          email: formCand.email,
          telefone: formCand.telefone,
          whatsapp: formCand.whatsapp,
          cooperativa: formCand.cooperativa,
          tipo_contratacao: formCand.tipo_contratacao === 'interno' ? 'interno' : 'externo',
          observacoes: formCand.observacoes,
          latitude: formCand.latitude || undefined,
          longitude: formCand.longitude || undefined,
          qualificacao_ids: qualSelecionadas,
        });
        showToast('Cooperado atualizado com sucesso!', 'success');
      } else {
        await cadastrarCandidato({
          ...formCand,
          cpf: cpfLimpo,
          tipo_contratacao: formCand.tipo_contratacao === 'interno' ? 'interno' : 'externo',
          latitude: formCand.latitude || undefined,
          longitude: formCand.longitude || undefined,
          qualificacao_ids: qualSelecionadas,
        });
        showToast('Pré-cadastro de cooperado realizado com sucesso!', 'success');
      }
      setShowFormCand(false);
      await carregarCandidatos();
      await carregarMetricas();
    } catch (e: any) {
      setErroForm(e?.message ?? 'Erro ao salvar.');
    } finally { setSalvandoCand(false); }
  };

  // ── Aprovação e Reprovação de Pré-cadastro ────────────────────────────────

  const handleConfirmarAprovarPre = async () => {
    if (!modalAprovarPre.candidato) return;
    const cand = modalAprovarPre.candidato;
    setModalAprovarPre((p) => ({ ...p, salvando: true }));
    try {
      await aprovarPreCadastro(cand.id, modalAprovarPre.observacao || undefined);
      showToast(`Pré-cadastro de ${cand.nome} aprovado com sucesso! O cooperado agora está habilitado no cadastro e disponível em Benefícios.`, 'success');
      setModalAprovarPre({ aberto: false, candidato: null, observacao: '', salvando: false });
      await carregarCandidatos();
      await carregarMetricas();
    } catch (e: any) {
      showToast(e?.message ?? 'Erro ao aprovar pré-cadastro.', 'error');
      setModalAprovarPre((p) => ({ ...p, salvando: false }));
    }
  };

  const handleConfirmarReprovarPre = async () => {
    if (!modalReprovarPre.candidato) return;
    const cand = modalReprovarPre.candidato;
    setModalReprovarPre((p) => ({ ...p, salvando: true }));
    try {
      await reprovarPreCadastro(cand.id, modalReprovarPre.motivo || undefined);
      showToast(`Pré-cadastro de ${cand.nome} reprovado.`, 'warning');
      setModalReprovarPre({ aberto: false, candidato: null, motivo: '', salvando: false });
      await carregarCandidatos();
      await carregarMetricas();
    } catch (e: any) {
      showToast(e?.message ?? 'Erro ao reprovar pré-cadastro.', 'error');
      setModalReprovarPre((p) => ({ ...p, salvando: false }));
    }
  };

  // ── Avaliação / Nota ───────────────────────────────────────────────────────

  const abrirModalAvaliacao = (c: Candidato, notaSugerida: string = '') => {
    if (c.status === 1 && c.nota_avaliacao !== null && c.nota_avaliacao !== undefined && !podeEditarNotaAprovado) {
      showToast('Apenas o Administrador pode visualizar ou editar a nota de cooperados que já possuem avaliação registrada.', 'warning');
      return;
    }
    if (!podeAvaliarStatus && !ehAdmin) {
      showToast('Você não tem permissão para avaliar cooperados.', 'warning');
      return;
    }
    setModalAvaliacao({
      aberto: true,
      candidato: c,
      nota: notaSugerida || (c.nota_avaliacao !== null && c.nota_avaliacao !== undefined ? String(c.nota_avaliacao) : ''),
      observacao: c.observacao_avaliacao || '',
      salvando: false,
      historico: [],
      carregandoHistorico: true,
    });
    listarHistoricoNotas(c.id)
      .then((h) => setModalAvaliacao((p) => ({ ...p, historico: h, carregandoHistorico: false })))
      .catch(() => setModalAvaliacao((p) => ({ ...p, carregandoHistorico: false })));
  };

  const handleConfirmarAvaliacao = async () => {
    if (!modalAvaliacao.candidato) return;
    const cand = modalAvaliacao.candidato;
    if (cand.status === 1 && cand.nota_avaliacao !== null && cand.nota_avaliacao !== undefined && !podeEditarNotaAprovado) {
      showToast('Apenas o Administrador tem permissão para editar notas já registradas.', 'error');
      return;
    }
    if (!podeAvaliarStatus && !ehAdmin) {
      showToast('Você não tem permissão para registrar avaliação.', 'error');
      return;
    }

    const notaNum = parseFloat(modalAvaliacao.nota.replace(',', '.'));
    if (isNaN(notaNum) || notaNum < 0 || notaNum > 10) {
      showToast('A nota deve estar entre 0.0 e 10.0', 'warning');
      return;
    }
    setModalAvaliacao((p) => ({ ...p, salvando: true }));
    try {
      const resp = await avaliarCandidato(cand.id, {
        nota: notaNum,
        observacao: modalAvaliacao.observacao || undefined,
      });
      if (cand.status === 1) {
        showToast(`Nota e parecer da prova do cooperado ${cand.nome} salvos com sucesso (Nota: ${notaNum.toFixed(1)})!`, 'success');
      } else if (resp.aprovado) {
        showToast(`Cooperado APROVADO na prova com nota ${notaNum.toFixed(1)}!`, 'success');
      } else {
        showToast(`Cooperado REPROVADO na prova com nota ${notaNum.toFixed(1)}. O cooperado poderá realizar nova prova futuramente.`, 'warning');
      }
      setModalAvaliacao({ aberto: false, candidato: null, nota: '', observacao: '', salvando: false, historico: [], carregandoHistorico: false });
      await carregarCandidatos();
      await carregarMetricas();
    } catch (e: any) {
      showToast(e?.message ?? 'Erro ao registrar avaliação.', 'error');
      setModalAvaliacao((p) => ({ ...p, salvando: false }));
    }
  };

  const handleAbrirInativar = (c: Candidato) => {
    setModalInativar({ aberto: true, candidato: c, motivo: '', salvando: false });
  };

  const handleConfirmarInativar = async () => {
    if (!modalInativar.candidato) return;
    setModalInativar((p) => ({ ...p, salvando: true }));
    try {
      await inativarCandidato(modalInativar.candidato.id, modalInativar.motivo);
      showToast(`Cooperado ${modalInativar.candidato.nome} inativado com sucesso.`, 'success');
      setModalInativar({ aberto: false, candidato: null, motivo: '', salvando: false });
      await carregarCandidatos();
      await carregarMetricas();
    } catch (e: any) {
      showToast(e?.message ?? 'Erro ao inativar cooperado.', 'error');
      setModalInativar((p) => ({ ...p, salvando: false }));
    }
  };

  const handleReativar = async (c: Candidato) => {
    const eraDesligado = c.status === 4;
    const msgConfirmacao = eraDesligado
      ? `Recontratar o cooperado "${c.nome}"? Uma nova matrícula sequencial será gerada automaticamente mantendo todo o histórico anterior.`
      : `Reativar o cooperado "${c.nome}"?`;
    if (!window.confirm(msgConfirmacao)) return;
    try {
      const res = await reativarCandidato(c.id);
      if (res.recontratado && res.novaMatricula) {
        showToast(`Cooperado ${c.nome} recontratado com sucesso! Nova matrícula: #${res.novaMatricula}`, 'success');
      } else {
        showToast(`Cooperado ${c.nome} reativado com sucesso!`, 'success');
      }
      await carregarCandidatos();
      await carregarMetricas();
    } catch (e: any) {
      setErro(e?.message ?? 'Erro ao reativar.');
    }
  };

  const handleRemover = async (c: Candidato) => {
    setModalExcluir({ aberto: true, candidato: c, salvando: false });
  };

  const handleConfirmarExcluir = async () => {
    if (!modalExcluir.candidato) return;
    setModalExcluir((p) => ({ ...p, salvando: true }));
    try {
      await excluirCandidato(modalExcluir.candidato.id);
      showToast(`Cooperado ${modalExcluir.candidato.nome} excluído com sucesso!`, 'success');
      setModalExcluir({ aberto: false, candidato: null, salvando: false });
      await carregarCandidatos();
      await carregarMetricas();
      if (filtroDash) aplicarFiltroDash(filtroDash);
    } catch (e: any) {
      showToast(e?.message ?? 'Erro ao excluir cooperado.', 'error');
      setModalExcluir((p) => ({ ...p, salvando: false }));
    }
  };

  // ── Handlers de vagas / alocação ───────────────────────────────────────────

  const selecionarVaga = (v: VagaRA) => {
    setVagaSel(v);
    carregarAlocacoes(v.id);
  };

  const abrirModalAlocar = () => {
    setCandAlocar(null);
    setBuscaAlocar('');
    setResultadosBusca([]);
    setDataInicioAlocar(dataHoje());
    setObsAlocar('');
    setErroAlocar('');
    setShowModalAlocar(true);
  };

  const handleAlocar = async () => {
    if (!vagaSel || !candAlocar || !dataInicioAlocar) { setErroAlocar('Selecione o cooperado e a data de início.'); return; }
    setAlocando(true);
    setErroAlocar('');
    try {
      await alocarCandidato(vagaSel.id, {
        candidatoId: candAlocar.id,
        unidadeId: vagaSel.unidade_id,
        empresaId: vagaSel.empresa_id,
        dataInicio: dataInicioAlocar,
        observacoes: obsAlocar || undefined,
      });
      showToast('Cooperado alocado com sucesso!', 'success');
      setShowModalAlocar(false);
      await carregarAlocacoes(vagaSel.id);
      await carregarVagas();
      await carregarMetricas();
    } catch (e: any) {
      setErroAlocar(e?.message ?? 'Erro ao alocar.');
    } finally { setAlocando(false); }
  };

  const handleEncerrarAlocacao = async (a: Alocacao) => {
    if (!window.confirm(`Encerrar alocação de "${a.candidato_nome}"?`)) return;
    try {
      await encerrarAlocacao(a.id, { dataFim: dataHoje() });
      showToast('Alocação encerrada.', 'success');
      if (vagaSel) await carregarAlocacoes(vagaSel.id);
      await carregarVagas();
      await carregarMetricas();
    } catch (e: any) {
      setErro(e?.message ?? 'Erro ao encerrar.');
    }
  };

  // ── Render ─────────────────────────────────────────────────────────────────

  const tomadoresOpcoes = [
    ...new Set([
      ...empresasTomadores.map((e) => e.nome_empresa).filter(Boolean),
      ...vagas.map((v) => v.nome_empresa).filter(Boolean),
    ]),
  ].sort();

  return (
    <div className="painel-page">
      {/* Cabeçalho */}
      <div className="painel-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <div>
          <h1>Módulo RA</h1>
          <p className="painel-subtitle">Gestão de Recursos Associados</p>
        </div>

        {/* Botão Ícone de Notificações no Canto Direito */}
        {podeVerAlertas && (
        <button
          onClick={() => setShowModalNotificacoes(true)}
          title="Central de Notificações do RA"
          style={{
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 44,
            height: 44,
            borderRadius: 12,
            border: alertasPendentes.length > 0 ? '1.5px solid #ffb74d' : '1px solid #d0d7de',
            background: alertasPendentes.length > 0 ? '#fff8e1' : '#ffffff',
            color: alertasPendentes.length > 0 ? '#e65100' : '#444',
            cursor: 'pointer',
            transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
            boxShadow: alertasPendentes.length > 0 ? '0 2px 10px rgba(230,81,0,0.18)' : '0 1px 3px rgba(0,0,0,0.06)',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.transform = 'translateY(-2px) scale(1.04)';
            e.currentTarget.style.boxShadow = '0 4px 14px rgba(0,0,0,0.12)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.transform = 'translateY(0) scale(1)';
            e.currentTarget.style.boxShadow = alertasPendentes.length > 0 ? '0 2px 10px rgba(230,81,0,0.18)' : '0 1px 3px rgba(0,0,0,0.06)';
          }}
        >
          <IconBell size={22} />
          {alertasPendentes.length > 0 && (
            <span
              style={{
                position: 'absolute',
                top: -5,
                right: -5,
                background: '#c62828',
                color: '#ffffff',
                borderRadius: 12,
                minWidth: 20,
                height: 20,
                padding: '0 5px',
                fontSize: 11,
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '2px solid #ffffff',
                boxShadow: '0 2px 6px rgba(198,40,40,0.4)',
                lineHeight: 1,
              }}
            >
              {alertasPendentes.length > 99 ? '99+' : alertasPendentes.length}
            </span>
          )}
        </button>
        )}
      </div>

      {erro && (
        <p style={{ fontSize: 13, padding: '8px 12px', marginBottom: 16, borderRadius: 6, background: '#fce4ec', color: '#c62828', border: '1px solid #ef9a9a', display: 'flex', alignItems: 'center', gap: 6 }}>
          <IconAlert size={14} />{erro} <button onClick={() => setErro('')} style={{ background: 'none', border: 'none', cursor: 'pointer', fontWeight: 700, color: '#c62828', marginLeft: 8 }}>×</button>
        </p>
      )}

      {/* Abas */}
      <div className="exec-abas" style={{ marginBottom: 24 }}>
        {(['dashboard', 'candidatos', ...(temPermissao('ra.vagas_visualizar') ? ['vagas'] : [])] as Aba[]).map((a) => (
          <button key={a} className={`exec-aba${aba === a ? ' exec-aba-ativa' : ''}`} onClick={() => setAba(a)}>
            {a === 'dashboard'
              ? <><IconChart size={15} style={{ marginRight: 6 }} />Dashboard</>
              : a === 'candidatos'
                ? <><IconUsers size={15} style={{ marginRight: 6 }} />Cooperados</>
                : <><IconBuilding size={15} style={{ marginRight: 6 }} />Vagas</>
            }
          </button>
        ))}
      </div>

      {/* ── ABA: DASHBOARD ──────────────────────────────────────────────── */}
      {aba === 'dashboard' && (
        <div>
          {carregandoMetricas && <p style={{ color: '#888', fontSize: 13 }}>Carregando...</p>}
          {metricas && (
            <>
              {/* KPIs — clique para filtrar lista abaixo; clique novamente para limpar */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 12, marginBottom: filtroDash ? 16 : 28 }}>
                {([
                  { label: 'Total de cooperados', valor: metricas.total_candidatos, cor: '#1565c0', bg: '#e3f2fd', id: 'total' },
                  { label: 'Pré-cadastro pendente', valor: metricas.pre_cadastro, cor: '#e65100', bg: '#fff8e1', id: 'pre_cadastro' },
                  { label: 'Cooperados aprovados', valor: metricas.ativos, cor: '#2e7d32', bg: '#e8f5e9', id: 'ativos' },
                  { label: 'Cooperados inativos', valor: metricas.inativos, cor: '#616161', bg: '#f5f5f5', id: 'inativos' },
                  { label: 'Cooperados desligados', valor: metricas.desligados || 0, cor: '#b71c1c', bg: '#ffebee', id: 'desligados' },
                  { label: 'Cooperados reprovados', valor: metricas.reprovados || 0, cor: '#c62828', bg: '#fbe9e7', id: 'reprovados' },
                  { label: 'Alocações ativas', valor: metricas.ativas, cor: '#6a1b9a', bg: '#f3e5f5', id: 'alocacoes' },
                  { label: 'Cooperados alocados', valor: metricas.candidatos_alocados, cor: '#00695c', bg: '#e0f2f1', id: 'alocados' },
                ] as { label: string; valor: number; cor: string; bg: string; id: FiltroDash }[]).map((kpi) => {
                  const ativo = filtroDash === kpi.id;
                  return (
                    <button
                      key={kpi.label}
                      onClick={() => aplicarFiltroDash(kpi.id)}
                      title={ativo ? 'Clique para limpar o filtro' : `Filtrar por ${kpi.label.toLowerCase()}`}
                      style={{
                        background: kpi.bg,
                        border: `${ativo ? '2px' : '1px'} solid ${ativo ? kpi.cor + '88' : kpi.cor + '22'}`,
                        borderRadius: 12, padding: '14px 16px',
                        cursor: 'pointer', textAlign: 'left', width: '100%',
                        transition: 'transform 0.1s, box-shadow 0.1s',
                        boxShadow: ativo ? `0 4px 14px ${kpi.cor}33` : undefined,
                      }}
                      onMouseEnter={(e) => { e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = `0 4px 14px ${kpi.cor}44`; }}
                      onMouseLeave={(e) => { e.currentTarget.style.transform = ''; e.currentTarget.style.boxShadow = ativo ? `0 4px 14px ${kpi.cor}33` : ''; }}
                    >
                      <div style={{ fontSize: 24, fontWeight: 800, color: kpi.cor, lineHeight: 1 }}>{kpi.valor}</div>
                      <div style={{ fontSize: 11, color: '#555', marginTop: 6, fontWeight: 600 }}>{kpi.label}</div>
                      {ativo && <div style={{ fontSize: 10, color: kpi.cor, marginTop: 3, opacity: 0.8 }}>● filtro ativo</div>}
                    </button>
                  );
                })}
              </div>

              {/* Indicador de filtro ativo + botão limpar */}
              {filtroDash && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#555', marginBottom: 16 }}>
                  <span style={{ color: '#1976d2' }}>● Filtro ativo:</span>
                  <strong>
                    {filtroDash === 'total' ? 'Total de cooperados'
                      : filtroDash === 'pre_cadastro' ? 'Pré-cadastro pendente'
                        : filtroDash === 'ativos' ? 'Cooperados aprovados'
                          : filtroDash === 'inativos' ? 'Cooperados inativos'
                            : filtroDash === 'desligados' ? 'Cooperados desligados'
                              : filtroDash === 'reprovados' ? 'Cooperados reprovados'
                                : filtroDash === 'alocacoes' ? 'Alocações ativas'
                                  : 'Cooperados alocados'}
                  </strong>
                  <button onClick={() => aplicarFiltroDash(filtroDash)} style={{ fontSize: 11, color: '#1976d2', background: 'none', border: 'none', cursor: 'pointer', textDecoration: 'underline' }}>
                    Limpar filtro
                  </button>
                </div>
              )}

              {/* Resultado do filtro */}
              {filtroDash && (
                <div style={{ background: '#fff', border: '1px solid #e0e0e0', borderRadius: 12, padding: '16px 20px', marginBottom: 28 }}>
                  {carregandoDash && <p style={{ color: '#888', fontSize: 13, margin: 0 }}>Carregando...</p>}
                  {!carregandoDash && candidatosDash.length === 0 && (
                    <p style={{ color: '#aaa', fontSize: 13, margin: 0 }}>Nenhum cooperado encontrado para este filtro.</p>
                  )}
                  {!carregandoDash && candidatosDash.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {candidatosDash.map((c) => {
                        const cor = COR_STATUS[c.status] ?? COR_STATUS[0];
                        const tipo = COR_TIPO[c.tipo_contratacao || 'externo'];
                        return (
                          <div key={c.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px', borderRadius: 8, background: '#f9f9f9', border: '1px solid #f0f0f0' }}>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <span style={{ fontSize: 14, fontWeight: 600, color: '#222', textTransform: 'uppercase' }}>{c.nome}</span>
                                <span style={{ fontSize: 11, fontWeight: 700, padding: '1px 8px', borderRadius: 8, background: cor.bg, color: cor.color, border: `1px solid ${cor.color}33` }}>{cor.label}</span>
                                <span style={{ fontSize: 11, fontWeight: 700, padding: '1px 8px', borderRadius: 8, background: tipo.bg, color: tipo.color, border: `1px solid ${tipo.color}33` }}>{tipo.label}</span>
                                {c.nota_avaliacao !== null && c.nota_avaliacao !== undefined && (
                                  <span style={{ fontSize: 11, fontWeight: 700, padding: '1px 8px', borderRadius: 8, background: '#ede7f6', color: '#4527a0' }}>
                                    Nota: {Number(c.nota_avaliacao).toFixed(1)}
                                  </span>
                                )}
                              </div>
                              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 3 }}>
                                <span style={{ fontSize: 12, color: '#777' }}>CPF: {formatarCPF(c.cpf)}</span>
                                <span style={{ fontSize: 12, color: '#777' }}>{c.cooperativa}</span>
                                {c.alocacoes_ativas > 0 && (
                                  <span style={{ fontSize: 12, color: '#2e7d32', fontWeight: 600 }}>
                                    <IconPin size={11} style={{ marginRight: 3 }} />{c.alocacoes_ativas} alocação{c.alocacoes_ativas > 1 ? 'ões' : ''} ativa{c.alocacoes_ativas > 1 ? 's' : ''}
                                  </span>
                                )}
                                {c.status === 2 && (
                                  <span style={{ fontSize: 12, color: '#616161', fontWeight: 600 }}>
                                    ⏸️ Inativo {c.inativado_em ? `em ${formatarDataBR(c.inativado_em)}` : ''} {c.inativado_por_nome ? `por ${c.inativado_por_nome}` : ''} {c.motivo_inativacao ? `(Motivo: ${c.motivo_inativacao})` : ''}
                                  </span>
                                )}
                                {c.status === 4 && (
                                  <span style={{ fontSize: 12, color: '#b71c1c', fontWeight: 600 }}>
                                    ⚠️ Desligado {c.data_desligamento ? `em ${formatarDataBR(c.data_desligamento)}` : c.inativado_em ? `em ${formatarDataBR(c.inativado_em)}` : ''} {c.inativado_por_nome ? `por ${c.inativado_por_nome}` : ''} {c.motivo_desligamento ? `(Motivo: ${c.motivo_desligamento})` : c.motivo_inativacao ? `(Motivo: ${c.motivo_inativacao})` : ''}
                                  </span>
                                )}
                              </div>
                            </div>
                            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                              {ehAdmin && (
                                <button
                                  className="btn-secundario"
                                  style={{ fontSize: 11, padding: '4px 10px', background: '#ffebee', color: '#c62828', border: '1px solid #ffcdd2', display: 'flex', alignItems: 'center', gap: 4 }}
                                  onClick={() => setModalExcluir({ aberto: true, candidato: c, salvando: false })}
                                  title="Excluir cooperado permanentemente"
                                >
                                  <IconTrash size={11} />Excluir
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Top vagas */}
              {metricas.vagas_top && metricas.vagas_top.length > 0 && (
                <div style={{ background: '#fff', border: '1px solid #e0e0e0', borderRadius: 12, padding: '20px 24px' }}>
                  <h3 style={{ margin: '0 0 16px', fontSize: 14, fontWeight: 700, color: '#2e6b32', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Vagas com maior ocupação
                  </h3>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    {metricas.vagas_top.map((v) => (
                      <div key={v.id} style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 600, color: '#333' }}>{v.cargo}</div>
                          <div style={{ fontSize: 12, color: '#777' }}>{v.nome_empresa} — {v.nome_unidade}</div>
                        </div>
                        <div style={{ width: 160, flexShrink: 0 }}>
                          <OcupacaoBar ocupadas={v.ocupadas} total={v.total_vagas} />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* ── ABA: COOPERADOS ─────────────────────────────────────────────── */}
      {aba === 'candidatos' && (
        <div>
          {/* Filtros + botão novo */}
          <div style={{ display: 'flex', gap: 12, marginBottom: 16, flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              className="form-input" style={{ flex: '1', minWidth: 200, maxWidth: 300, height: 38 }}
              placeholder="Buscar por nome, CPF ou matrícula..."
              value={filtroCandBusca}
              onChange={(e) => setFiltroCandBusca(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && carregarCandidatos()}
            />
            <select className="form-input" style={{ width: 160, height: 38 }} value={filtroCandStatus} onChange={(e) => setFiltroCandStatus(e.target.value)}>
              <option value="">Todos os status</option>
              <option value="0">Pré-cadastro</option>
              <option value="1">Aprovados</option>
              <option value="2">Inativos</option>
              <option value="4">Desligados</option>
              <option value="3">Reprovados</option>
            </select>
            <select className="form-input" style={{ width: 150, height: 38 }} value={filtroCandTipo} onChange={(e) => setFiltroCandTipo(e.target.value)}>
              <option value="">Todos os tipos</option>
              <option value="externo">Externo</option>
              {podeVerCooperadoInterno(usuario) && <option value="interno">Interno</option>}
              <option value="hibrido">Híbrido</option>
            </select>
            <IonButton size="small" shape="round" color="secondary" onClick={carregarCandidatos}><IconSearch size={14} style={{ marginRight: 5 }} />Buscar</IonButton>
            {temPermissao('ra.candidatos_criar') && (
              <IonButton size="small" shape="round" color="secondary" onClick={abrirNovoCandidato}><IconPlus size={14} style={{ marginRight: 5 }} />Novo cooperado</IonButton>
            )}
          </div>

          {carregandoCand && <p style={{ color: '#888', fontSize: 13 }}>Carregando...</p>}

          {/* Formulário de cadastro/edição */}
          {showFormCand && (() => {
            const estaAlocado = !!editandoCand && (Number(editandoCand.total_alocacoes || 0) > 0 || Number(editandoCand.alocacoes_ativas || 0) > 0);
            return (
              <div ref={formCandRef} style={{ background: '#f8faf8', border: '1px solid #d4e8d5', borderRadius: 12, padding: 20, marginBottom: 20, scrollMarginTop: 24 }}>
                <h3 style={{ margin: '0 0 16px', fontSize: 15, fontWeight: 700, color: '#2e6b32' }}>
                  {editandoCand ? `Editar cooperado — ${editandoCand.nome}` : 'Pré-cadastro de cooperado'}
                </h3>

                {estaAlocado && (
                  <div style={{ background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', borderRadius: 8, padding: '10px 14px', marginBottom: 16, display: 'flex', alignItems: 'center', gap: 10, fontSize: 13 }}>
                    <span style={{ fontSize: 18 }}>🔒</span>
                    <div>
                      <strong>Cooperado já alocado em vaga:</strong> Os dados cadastrais principais estão bloqueados para edição (assim como o CPF). O único campo editável é o de <strong>Qualificações & Aptidões</strong>.
                    </div>
                  </div>
                )}

                <div className="form-row">
                  <div className="form-field">
                    <label>Nome completo *</label>
                    <input
                      className="form-input"
                      value={formCand.nome}
                      onChange={(e) => handleNomeCandChange(e.target.value)}
                      disabled={estaAlocado}
                      autoCapitalize="characters"
                      style={{ textTransform: 'uppercase', ...(estaAlocado ? { background: '#f5f5f5', color: '#666', cursor: 'not-allowed' } : {}) }}
                    />
                    {nomesParecidos.length > 0 && !estaAlocado && (
                      <div className="form-alerta">
                        Atenção: já existe(m) cooperado(s) com nome parecido:
                        <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                          {nomesParecidos.map((c) => (
                            <li key={c.id}>
                              {c.nome} — CPF: {formatarCPF(c.cpf)}
                              {c.matricula ? ` · Matrícula: ${c.matricula}` : ' · Pré-cadastro'}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                  <div className="form-field">
                    <label>CPF *</label>
                    <input
                      className="form-input"
                      value={formCand.cpf}
                      placeholder="000.000.000-00"
                      onChange={(e) => handleCpfCandChange(e.target.value)}
                      disabled={!!editandoCand}
                      style={editandoCand ? { background: '#f5f5f5', color: '#666', cursor: 'not-allowed' } : (!editandoCand && (cpfInvalido || cpfDuplicado)) ? { borderColor: '#e53935' } : undefined}
                    />
                    {!editandoCand && cpfInvalido && (
                      <div className="form-alerta" style={{ color: '#c62828', background: '#ffebee', borderColor: '#ffcdd2' }}>CPF inválido. Verifique os dígitos.</div>
                    )}
                    {!editandoCand && cpfDuplicado && !cpfInvalido && (
                      <div className="form-alerta" style={{ color: '#c62828', background: '#ffebee', borderColor: '#ffcdd2' }}>
                        {cpfDuplicado.tipo === 'usuario' ? (
                          <>
                            ⚠️ Este CPF já pertence ao <strong>usuário do sistema ({cpfDuplicado.perfil ?? 'colaborador'})</strong>: <strong>{cpfDuplicado.nome}</strong>. Não é permitido cadastrar cooperado com o mesmo CPF.
                          </>
                        ) : (
                          <>
                            Já existe um <strong>cooperado</strong> com este CPF: <strong>{cpfDuplicado.nome}</strong>
                            {cpfDuplicado.matricula ? ` (${cpfDuplicado.matricula})` : ' (pré-cadastro)'}.
                          </>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="form-field">
                    <label>Tipo de Contratação *</label>
                    <select
                      className="form-input"
                      value={formCand.tipo_contratacao ?? 'externo'}
                      onChange={(e) => setFormCand((p) => ({ ...p, tipo_contratacao: e.target.value as TipoContratacao }))}
                      disabled={estaAlocado}
                      style={estaAlocado ? { background: '#f5f5f5', color: '#666', cursor: 'not-allowed' } : undefined}
                    >
                      <option value="externo">Externo (Padrão)</option>
                      {podeVerCooperadoInterno(usuario) && <option value="interno">Interno</option>}
                      <option value="hibrido">Híbrido (Interno + Atuação Externa)</option>
                    </select>
                  </div>
                  <div className="form-field">
                    <label>Cooperativa</label>
                    <input className="form-input" value="ATESA" readOnly style={{ background: '#f5f5f5', color: '#555' }} />
                  </div>
                </div>
                <div className="form-row">
                  <div className="form-field">
                    <label>E-mail</label>
                    <input
                      className="form-input"
                      type="email"
                      placeholder="email@exemplo.com"
                      value={formCand.email}
                      onChange={(e) => handleEmailCandChange(e.target.value)}
                      disabled={estaAlocado}
                      style={estaAlocado ? { background: '#f5f5f5', color: '#666', cursor: 'not-allowed' } : (emailDuplicado || emailInvalido) ? { borderColor: '#e53935' } : undefined}
                    />
                    {emailInvalido && !emailDuplicado && !estaAlocado && (
                      <div className="form-alerta" style={{ color: '#c62828', background: '#ffebee', borderColor: '#ffcdd2' }}>Formato de e-mail inválido.</div>
                    )}
                    {emailDuplicado && !estaAlocado && (
                      <div className="form-alerta" style={{ color: '#c62828', background: '#ffebee', borderColor: '#ffcdd2' }}>
                        {emailDuplicado.tipo === 'usuario' ? (
                          <>
                            ⚠️ Este e-mail já pertence ao <strong>usuário do sistema ({emailDuplicado.perfil ?? 'colaborador'})</strong>: <strong>{emailDuplicado.nome}</strong>. Não é permitido duplicar.
                          </>
                        ) : (
                          <>
                            Já existe um <strong>cooperado</strong> com este e-mail: <strong>{emailDuplicado.nome}</strong>
                            {emailDuplicado.matricula ? ` (${emailDuplicado.matricula})` : ' (pré-cadastro)'}.
                          </>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="form-field">
                    <label>Telefone</label>
                    <input
                      className="form-input"
                      type="tel"
                      placeholder="(00) 00000-0000"
                      value={formCand.telefone}
                      onChange={(e) => setFormCand((p) => ({ ...p, telefone: formatarTelefone(e.target.value) }))}
                      disabled={estaAlocado}
                      style={estaAlocado ? { background: '#f5f5f5', color: '#666', cursor: 'not-allowed' } : undefined}
                    />
                  </div>
                  <div className="form-field">
                    <label>WhatsApp</label>
                    <input
                      className="form-input"
                      type="tel"
                      placeholder="(00) 00000-0000"
                      value={formCand.whatsapp ?? ''}
                      onChange={(e) => setFormCand((p) => ({ ...p, whatsapp: formatarTelefone(e.target.value) }))}
                      disabled={estaAlocado}
                      style={estaAlocado ? { background: '#f5f5f5', color: '#666', cursor: 'not-allowed' } : undefined}
                    />
                  </div>
                  <div className="form-field">
                    <label>Observações</label>
                    <input
                      className="form-input"
                      value={formCand.observacoes}
                      onChange={(e) => setFormCand((p) => ({ ...p, observacoes: e.target.value }))}
                      disabled={estaAlocado}
                      style={estaAlocado ? { background: '#f5f5f5', color: '#666', cursor: 'not-allowed' } : undefined}
                    />
                  </div>
                </div>

                {/* Seção de Qualificações / Aptidões — 4 Categorias Oficiais em Destaque */}
                <div style={{ background: '#ffffff', border: '1.5px solid #c8e6c9', borderRadius: 10, padding: '16px 18px', marginTop: 14 }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, flexWrap: 'wrap', gap: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <label style={{ fontSize: 13, fontWeight: 800, color: '#1b5e20', margin: 0 }}>
                        Qualificações & Aptidões do Cooperado
                      </label>
                      <span style={{ fontSize: 11, background: '#e8f5e9', color: '#2e7d32', padding: '2px 9px', borderRadius: 12, fontWeight: 700 }}>
                        {qualSelecionadas.length} selecionada{qualSelecionadas.length === 1 ? '' : 's'}
                      </span>
                    </div>
                    <span style={{ fontSize: 11, color: '#2e7d32', fontWeight: 600 }}>
                      ✨ Categorias oficiais (Perfil, Complexidade, Experiência, Dispositivos)
                    </span>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginBottom: 14 }}>
                    {CATEGORIAS_QUALIFICACOES.map((cat) => {
                      const itens: QualificacaoCatalogo[] = qualificacoesAgrupadas[cat.key] || [];
                      if (itens.length === 0) return null;
                      const selecionadosNoGrupo = itens.filter((q: QualificacaoCatalogo) => qualSelecionadas.includes(q.id)).length;
                      return (
                        <div
                          key={cat.key}
                          style={{
                            background: cat.bg,
                            border: `1.5px solid ${cat.border}`,
                            borderRadius: 10,
                            padding: '12px 14px',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                            <span style={{ fontSize: 12, fontWeight: 800, color: cat.cor, textTransform: 'uppercase', letterSpacing: 0.6, display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span>{cat.icon}</span>
                              <span>{cat.label}</span>
                            </span>
                            <span style={{ fontSize: 11, color: cat.cor, fontWeight: 700, opacity: 0.9 }}>
                              {selecionadosNoGrupo} / {itens.length} selecionados
                            </span>
                          </div>

                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                            {itens.map((q: QualificacaoCatalogo) => {
                              const sel = qualSelecionadas.includes(q.id);
                              return (
                                <button
                                  key={q.id}
                                  type="button"
                                  onClick={() => toggleQualificacao(q.id)}
                                  style={{
                                    padding: '5px 12px',
                                    borderRadius: 18,
                                    fontSize: 12,
                                    cursor: 'pointer',
                                    border: sel ? `1.5px solid ${cat.cor}` : '1.5px solid #d1d5db',
                                    background: sel ? cat.cor : '#ffffff',
                                    color: sel ? '#ffffff' : '#374151',
                                    fontWeight: sel ? 700 : 500,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 5,
                                    transition: 'all 0.15s ease',
                                    boxShadow: sel ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                                  }}
                                >
                                  {sel && <IconCheck size={12} />}
                                  <span>{q.nome}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}

                    {/* Grupo OUTROS se houver qualificações personalizadas */}
                    {qualificacoesAgrupadas['OUTROS'] && qualificacoesAgrupadas['OUTROS'].length > 0 && (
                      <div
                        style={{
                          background: '#f8fafc',
                          border: '1.5px solid #e2e8f0',
                          borderRadius: 10,
                          padding: '12px 14px',
                        }}
                      >
                        <div style={{ fontSize: 12, fontWeight: 800, color: '#475569', textTransform: 'uppercase', marginBottom: 8 }}>
                          🏷️ OUTRAS QUALIFICAÇÕES
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                          {qualificacoesAgrupadas['OUTROS'].map((q: QualificacaoCatalogo) => {
                            const sel = qualSelecionadas.includes(q.id);
                            return (
                              <button
                                key={q.id}
                                type="button"
                                onClick={() => toggleQualificacao(q.id)}
                                style={{
                                  padding: '5px 12px',
                                  borderRadius: 18,
                                  fontSize: 12,
                                  cursor: 'pointer',
                                  border: sel ? '1.5px solid #475569' : '1.5px solid #d1d5db',
                                  background: sel ? '#475569' : '#ffffff',
                                  color: sel ? '#ffffff' : '#374151',
                                  fontWeight: sel ? 700 : 500,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 5,
                                  transition: 'all 0.15s ease',
                                }}
                              >
                                {sel && <IconCheck size={12} />}
                                <span>{q.nome}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Criar nova qualificação inline */}
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', maxWidth: 480 }}>
                    <input
                      className="form-input"
                      style={{ flex: 1, padding: '7px 10px', fontSize: 12 }}
                      placeholder="Adicionar outra qualificação personalizada..."
                      value={novaQual}
                      onChange={(e) => setNovaQual(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleCriarNovaQualificacao();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="btn-secundario"
                      style={{
                        padding: '7px 14px',
                        fontSize: 12,
                        fontWeight: 700,
                        background: '#f8fafc',
                        border: '1px solid #cbd5e1',
                        color: '#334155',
                        borderRadius: 6,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                      onClick={handleCriarNovaQualificacao}
                      disabled={salvandoNovaQual || !novaQual.trim()}
                    >
                      {salvandoNovaQual ? 'Salvando...' : '+ Adicionar'}
                    </button>
                  </div>
                </div>

                {erroForm && <p className="form-erro" style={{ marginTop: 12 }}>{erroForm}</p>}
                <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
                  <IonButton size="small" shape="round" color="secondary" onClick={handleSalvarCandidato} disabled={salvandoCand}>
                    {salvandoCand ? 'Salvando...' : 'Salvar'}
                  </IonButton>
                  <IonButton size="small" shape="round" fill="outline" onClick={() => setShowFormCand(false)}>Cancelar</IonButton>
                </div>
              </div>
            );
          })()}

          {/* Lista de cooperados */}
          <div className="painel-lista">
            {candidatos.length === 0 && !carregandoCand && (
              <div className="painel-vazio">Nenhum cooperado encontrado.</div>
            )}
            {candidatos.map((c) => {
              const cor = COR_STATUS[c.status] ?? COR_STATUS[0];
              const tipo = COR_TIPO[c.tipo_contratacao || 'externo'];
              const isPre = c.status === 0;
              const isAtivo = c.status === 1;
              const isInativo = c.status === 2;
              const isReprovado = c.status === 3;
              const isDesligado = c.status === 4;

              return (
                <div key={c.id} className="painel-card" style={{ cursor: 'default', opacity: (isInativo || isDesligado) ? 0.8 : 1 }}>
                  <div className="painel-card-info" style={{ flex: 1 }}>
                    <div className="painel-card-titulo">
                      <h3 style={{ fontSize: 15 }}>{c.nome}</h3>
                      {c.matricula && (
                        <span style={{ fontSize: 12, fontWeight: 700, color: '#2e7d32', fontFamily: 'monospace' }}>
                          #{c.matricula}
                        </span>
                      )}
                      {c.matricula_anterior && (
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: 10,
                            background: '#fff3e0',
                            color: '#e65100',
                            border: '1px solid #ffe0b2',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                          title={`Cooperado recontratado após desligamento. Matrícula anterior: #${c.matricula_anterior}`}
                        >
                          🏷️ Recontratado (Antigo RA: #{c.matricula_anterior})
                        </span>
                      )}
                      <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 10px', borderRadius: 10, background: cor.bg, color: cor.color, border: `1px solid ${cor.color}33` }}>
                        {cor.label}
                      </span>
                      <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 10px', borderRadius: 10, background: tipo.bg, color: tipo.color, border: `1px solid ${tipo.color}33` }}>
                        {tipo.label}
                      </span>
                      {c.nota_avaliacao !== null && c.nota_avaliacao !== undefined && (
                        podeEditarNotaAprovado ? (
                          <button
                            type="button"
                            onClick={() => abrirModalAvaliacao(c)}
                            title="Clique para visualizar ou editar a nota e o parecer da prova (Exclusivo Administrador)"
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              padding: '2px 10px',
                              borderRadius: 10,
                              background: '#ede7f6',
                              color: '#4527a0',
                              border: '1px solid #b39ddb',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                            }}
                          >
                            <span>Nota: {Number(c.nota_avaliacao).toFixed(1)}</span>
                            <IconEdit size={11} style={{ opacity: 0.8 }} />
                          </button>
                        ) : (
                          <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 10px', borderRadius: 10, background: '#ede7f6', color: '#4527a0', border: '1px solid #d1c4e9' }}>
                            Nota: {Number(c.nota_avaliacao).toFixed(1)}
                          </span>
                        )
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap', marginTop: 4 }}>
                      <p className="painel-detalhe">CPF: {formatarCPF(c.cpf)}</p>
                      <p className="painel-detalhe">Cooperativa: {c.cooperativa}</p>
                      {c.email && <p className="painel-detalhe"><IconMail size={12} style={{ marginRight: 4 }} />{c.email}</p>}
                      {c.telefone && <p className="painel-detalhe"><IconPhone size={12} style={{ marginRight: 4 }} />{formatarTelefone(c.telefone)}</p>}
                      {c.alocacoes_ativas > 0 && (
                        <p className="painel-detalhe" style={{ color: '#2e7d32', fontWeight: 600 }}>
                          <IconPin size={12} style={{ marginRight: 4 }} />{c.alocacoes_ativas} alocação{c.alocacoes_ativas > 1 ? 'ões' : ''} ativa{c.alocacoes_ativas > 1 ? 's' : ''}
                        </p>
                      )}
                      {c.latitude && c.longitude && (
                        <p className="painel-detalhe">
                          <a
                            href={`https://www.google.com/maps?q=${c.latitude},${c.longitude}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              color: '#1565c0',
                              background: '#e3f2fd',
                              padding: '2px 8px',
                              borderRadius: 8,
                              textDecoration: 'none',
                              fontWeight: 600,
                              fontSize: 11,
                            }}
                            title="Abrir coordenadas no Google Maps"
                          >
                            <IconPin size={11} /> GPS: {c.latitude}, {c.longitude} ↗
                          </a>
                        </p>
                      )}
                    </div>
                    {c.qualificacoes && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 5 }}>
                        {c.qualificacoes.split(',').map((q, idx) => {
                          const est = obterEstiloQualificacao(q.trim());
                          return (
                            <span
                              key={idx}
                              style={{
                                fontSize: 11,
                                background: est.bg,
                                color: est.cor,
                                border: `1px solid ${est.border}`,
                                borderRadius: 12,
                                padding: '1px 8px',
                                fontWeight: 600,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 3,
                              }}
                            >
                              <span>{est.icon}</span>
                              <span>{q.trim()}</span>
                            </span>
                          );
                        })}
                      </div>
                    )}
                    {c.avaliado_em && (
                      <p className="painel-detalhe" style={{ fontSize: 11, marginTop: 2, color: '#555' }}>
                        Avaliado em {formatarDataBR(c.avaliado_em)}{c.avaliado_por_nome ? ` por ${c.avaliado_por_nome}` : ''}{c.observacao_avaliacao ? ` · Obs: ${c.observacao_avaliacao}` : ''}
                      </p>
                    )}
                    {isInativo && c.inativado_em && (
                      <p className="painel-detalhe" style={{ fontSize: 11, marginTop: 2, color: '#616161' }}>
                        Inativado em {formatarDataBR(c.inativado_em)}{c.inativado_por_nome ? ` por ${c.inativado_por_nome}` : ''}{c.motivo_inativacao ? ` · Motivo: ${c.motivo_inativacao}` : ''}
                      </p>
                    )}
                    {isDesligado && (
                      <p className="painel-detalhe" style={{ fontSize: 11, marginTop: 2, color: '#b71c1c' }}>
                        Desligado {c.data_desligamento ? `em ${formatarDataBR(c.data_desligamento)}` : c.inativado_em ? `em ${formatarDataBR(c.inativado_em)}` : ''}{c.inativado_por_nome ? ` por ${c.inativado_por_nome}` : ''}{c.motivo_desligamento ? ` · Motivo: ${c.motivo_desligamento}` : c.motivo_inativacao ? ` · Motivo: ${c.motivo_inativacao}` : ''}
                      </p>
                    )}
                  </div>
                  <div className="painel-card-acoes" style={{ gap: 6, flexDirection: 'column', alignItems: 'stretch' }}>
                    {temPermissao('ra.candidatos_criar') && (
                      <button className="btn-secundario" style={{ fontSize: 12, padding: '5px 12px', display: 'flex', alignItems: 'center', gap: 5 }} onClick={() => abrirEditarCandidato(c)}>
                        <IconEdit size={13} />Editar
                      </button>
                    )}

                    {/* Ações para Pré-cadastro (status === 0) */}
                    {isPre && podeAvaliarStatus && (
                      <>
                        <button
                          className="btn-secundario"
                          style={{ fontSize: 12, padding: '5px 12px', background: '#e8f5e9', color: '#2e7d32', border: '1px solid #a5d6a7', display: 'flex', alignItems: 'center', gap: 5, fontWeight: 700 }}
                          onClick={() => setModalAprovarPre({ aberto: true, candidato: c, observacao: '', salvando: false })}
                          title="Aprovar o pré-cadastro deste cooperado"
                        >
                          <IconCheck size={13} />Aprovar Pré-cadastro
                        </button>
                        <button
                          className="btn-secundario"
                          style={{ fontSize: 12, padding: '5px 12px', background: '#ffebee', color: '#c62828', border: '1px solid #ef9a9a', display: 'flex', alignItems: 'center', gap: 5, fontWeight: 700 }}
                          onClick={() => setModalReprovarPre({ aberto: true, candidato: c, motivo: '', salvando: false })}
                          title="Reprovar o pré-cadastro deste cooperado"
                        >
                          <IconX size={13} />Reprovar
                        </button>
                      </>
                    )}

                    {/* Ações para Cooperado Aprovado no Pré-cadastro (status === 1) */}
                    {isAtivo && podeAvaliarStatus && (c.nota_avaliacao === null || c.nota_avaliacao === undefined) && (
                      <button
                        className="btn-secundario"
                        style={{ fontSize: 12, padding: '5px 12px', background: '#e8f5e9', color: '#1b5e20', border: '1px solid #81c784', display: 'flex', alignItems: 'center', gap: 5, fontWeight: 700 }}
                        onClick={() => abrirModalAvaliacao(c, '')}
                        title="Inserir nota e parecer da avaliação teórica/prática da prova"
                      >
                        <IconEdit size={13} />Inserir Nota / Avaliar Prova
                      </button>
                    )}

                    {/* Ações para Reprovado na Prova (status === 3 e com nota registrada) */}
                    {isReprovado && c.nota_avaliacao !== null && c.nota_avaliacao !== undefined && podeAvaliarStatus && (
                      <button
                        className="btn-secundario"
                        style={{ fontSize: 12, padding: '5px 12px', background: '#ede7f6', color: '#512da8', border: '1px solid #d1c4e9', display: 'flex', alignItems: 'center', gap: 5, fontWeight: 700 }}
                        onClick={() => abrirModalAvaliacao(c, '')}
                        title="Registrar reavaliação / nova prova para cooperado que reprovou no teste"
                      >
                        <IconEdit size={13} />Reavaliar / Nova Prova
                      </button>
                    )}

                    {isAtivo && temPermissao('ra.candidatos_inativar') && (
                      <button className="btn-secundario" style={{ fontSize: 12, padding: '5px 12px', background: '#f5f5f5', color: '#616161', display: 'flex', alignItems: 'center', gap: 5 }} onClick={() => handleAbrirInativar(c)}>
                        <IconX size={13} />Inativar
                      </button>
                    )}

                    {(isInativo || isDesligado) && temPermissao('ra.candidatos_inativar') && (
                      <button className="btn-secundario" style={{ fontSize: 12, padding: '5px 12px', background: '#e8f5e9', color: '#2e7d32', display: 'flex', alignItems: 'center', gap: 5 }} onClick={() => handleReativar(c)}>
                        <IconCheck size={13} />{isDesligado ? 'Recontratar / Reativar' : 'Reativar'}
                      </button>
                    )}

                    {/* Botão Excluir exclusivo para Administrador */}
                    {ehAdmin && (
                      <button
                        className="btn-secundario"
                        style={{ fontSize: 12, padding: '5px 12px', background: '#ffebee', color: '#c62828', display: 'flex', alignItems: 'center', gap: 5, border: '1px solid #ffcdd2' }}
                        onClick={() => setModalExcluir({ aberto: true, candidato: c, salvando: false })}
                        title="Excluir cooperado permanentemente"
                      >
                        <IconTrash size={13} />Excluir
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── ABA: VAGAS & ALOCAÇÃO ───────────────────────────────────────── */}
      {aba === 'vagas' && (
        <div style={{ display: 'flex', gap: 20, alignItems: 'flex-start' }}>

          {/* Coluna esquerda: lista de vagas */}
          <div style={{ flex: '0 0 380px', minWidth: 0 }}>
            {/* Filtros */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
              <input
                className="form-input"
                style={{ height: 36 }}
                placeholder="Filtrar por cargo..."
                value={filtroVagaCargo}
                onChange={(e) => setFiltroVagaCargo(e.target.value)}
              />
              <select
                className="form-input"
                style={{ height: 36 }}
                value={filtroVagaTomador}
                onChange={(e) => setFiltroVagaTomador(e.target.value)}
              >
                <option value="">Filtrar tomador (Todos)</option>
                {tomadoresOpcoes.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <select
                className="form-input"
                style={{ height: 36 }}
                value={filtroVagaStatus}
                onChange={(e) => setFiltroVagaStatus(e.target.value as any)}
              >
                <option value="abertas">Vagas Abertas</option>
                <option value="fechadas">Vagas Fechadas</option>
                <option value="todas">Todas as Vagas</option>
              </select>
              <IonButton size="small" shape="round" color="secondary" onClick={carregarVagas}><IconSearch size={14} style={{ marginRight: 5 }} />Filtrar</IonButton>
            </div>

            {carregandoVagas && <p style={{ color: '#888', fontSize: 13 }}>Carregando vagas...</p>}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {vagas.length === 0 && !carregandoVagas && (
                <div className="painel-vazio" style={{ fontSize: 13 }}>Nenhuma vaga encontrada para os filtros selecionados.</div>
              )}
              {vagas.map((v) => {
                const selecionada = vagaSel?.id === v.id;
                const livre = v.vagas_livres > 0;
                const isFechada = !v.ativa || v.ativa === 0;
                return (
                  <div
                    key={v.id}
                    onClick={() => selecionarVaga(v)}
                    style={{
                      background: '#fff', border: `2px solid ${selecionada ? '#4a9e4f' : '#e0e0e0'}`,
                      borderRadius: 10, padding: '12px 16px', cursor: 'pointer',
                      boxShadow: selecionada ? '0 2px 12px rgba(74,158,79,0.15)' : '0 1px 4px rgba(0,0,0,0.05)',
                      transition: 'border 0.15s',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <div>
                        <div style={{ fontSize: 14, fontWeight: 700, color: '#1a1a1a', display: 'flex', alignItems: 'center', gap: 6 }}>
                          {v.cargo}
                          {isFechada && (
                            <span style={{ fontSize: 10, fontWeight: 700, padding: '1px 6px', borderRadius: 4, background: '#ffebee', color: '#c62828', border: '1px solid #ffcdd2' }}>
                              Fechada
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 12, color: '#666', marginTop: 2 }}>{v.nome_empresa}</div>
                        <div style={{ fontSize: 11, color: '#999' }}>{v.nome_unidade}</div>
                      </div>
                      <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 8, background: isFechada ? '#f5f5f5' : (livre ? '#e8f5e9' : '#fce4ec'), color: isFechada ? '#757575' : (livre ? '#2e7d32' : '#c62828'), flexShrink: 0 }}>
                        {isFechada ? 'Fechada' : `${v.vagas_livres} livre${v.vagas_livres !== 1 ? 's' : ''}`}
                      </span>
                    </div>
                    <OcupacaoBar ocupadas={v.ocupadas} total={v.total_vagas} />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Coluna direita: detalhe da vaga */}
          <div style={{ flex: 1, minWidth: 0 }}>
            {!vagaSel && (
              <div className="painel-vazio" style={{ marginTop: 0 }}>
                ← Selecione uma vaga para ver os detalhes
              </div>
            )}

            {vagaSel && (() => {
              const vagaFechada = !vagaSel.ativa || vagaSel.ativa === 0;
              return (
                <div style={{ background: '#fff', border: '1px solid #e0e0e0', borderRadius: 12, padding: '20px 24px' }}>
                  {/* Cabeçalho da vaga */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <h2 style={{ margin: '0', fontSize: 18, color: '#1a1a1a', fontWeight: 800 }}>{vagaSel.cargo}</h2>
                        {vagaSel.cbo && (
                          <span style={{ fontSize: 11, background: '#f0f4f8', color: '#1565c0', padding: '2px 8px', borderRadius: 6, fontWeight: 700 }}>
                            CBO: {vagaSel.cbo}
                          </span>
                        )}
                      </div>
                      <p style={{ margin: '4px 0 0', fontSize: 13, color: '#555' }}>{vagaSel.nome_empresa} — {vagaSel.nome_unidade}</p>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span style={{
                        fontSize: 12, fontWeight: 700, padding: '4px 12px', borderRadius: 14,
                        background: vagaFechada ? '#ffebee' : (vagaSel.vagas_livres === 0 ? '#e8f5e9' : '#fff8e1'),
                        color: vagaFechada ? '#c62828' : (vagaSel.vagas_livres === 0 ? '#2e7d32' : '#e65100'),
                        border: `1px solid ${vagaFechada ? '#ef9a9a' : (vagaSel.vagas_livres === 0 ? '#a5d6a7' : '#ffe082')}`,
                      }}>
                        {vagaFechada ? '🔒 Vaga Fechada' : (vagaSel.vagas_livres === 0 ? '✓ Vaga Preenchida' : '● Vaga em Aberto')}
                      </span>

                      {/* Botão de Fechar / Reabrir Vaga */}
                      {!vagaFechada ? (
                        <button
                          className="btn-secundario"
                          style={{
                            background: '#ffebee',
                            border: '1px solid #ef9a9a',
                            color: '#c62828',
                            fontWeight: 700,
                            fontSize: 12,
                            padding: '6px 14px',
                            borderRadius: 8,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                          }}
                          onClick={() => setModalFecharVaga({ aberto: true, vaga: vagaSel, ativa: false, statusCancelamento: '', motivo: '', salvando: false })}
                        >
                          <IconX size={13} /> Fechar Vaga
                        </button>
                      ) : (
                        <button
                          className="btn-secundario"
                          style={{
                            background: '#e8f5e9',
                            border: '1px solid #a5d6a7',
                            color: '#2e7d32',
                            fontWeight: 700,
                            fontSize: 12,
                            padding: '6px 14px',
                            borderRadius: 8,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                          }}
                          onClick={() => setModalFecharVaga({ aberto: true, vaga: vagaSel, ativa: true, statusCancelamento: '', motivo: '', salvando: false })}
                        >
                          <IconCheck size={13} /> Reabrir Vaga
                        </button>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 12, background: '#fbfcfb', border: '1px solid #eef2ee', borderRadius: 10, padding: '14px 16px', marginBottom: 16 }}>
                    <div>
                      <span style={{ fontSize: 11, color: '#777', display: 'block' }}>Total de Vagas</span>
                      <strong style={{ fontSize: 16, color: '#222' }}>{vagaSel.total_vagas}</strong>
                    </div>
                    <div>
                      <span style={{ fontSize: 11, color: '#777', display: 'block' }}>Ocupadas</span>
                      <strong style={{ fontSize: 16, color: '#2e7d32' }}>{vagaSel.ocupadas}</strong>
                    </div>
                    <div>
                      <span style={{ fontSize: 11, color: '#777', display: 'block' }}>Vagas Livres</span>
                      <strong style={{ fontSize: 16, color: vagaSel.vagas_livres > 0 ? '#1565c0' : '#c62828' }}>{vagaSel.vagas_livres}</strong>
                    </div>
                    <div>
                      <span style={{ fontSize: 11, color: '#777', display: 'block' }}>Salário Base</span>
                      <strong style={{ fontSize: 14, color: '#2e6b32' }}>{vagaSel.salario_base ? formatarMoeda(vagaSel.salario_base) : '—'}</strong>
                    </div>
                    <div>
                      <span style={{ fontSize: 11, color: '#777', display: 'block' }}>Escala / Regime</span>
                      <strong style={{ fontSize: 13, color: '#444' }}>{vagaSel.tipo_escala ?? '12x36'}</strong>
                    </div>
                  </div>

                  <div style={{ marginBottom: 20 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 6 }}>
                      <span style={{ color: '#555', fontWeight: 600 }}>Ocupação do Quadro da Vaga:</span>
                      <strong style={{ color: '#2e7d32' }}>
                        {Math.round((vagaSel.ocupadas / (vagaSel.total_vagas || 1)) * 100)}%
                      </strong>
                    </div>
                    <OcupacaoBar ocupadas={vagaSel.ocupadas} total={vagaSel.total_vagas} />
                  </div>

                  {/* Nota informativa de responsabilidade do RA vs Benefícios */}
                  <div style={{ background: '#f4f8f4', border: '1px solid #c8e6c9', borderRadius: 8, padding: '12px 16px', color: '#2e7d32', fontSize: 12, display: 'flex', alignItems: 'center', gap: 10 }}>
                    <IconCheck size={18} style={{ flexShrink: 0 }} />
                    <div>
                      <strong>Ficha de Vagas — Recrutamento & Admissão (RA)</strong><br />
                      <span style={{ color: '#555', fontSize: 11 }}>
                        O RA controla a abertura, quadro de vagas e fechamento da requisição. A alocação individual e parametrização dos benefícios é executada no Módulo de Benefícios.
                      </span>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* ── Modal: Aprovar Pré-cadastro ────────────────────────────────────── */}
      {modalAprovarPre.aberto && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, backdropFilter: 'blur(2px)' }}>
          <div style={{ background: '#fff', borderRadius: 14, padding: '24px 28px', width: 480, maxWidth: '95vw', boxShadow: '0 8px 32px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#1b5e20', display: 'flex', alignItems: 'center', gap: 8 }}>
                <IconCheck size={18} /> Aprovar Pré-cadastro
              </h3>
              <button
                onClick={() => setModalAprovarPre({ aberto: false, candidato: null, observacao: '', salvando: false })}
                style={{ background: 'none', border: 'none', fontSize: 22, cursor: 'pointer', color: '#aaa', padding: 0 }}
              >×</button>
            </div>

            <p style={{ margin: '0 0 12px', fontSize: 13, color: '#333', lineHeight: 1.5 }}>
              Deseja aprovar o pré-cadastro do cooperado <strong>{modalAprovarPre.candidato?.nome}</strong>?
            </p>

            <div style={{ background: '#f8fafc', padding: 12, borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12, color: '#475569', marginBottom: 14, lineHeight: 1.4 }}>
              ℹ️ Ao aprovar o pré-cadastro, o cooperado passa a ter status <strong>Aprovado</strong> no cadastro de RA, fica disponível para alocação em vagas, poderá receber a nota da prova e sua ficha será habilitada no módulo de Benefícios.
            </div>

            <div className="form-field" style={{ marginBottom: 16 }}>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Observação da aprovação (opcional)
              </label>
              <textarea
                className="form-input"
                rows={2}
                placeholder="Ex: Triagem cadastral validada com sucesso pelo RA."
                value={modalAprovarPre.observacao}
                onChange={(e) => setModalAprovarPre((p) => ({ ...p, observacao: e.target.value }))}
                style={{ width: '100%', boxSizing: 'border-box' }}
              />
            </div>

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <IonButton
                shape="round"
                fill="outline"
                onClick={() => setModalAprovarPre({ aberto: false, candidato: null, observacao: '', salvando: false })}
              >
                Cancelar
              </IonButton>
              <IonButton
                shape="round"
                color="success"
                onClick={handleConfirmarAprovarPre}
                disabled={modalAprovarPre.salvando}
              >
                {modalAprovarPre.salvando ? 'Aprovando...' : 'Confirmar Aprovação'}
              </IonButton>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: Reprovar Pré-cadastro ────────────────────────────────────── */}
      {modalReprovarPre.aberto && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, backdropFilter: 'blur(2px)' }}>
          <div style={{ background: '#fff', borderRadius: 14, padding: '24px 28px', width: 480, maxWidth: '95vw', boxShadow: '0 8px 32px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#c62828', display: 'flex', alignItems: 'center', gap: 8 }}>
                <IconX size={18} /> Reprovar Pré-cadastro
              </h3>
              <button
                onClick={() => setModalReprovarPre({ aberto: false, candidato: null, motivo: '', salvando: false })}
                style={{ background: 'none', border: 'none', fontSize: 22, cursor: 'pointer', color: '#aaa', padding: 0 }}
              >×</button>
            </div>

            <p style={{ margin: '0 0 12px', fontSize: 13, color: '#333', lineHeight: 1.5 }}>
              Confirma a reprovação do pré-cadastro de <strong>{modalReprovarPre.candidato?.nome}</strong>?
            </p>

            <div className="form-field" style={{ marginBottom: 16 }}>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 4 }}>
                Motivo da reprovação (opcional)
              </label>
              <textarea
                className="form-input"
                rows={3}
                placeholder="Ex: Candidato não atende aos requisitos necessários na triagem inicial."
                value={modalReprovarPre.motivo}
                onChange={(e) => setModalReprovarPre((p) => ({ ...p, motivo: e.target.value }))}
                style={{ width: '100%', boxSizing: 'border-box' }}
              />
            </div>

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <IonButton
                shape="round"
                fill="outline"
                onClick={() => setModalReprovarPre({ aberto: false, candidato: null, motivo: '', salvando: false })}
              >
                Cancelar
              </IonButton>
              <IonButton
                shape="round"
                color="danger"
                onClick={handleConfirmarReprovarPre}
                disabled={modalReprovarPre.salvando}
              >
                {modalReprovarPre.salvando ? 'Processando...' : 'Confirmar Reprovação'}
              </IonButton>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: Avaliação / Nota do Cooperado ───────────────────────────── */}
      {modalAvaliacao.aberto && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, backdropFilter: 'blur(2px)' }}>
          <div style={{ background: '#fff', borderRadius: 14, padding: '26px 30px', width: 480, maxWidth: '95vw', boxShadow: '0 8px 32px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#1a1a1a' }}>
                {modalAvaliacao.candidato?.nota_avaliacao !== null && modalAvaliacao.candidato?.nota_avaliacao !== undefined
                  ? 'Visualizar & Editar Nota da Prova'
                  : modalAvaliacao.candidato?.status === 3
                    ? 'Reavaliação / Nova Prova'
                    : 'Inserir Nota / Avaliação da Prova'}
              </h3>
              <button
                onClick={() => setModalAvaliacao({ aberto: false, candidato: null, nota: '', observacao: '', salvando: false, historico: [], carregandoHistorico: false })}
                style={{ background: 'none', border: 'none', fontSize: 22, cursor: 'pointer', color: '#aaa', padding: 0 }}
              >×</button>
            </div>

            <div style={{ background: '#f8faf8', border: '1px solid #e0e0e0', borderRadius: 8, padding: '10px 14px', marginBottom: 16, fontSize: 13, color: '#333' }}>
              <div>Cooperado: <strong>{modalAvaliacao.candidato?.nome}</strong></div>
              {modalAvaliacao.candidato?.cpf && (
                <div style={{ fontSize: 12, color: '#666', marginTop: 2 }}>
                  CPF: {formatarCPF(modalAvaliacao.candidato.cpf)} {modalAvaliacao.candidato?.matricula ? ` · Matrícula: ${modalAvaliacao.candidato.matricula}` : ''}
                </div>
              )}
              {modalAvaliacao.candidato?.avaliado_em && (
                <div style={{ fontSize: 11, color: '#2e7d32', marginTop: 4, fontWeight: 600 }}>
                  Última avaliação em {formatarDataBR(modalAvaliacao.candidato.avaliado_em)} {modalAvaliacao.candidato.avaliado_por_nome ? `por ${modalAvaliacao.candidato.avaliado_por_nome}` : ''}
                </div>
              )}
            </div>

            <div className="form-field" style={{ marginBottom: 14 }}>
              <label>Nota da Prova / Avaliação (0.0 a 10.0) *</label>
              <input
                className="form-input"
                type="number"
                step="0.1"
                min="0"
                max="10"
                placeholder="Ex: 8.5"
                value={modalAvaliacao.nota}
                onChange={(e) => setModalAvaliacao((p) => ({ ...p, nota: e.target.value }))}
                style={{ fontSize: 16, fontWeight: 700, width: '100%', boxSizing: 'border-box' }}
              />
            </div>

            {/* Resultado prévio com base na nota digitada */}
            {modalAvaliacao.nota !== '' && !isNaN(parseFloat(modalAvaliacao.nota.replace(',', '.'))) && (
              <div style={{
                padding: '10px 14px',
                borderRadius: 8,
                marginBottom: 14,
                background: parseFloat(modalAvaliacao.nota.replace(',', '.')) >= 7.0 ? '#e8f5e9' : '#ffebee',
                border: `1px solid ${parseFloat(modalAvaliacao.nota.replace(',', '.')) >= 7.0 ? '#a5d6a7' : '#ef9a9a'}`,
                color: parseFloat(modalAvaliacao.nota.replace(',', '.')) >= 7.0 ? '#2e7d32' : '#c62828',
                fontSize: 13,
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}>
                {parseFloat(modalAvaliacao.nota.replace(',', '.')) >= 7.0
                  ? <><span>✓</span> APROVADO NA PROVA (Nota ≥ 7.0 — Qualificação registrada. Matrícula oficial gerada na adesão 100%)</>
                  : <><span>✕</span> REPROVADO (Nota &lt; 7.0 — Poderá realizar nova prova futuramente)</>
                }
              </div>
            )}

            <div className="form-field" style={{ marginBottom: 14 }}>
              <label>Observações / Parecer da Prova (opcional)</label>
              <textarea
                className="form-input"
                rows={3}
                placeholder="Ex: Bom desempenho em raciocínio lógico e conhecimentos gerais..."
                value={modalAvaliacao.observacao}
                onChange={(e) => setModalAvaliacao((p) => ({ ...p, observacao: e.target.value }))}
                style={{ width: '100%', boxSizing: 'border-box' }}
              />
            </div>

            {/* Histórico de Avaliações / Alterações de Nota */}
            <div style={{ marginTop: 10, marginBottom: 16, borderTop: '1px solid #eee', paddingTop: 10 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#512da8', marginBottom: 6, display: 'flex', alignItems: 'center', gap: 6 }}>
                <IconEdit size={13} /> Histórico de Avaliações & Notas {modalAvaliacao.historico.length > 0 && `(${modalAvaliacao.historico.length})`}
              </div>
              {modalAvaliacao.carregandoHistorico && (
                <div style={{ fontSize: 11, color: '#999' }}>Carregando histórico...</div>
              )}
              {!modalAvaliacao.carregandoHistorico && modalAvaliacao.historico.length === 0 && (
                <div style={{ fontSize: 11, color: '#888', background: '#fafafa', padding: '6px 10px', borderRadius: 6, border: '1px dashed #ddd' }}>
                  Nenhum histórico anterior registrado para este cooperado.
                </div>
              )}
              {modalAvaliacao.historico.length > 0 && (
                <div style={{ maxHeight: 120, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {modalAvaliacao.historico.map((h) => {
                    const isAp = Number(h.nota_nova) >= 7.0;
                    return (
                      <div key={h.id} style={{ background: '#fbfbfb', border: '1px solid #eee', borderRadius: 6, padding: '6px 8px', fontSize: 11 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <div>
                            <span style={{ fontWeight: 700, color: isAp ? '#2e7d32' : '#c62828', marginRight: 6 }}>
                              Nota: {Number(h.nota_nova).toFixed(1)} ({isAp ? 'Aprovado' : 'Reprovado'})
                            </span>
                            {h.nota_anterior !== null && h.nota_anterior !== undefined && (
                              <span style={{ color: '#999', textDecoration: 'line-through' }}>
                                (Anterior: {Number(h.nota_anterior).toFixed(1)})
                              </span>
                            )}
                          </div>
                          <span style={{ color: '#888', fontSize: 10 }}>
                            {new Date(h.criado_em).toLocaleDateString('pt-BR')} · {h.usuario_nome || 'Sistema'}
                          </span>
                        </div>
                        {h.observacao_nova && (
                          <div style={{ color: '#555', marginTop: 2 }}>
                            {h.observacao_nova}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <IonButton
                shape="round"
                fill="outline"
                onClick={() => setModalAvaliacao({ aberto: false, candidato: null, nota: '', observacao: '', salvando: false, historico: [], carregandoHistorico: false })}
              >
                Cancelar
              </IonButton>
              <IonButton
                shape="round"
                color={parseFloat(modalAvaliacao.nota.replace(',', '.')) >= 7.0 ? 'success' : 'danger'}
                onClick={handleConfirmarAvaliacao}
                disabled={modalAvaliacao.salvando || modalAvaliacao.nota === ''}
              >
                {modalAvaliacao.salvando
                  ? 'Salvando...'
                  : modalAvaliacao.candidato?.nota_avaliacao !== null && modalAvaliacao.candidato?.nota_avaliacao !== undefined
                    ? 'Salvar Alterações de Nota'
                    : 'Salvar Nota da Prova'}
              </IonButton>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: Inativar cooperado ────────────────────────────────────── */}
      {modalInativar.aberto && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: '#fff', borderRadius: 14, padding: '24px 28px', width: 440, maxWidth: '95vw', boxShadow: '0 8px 32px rgba(0,0,0,0.18)' }}>
            <h3 style={{ margin: '0 0 12px', fontSize: 16, color: '#c62828', fontWeight: 700 }}>
              Inativar cooperado
            </h3>
            <p style={{ fontSize: 13, color: '#444', margin: '0 0 16px', lineHeight: 1.4 }}>
              Tem certeza que deseja inativar <strong>{modalInativar.candidato?.nome}</strong>? O cooperado não poderá receber novas alocações enquanto estiver inativo.
            </p>
            <div className="form-field" style={{ marginBottom: 16 }}>
              <label>Motivo da inativação (opcional)</label>
              <textarea
                className="form-input"
                rows={3}
                placeholder="Ex: Desligamento a pedido, encerramento de contrato..."
                value={modalInativar.motivo}
                onChange={(e) => setModalInativar((p) => ({ ...p, motivo: e.target.value }))}
                style={{ width: '100%', boxSizing: 'border-box' }}
              />
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <IonButton shape="round" fill="outline" onClick={() => setModalInativar({ aberto: false, candidato: null, motivo: '', salvando: false })}>
                Cancelar
              </IonButton>
              <IonButton shape="round" color="danger" onClick={handleConfirmarInativar} disabled={modalInativar.salvando}>
                {modalInativar.salvando ? 'Inativando...' : 'Confirmar Inativação'}
              </IonButton>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: Excluir cooperado (Administrador) ────────────────────── */}
      {modalExcluir.aberto && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: '#fff', borderRadius: 14, padding: '24px 28px', width: 460, maxWidth: '95vw', boxShadow: '0 8px 32px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
              <div style={{ width: 42, height: 42, borderRadius: 21, background: '#ffebee', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#c62828', flexShrink: 0 }}>
                <IconTrash size={22} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: 17, color: '#c62828', fontWeight: 700 }}>
                  Excluir Cooperado
                </h3>
                <span style={{ fontSize: 12, color: '#777' }}>Ação exclusiva de Administrador</span>
              </div>
            </div>

            <p style={{ fontSize: 13, color: '#444', margin: '0 0 14px', lineHeight: 1.5 }}>
              Tem certeza que deseja excluir o cooperado <strong>{modalExcluir.candidato?.nome}</strong>{modalExcluir.candidato?.cpf ? ` (CPF: ${formatarCPF(modalExcluir.candidato.cpf)})` : ''}?
            </p>

            <div style={{ background: '#fff3e0', border: '1px solid #ffe0b2', borderRadius: 8, padding: '10px 14px', marginBottom: 18, fontSize: 12, color: '#e65100', lineHeight: 1.4 }}>
              ⚠️ <strong>Atenção:</strong> Esta ação é <strong>irreversível</strong> e removerá todos os dados pessoais, documentos, dados bancários e histórico vinculados a este cooperado.
            </div>

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <IonButton shape="round" fill="outline" onClick={() => setModalExcluir({ aberto: false, candidato: null, salvando: false })} disabled={modalExcluir.salvando}>
                Cancelar
              </IonButton>
              <IonButton shape="round" color="danger" onClick={handleConfirmarExcluir} disabled={modalExcluir.salvando}>
                {modalExcluir.salvando ? 'Excluindo...' : 'Confirmar Exclusão'}
              </IonButton>
            </div>
          </div>
        </div>
      )}



      {/* ── Modal: Alocar cooperado ─────────────────────────────────────── */}
      {showModalAlocar && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: '#fff', borderRadius: 14, padding: '28px 32px', width: 480, maxWidth: '95vw', boxShadow: '0 8px 32px rgba(0,0,0,0.18)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
              <h2 style={{ margin: 0, fontSize: 17 }}>Alocar cooperado</h2>
              <button onClick={() => setShowModalAlocar(false)} style={{ background: 'none', border: 'none', fontSize: 22, cursor: 'pointer', color: '#bbb' }}>×</button>
            </div>

            <p style={{ margin: '0 0 16px', fontSize: 13, color: '#555' }}>
              Vaga: <strong>{vagaSel?.cargo}</strong> — {vagaSel?.nome_empresa}
            </p>

            {/* Busca de cooperado */}
            <div className="form-field">
              <label>Buscar cooperado (nome, CPF, matrícula ou aptidão/qualificação) *</label>
              <input
                className="form-input"
                placeholder="Digite nome, CPF, matrícula ou aptidão..."
                value={buscaAlocar}
                onChange={(e) => { setBuscaAlocar(e.target.value); setCandAlocar(null); }}
              />
              {buscando && <span className="form-hint">Buscando...</span>}
            </div>

            {/* Resultados da busca */}
            {resultadosBusca.length > 0 && !candAlocar && (
              <div style={{ border: '1px solid #e0e0e0', borderRadius: 8, overflow: 'hidden', marginBottom: 12, maxHeight: 180, overflowY: 'auto' }}>
                {resultadosBusca.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => { setCandAlocar(r); setBuscaAlocar(r.nome); setResultadosBusca([]); }}
                    style={{ display: 'block', width: '100%', padding: '10px 14px', textAlign: 'left', background: 'none', border: 'none', borderBottom: '1px solid #f0f0f0', cursor: 'pointer', fontSize: 13 }}
                  >
                    <div>
                      <strong>{r.nome}</strong>
                      <span style={{ color: '#777', marginLeft: 10 }}>{formatarCPF(r.cpf)}</span>
                      {r.matricula && <span style={{ color: '#1565c0', marginLeft: 10, fontSize: 11 }}>{r.matricula}</span>}
                    </div>
                    {r.qualificacoes && (
                      <div style={{ marginTop: 4, display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        {r.qualificacoes.split(',').map((q, idx) => (
                          <span key={idx} style={{ background: '#e3f2fd', color: '#1565c0', borderRadius: 4, padding: '2px 6px', fontSize: 10, fontWeight: 600 }}>
                            {q.trim()}
                          </span>
                        ))}
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )}

            {candAlocar && (
              <div style={{ background: '#e8f5e9', border: '1px solid #a5d6a7', borderRadius: 8, padding: '10px 12px', marginBottom: 12, fontSize: 13, color: '#2e7d32' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <IconCheck size={14} />Selecionado: <strong>{candAlocar.nome}</strong>
                  {candAlocar.matricula && <span style={{ marginLeft: 8, color: '#1565c0', fontWeight: 600 }}>Matrícula: {candAlocar.matricula}</span>}
                </div>
                {candAlocar.qualificacoes && (
                  <div style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
                    <span style={{ fontSize: 11, fontWeight: 600, color: '#2e7d32' }}>Aptidões:</span>
                    {candAlocar.qualificacoes.split(',').map((q, idx) => (
                      <span key={idx} style={{ background: '#c8e6c9', color: '#1b5e20', borderRadius: 4, padding: '1px 6px', fontSize: 10, fontWeight: 600 }}>
                        {q.trim()}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="form-row">
              <div className="form-field">
                <label>Data de início *</label>
                <input className="form-input" type="date" value={dataInicioAlocar} onChange={(e) => setDataInicioAlocar(e.target.value)} />
              </div>
              <div className="form-field">
                <label>Observações</label>
                <input className="form-input" value={obsAlocar} onChange={(e) => setObsAlocar(e.target.value)} />
              </div>
            </div>

            {erroAlocar && <p className="form-erro" style={{ marginBottom: 12 }}>{erroAlocar}</p>}

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
              <IonButton shape="round" fill="outline" onClick={() => setShowModalAlocar(false)}>Cancelar</IonButton>
              <IonButton shape="round" color="secondary" onClick={handleAlocar} disabled={alocando || !candAlocar}>
                {alocando ? 'Alocando...' : 'Confirmar alocação'}
              </IonButton>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: Fechar / Reabrir Vaga ──────────────────────────────────── */}
      {modalFecharVaga.aberto && modalFecharVaga.vaga && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000 }}>
          <div style={{ background: '#fff', borderRadius: 14, padding: '26px 30px', width: 480, maxWidth: '95vw', boxShadow: '0 8px 32px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: modalFecharVaga.ativa ? '#2e7d32' : '#c62828' }}>
                {modalFecharVaga.ativa ? 'Reabrir Vaga' : 'Fechar / Encerrar Vaga'}
              </h3>
              <button
                onClick={() => setModalFecharVaga({ aberto: false, vaga: null, ativa: false, statusCancelamento: '', motivo: '', salvando: false })}
                style={{ background: 'none', border: 'none', fontSize: 22, cursor: 'pointer', color: '#aaa', padding: 0 }}
              >×</button>
            </div>

            <div style={{ background: '#f9fbf9', border: '1px solid #e5ebe5', borderRadius: 10, padding: '12px 16px', marginBottom: 16 }}>
              <p style={{ margin: '0 0 4px', fontSize: 14, fontWeight: 700, color: '#1a1a1a' }}>
                {modalFecharVaga.vaga.cargo}
              </p>
              <p style={{ margin: 0, fontSize: 12, color: '#666' }}>
                {modalFecharVaga.vaga.nome_empresa} — {modalFecharVaga.vaga.nome_unidade}
              </p>
            </div>

            <p style={{ fontSize: 13, color: '#444', lineHeight: 1.5, marginBottom: 16 }}>
              {modalFecharVaga.ativa ? (
                <>Você está prestes a <strong>reabrir</strong> esta vaga no sistema para novas alocações e processos seletivos.</>
              ) : (
                <>Você está prestes a <strong>fechar</strong> esta vaga. Ela deixará de receber novas alocações até ser reaberta.</>
              )}
            </p>

            {/* Seletor de STATUS VAGA CANCELADA */}
            {!modalFecharVaga.ativa && (
              <div className="form-field" style={{ marginBottom: 14 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontWeight: 700, fontSize: 13, color: '#334155', marginBottom: 6 }}>
                  STATUS VAGA CANCELADA <span style={{ color: '#dc2626' }}>*</span>
                </label>
                <select
                  className="form-input"
                  style={{
                    padding: '9px 10px',
                    borderColor: !modalFecharVaga.statusCancelamento ? '#fca5a5' : '#cbd5e1',
                    fontWeight: 600,
                    background: '#fff',
                  }}
                  value={modalFecharVaga.statusCancelamento}
                  onChange={(e) => setModalFecharVaga((prev) => ({ ...prev, statusCancelamento: e.target.value }))}
                  required
                >
                  <option value="">Selecione o motivo do cancelamento...</option>
                  {MOTIVOS_CANCELAMENTO_VAGA.map((opt) => (
                    <option key={opt} value={opt}>{opt}</option>
                  ))}
                </select>
                {!modalFecharVaga.statusCancelamento && (
                  <span style={{ fontSize: 11.5, color: '#dc2626', marginTop: 4, display: 'block', fontWeight: 500 }}>
                    * A seleção do motivo do cancelamento é obrigatória.
                  </span>
                )}
              </div>
            )}

            {/* Candidato Encontrado: busca e vínculo automático à vaga */}
            {candidatoEncontradoSelecionado && (
              <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 10, padding: '12px 14px', marginBottom: 14 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontWeight: 700, fontSize: 13, color: '#334155', marginBottom: 6 }}>
                  Candidato encontrado <span style={{ color: '#dc2626' }}>*</span>
                </label>

                {candEncontrado ? (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, background: '#fff', border: '1px solid #86efac', borderRadius: 8, padding: '8px 12px' }}>
                    <div style={{ minWidth: 0 }}>
                      <strong style={{ fontSize: 13, color: '#14532d' }}>{candEncontrado.nome}</strong>
                      <div style={{ fontSize: 11.5, color: '#555' }}>
                        {candEncontrado.cpf ? formatarCPF(candEncontrado.cpf) : 'Sem CPF'}
                        {candEncontrado.matricula ? ` · Matrícula ${candEncontrado.matricula}` : ''}
                        {' · '}{Number(candEncontrado.status) === 0 ? 'Pré-cadastro' : 'Aprovado'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCandEncontrado(null)}
                      disabled={modalFecharVaga.salvando}
                      style={{ background: 'none', border: '1px solid #cbd5e1', borderRadius: 6, padding: '4px 10px', fontSize: 12, cursor: 'pointer', color: '#334155' }}
                    >
                      Trocar
                    </button>
                  </div>
                ) : (
                  <>
                    <input
                      className="form-input"
                      autoFocus
                      placeholder="Buscar por nome, CPF ou matrícula (pré-cadastro ou aprovados)"
                      value={buscaCandEncontrado}
                      onChange={(e) => setBuscaCandEncontrado(e.target.value)}
                      style={{ padding: '9px 10px', background: '#fff' }}
                    />
                    <div style={{ maxHeight: 180, overflowY: 'auto', marginTop: 6 }}>
                      {buscandoCandEncontrado && <div style={{ fontSize: 12, color: '#64748b', padding: '6px 2px' }}>Buscando...</div>}
                      {!buscandoCandEncontrado && buscaCandEncontrado.trim().length >= 2 && resultadosCandEncontrado.length === 0 && (
                        <div style={{ fontSize: 12, color: '#64748b', padding: '6px 2px' }}>Nenhum candidato em pré-cadastro ou aprovado encontrado.</div>
                      )}
                      {resultadosCandEncontrado.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setCandEncontrado(c)}
                          style={{ display: 'block', width: '100%', textAlign: 'left', background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, padding: '7px 10px', marginBottom: 4, cursor: 'pointer' }}
                        >
                          <strong style={{ fontSize: 13, color: '#1a1a1a' }}>{c.nome}</strong>
                          <span style={{ fontSize: 11.5, color: '#64748b', marginLeft: 6 }}>
                            {c.cpf ? formatarCPF(c.cpf) : ''}{c.matricula ? ` · ${c.matricula}` : ''} · {Number(c.status) === 0 ? 'Pré-cadastro' : 'Aprovado'}
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                )}

                <label style={{ display: 'block', fontWeight: 700, fontSize: 13, color: '#334155', margin: '10px 0 6px' }}>
                  Início na vaga <span style={{ color: '#dc2626' }}>*</span>
                </label>
                <input
                  type="date"
                  className="form-input"
                  value={inicioCandEncontrado}
                  onChange={(e) => setInicioCandEncontrado(e.target.value)}
                  style={{ padding: '8px 10px', background: '#fff' }}
                />

                <p style={{ margin: '8px 0 0', fontSize: 11.5, color: '#166534', lineHeight: 1.4 }}>
                  Ao confirmar, o candidato é alocado nesta vaga (recebendo o convite do Portal do Cooperado) e a vaga é fechada.
                </p>
                {modalFecharVaga.vaga.vagas_livres <= 0 && (
                  <p style={{ margin: '6px 0 0', fontSize: 11.5, color: '#b91c1c', fontWeight: 600 }}>
                    Esta vaga não tem posição livre: não será possível vincular um novo candidato.
                  </p>
                )}
              </div>
            )}

            <div className="form-field" style={{ marginBottom: 20 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontWeight: 700, fontSize: 13, color: '#334155', marginBottom: 6 }}>
                Observações adicionais (Opcional)
              </label>
              <textarea
                className="form-input"
                style={{
                  minHeight: 70,
                  resize: 'vertical',
                }}
                placeholder={modalFecharVaga.ativa ? 'Ex: Reabertura solicitada pelo cliente...' : 'Detalhes adicionais sobre o cancelamento/fechamento...'}
                value={modalFecharVaga.motivo}
                onChange={(e) => setModalFecharVaga((prev) => ({ ...prev, motivo: e.target.value }))}
              />
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <IonButton
                shape="round"
                fill="outline"
                disabled={modalFecharVaga.salvando}
                onClick={() => setModalFecharVaga({ aberto: false, vaga: null, ativa: false, statusCancelamento: '', motivo: '', salvando: false })}
              >
                Cancelar
              </IonButton>
              <IonButton
                shape="round"
                color={modalFecharVaga.ativa ? 'secondary' : 'danger'}
                disabled={modalFecharVaga.salvando || (!modalFecharVaga.ativa && !modalFecharVaga.statusCancelamento) || (candidatoEncontradoSelecionado && (!candEncontrado || !inicioCandEncontrado))}
                onClick={handleConfirmarFecharVaga}
              >
                {modalFecharVaga.salvando ? 'Salvando...' : (modalFecharVaga.ativa ? 'Confirmar Reabertura' : candidatoEncontradoSelecionado ? 'Vincular e Fechar Vaga' : 'Confirmar Fechamento')}
              </IonButton>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal: Central de Notificações do RA ─────────────────────────── */}
      {showModalNotificacoes && (
        <div
          onClick={() => setShowModalNotificacoes(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.5)',
            backdropFilter: 'blur(2px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10000,
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#ffffff',
              borderRadius: 16,
              width: 580,
              maxWidth: '95vw',
              maxHeight: '85vh',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 12px 40px rgba(0,0,0,0.22)',
              border: '1px solid #e0e0e0',
              overflow: 'hidden',
            }}
          >
            {/* Modal Header */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '18px 24px',
                background: '#fafafa',
                borderBottom: '1px solid #eaeaea',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 36,
                    height: 36,
                    borderRadius: 10,
                    background: '#fff3e0',
                    color: '#e65100',
                  }}
                >
                  <IconBell size={20} />
                </span>
                <div>
                  <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: '#1a1a1a', display: 'flex', alignItems: 'center', gap: 8 }}>
                    Notificações do Sistema
                    {alertasPendentes.length > 0 ? (
                      <span style={{ fontSize: 11, background: '#c62828', color: '#fff', padding: '2px 8px', borderRadius: 10, fontWeight: 700 }}>
                        {alertasPendentes.length} pendente(s)
                      </span>
                    ) : (
                      <span style={{ fontSize: 11, background: '#e8f5e9', color: '#2e7d32', padding: '2px 8px', borderRadius: 10, fontWeight: 700 }}>
                        Tudo lido ✓
                      </span>
                    )}
                  </h2>
                  <p style={{ margin: '2px 0 0', fontSize: 12, color: '#666' }}>
                    Alertas de atualização de documentos, cadastros e validações pendentes
                  </p>
                </div>
              </div>

              <button
                onClick={() => setShowModalNotificacoes(false)}
                style={{
                  background: 'none',
                  border: 'none',
                  fontSize: 22,
                  cursor: 'pointer',
                  color: '#888',
                  padding: 4,
                  lineHeight: 1,
                }}
              >
                ×
              </button>
            </div>

            {/* Modal Content - List */}
            <div style={{ padding: '16px 20px', overflowY: 'auto', maxHeight: 'calc(80vh - 130px)' }}>
              {alertasPendentes.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '30px 20px', color: '#888' }}>
                  <IconCheck size={36} style={{ color: '#4caf50' }} />
                  <p style={{ marginTop: 10, fontSize: 14, fontWeight: 500 }}>Nenhuma notificação pendente no momento.</p>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {alertasPendentes.map((alerta) => (
                    <div
                      key={alerta.id}
                      style={{
                        background: '#ffffff',
                        border: '1px solid #ffe0b2',
                        borderRadius: 10,
                        padding: '12px 14px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        boxShadow: '0 1px 4px rgba(0,0,0,0.03)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 10, flex: 1, minWidth: 240 }}>
                        <span
                          style={{
                            marginTop: 2,
                            color: alerta.tipo === 'documento_validado' ? '#2e7d32' : alerta.tipo === 'documento_rejeitado' ? '#c62828' : '#e65100',
                          }}
                        >
                          {alerta.tipo.startsWith('documento_') ? <IconFile size={18} /> : <IconBell size={18} />}
                        </span>
                        <div>
                          <div style={{ fontSize: 13, color: '#222', fontWeight: 600, lineHeight: 1.4 }}>
                            {alerta.mensagem}
                          </div>
                          <div style={{ fontSize: 11, color: '#888', marginTop: 4 }}>
                            {alerta.candidato_nome && <strong style={{ color: '#444' }}>{alerta.candidato_nome} </strong>}
                            {alerta.matricula && ` · Matrícula: ${alerta.matricula} `}
                            · {new Date(alerta.criado_em).toLocaleString('pt-BR')}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                        <button
                          onClick={() => visualizarAlerta(alerta)}
                          style={{
                            background: '#e8f5e9',
                            border: '1px solid #a5d6a7',
                            color: '#2e7d32',
                            borderRadius: 6,
                            padding: '6px 10px',
                            fontSize: 12,
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          Ver na lista
                        </button>
                        <button
                          onClick={() => handleMarcarAlertaLido(alerta.id)}
                          title="Marcar como lida"
                          style={{
                            background: '#f5f5f5',
                            border: '1px solid #e0e0e0',
                            color: '#666',
                            borderRadius: 6,
                            padding: '6px 8px',
                            fontSize: 12,
                            cursor: 'pointer',
                          }}
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '12px 20px',
                background: '#fafafa',
                borderTop: '1px solid #eaeaea',
              }}
            >
              {alertasPendentes.length > 0 ? (
                <button
                  onClick={handleMarcarTodosAlertasLidos}
                  style={{
                    background: '#fff',
                    border: '1px solid #ffb74d',
                    borderRadius: 6,
                    padding: '6px 12px',
                    fontSize: 12,
                    fontWeight: 700,
                    color: '#bf360c',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <IconCheck size={14} /> Marcar todas como lidas
                </button>
              ) : <div />}

              <IonButton
                size="small"
                shape="round"
                fill="outline"
                onClick={() => setShowModalNotificacoes(false)}
              >
                Fechar
              </IonButton>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Ra;
