import React, { useEffect, useState } from 'react';
import { IonButton, IonModal } from '@ionic/react';
import {
  EmpresaResumoParametro,
  EmpresaDetalheParametro,
  UnidadeParametro,
  VagaParametro,
  LogAcao,
  Incremento,
  AgendaItem,
  AtividadePrimaria,
  NovaVaga,
  DadosUnidadeForm,
  TipoEscalaParam,
  TipoInsalubridadeParam,
  PeriodicidadeParam,
  StatusAgendaParam,
  ROTULO_PERIODICIDADE,
  ROTULO_INSALUBRIDADE,
  ROTULO_ESCALA,
  listarEmpresasParametro,
  obterEmpresaParametro,
  alterarStatusEmpresaParametro,
  listarLogEmpresa,
  criarUnidade,
  atualizarUnidade,
  alternarAtivacaoUnidade,
  criarVaga,
  atualizarVaga,
  registrarIncremento,
  listarIncrementos,
  alternarAtivacaoVaga,
  listarAgendaVaga,
  atualizarStatusAgenda,
  regerarAgendaVaga,
  listarAtividadesPrimarias,
  alterarExecutivoEmpresaParametro,
  alterarRepresentanteEmpresaParametro,
  alterarSupervisorEmpresaParametro,
  type RecebePorParam,
} from '../../api/parametroApi';
import { listarUsuarios, Usuario } from '../../api/usuariosApi';
import { agendarReuniao, listarAgendaSupervisor, Reuniao, ROTULO_STATUS_REUNIAO } from '../../api/executivoApi';
import { buscarEnderecoPorCep, formatarCEP, formatarCNPJ, formatarCPF, formatarDataBR, formatarMoeda, formatarTelefone, dataHoje } from '../../utils/formatters';
import { IconEdit, IconCalendar, IconMail, IconPhone, IconMapPin, IconUser, IconAlert, IconTarget, IconSettings, IconClipboard, IconSearch, IconBuilding, IconDownload, IconFile } from '../../components/Icons';
import { usePermissoes } from '../../auth/PermissoesContext';
import { VALOR_PADRAO_VR_DIARIO, VALOR_PADRAO_VT_UNITARIO } from '../../components/CustoPorFuncaoSimulator';
import { calcularAdicionalNoturno, HORAS_NOTURNAS, insalubridadeDaVaga, valorInformado, valorInsalubridadeMensal, valorInsalubridadeUnitario } from '../../utils/adicionalNoturno';
import { useAuth } from '../../auth/AuthContext';

const STATUS_COR: Record<string, { bg: string; color: string }> = {
  Ativo: { bg: '#e8f5e9', color: '#2e7d32' },
  Inativo: { bg: '#fce4ec', color: '#c62828' },
  Cadastrado: { bg: '#e3f2fd', color: '#1565c0' },
  Suspenso: { bg: '#fff8e1', color: '#e65100' },
  'Primeiro Contato': { bg: '#f3e5f5', color: '#6a1b9a' },
  'Visita Realizada': { bg: '#e8eaf6', color: '#283593' },
  'Proposta Enviada': { bg: '#fff3e0', color: '#e65100' },
  'Em Negociação': { bg: '#fce4ec', color: '#880e4f' },
  'Negócio Fechado': { bg: '#e8f5e9', color: '#1b5e20' },
  'Negócio Perdido': { bg: '#efebe9', color: '#4e342e' },
};

const ROTULO_ACAO: Record<string, string> = {
  criar_unidade: '+ Ficha criada',
  editar_unidade: '✎ Ficha editada',
  ativar_unidade: '▶ Ficha ativada',
  inativar_unidade: '⏸ Ficha inativada',
  criar_vaga: '+ Vaga criada',
  editar_vaga: '✎ Vaga editada',
  ativar_vaga: '▶ Vaga ativada',
  inativar_vaga: '⏸ Vaga inativada',
  incremento_vaga: '↕ Incremento de vaga',
  alterar_status_empresa: '⚙ Status alterado',
};

// ── Formulários e Estados Padrão ─────────────────────────────────────────────

const FORM_UNIDADE_VAZIO = {
  nomeUnidade: '',
  cep: '',
  rua: '',
  numero: '',
  complemento: '',
  bairro: '',
  cidade: '',
  uf: '',
  contatoResponsavel: '',
  observacoes: '',
  taxaServico: '',
  periodoApuracao: '',
  apresentacaoCliente: '',
  dataEnvioBoleto: '',
  apresentacaoFaturamento: '',
  vencimento: '',
  repasseCooperado: '',
  obsFechamento: '',
  obsFaturamento: '',
  obsFinanceiro: '',
  respComercial: '',
  respComercialTelefone: '',
  respComercialCelular: '',
  respComercialEmail: '',
  respAdministrativo: '',
  respAdmTelefone: '',
  respAdmCelular: '',
  respAdmEmail: '',
};

type FormUnidade = typeof FORM_UNIDADE_VAZIO;

/** Campos da ficha que podem vir da proposta comercial (Condições de Cobrança e contatos). */
const CAMPOS_DA_PROPOSTA = [
  'taxaServico', 'periodoApuracao', 'apresentacaoCliente', 'dataEnvioBoleto', 'apresentacaoFaturamento',
  'vencimento', 'repasseCooperado', 'obsFechamento', 'obsFaturamento', 'obsFinanceiro',
  'respComercial', 'respComercialTelefone', 'respComercialEmail',
  'respAdministrativo', 'respAdmTelefone', 'respAdmEmail',
] as const;

/**
 * Converte os dados da proposta da empresa nos campos da ficha. Só devolve o que
 * existe na proposta; o restante continua sendo preenchido manualmente.
 */
function camposFichaDaProposta(empresa: EmpresaDetalheParametro | null): Partial<FormUnidade> {
  if (!empresa) return {};
  const p = empresa.proposta;
  const dia = (v: number | null | undefined) => (v != null && v !== ('' as unknown) ? `Dia ${String(v).padStart(2, '0')}` : '');
  const dias = (v: number | null | undefined) => (v != null && v !== ('' as unknown) ? `${v} dia${Number(v) === 1 ? '' : 's'}` : '');
  const sim = (v: number | boolean | null | undefined) => (v == null ? null : Boolean(Number(v)));
  const campos: Partial<FormUnidade> = {};

  if (p) {
    if (p.fat_taxa_servico != null && p.fat_taxa_servico !== '') {
      const taxa = `${Number(p.fat_taxa_servico).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
      const impostos = sim(p.fat_impostos);
      campos.taxaServico = impostos == null ? taxa : impostos ? `${taxa} + impostos` : `${taxa} (sem impostos)`;
    }
    // Período de apuração: texto livre na proposta (ex.: "01 a 30"); propostas antigas tinham só o dia
    const periodo = p.fat_periodo_apuracao == null ? '' : String(p.fat_periodo_apuracao).trim();
    campos.periodoApuracao = /^\d{1,2}$/.test(periodo) ? dia(Number(periodo)) : periodo;
    campos.apresentacaoCliente = dia(p.fat_apresentacao_cliente);
    campos.dataEnvioBoleto = dia(p.fat_data_envio_boleto);
    campos.apresentacaoFaturamento = dia(p.fat_apresentacao_faturamento);
    campos.vencimento = dias(p.fat_vencimento);
    campos.repasseCooperado = dia(p.fat_repasse_cooperado);
    // Adiantamento não tem campo próprio na ficha: vai para as observações do fechamento
    const adiantamento = sim(p.fat_tera_adiantamento);
    if (adiantamento != null) {
      campos.obsFechamento = adiantamento
        ? ['Terá adiantamento: Sim.',
          p.fat_vencimento_adiantamento != null ? `Vencimento do adiantamento: ${dias(p.fat_vencimento_adiantamento)}.` : '',
          p.fat_repasse_adiantamento != null ? `Repasse do adiantamento: ${dia(p.fat_repasse_adiantamento).toLowerCase()}.` : '',
        ].filter(Boolean).join(' ')
        : 'Terá adiantamento: Não.';
    }
    campos.obsFaturamento = p.fat_obs_faturamento?.trim() ?? '';
    campos.obsFinanceiro = p.fat_obs_financeiro?.trim() ?? '';
    // Responsável comercial = executivo de contas que fez a proposta
    campos.respComercial = p.executivo_nome ?? '';
    campos.respComercialTelefone = p.executivo_telefone ?? '';
    campos.respComercialEmail = p.executivo_email ?? '';
  }
  // Responsável administrativo = representante da empresa informado na proposta
  campos.respAdministrativo = empresa.representante ?? '';
  campos.respAdmTelefone = empresa.telefone_empresa ?? '';
  campos.respAdmEmail = empresa.email_empresa ?? '';

  return Object.fromEntries(Object.entries(campos).filter(([, v]) => v)) as Partial<FormUnidade>;
}

/** Completa somente os campos vazios da ficha com os dados da proposta (não sobrescreve o que foi digitado). */
function completarComProposta(form: FormUnidade, proposta: Partial<FormUnidade>): { form: FormUnidade; preenchidos: string[] } {
  const novo = { ...form };
  const preenchidos: string[] = [];
  for (const c of CAMPOS_DA_PROPOSTA) {
    if (!String(novo[c] ?? '').trim() && proposta[c]) {
      novo[c] = proposta[c] as string;
      preenchidos.push(c);
    }
  }
  return { form: novo, preenchidos };
}

const VAGA_VAZIA: NovaVaga = {
  cargo: '',
  cbo: '',
  quantidade: 1,
  salarioBase: undefined,
  tipoEscala: 'plantao',
  adicionalNoturno: false,
  periculosidade: false,
  insalubridade: 'sem_risco',
  premioIncentivo: 0,
  valorVrDia: 0,
  valorVtDia: 0,
  dsrPercentual: 16.67,
  periodicidade: 'mensal',
  tempoPausa: undefined,
  tempoRefeicao: undefined,
  descontaPausa: false,
  descontaRefeicao: false,
  recebePor: 'mes',
  dataInicio: dataHoje(),
  perfilOcupacao: '',
  recursosAssociativos: '',
  tipoAtividade: '',
  horario: '',
  intervalo: '',
  valorInsalubridade: null,
  valorAdicionalNoturno: null,
  valorDar: null,
  valorAjudaCusto: null,
};

function vagaParaForm(v: VagaParametro): NovaVaga {
  return {
    cargo: v.cargo,
    cbo: v.cbo ?? '',
    quantidade: v.quantidade,
    salarioBase: v.salario_base ?? undefined,
    tipoEscala: v.tipo_escala,
    adicionalNoturno: Boolean(v.adicional_noturno),
    periculosidade: Boolean(v.periculosidade),
    insalubridade: v.insalubridade,
    premioIncentivo: v.premio_incentivo,
    valorVrDia: v.valor_vr_dia,
    valorVtDia: v.valor_vt_dia,
    dsrPercentual: v.dsr_percentual,
    periodicidade: v.periodicidade,
    tempoPausa: v.tempo_pausa ?? undefined,
    tempoRefeicao: v.tempo_refeicao ?? undefined,
    descontaPausa: Boolean(v.desconta_pausa),
    descontaRefeicao: Boolean(v.desconta_refeicao),
    recebePor: v.recebe_por ?? 'mes',
    dataInicio: v.data_inicio ?? dataHoje(),
    perfilOcupacao: v.perfil_ocupacao ?? '',
    recursosAssociativos: v.recursos_associativos ?? '',
    tipoAtividade: v.tipo_atividade ?? '',
    horario: v.horario ?? '',
    intervalo: v.intervalo ?? '',
    valorInsalubridade: valorInformado(v.valor_insalubridade),
    valorAdicionalNoturno: valorInformado(v.valor_adicional_noturno),
    valorDar: valorInformado(v.valor_dar),
    valorAjudaCusto: valorInformado(v.valor_ajuda_custo),
  };
}

const STATUS_AGENDA_COR: Record<StatusAgendaParam, { bg: string; color: string; label: string }> = {
  previsto:    { bg: '#e3f2fd', color: '#1565c0', label: 'Previsto' },
  confirmado:  { bg: '#e8f5e9', color: '#2e7d32', label: 'Confirmado' },
  cancelado:   { bg: '#ffebee', color: '#c62828', label: 'Cancelado' },
  feriado:     { bg: '#fff8e1', color: '#e65100', label: 'Feriado' },
};

// ── Componente principal ───────────────────────────────────────────────────────

// Edição e visualização completa: perfil Parâmetro (e administração).
// Demais perfis: somente PDF consolidado/individual de clientes ATIVOS.
const PERFIS_EDICAO_PARAMETRO = ['administrador', 'suporte', 'parametro'];

const Parametro: React.FC = () => {
  const { temPermissao: temPermissaoBase, permissoes } = usePermissoes();
  const { usuario } = useAuth();
  const somenteLeitura = !PERFIS_EDICAO_PARAMETRO.includes(usuario?.perfil ?? '');
  const temPermissao: typeof temPermissaoBase = (f) => !somenteLeitura && temPermissaoBase(f);
  const podeGerarPdf = somenteLeitura || temPermissaoBase('parametro.exportar');
  const [empresas, setEmpresas] = useState<EmpresaResumoParametro[]>([]);
  const [busca, setBusca] = useState('');
  const [filtroStatus, setFiltroStatus] = useState('');
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');

  const [empresaSel, setEmpresaSel] = useState<EmpresaDetalheParametro | null>(null);
  const [carregandoDetalhe, setCarregandoDetalhe] = useState(false);

  // Fichas (unidades)
  const [showFormUnidade, setShowFormUnidade] = useState(false);
  const [editandoUnidade, setEditandoUnidade] = useState<UnidadeParametro | null>(null);
  const [formUnidade, setFormUnidade] = useState(FORM_UNIDADE_VAZIO);
  const [camposAutoProposta, setCamposAutoProposta] = useState<string[]>([]);
  const propostaFicha = camposFichaDaProposta(empresaSel);
  /** Destaca os campos que vieram da proposta e ainda não foram alterados. */
  const estiloAutoProposta = (campo: keyof FormUnidade): React.CSSProperties | undefined =>
    camposAutoProposta.includes(campo) && formUnidade[campo] === propostaFicha[campo]
      ? { background: '#f1f8e9', borderColor: '#9ccc65' }
      : undefined;
  const [buscandoCepUnidade, setBuscandoCepUnidade] = useState(false);
  const [salvandoUnidade, setSalvandoUnidade] = useState(false);
  const [unidadesExpandidas, setUnidadesExpandidas] = useState<Set<number>>(new Set());

  // Vagas
  const [showFormVaga, setShowFormVaga] = useState(false);
  const [vagaUnidadeId, setVagaUnidadeId] = useState<number | null>(null);
  const [editandoVaga, setEditandoVaga] = useState<VagaParametro | null>(null);
  const [formVaga, setFormVaga] = useState<NovaVaga>(VAGA_VAZIA);
  const [salvandoVaga, setSalvandoVaga] = useState(false);

  // Incremento
  const [showIncremento, setShowIncremento] = useState(false);
  const [vagaIncremento, setVagaIncremento] = useState<VagaParametro | null>(null);
  const [formIncremento, setFormIncremento] = useState({ delta: 1, motivo: '', dataIncremento: dataHoje() });
  const [incrementoHistorico, setIncrementoHistorico] = useState<Incremento[]>([]);
  const [salvandoIncremento, setSalvandoIncremento] = useState(false);

  // Log
  const [showLog, setShowLog] = useState(false);
  const [log, setLog] = useState<LogAcao[]>([]);
  const [carregandoLog, setCarregandoLog] = useState(false);

  // Status
  const [showConfirmaStatus, setShowConfirmaStatus] = useState(false);
  const [novoStatus, setNovoStatus] = useState('');

  // Alteração de Executivo de Contas
  const [showModalExecutivo, setShowModalExecutivo] = useState(false);
  const [executivosDisponiveis, setExecutivosDisponiveis] = useState<Usuario[]>([]);
  const [executivoIdSel, setExecutivoIdSel] = useState<number | ''>('');
  const [executivoNomeDigitado, setExecutivoNomeDigitado] = useState('');
  const [dropdownExecutivoAberto, setDropdownExecutivoAberto] = useState(false);
  const [carregandoExecutivos, setCarregandoExecutivos] = useState(false);
  const [salvandoExecutivo, setSalvandoExecutivo] = useState(false);

  // Alteração de Representante da Empresa
  const [showModalRepresentante, setShowModalRepresentante] = useState(false);
  const [representanteDigitado, setRepresentanteDigitado] = useState('');
  const [salvandoRepresentante, setSalvandoRepresentante] = useState(false);

  // Supervisor responsável (pós-venda)
  const [showModalSupervisor, setShowModalSupervisor] = useState(false);
  const [supervisoresDisponiveis, setSupervisoresDisponiveis] = useState<Usuario[]>([]);
  const [supervisorIdSel, setSupervisorIdSel] = useState<number | ''>('');
  const [carregandoSupervisores, setCarregandoSupervisores] = useState(false);
  const [salvandoSupervisor, setSalvandoSupervisor] = useState(false);
  // Pós-venda ligado à agenda do supervisor: próximos compromissos e agendamento da visita
  const [agendaSupervisor, setAgendaSupervisor] = useState<Reuniao[]>([]);
  const [carregandoAgendaSup, setCarregandoAgendaSup] = useState(false);
  const [agendarVisitaPosVenda, setAgendarVisitaPosVenda] = useState(false);
  const [visitaPosVenda, setVisitaPosVenda] = useState({ data: '', hora: '09:00', local: '' });

  // Agenda
  const [showAgenda, setShowAgenda] = useState(false);
  const [vagaAgenda, setVagaAgenda] = useState<VagaParametro | null>(null);
  const [agenda, setAgenda] = useState<AgendaItem[]>([]);
  const [carregandoAgenda, setCarregandoAgenda] = useState(false);
  const [regerandoAgenda, setRegerandoAgenda] = useState(false);

  // Cadastro primário para pré-preenchimento
  const [atividadesPrimarias, setAtividadesPrimarias] = useState<AtividadePrimaria[]>([]);

  const [erroModal, setErroModal] = useState('');

  // ── Carregamento ───────────────────────────────────────────────────────────

  const carregarEmpresas = async () => {
    setCarregando(true);
    setErro('');
    try {
      const lista = await listarEmpresasParametro();
      setEmpresas(lista);
      if (lista.length > 0 && !empresaSel) {
        carregarDetalhe(lista[0].id);
      }
    } catch {
      setErro('Erro ao carregar empresas.');
    } finally {
      setCarregando(false);
    }
  };

  const carregarDetalhe = async (id: number) => {
    setCarregandoDetalhe(true);
    try {
      const [detalhe, atividades] = await Promise.all([
        obterEmpresaParametro(id),
        somenteLeitura ? Promise.resolve([]) : listarAtividadesPrimarias(id).catch(() => []),
      ]);
      setEmpresaSel(detalhe);
      setAtividadesPrimarias(atividades);
      setUnidadesExpandidas(new Set(detalhe.unidades.map((u) => u.id)));
    } catch {
      setErro('Erro ao carregar dados da empresa.');
    } finally {
      setCarregandoDetalhe(false);
    }
  };

  useEffect(() => { carregarEmpresas(); }, []);

  const selecionarEmpresa = (empresa: EmpresaResumoParametro) => {
    if (empresaSel?.id !== empresa.id) {
      setErro(''); // limpa erro ao trocar de empresa
      carregarDetalhe(empresa.id);
    }
  };

  // ── Status da empresa ──────────────────────────────────────────────────────

  const handleAlterarStatus = async () => {
    if (!empresaSel || !novoStatus) return;
    try {
      await alterarStatusEmpresaParametro(empresaSel.id, novoStatus);
      setShowConfirmaStatus(false);
      await carregarDetalhe(empresaSel.id);
      await carregarEmpresas();
    } catch {
      setErroModal('Erro ao alterar status.');
    }
  };

  // ── Alteração Exclusiva do Executivo de Contas ─────────────────────────────

  const abrirModalExecutivo = async () => {
    setErroModal('');
    setCarregandoExecutivos(true);
    setDropdownExecutivoAberto(false);
    setShowModalExecutivo(true);
    try {
      const usuarios = await listarUsuarios();
      const execs = usuarios.filter((u) => u.ativo && (u.tipo_usuario === 'executivo_contas' || (u.tipo_usuario === 'consultor' && Boolean(u.eh_executivo))));
      setExecutivosDisponiveis(execs);
      const atual = execs.find((e) => e.nome.trim().toLowerCase() === empresaSel?.executivo_nome?.trim().toLowerCase());
      setExecutivoIdSel(atual ? atual.id : '');
      setExecutivoNomeDigitado(empresaSel?.executivo_nome || '');
    } catch {
      setErroModal('Erro ao carregar lista de executivos.');
    } finally {
      setCarregandoExecutivos(false);
    }
  };

  const handleSalvarExecutivo = async () => {
    if (!empresaSel) return;
    setSalvandoExecutivo(true);
    setErroModal('');
    try {
      let novoNome: string | null = null;
      let novoId: number | null = null;

      if (executivoIdSel) {
        const selObj = executivosDisponiveis.find((e) => e.id === Number(executivoIdSel));
        novoNome = selObj ? selObj.nome : null;
        novoId = selObj ? selObj.id : null;
      } else if (executivoNomeDigitado.trim()) {
        const matched = executivosDisponiveis.find((e) => e.nome.trim().toLowerCase() === executivoNomeDigitado.trim().toLowerCase());
        novoNome = matched ? matched.nome : executivoNomeDigitado.trim();
        novoId = matched ? matched.id : null;
      }

      await alterarExecutivoEmpresaParametro(empresaSel.id, novoId, novoNome);
      setEmpresaSel((prev) => prev ? { ...prev, executivo_nome: novoNome } : null);
      setEmpresas((prev) => prev.map((e) => e.id === empresaSel.id ? { ...e, executivo_nome: novoNome } : e));
      setShowModalExecutivo(false);
    } catch (err: any) {
      setErroModal(err?.message || 'Erro ao alterar executivo de contas.');
    } finally {
      setSalvandoExecutivo(false);
    }
  };

  // ── Alteração Exclusiva do Representante da Empresa ──────────────────────────

  const abrirModalRepresentante = () => {
    setErroModal('');
    setRepresentanteDigitado(empresaSel?.representante || '');
    setShowModalRepresentante(true);
  };

  const handleSalvarRepresentante = async () => {
    if (!empresaSel) return;
    setSalvandoRepresentante(true);
    setErroModal('');
    try {
      const novoRepresentante = representanteDigitado.trim() ? representanteDigitado.trim() : null;
      await alterarRepresentanteEmpresaParametro(empresaSel.id, novoRepresentante);
      setEmpresaSel((prev) => (prev ? { ...prev, representante: novoRepresentante } : null));
      setEmpresas((prev) => prev.map((e) => (e.id === empresaSel.id ? { ...e, representante: novoRepresentante } : e)));
      setShowModalRepresentante(false);
    } catch (err: any) {
      setErroModal(err?.message || 'Erro ao alterar representante.');
    } finally {
      setSalvandoRepresentante(false);
    }
  };

  // ── Supervisor Responsável (Pós-venda) ──────────────────────────────────────
  // Só supervisores ativos da mesma região do cliente (o backend valida a mesma regra).

  const abrirModalSupervisor = async () => {
    setErroModal('');
    setCarregandoSupervisores(true);
    setShowModalSupervisor(true);
    try {
      const usuarios = await listarUsuarios();
      const sups = usuarios.filter((u) => u.ativo && u.tipo_usuario === 'supervisao'
        && (!empresaSel?.regiao_id || Number(u.regiao_id) === Number(empresaSel.regiao_id)));
      setSupervisoresDisponiveis(sups);
      setSupervisorIdSel(empresaSel?.supervisor_id ?? '');
      setAgendarVisitaPosVenda(false);
      setVisitaPosVenda({ data: '', hora: '09:00', local: '' });
      carregarAgendaSupervisor(empresaSel?.supervisor_id ?? '');
    } catch {
      setErroModal('Erro ao carregar lista de supervisores.');
    } finally {
      setCarregandoSupervisores(false);
    }
  };

  const carregarAgendaSupervisor = async (id: number | '') => {
    setAgendaSupervisor([]);
    if (!id) return;
    setCarregandoAgendaSup(true);
    try {
      const agora = Date.now();
      const itens = await listarAgendaSupervisor(Number(id));
      setAgendaSupervisor(itens.filter((r) => r.status !== 'cancelada' && new Date(r.data_hora.replace(' ', 'T')).getTime() >= agora));
    } catch {
      setAgendaSupervisor([]);
    } finally {
      setCarregandoAgendaSup(false);
    }
  };

  const handleSalvarSupervisor = async () => {
    if (!empresaSel) return;
    if (agendarVisitaPosVenda && supervisorIdSel && (!visitaPosVenda.data || !visitaPosVenda.hora)) {
      setErroModal('Informe a data e o horário da visita de pós-venda.');
      return;
    }
    setSalvandoSupervisor(true);
    setErroModal('');
    try {
      const r = await alterarSupervisorEmpresaParametro(empresaSel.id, supervisorIdSel ? Number(supervisorIdSel) : null);
      setEmpresaSel((prev) => (prev ? { ...prev, supervisor_id: r.supervisorId, supervisor: r.supervisor } : null));
      setEmpresas((prev) => prev.map((e) => (e.id === empresaSel.id ? { ...e, supervisor: r.supervisor } : e)));
      // Visita de pós-venda: entra na agenda do supervisor (reunião do cliente com status Pós-venda)
      if (agendarVisitaPosVenda && r.supervisorId) {
        try {
          await agendarReuniao({
            empresaId: empresaSel.id,
            titulo: `Pós-venda — ${empresaSel.nome_empresa}`,
            dataHora: `${visitaPosVenda.data}T${visitaPosVenda.hora}:00`,
            localReuniao: visitaPosVenda.local.trim() || undefined,
            observacoes: `Visita de pós-venda do supervisor ${r.supervisor ?? ''}, agendada pelo Parâmetro.`,
            status: 'pos_venda',
          });
        } catch (err: any) {
          setErroModal(`Supervisor salvo, mas a visita não foi agendada: ${err?.message || 'erro desconhecido'}`);
          return;
        }
      }
      setShowModalSupervisor(false);
    } catch (err: any) {
      setErroModal(err?.message || 'Erro ao alterar supervisor responsável.');
    } finally {
      setSalvandoSupervisor(false);
    }
  };

  // ── Fichas (unidades) ──────────────────────────────────────────────────────

  const abrirNovaUnidade = () => {
    setEditandoUnidade(null);
    const { form, preenchidos } = completarComProposta(FORM_UNIDADE_VAZIO, camposFichaDaProposta(empresaSel));
    setFormUnidade(form);
    setCamposAutoProposta(preenchidos);
    setErroModal('');
    setShowFormUnidade(true);
  };

  /** Tenta extrair CEP do final de uma string de endereço composto. */
  const extrairCep = (endereco: string): string => {
    const m = endereco.match(/\b(\d{5}-?\d{3})\b/g);
    return m ? m[m.length - 1] : '';
  };

  /** Tenta extrair apenas a rua do início do endereço composto (antes do primeiro ',', se houver CEP). */
  const extrairRua = (endereco: string, cep: string): string => {
    if (!cep) return endereco;
    // Remove o CEP do final e divide os segmentos
    const semCep = endereco.replace(cep, '').replace(/,\s*$/, '').trim();
    return semCep;
  };

  const abrirEditarUnidade = (u: UnidadeParametro) => {
    setEditandoUnidade(u);
    const cepExtraido = extrairCep(u.endereco ?? '');
    const ruaExtraida = extrairRua(u.endereco ?? '', cepExtraido);
    const formAtual: FormUnidade = {
      nomeUnidade: u.nome_unidade,
      cep: cepExtraido,
      rua: ruaExtraida,
      numero: '',
      complemento: '',
      bairro: '',
      cidade: '',
      uf: '',
      contatoResponsavel: u.contato_responsavel ?? '',
      observacoes: u.observacoes ?? '',
      taxaServico: u.taxa_servico ?? '',
      periodoApuracao: u.periodo_apuracao ?? '',
      apresentacaoCliente: u.apresentacao_cliente ?? '',
      dataEnvioBoleto: u.data_envio_boleto ?? '',
      apresentacaoFaturamento: u.apresentacao_faturamento ?? '',
      vencimento: u.vencimento ?? '',
      repasseCooperado: u.repasse_cooperado ?? '',
      obsFechamento: u.obs_fechamento ?? '',
      obsFaturamento: u.obs_faturamento ?? '',
      obsFinanceiro: u.obs_financeiro ?? '',
      respComercial: u.resp_comercial ?? '',
      respComercialTelefone: u.resp_comercial_telefone ?? '',
      respComercialCelular: u.resp_comercial_celular ?? '',
      respComercialEmail: u.resp_comercial_email ?? '',
      respAdministrativo: u.resp_administrativo ?? '',
      respAdmTelefone: u.resp_adm_telefone ?? '',
      respAdmCelular: u.resp_adm_celular ?? '',
      respAdmEmail: u.resp_adm_email ?? '',
    };
    const { form, preenchidos } = completarComProposta(formAtual, camposFichaDaProposta(empresaSel));
    setFormUnidade(form);
    setCamposAutoProposta(preenchidos);
    setErroModal('');
    setShowFormUnidade(true);
  };

  const handleCepUnidadeBlur = async () => {
    if (!formUnidade.cep) return;
    setBuscandoCepUnidade(true);
    const end = await buscarEnderecoPorCep(formUnidade.cep);
    setBuscandoCepUnidade(false);
    if (end) {
      setFormUnidade((p) => ({
        ...p,
        rua: end.rua || p.rua,
        bairro: end.bairro || p.bairro,
        cidade: end.cidade || p.cidade,
        uf: end.uf || p.uf,
      }));
    }
  };

  const handleSalvarUnidade = async () => {
    if (!empresaSel || !formUnidade.nomeUnidade) { setErroModal('Nome da ficha é obrigatório.'); return; }
    // Monta string de endereço a partir dos campos separados
    const partes = [formUnidade.rua, formUnidade.numero, formUnidade.complemento, formUnidade.bairro, formUnidade.cidade && formUnidade.uf ? `${formUnidade.cidade} - ${formUnidade.uf}` : formUnidade.cidade || formUnidade.uf, formUnidade.cep].filter(Boolean);
    const enderecoComposto = partes.join(', ');
    setSalvandoUnidade(true);
    try {
      const dadosUnidade: DadosUnidadeForm = {
        nomeUnidade: formUnidade.nomeUnidade,
        endereco: enderecoComposto || undefined,
        contatoResponsavel: formUnidade.contatoResponsavel || undefined,
        observacoes: formUnidade.observacoes || undefined,
        taxaServico: formUnidade.taxaServico || undefined,
        periodoApuracao: formUnidade.periodoApuracao || undefined,
        apresentacaoCliente: formUnidade.apresentacaoCliente || undefined,
        dataEnvioBoleto: formUnidade.dataEnvioBoleto || undefined,
        apresentacaoFaturamento: formUnidade.apresentacaoFaturamento || undefined,
        vencimento: formUnidade.vencimento || undefined,
        repasseCooperado: formUnidade.repasseCooperado || undefined,
        obsFechamento: formUnidade.obsFechamento || undefined,
        obsFaturamento: formUnidade.obsFaturamento || undefined,
        obsFinanceiro: formUnidade.obsFinanceiro || undefined,
        respComercial: formUnidade.respComercial || undefined,
        respComercialTelefone: formUnidade.respComercialTelefone || undefined,
        respComercialCelular: formUnidade.respComercialCelular || undefined,
        respComercialEmail: formUnidade.respComercialEmail || undefined,
        respAdministrativo: formUnidade.respAdministrativo || undefined,
        respAdmTelefone: formUnidade.respAdmTelefone || undefined,
        respAdmCelular: formUnidade.respAdmCelular || undefined,
        respAdmEmail: formUnidade.respAdmEmail || undefined,
      };
      if (editandoUnidade) {
        await atualizarUnidade(editandoUnidade.id, empresaSel.id, dadosUnidade);
      } else {
        await criarUnidade(empresaSel.id, dadosUnidade);
      }
      setShowFormUnidade(false);
      await carregarDetalhe(empresaSel.id);
      await carregarEmpresas();
    } catch {
      setErroModal('Erro ao salvar ficha.');
    } finally {
      setSalvandoUnidade(false);
    }
  };

  const handleAlternarUnidade = async (u: UnidadeParametro) => {
    if (!empresaSel) return;
    const novaAtivacao = !u.ativa;

    // Atualização otimista: muda o estado local imediatamente
    setEmpresaSel((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        unidades: prev.unidades.map((un) =>
          un.id === u.id ? { ...un, ativa: novaAtivacao } : un
        ),
      };
    });
    setErro('');

    try {
      await alternarAtivacaoUnidade(u.id, empresaSel.id, novaAtivacao);
      // Atualiza contagem na lista lateral sem reload completo
      setEmpresas((prev) =>
        prev.map((e) => e.id === empresaSel.id ? { ...e } : e)
      );
    } catch {
      // Reverte em caso de erro
      setEmpresaSel((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          unidades: prev.unidades.map((un) =>
            un.id === u.id ? { ...un, ativa: u.ativa } : un
          ),
        };
      });
      setErro('Erro ao alterar ficha. Tente novamente.');
    }
  };

  // ── Vagas ──────────────────────────────────────────────────────────────────

  const abrirNovaVaga = (unidadeId: number) => {
    setVagaUnidadeId(unidadeId);
    setEditandoVaga(null);
    setFormVaga(VAGA_VAZIA);
    setErroModal('');
    setShowFormVaga(true);
  };

  const abrirEditarVaga = (vaga: VagaParametro) => {
    setVagaUnidadeId(vaga.unidade_id);
    setEditandoVaga(vaga);
    setFormVaga(vagaParaForm(vaga));
    setErroModal('');
    setShowFormVaga(true);
  };

  const handleSalvarVaga = async () => {
    if (!empresaSel || !vagaUnidadeId || !formVaga.cargo) { setErroModal('Cargo é obrigatório.'); return; }
    if (!formVaga.dataInicio) { setErroModal('A data de início da operação é obrigatória para gerar a agenda.'); return; }
    setSalvandoVaga(true);
    const isNova = !editandoVaga;
    try {
      let novaVagaId: number | null = null;
      if (editandoVaga) {
        await atualizarVaga(editandoVaga.id, vagaUnidadeId, empresaSel.id, formVaga);
      } else {
        const res = await criarVaga(vagaUnidadeId, empresaSel.id, formVaga);
        novaVagaId = res.id;
      }
      setShowFormVaga(false);
      await carregarDetalhe(empresaSel.id);
    } catch {
      setErroModal('Erro ao salvar vaga.');
    } finally {
      setSalvandoVaga(false);
    }
  };

  const handleAlternarVaga = async (vaga: VagaParametro) => {
    if (!empresaSel) return;
    const novaAtivacao = !vaga.ativa;

    // Atualização otimista
    setEmpresaSel((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        unidades: prev.unidades.map((un) =>
          un.id === vaga.unidade_id
            ? { ...un, vagas: un.vagas.map((v) => v.id === vaga.id ? { ...v, ativa: novaAtivacao } : v) }
            : un
        ),
      };
    });
    setErro('');

    try {
      await alternarAtivacaoVaga(vaga.id, vaga.unidade_id, empresaSel.id, novaAtivacao);
    } catch {
      // Reverte
      setEmpresaSel((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          unidades: prev.unidades.map((un) =>
            un.id === vaga.unidade_id
              ? { ...un, vagas: un.vagas.map((v) => v.id === vaga.id ? { ...v, ativa: vaga.ativa } : v) }
              : un
          ),
        };
      });
      setErro('Erro ao alterar vaga. Tente novamente.');
    }
  };

  // ── Pré-preenchimento a partir do cadastro primário ────────────────────────

  const preencherDeCadastroPrimario = (atividadeId: number) => {
    const at = atividadesPrimarias.find((a) => a.id === atividadeId);
    if (!at) return;
    setFormVaga((prev) => ({
      ...prev,
      cargo: at.cargo,
      quantidade: at.quantidade ?? 1,
      salarioBase: at.salario_base ?? undefined,
      tipoEscala: at.tipo_escala ?? '12x36',
      adicionalNoturno: Boolean(at.adicional_noturno),
      periculosidade: Boolean(at.periculosidade),
      insalubridade: at.insalubridade ?? 'sem_risco',
      premioIncentivo: at.premio_incentivo ?? 0,
      // Valor por dia (R$) igual ao usado na proposta; sem dias de VR/VT na proposta, fica zerado
      valorVrDia: Number(at.vr_dias) > 0 ? (Number(at.valor_vr_dia) > 0 ? Number(at.valor_vr_dia) : VALOR_PADRAO_VR_DIARIO) : 0,
      valorVtDia: Number(at.vt_dias) > 0 ? (Number(at.valor_vt_dia) > 0 ? Number(at.valor_vt_dia) : VALOR_PADRAO_VT_UNITARIO) : 0,
    }));
  };

  // ── Agenda ─────────────────────────────────────────────────────────────────

  const abrirAgenda = async (vaga: VagaParametro) => {
    setVagaAgenda(vaga);
    setCarregandoAgenda(true);
    setShowAgenda(true);
    try {
      setAgenda(await listarAgendaVaga(vaga.id));
    } catch { setAgenda([]); }
    finally { setCarregandoAgenda(false); }
  };

  const handleStatusAgenda = async (item: AgendaItem, novoSt: StatusAgendaParam) => {
    try {
      await atualizarStatusAgenda(item.id, novoSt);
      setAgenda((prev) => prev.map((a) => a.id === item.id ? { ...a, status: novoSt } : a));
    } catch { setErroModal('Erro ao atualizar status da agenda.'); }
  };

  const handleRegerarAgenda = async () => {
    if (!vagaAgenda || !empresaSel || !vagaAgenda.data_inicio) return;
    setRegerandoAgenda(true);
    try {
      await regerarAgendaVaga(vagaAgenda.id, vagaAgenda.unidade_id, empresaSel.id, vagaAgenda.tipo_escala, vagaAgenda.data_inicio?.substring(0, 10));
      setAgenda(await listarAgendaVaga(vagaAgenda.id));
    } catch { setErroModal('Erro ao regerar agenda.'); }
    finally { setRegerandoAgenda(false); }
  };

  const handleConfirmarMes = async (itensMes: AgendaItem[]) => {
    const previstos = itensMes.filter((i) => i.status === 'previsto');
    if (previstos.length === 0) return;
    try {
      await Promise.all(previstos.map((item) => atualizarStatusAgenda(item.id, 'confirmado')));
      setAgenda((prev) => prev.map((a) => (a.status === 'previsto' && itensMes.some((m) => m.id === a.id) ? { ...a, status: 'confirmado' } : a)));
    } catch {
      setErroModal('Erro ao confirmar datas do mês.');
    }
  };

  const handleConfirmarTodos = async () => {
    const previstos = agenda.filter((i) => i.status === 'previsto');
    if (previstos.length === 0) return;
    try {
      await Promise.all(previstos.map((item) => atualizarStatusAgenda(item.id, 'confirmado')));
      setAgenda((prev) => prev.map((a) => (a.status === 'previsto' ? { ...a, status: 'confirmado' } : a)));
    } catch {
      setErroModal('Erro ao confirmar todas as datas.');
    }
  };

  // ── Incremento ──────────────────────────────────────────────────────────────

  const abrirIncremento = async (vaga: VagaParametro) => {
    setVagaIncremento(vaga);
    setFormIncremento({ delta: 1, motivo: '', dataIncremento: dataHoje() });
    setErroModal('');
    try {
      setIncrementoHistorico(await listarIncrementos(vaga.id));
    } catch { setIncrementoHistorico([]); }
    setShowIncremento(true);
  };

  const handleSalvarIncremento = async () => {
    if (!empresaSel || !vagaIncremento || formIncremento.delta === 0) { setErroModal('Informe o delta (diferente de 0).'); return; }
    setSalvandoIncremento(true);
    try {
      await registrarIncremento(vagaIncremento.id, vagaIncremento.unidade_id, empresaSel.id, formIncremento);
      setShowIncremento(false);
      await carregarDetalhe(empresaSel.id);
    } catch (e) {
      setErroModal(e instanceof Error ? e.message : 'Erro ao registrar incremento.');
    } finally {
      setSalvandoIncremento(false);
    }
  };

  // ── Exportação CSV ─────────────────────────────────────────────────────────

  const exportarCSV = () => {
    if (!empresaSel) return;
    const linhas: string[][] = [
      ['Empresa', 'Unidade', 'Cargo', 'Quantidade', 'Salário Base (R$)', 'VR/dia (R$)', 'VT/dia (R$)',
       'DSR (%)', 'Adicional Noturno', 'Periculosidade', 'Insalubridade', 'Prêmio/Incentivo (R$)',
       'Escala', 'Recebe por', 'Data Início', 'Ativa'],
    ];
    for (const unidade of empresaSel.unidades) {
      for (const v of unidade.vagas) {
        linhas.push([
          empresaSel.nome_empresa,
          unidade.nome_unidade,
          v.cargo,
          String(v.quantidade),
          String(v.salario_base ?? ''),
          String(v.valor_vr_dia ?? ''),
          String(v.valor_vt_dia ?? ''),
          String(v.dsr_percentual ?? ''),
          v.adicional_noturno ? 'Sim' : 'Não',
          v.periculosidade ? 'Sim' : 'Não',
          v.insalubridade ?? '',
          String(v.premio_incentivo ?? ''),
          v.tipo_escala ?? '',
          v.recebe_por ?? '',
          v.data_inicio ?? '',
          v.ativa ? 'Sim' : 'Não',
        ]);
      }
    }
    const bom = '﻿'; // BOM para Excel reconhecer UTF-8
    const csv = bom + linhas.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vagas_${empresaSel.nome_empresa.replace(/[^a-zA-Z0-9]/g, '_')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // ── PDF Parâmetro de Projeto (modelo ATESA.pdf) ────────────────────────────

  const gerarPdfInstitucional = (unidadeFiltro?: UnidadeParametro) => {
    if (!empresaSel) return;

    const isIndividual = Boolean(unidadeFiltro);
    const unidadesDoPdf = unidadeFiltro ? [unidadeFiltro] : (empresaSel.unidades || []);
    const docTitle = isIndividual
      ? `Parâmetro de Projeto — ${unidadeFiltro!.nome_unidade} (${empresaSel.nome_empresa})`
      : `Parâmetro de Projeto (Consolidado) — ${empresaSel.nome_empresa}`;
    const headerTitle = isIndividual
      ? `PARÂMETRO DE PROJETO — UNIDADE ${unidadeFiltro!.nome_unidade.toUpperCase()}`
      : `PARÂMETRO DE PROJETO (CONSOLIDADO)`;

    const vagasAtivas = unidadesDoPdf.flatMap((u) =>
      u.vagas.filter((v) => v.ativa).map((v) => ({ ...v, nomeUnidade: u.nome_unidade }))
    );

    const dataAtualizacao = new Date().toLocaleDateString('pt-BR');

    const escalaLabel: Record<string, string> = {
      '12x36': '12x36', plantao: 'PLANTÃO', mensal: 'MENSAL', por_procedimento: 'POR PROCEDIMENTO',
    };

    const insalubridadeLabel: Record<string, string> = {
      sem_risco: 'Sem risco', pre: 'Pré (10%)', media: 'Média (20%)', maxima: 'Máxima (40%)', medio: 'Média (20%)', alto: 'Máxima (40%)',
    };

    const fmt = (v: number | null | undefined) =>
      v != null && Number(v) > 0
        ? Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : '';

    // Campos vazios da ficha saem no PDF com os dados da proposta comercial
    const uPrincipalBruta = unidadeFiltro || unidadesDoPdf[0];
    const daProposta = camposFichaDaProposta(empresaSel);
    const uPrincipal = uPrincipalBruta && {
      ...uPrincipalBruta,
      taxa_servico: uPrincipalBruta.taxa_servico || daProposta.taxaServico,
      periodo_apuracao: uPrincipalBruta.periodo_apuracao || daProposta.periodoApuracao,
      apresentacao_cliente: uPrincipalBruta.apresentacao_cliente || daProposta.apresentacaoCliente,
      data_envio_boleto: uPrincipalBruta.data_envio_boleto || daProposta.dataEnvioBoleto,
      apresentacao_faturamento: uPrincipalBruta.apresentacao_faturamento || daProposta.apresentacaoFaturamento,
      vencimento: uPrincipalBruta.vencimento || daProposta.vencimento,
      repasse_cooperado: uPrincipalBruta.repasse_cooperado || daProposta.repasseCooperado,
      obs_fechamento: uPrincipalBruta.obs_fechamento || daProposta.obsFechamento,
      obs_faturamento: uPrincipalBruta.obs_faturamento || daProposta.obsFaturamento,
      obs_financeiro: uPrincipalBruta.obs_financeiro || daProposta.obsFinanceiro,
      resp_comercial: uPrincipalBruta.resp_comercial || daProposta.respComercial,
      resp_comercial_telefone: uPrincipalBruta.resp_comercial_telefone || daProposta.respComercialTelefone,
      resp_comercial_email: uPrincipalBruta.resp_comercial_email || daProposta.respComercialEmail,
      resp_administrativo: uPrincipalBruta.resp_administrativo || daProposta.respAdministrativo,
      resp_adm_telefone: uPrincipalBruta.resp_adm_telefone || daProposta.respAdmTelefone,
      resp_adm_email: uPrincipalBruta.resp_adm_email || daProposta.respAdmEmail,
    };

    // Unidade dos valores no PDF: vaga que recebe por hora mostra HORA (VR/VT continuam por DIA)
    const unidadeValor = (v: VagaParametro) => (v.recebe_por === 'hora' ? 'HORA' : escalaLabel[v.tipo_escala] ?? v.tipo_escala);
    const unidadeDia = (v: VagaParametro) => (v.recebe_por === 'hora' ? 'DIA' : escalaLabel[v.tipo_escala] ?? v.tipo_escala);

    // Gera bloco HTML de uma vaga (atividade)
    const blocoAtividade = (v: typeof vagasAtivas[0], idx: number) => `
<div style="margin-bottom:18px">
  <div style="display:flex;justify-content:space-between;align-items:center;border-top:2px solid #2d5f1f;padding-top:6px;margin-bottom:6px">
    <h3 style="font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;margin:0;color:#2d5f1f">
      INFORMAÇÕES REFERENTE À ATIVIDADE - ${idx + 1}
    </h3>
    <span style="font-size:9px;font-weight:700;color:#2d5f1f;background:#eef6ed;padding:2px 8px;border-radius:3px;border:1px solid #c9d9c4">
      UNIDADE: ${v.nomeUnidade}
    </span>
  </div>
  <table style="width:100%;border-collapse:collapse;font-size:9px;table-layout:fixed">
    <!-- Larguras fixas: a coluna do QTDE/HORÁRIO precisa caber os turnos (antes ficava com 40px e quebrava palavra por palavra) -->
    <colgroup><col style="width:14%"><col style="width:20%"><col style="width:10%"><col style="width:22%"><col style="width:16%"><col style="width:18%"></colgroup>
    <!-- Ocupação header -->
    <tr>
      <td style="background:#2d5f1f;color:#fff;font-weight:700;padding:3px 6px;width:90px">OCUPAÇÃO ►</td>
      <td colspan="5" style="border:1px solid #555;padding:3px 6px;font-weight:700">${v.cargo}${v.cbo ? ` (CBO: ${v.cbo})` : ''}</td>
    </tr>
    <tr>
      <td style="background:#c9d9c4;font-weight:700;padding:3px 6px;border:1px solid #999">TIPO DA ATIVIDADE</td>
      <td style="border:1px solid #999;padding:3px 6px">${v.tipo_atividade || '&nbsp;'}</td>
      <td style="background:#c9d9c4;font-weight:700;padding:3px 6px;border:1px solid #999">QTDE</td>
      <td style="border:1px solid #999;padding:3px 6px;text-align:center">${v.quantidade}</td>
      <td style="background:#c9d9c4;font-weight:700;padding:3px 6px;border:1px solid #999">TIPO DE CONTRATAÇÃO</td>
      <td style="border:1px solid #999;padding:3px 6px">Cooperado</td>
    </tr>
    <tr>
      <td style="background:#c9d9c4;font-weight:700;padding:3px 6px;border:1px solid #999">PERÍODO</td>
      <td style="border:1px solid #999;padding:3px 6px">${escalaLabel[v.tipo_escala] ?? v.tipo_escala}</td>
      <td style="background:#c9d9c4;font-weight:700;padding:3px 6px;border:1px solid #999">HORÁRIO</td>
      <td style="border:1px solid #999;padding:3px 6px">${v.horario ? String(v.horario).split(/\s*\/\s*/).map((t) => `<div style="white-space:nowrap">${t}</div>`).join('') : '&nbsp;'}</td>
      <td style="background:#c9d9c4;font-weight:700;padding:3px 6px;border:1px solid #999">INTERVALO</td>
      <td style="border:1px solid #999;padding:3px 6px">${v.intervalo || (v.tempo_refeicao ? `${v.tempo_refeicao} min` : (v.tempo_pausa ? `${v.tempo_pausa} min` : '&nbsp;'))}</td>
    </tr>
    <tr>
      <td style="background:#c9d9c4;font-weight:700;padding:3px 6px;border:1px solid #999">PERICULOSIDADE</td>
      <td style="border:1px solid #999;padding:3px 6px">${v.periculosidade ? 'Sim' : 'Não'}</td>
      <td style="background:#c9d9c4;font-weight:700;padding:3px 6px;border:1px solid #999">ADD. NOTURNO</td>
      <td style="border:1px solid #999;padding:3px 6px">${v.adicional_noturno ? 'Sim' : 'Não'}</td>
      <td style="background:#c9d9c4;font-weight:700;padding:3px 6px;border:1px solid #999">INSALUBRIDADE</td>
      <td style="border:1px solid #999;padding:3px 6px">${insalubridadeLabel[v.insalubridade] ?? v.insalubridade}</td>
    </tr>
  </table>

  <!-- Remuneração -->
  <table style="width:100%;border-collapse:collapse;font-size:9px;margin-top:4px">
    <tr>
      <td colspan="4" style="background:#2d5f1f;color:#fff;font-weight:700;text-align:center;padding:3px 6px;letter-spacing:1px">REMUNERAÇÃO</td>
    </tr>
    <tr>
      <td style="background:#c9d9c4;font-weight:700;padding:3px 6px;border:1px solid #999;width:35%">EXPECTATIVA ► ESPECIFICAÇÃO</td>
      <td style="background:#c9d9c4;font-weight:700;padding:3px 6px;border:1px solid #999;width:15%;text-align:center">VALOR</td>
      <td style="background:#c9d9c4;font-weight:700;padding:3px 6px;border:1px solid #999;width:20%;text-align:center">DESCRIÇÃO</td>
      <td style="background:#c9d9c4;font-weight:700;padding:3px 6px;border:1px solid #999;width:30%">OBSERVAÇÃO</td>
    </tr>
    <tr>
      <td style="border:1px solid #ccc;padding:3px 6px">Remuneração</td>
      <td style="border:1px solid #ccc;padding:3px 6px;text-align:center">${fmt(v.salario_base)}</td>
      <td style="border:1px solid #ccc;padding:3px 6px;text-align:center">${unidadeValor(v)}</td>
      <td style="border:1px solid #ccc;padding:3px 6px">&nbsp;</td>
    </tr>
    ${valorInformado(v.valor_ajuda_custo) ? `<tr>
      <td style="border:1px solid #ccc;padding:3px 6px">Ajuda de Custo</td>
      <td style="border:1px solid #ccc;padding:3px 6px;text-align:center">${fmt(valorInformado(v.valor_ajuda_custo))}</td>
      <td style="border:1px solid #ccc;padding:3px 6px;text-align:center">${unidadeValor(v)}</td>
      <td style="border:1px solid #ccc;padding:3px 6px">&nbsp;</td>
    </tr>` : ''}
    ${valorInformado(v.valor_insalubridade) !== null ? `<tr>
      <td style="border:1px solid #ccc;padding:3px 6px">Insalubridade</td>
      <td style="border:1px solid #ccc;padding:3px 6px;text-align:center">${fmt(valorInformado(v.valor_insalubridade)) || '&nbsp;'}</td>
      <td style="border:1px solid #ccc;padding:3px 6px;text-align:center">${unidadeValor(v)}</td>
      <td style="border:1px solid #ccc;padding:3px 6px">${v.insalubridade && v.insalubridade !== 'sem_risco' ? (insalubridadeLabel[v.insalubridade] ?? v.insalubridade) : '&nbsp;'}</td>
    </tr>` : v.insalubridade && v.insalubridade !== 'sem_risco' ? `<tr>
      <td style="border:1px solid #ccc;padding:3px 6px">Insalubridade</td>
      <td style="border:1px solid #ccc;padding:3px 6px;text-align:center">${fmt(valorInsalubridadeMensal(v.insalubridade)) || '&nbsp;'}</td>
      <td style="border:1px solid #ccc;padding:3px 6px;text-align:center">MENSAL</td>
      <td style="border:1px solid #ccc;padding:3px 6px">${insalubridadeLabel[v.insalubridade] ?? v.insalubridade} s/ salário mínimo${v.tipo_escala === 'mensal' ? '' : ` (${fmt(valorInsalubridadeUnitario(v.tipo_escala, v.insalubridade))} por ${v.tipo_escala === 'por_procedimento' ? 'dia' : 'plantão'})`}</td>
    </tr>` : ''}
    ${Number(v.valor_vr_dia) > 0 ? `<tr>
      <td style="border:1px solid #ccc;padding:3px 6px">Ajuda de Custo (VR)</td>
      <td style="border:1px solid #ccc;padding:3px 6px;text-align:center">${fmt(v.valor_vr_dia)} <span style="font-size:8px;color:#666">/dia</span></td>
      <td style="border:1px solid #ccc;padding:3px 6px;text-align:center">${unidadeDia(v)}</td>
      <td style="border:1px solid #ccc;padding:3px 6px">&nbsp;</td>
    </tr>` : ''}
    ${Number(v.valor_vt_dia) > 0 ? `<tr>
      <td style="border:1px solid #ccc;padding:3px 6px">Ajuda de Custo VT</td>
      <td style="border:1px solid #ccc;padding:3px 6px;text-align:center">${fmt(v.valor_vt_dia)} <span style="font-size:8px;color:#666">/dia</span></td>
      <td style="border:1px solid #ccc;padding:3px 6px;text-align:center">${unidadeDia(v)}</td>
      <td style="border:1px solid #ccc;padding:3px 6px">&nbsp;</td>
    </tr>` : ''}
    ${v.adicional_noturno ? `<tr>
      <td style="border:1px solid #ccc;padding:3px 6px">Adicional Noturno</td>
      <td style="border:1px solid #ccc;padding:3px 6px;text-align:center">${fmt(calcularAdicionalNoturno(v)) || '&nbsp;'}</td>
      <td style="border:1px solid #ccc;padding:3px 6px;text-align:center">${unidadeValor(v)}</td>
      <td style="border:1px solid #ccc;padding:3px 6px">${valorInformado(v.valor_adicional_noturno) !== null ? '&nbsp;' : `20% s/ ${HORAS_NOTURNAS}h noturnas`}</td>
    </tr>` : ''}
    ${Number(v.premio_incentivo) > 0 ? `<tr>
      <td style="border:1px solid #ccc;padding:3px 6px">Prêmio / Incentivo</td>
      <td style="border:1px solid #ccc;padding:3px 6px;text-align:center">${fmt(v.premio_incentivo)}</td>
      <td style="border:1px solid #ccc;padding:3px 6px;text-align:center">${unidadeValor(v)}</td>
      <td style="border:1px solid #ccc;padding:3px 6px">&nbsp;</td>
    </tr>` : ''}
    ${valorInformado(v.valor_dar) ? `<tr>
      <td style="border:1px solid #ccc;padding:3px 6px">Provisão D.A.R</td>
      <td style="border:1px solid #ccc;padding:3px 6px;text-align:center">${fmt(valorInformado(v.valor_dar))}</td>
      <td style="border:1px solid #ccc;padding:3px 6px;text-align:center">${unidadeValor(v)}</td>
      <td style="border:1px solid #ccc;padding:3px 6px">&nbsp;</td>
    </tr>` : ''}
    <tr><td colspan="4" style="height:6px;border:none"></td></tr>
    <!-- Perfil -->
    <tr>
      <td colspan="4" style="background:#2d5f1f;color:#fff;font-weight:700;text-align:center;padding:3px 6px;letter-spacing:1px">PERFIL DA OCUPAÇÃO</td>
    </tr>
    <tr>
      <td colspan="4" style="border:1px solid #ccc;padding:6px;min-height:50px;vertical-align:top;white-space:pre-line">${v.perfil_ocupacao || '&nbsp;'}</td>
    </tr>
    <tr><td colspan="4" style="height:4px;border:none"></td></tr>
    <!-- Recursos -->
    <tr>
      <td colspan="4" style="background:#2d5f1f;color:#fff;font-weight:700;text-align:center;padding:3px 6px;letter-spacing:1px">INFORMAÇÕES DO RECURSOS ASSOCIATIVOS</td>
    </tr>
    <tr>
      <td colspan="4" style="border:1px solid #ccc;padding:6px;min-height:50px;vertical-align:top;white-space:pre-line">${v.recursos_associativos || '&nbsp;'}</td>
    </tr>
  </table>
</div>`;

    // Agrupar vagas: 2 por página
    const paginas: (typeof vagasAtivas)[] = [];
    for (let i = 0; i < vagasAtivas.length; i += 2) {
      paginas.push(vagasAtivas.slice(i, i + 2));
    }

    const cnpjFmt = (c: string | null) =>
      c ? c.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5') : '—';

    // Cabeçalho de página (igual ao modelo: logo | título | data)
    const cabecalho = (pag: number) => `
<table style="width:100%;border-collapse:collapse;margin-bottom:6px">
  <tr>
    <td style="width:80px;vertical-align:middle">
      <div style="font-size:18px;font-weight:900;color:#2d5f1f;letter-spacing:-1px;line-height:1">ATESA</div>
      <div style="font-size:7px;color:#666;letter-spacing:1px">COOPERATIVA</div>
    </td>
    <td style="text-align:center;vertical-align:middle">
      <div style="font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase">${headerTitle}</div>
    </td>
    <td style="width:140px;text-align:right;vertical-align:middle;font-size:9px;color:#444">
      Data da Atualização: ${dataAtualizacao}
    </td>
  </tr>
</table>
<hr style="border:none;border-top:2px solid #2d5f1f;margin-bottom:10px"/>`;

    const rodape = (pag: number) => `
<div style="margin-top:16px;border-top:1px solid #ccc;padding-top:4px;display:flex;justify-content:space-between;font-size:8px;color:#888">
  <span>© ${new Date().getFullYear()} Todos os direitos reservados</span>
  <span>${pag}</span>
</div>`;

    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8"/>
<title>${docTitle}</title>
<style>
  * { margin:0; padding:0; box-sizing:border-box; }
  body { font-family: Arial, sans-serif; font-size:9px; color:#111; background:#fff; }
  .page { width:210mm; min-height:297mm; margin:0 auto; padding:12mm 14mm 10mm; page-break-after:always; }
  table { border-collapse:collapse; }
  td,th { font-family: Arial, sans-serif; font-size:9px; }
  .th-g { background:#2d5f1f; color:#fff; font-weight:700; padding:3px 5px; }
  .th-s { background:#c9d9c4; font-weight:700; padding:3px 5px; }
  .td-v { padding:3px 5px; border:1px solid #aaa; }
  .sec-title { font-size:11px; font-weight:700; text-align:center; letter-spacing:1px; text-transform:uppercase; border-bottom:2px solid #2d5f1f; padding-bottom:4px; margin:10px 0 6px; }
  @media print {
    body { -webkit-print-color-adjust:exact; print-color-adjust:exact; }
    .page { page-break-after:always; }
  }
</style>
</head>
<body>

<!-- ══════════════════════ PÁGINA 1 — DADOS DA CONTRATANTE ══════════════════ -->
<div class="page">
${cabecalho(1)}

<!-- Informação interna -->
<table style="width:100%;margin-bottom:4px">
  <tr>
    <td class="th-g" style="width:90px">CLIENTE</td>
    <td class="td-v" style="font-weight:700">OBSERVAÇÃO | INCLUSÃO/ALTERAÇÃO</td>
  </tr>
  <tr>
    <td class="td-v">${empresaSel.nome_empresa}</td>
    <td class="td-v">${uPrincipal?.observacoes ?? '&nbsp;'}</td>
  </tr>
</table>

<table style="width:100%;margin-bottom:10px">
  <tr>
    <td class="th-g" style="width:25%">COOPERATIVA</td>
    <td class="th-g" style="width:25%">RESPONSÁVEL COMERCIAL</td>
    <td class="th-g" style="width:25%">CONSULTOR DE AGENDAMENTO</td>
    <td class="th-g" style="width:25%">RESPONSÁVEL PÓS-VENDA</td>
  </tr>
  <tr>
    <td class="td-v">ATESA</td>
    <td class="td-v">${uPrincipal?.resp_comercial || empresaSel.executivo_nome || '&nbsp;'}</td>
    <td class="td-v">&nbsp;</td>
    <td class="td-v">${empresaSel.supervisor || '&nbsp;'}</td>
  </tr>
</table>

<div class="sec-title">DADOS DA CONTRATANTE</div>
<table style="width:100%;margin-bottom:4px">
  <tr>
    <td class="th-s" style="width:20%">RAZÃO SOCIAL</td>
    <td class="td-v" colspan="3">${empresaSel.nome_empresa}</td>
  </tr>
  <tr>
    <td class="th-s">CNPJ</td>
    <td class="td-v" style="width:30%">${cnpjFmt(empresaSel.cnpj)}</td>
    <td class="th-s" style="width:20%">RAMO DE ATIVIDADE</td>
    <td class="td-v">SAÚDE</td>
  </tr>
  <tr>
    <td class="th-s">STATUS</td>
    <td class="td-v">${empresaSel.status}</td>
    <td class="th-s">REGIÃO</td>
    <td class="td-v">${empresaSel.regiao_nome ?? ''}</td>
  </tr>
</table>

<table style="width:100%;margin-bottom:4px">
  <tr>
    <td class="th-s" style="width:20%">RESP - FINANCEIRO</td>
    <td class="th-s" style="width:20%">TELEFONE</td>
    <td class="th-s" style="width:20%">CELULAR</td>
    <td class="th-s">E-MAIL</td>
  </tr>
  <tr>
    <td class="td-v">${empresaSel.representante ?? '&nbsp;'}</td>
    <td class="td-v">${empresaSel.telefone_empresa ?? '&nbsp;'}</td>
    <td class="td-v">${empresaSel.whatsapp ?? '&nbsp;'}</td>
    <td class="td-v">${empresaSel.email_empresa ?? '&nbsp;'}</td>
  </tr>
  <tr>
    <td class="th-s">RESP - COMERCIAL</td>
    <td class="th-s">TELEFONE</td>
    <td class="th-s">CELULAR</td>
    <td class="th-s">E-MAIL</td>
  </tr>
  <tr>
    <td class="td-v">${uPrincipal?.resp_comercial || empresaSel.executivo_nome || '&nbsp;'}</td>
    <td class="td-v">${uPrincipal?.resp_comercial_telefone || '&nbsp;'}</td>
    <td class="td-v">${uPrincipal?.resp_comercial_celular || '&nbsp;'}</td>
    <td class="td-v">${uPrincipal?.resp_comercial_email || '&nbsp;'}</td>
  </tr>
  <tr>
    <td class="th-s">RESP - ADMINISTRATIVO</td>
    <td class="th-s">TELEFONE</td>
    <td class="th-s">CELULAR</td>
    <td class="th-s">E-MAIL</td>
  </tr>
  <tr>
    <td class="td-v">${uPrincipal?.resp_administrativo || '&nbsp;'}</td>
    <td class="td-v">${uPrincipal?.resp_adm_telefone || '&nbsp;'}</td>
    <td class="td-v">${uPrincipal?.resp_adm_celular || '&nbsp;'}</td>
    <td class="td-v">${uPrincipal?.resp_adm_email || '&nbsp;'}</td>
  </tr>
</table>

<div class="sec-title">${isIndividual ? 'FICHA DE SERVIÇO (UNIDADE)' : `FICHAS DE SERVIÇO (${unidadesDoPdf.length} UNIDADE${unidadesDoPdf.length !== 1 ? 'S' : ''})`}</div>
<table style="width:100%;margin-bottom:4px">
  <tr>
    <td class="th-g" style="width:35%">UNIDADE</td>
    <td class="th-g" style="width:35%">ENDEREÇO</td>
    <td class="th-g" style="width:15%;text-align:center">RESPONSÁVEL</td>
    <td class="th-g" style="width:8%;text-align:center">VAGAS</td>
    <td class="th-g" style="width:7%;text-align:center">STATUS</td>
  </tr>
  ${unidadesDoPdf.map((u) => {
    const qtd = u.vagas.filter((v) => v.ativa).reduce((s, v) => s + v.quantidade, 0);
    return `<tr>
      <td class="td-v" style="font-weight:700">${u.nome_unidade}</td>
      <td class="td-v">${u.endereco ?? '—'}</td>
      <td class="td-v" style="text-align:center">${u.contato_responsavel ?? '—'}</td>
      <td class="td-v" style="text-align:center;font-weight:700">${qtd}</td>
      <td class="td-v" style="text-align:center">${u.ativa ? 'Ativa' : 'Inativa'}</td>
    </tr>`;
  }).join('')}
</table>

<div class="sec-title">INFORMAÇÕES DE FATURAMENTO</div>
<table style="width:100%;margin-bottom:4px">
  <tr>
    <td class="th-s" style="width:25%">TAXA DO SERVIÇO</td>
    <td class="td-v" style="width:25%">${uPrincipal?.taxa_servico || '&nbsp;'}</td>
    <td class="th-s" style="width:25%">PERÍODO DA APURAÇÃO</td>
    <td class="td-v" style="width:25%">${uPrincipal?.periodo_apuracao || '&nbsp;'}</td>
  </tr>
  <tr>
    <td class="th-s">APRESENTAÇÃO AO CLIENTE</td>
    <td class="td-v">${uPrincipal?.apresentacao_cliente || '&nbsp;'}</td>
    <td class="th-s">DATA DE ENVIO BOLETO</td>
    <td class="td-v">${uPrincipal?.data_envio_boleto || '&nbsp;'}</td>
  </tr>
</table>

<table style="width:100%;margin-bottom:4px">
  <tr>
    <td class="th-g" colspan="3" style="text-align:center">OBSERVAÇÕES DO FECHAMENTO</td>
  </tr>
  <tr>
    <td class="th-s" style="width:25%">APRESENTAÇÃO AO FATURAMENTO</td>
    <td class="th-s" style="width:25%">VENCIMENTO</td>
    <td class="th-s">REPASSE AO COOPERADO</td>
  </tr>
  <tr>
    <td class="td-v" style="text-align:center">${uPrincipal?.apresentacao_faturamento || '&nbsp;'}</td>
    <td class="td-v" style="text-align:center">${uPrincipal?.vencimento || '&nbsp;'}</td>
    <td class="td-v" style="text-align:center">${uPrincipal?.repasse_cooperado || '&nbsp;'}</td>
  </tr>
  ${uPrincipal?.obs_fechamento ? `<tr>
    <td class="td-v" colspan="3" style="padding:6px;white-space:pre-line">${uPrincipal.obs_fechamento}</td>
  </tr>` : ''}
</table>

<table style="width:100%;margin-bottom:6px">
  <tr>
    <td class="th-g" colspan="3" style="text-align:center">OBSERVAÇÕES | FATURAMENTO</td>
  </tr>
  <tr>
    <td class="td-v" colspan="3" style="height:50px;vertical-align:top;padding:6px;white-space:pre-line">${uPrincipal?.obs_faturamento || '&nbsp;'}</td>
  </tr>
  <tr>
    <td class="th-g" colspan="3" style="text-align:center">OBSERVAÇÕES | FINANCEIRO</td>
  </tr>
  <tr>
    <td class="td-v" colspan="3" style="height:50px;vertical-align:top;padding:6px;white-space:pre-line">${uPrincipal?.obs_financeiro || '&nbsp;'}</td>
  </tr>
</table>

${rodape(1)}
</div>

<!-- ══════════════════════ PÁGINAS DE ATIVIDADES ══════════════════════════ -->
${paginas.map((pag, pi) => `
<div class="page">
${cabecalho(pi + 2)}
${pag.map((v, vi) => blocoAtividade(v, pi * 2 + vi)).join('')}
${rodape(pi + 2)}
</div>`).join('')}

</body></html>`;

    const janela = window.open('', '_blank');
    if (!janela) { alert('Permita pop-ups para gerar o PDF.'); return; }
    janela.document.open();
    janela.document.write(html);
    janela.document.close();
  };

  // ── Log ────────────────────────────────────────────────────────────────────

  const abrirLog = async () => {
    if (!empresaSel) return;
    setCarregandoLog(true);
    setShowLog(true);
    try {
      setLog(await listarLogEmpresa(empresaSel.id));
    } catch { setLog([]); }
    finally { setCarregandoLog(false); }
  };

  // ── Filtro de empresas ─────────────────────────────────────────────────────

  const empresasFiltradas = empresas.filter((e) => {
    const matchBusca = !busca || e.nome_empresa.toLowerCase().includes(busca.toLowerCase());
    const st = String(e.status ?? '').toLowerCase();
    const inativo = st.includes('inativ');
    const matchStatus = !filtroStatus
      || (filtroStatus === '__ativos' ? st.includes('ativo') && !inativo
        : filtroStatus === '__inativos' ? inativo
        : e.status === filtroStatus);
    return matchBusca && matchStatus;
  });

  const statusUnicos = [...new Set(empresas.map((e) => e.status))].sort();

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="painel-page">
      <div className="painel-header">
        <div>
          <h1>Parâmetros de Serviço</h1>
          <p className="painel-subtitle">
            {somenteLeitura
              ? 'Modo visualização: PDF consolidado e PDF individual dos clientes ativos com negócio fechado.'
              : 'Configure fichas de serviço, vagas e cooperados por empresa cliente'}
          </p>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '320px 1fr', gap: 24, alignItems: 'start' }}>

        {/* ── Painel esquerdo: lista de empresas ── */}
        <div style={{
          background: '#ffffff',
          borderRadius: 14,
          boxShadow: '0 2px 10px rgba(0,0,0,0.06)',
          border: '1px solid #e0e0e0',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
        }}>
          <div style={{ padding: '16px 16px 12px', borderBottom: '1px solid #eee', background: '#fafafa' }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#2e6b32', marginBottom: 10, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
              Empresas ({empresasFiltradas.length})
            </div>
            <input
              className="form-input"
              style={{ marginBottom: 8, fontSize: 13 }}
              placeholder="Buscar empresa..."
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
            <select className="form-input" style={{ fontSize: 12 }} value={filtroStatus} onChange={(e) => setFiltroStatus(e.target.value)}>
              <option value="">Todos os status</option>
              <option value="__ativos">Cliente Ativo</option>
              <option value="__inativos">Cliente Inativo</option>
              <optgroup label="Status cadastrado">
                {statusUnicos.map((s) => <option key={s} value={s}>{s}</option>)}
              </optgroup>
            </select>
          </div>

          {carregando && <div style={{ padding: 16, fontSize: 13, color: '#888' }}>Carregando...</div>}

          <div style={{ maxHeight: 600, overflowY: 'auto' }}>
            {empresasFiltradas.map((e) => {
              const ativa = empresaSel?.id === e.id;
              const cor = STATUS_COR[e.status] ?? { bg: '#f5f5f5', color: '#555' };
              return (
                <button
                  key={e.id}
                  onClick={() => selecionarEmpresa(e)}
                  style={{
                    width: '100%', textAlign: 'left', padding: '12px 16px',
                    background: ativa ? '#e8f5e9' : 'transparent',
                    borderLeft: ativa ? '4px solid #2e6b32' : '4px solid transparent',
                    border: 'none', borderBottom: '1px solid #f0f0f0', cursor: 'pointer',
                    transition: 'background 0.15s ease',
                  }}
                >
                  <div style={{ fontSize: 14, fontWeight: 600, color: ativa ? '#2e6b32' : '#222', marginBottom: 4 }}>{e.nome_empresa}</div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 10, background: cor.bg, color: cor.color, fontWeight: 600 }}>{e.status}</span>
                    <span style={{ fontSize: 12, color: '#888' }}>{e.total_unidades} ficha{Number(e.total_unidades) !== 1 ? 's' : ''}</span>
                  </div>
                </button>
              );
            })}
            {!carregando && empresasFiltradas.length === 0 && (
              <div style={{ padding: 20, fontSize: 13, color: '#aaa', textAlign: 'center' }}>Nenhuma empresa encontrada.</div>
            )}
          </div>
        </div>

        {/* ── Painel direito: detalhe da empresa ── */}
        <div style={{ minWidth: 0 }}>
          {!empresaSel && !carregandoDetalhe && (
            <div style={{
              background: '#ffffff', borderRadius: 14,
              boxShadow: '0 2px 10px rgba(0,0,0,0.06)', border: '1px solid #e0e0e0',
              padding: 40, textAlign: 'center', color: '#888',
            }}>
              <div style={{ marginBottom: 12, color: '#ccc' }}><IconBuilding size={40} /></div>
              <h3 style={{ margin: '0 0 8px', color: '#333', fontSize: 16 }}>Selecione uma Empresa</h3>
              <p style={{ margin: 0, fontSize: 13 }}>Escolha uma empresa na lista ao lado para visualizar e gerenciar suas fichas de serviço, vagas e cooperados.</p>
            </div>
          )}
          {carregandoDetalhe && (
            <div style={{
              background: '#ffffff', borderRadius: 14,
              boxShadow: '0 2px 10px rgba(0,0,0,0.06)', border: '1px solid #e0e0e0',
              padding: 40, textAlign: 'center', color: '#888', fontSize: 14,
            }}>
              Carregando dados da empresa...
            </div>
          )}

          {empresaSel && !carregandoDetalhe && (() => {
            const cor = STATUS_COR[empresaSel.status] ?? { bg: '#f5f5f5', color: '#555' };
            return (
              <>
                {/* ── Cabeçalho do cliente ── */}
                <div style={{ background: '#fff', border: '1px solid #e0e0e0', borderRadius: 14, boxShadow: '0 2px 10px rgba(0,0,0,0.06)', padding: '24px 28px', marginBottom: 24 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 16 }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <h2 style={{ margin: '0 0 10px', fontSize: 20, color: '#1a1a1a' }}>{empresaSel.nome_empresa}</h2>
                      {/* Linha 1: CNPJ/CPF + Executivo */}
                      <div style={{ fontSize: 13, color: '#555', display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 6, alignItems: 'center' }}>
                        {empresaSel.cnpj && <span>CNPJ: {formatarCNPJ(empresaSel.cnpj)}</span>}
                        {empresaSel.cpf && <span>CPF: {formatarCPF(empresaSel.cpf)}</span>}
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: '#f8fafc', padding: '3px 10px', borderRadius: 16, border: '1px solid #cbd5e1' }}>
                          <span style={{ fontWeight: 600, color: '#334155' }}>Executivo:</span>
                          <span style={{ color: empresaSel.executivo_nome ? '#15803d' : '#64748b', fontWeight: 700 }}>
                            {empresaSel.executivo_nome || 'Não definido'}
                          </span>
                          {!somenteLeitura && <button
                            type="button"
                            onClick={abrirModalExecutivo}
                            title="Editar exclusivamente o Executivo de Contas"
                            style={{
                              background: '#4a9e4f',
                              color: '#ffffff',
                              border: 'none',
                              borderRadius: 12,
                              padding: '2px 8px',
                              fontSize: 11,
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                            }}
                          >
                            <IconEdit size={11} />
                            Editar
                          </button>}
                        </div>
                      </div>
                      {/* Linha 2: Região + Representante */}
                      <div style={{ fontSize: 13, color: '#555', display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 6, alignItems: 'center' }}>
                        {empresaSel.regiao_nome && <span>Região: {empresaSel.regiao_nome}</span>}
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: '#f8fafc', padding: '3px 10px', borderRadius: 16, border: '1px solid #cbd5e1' }}>
                          <span style={{ fontWeight: 600, color: '#334155' }}>Representante:</span>
                          <span style={{ color: empresaSel.representante ? '#15803d' : '#64748b', fontWeight: 700 }}>
                            {empresaSel.representante || 'Não informado'}
                          </span>
                          {!somenteLeitura && <button
                            type="button"
                            onClick={abrirModalRepresentante}
                            title="Editar exclusivamente o Representante da Empresa"
                            style={{
                              background: '#4a9e4f',
                              color: '#ffffff',
                              border: 'none',
                              borderRadius: 12,
                              padding: '2px 8px',
                              fontSize: 11,
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                            }}
                          >
                            <IconEdit size={11} />
                            Editar
                          </button>}
                        </div>
                      </div>
                      {/* Linha 2b: Supervisor responsável (pós-venda) */}
                      <div style={{ fontSize: 13, color: '#555', display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 6, alignItems: 'center' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: '#f8fafc', padding: '3px 10px', borderRadius: 16, border: '1px solid #cbd5e1' }}>
                          <span style={{ fontWeight: 600, color: '#334155' }}>Supervisor (pós-venda):</span>
                          <span style={{ color: empresaSel.supervisor ? '#15803d' : '#b45309', fontWeight: 700 }}>
                            {empresaSel.supervisor || 'Não definido'}
                          </span>
                          {!somenteLeitura && <button
                            type="button"
                            onClick={abrirModalSupervisor}
                            title="Definir o supervisor responsável pelo pós-venda deste cliente"
                            style={{
                              background: '#4a9e4f',
                              color: '#ffffff',
                              border: 'none',
                              borderRadius: 12,
                              padding: '2px 8px',
                              fontSize: 11,
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                            }}
                          >
                            <IconEdit size={11} />
                            Editar
                          </button>}
                        </div>
                      </div>
                      {/* Linha 3: Email + Telefone */}
                      {(empresaSel.email_empresa || empresaSel.whatsapp || empresaSel.telefone_empresa) && (
                        <div style={{ fontSize: 13, color: '#555', display: 'flex', gap: 20, flexWrap: 'wrap' }}>
                          {empresaSel.email_empresa && <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}><IconMail size={12} />{empresaSel.email_empresa}</span>}
                          {empresaSel.whatsapp && <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}><IconPhone size={12} />{formatarTelefone(empresaSel.whatsapp)}</span>}
                          {empresaSel.telefone_empresa && <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}><IconPhone size={12} />{formatarTelefone(empresaSel.telefone_empresa)}</span>}
                        </div>
                      )}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 6, flexShrink: 0, minWidth: 108 }}>
                      <span style={{ fontSize: 13, padding: '5px 14px', borderRadius: 20, background: cor.bg, color: cor.color, fontWeight: 700, border: `1px solid ${cor.color}33`, textAlign: 'center', display: 'block' }}>
                        {empresaSel.status}
                      </span>
                      {!somenteLeitura && permissoes['empresas.inativar'] !== false && ['Ativo', 'Inativo', 'Suspenso'].filter((s) => s !== empresaSel.status).map((s) => (
                        <button key={s} className="btn-secundario" style={{ fontSize: 12, padding: '5px 12px', width: '100%', textAlign: 'center' }}
                          onClick={() => { setNovoStatus(s); setErroModal(''); setShowConfirmaStatus(true); }}>
                          {s}
                        </button>
                      ))}
                      {!somenteLeitura && (
                        <button className="btn-secundario" style={{ fontSize: 12, padding: '5px 12px', width: '100%', textAlign: 'center' }} onClick={abrirLog}>Ver log</button>
                      )}
                      {podeGerarPdf && (
                        <>
                          {temPermissao('parametro.exportar') && (
                            <button className="btn-secundario" style={{ fontSize: 12, padding: '5px 12px', width: '100%', textAlign: 'center', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5 }} onClick={exportarCSV} title="Exportar vagas em CSV (abre no Excel)"><IconDownload size={13} />Exportar</button>
                          )}
                          <button className="btn-secundario" style={{ fontSize: 12, padding: '5px 12px', width: '100%', textAlign: 'center', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5 }} onClick={() => gerarPdfInstitucional()} title="Gerar PDF Consolidado de todas as unidades"><IconFile size={13} />PDF Consolidado</button>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* ── Erro inline (ativa/inativa) ── */}
                {erro && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, background: '#ffebee', border: '1px solid #ef9a9a', borderRadius: 8, padding: '10px 14px', marginBottom: 16, fontSize: 13, color: '#c62828' }}>
                    <span style={{ flex: 1, display: 'flex', alignItems: 'center', gap: 6 }}><IconAlert size={14} />{erro}</span>
                    <button onClick={() => setErro('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#c62828', fontWeight: 700, fontSize: 16, lineHeight: 1, padding: 0 }}>×</button>
                  </div>
                )}

                {/* ── Fichas ── */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                  <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: '#2e6b32', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Fichas de Serviço ({empresaSel.unidades.length})
                  </h3>
                  {temPermissao('parametro.unidades') && (
                    <IonButton size="small" shape="round" color="secondary" onClick={abrirNovaUnidade}>+ Nova Ficha</IonButton>
                  )}
                </div>

                {empresaSel.unidades.length === 0 && (
                  <div style={{ background: '#fff', borderRadius: 14, border: '1px dashed #ccc', padding: 32, textAlign: 'center', color: '#888', fontSize: 13 }}>
                    Nenhuma ficha cadastrada.
                  </div>
                )}

                {empresaSel.unidades.map((unidade) => {
                  const expandida = unidadesExpandidas.has(unidade.id);
                  const totalVagas = unidade.vagas.filter((v) => v.ativa).reduce((s, v) => s + v.quantidade, 0);

                  return (
                    <div key={unidade.id} style={{
                      background: '#fff', border: '1px solid #e0e0e0', borderRadius: 14,
                      boxShadow: '0 2px 10px rgba(0,0,0,0.04)',
                      marginBottom: 16, opacity: unidade.ativa ? 1 : 0.6,
                    }}>
                      {/* Header da ficha */}
                      <div
                        style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '14px 18px', cursor: 'pointer', borderBottom: expandida ? '1px solid #eee' : 'none' }}
                        onClick={() => setUnidadesExpandidas((prev) => {
                          const next = new Set(prev);
                          if (next.has(unidade.id)) next.delete(unidade.id); else next.add(unidade.id);
                          return next;
                        })}
                      >
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <span style={{ fontSize: 15, fontWeight: 700, color: '#222' }}>{unidade.nome_unidade}</span>
                            {!unidade.ativa && <span style={{ fontSize: 10, background: '#ffebee', color: '#c62828', padding: '1px 7px', borderRadius: 10, fontWeight: 600 }}>INATIVA</span>}
                          </div>
                          <div style={{ fontSize: 12, color: '#666', marginTop: 3, display: 'flex', gap: 12 }}>
                            {unidade.endereco && <span style={{ display: 'flex', alignItems: 'center', gap: 3 }}><IconMapPin size={11} />{unidade.endereco}</span>}
                            {unidade.contato_responsavel && <span style={{ display: 'flex', alignItems: 'center', gap: 3 }}><IconUser size={11} />{unidade.contato_responsavel}</span>}
                            <span style={{ color: '#2e6b32', fontWeight: 600 }}>{totalVagas} cooperado{totalVagas !== 1 ? 's' : ''} ativos</span>
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }} onClick={(ev) => ev.stopPropagation()}>
                          {podeGerarPdf && (
                            <button
                              className="btn-secundario"
                              style={{ fontSize: 11, padding: '3px 10px', display: 'flex', alignItems: 'center', gap: 4 }}
                              onClick={() => gerarPdfInstitucional(unidade)}
                              title={`Gerar PDF Individual da ficha ${unidade.nome_unidade}`}
                            >
                              <IconFile size={12} />
                              PDF Individual
                            </button>
                          )}
                          {temPermissao('parametro.unidades') && (
                            <>
                              <button className="btn-secundario" style={{ fontSize: 11, padding: '3px 10px' }} onClick={() => abrirEditarUnidade(unidade)}>Editar</button>
                              <button className="btn-secundario" style={{ fontSize: 11, padding: '3px 10px', color: unidade.ativa ? '#c62828' : '#2e7d32' }}
                                onClick={() => handleAlternarUnidade(unidade)}>
                                {unidade.ativa ? 'Inativar' : 'Ativar'}
                              </button>
                            </>
                          )}
                          <span style={{ color: '#ccc', fontSize: 16 }}>{expandida ? '▲' : '▼'}</span>
                        </div>
                      </div>

                      {/* Conteúdo expandido */}
                      {expandida && (
                        <div style={{ padding: '14px 18px' }}>
                          {unidade.observacoes && (
                            <p style={{ fontSize: 12, color: '#666', marginBottom: 12, fontStyle: 'italic' }}>{unidade.observacoes}</p>
                          )}

                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                            <span style={{ fontSize: 12, fontWeight: 700, color: '#444', textTransform: 'uppercase' }}>
                              Vagas ({unidade.vagas.length})
                            </span>
                            {temPermissao('parametro.vagas') && (
                              <IonButton size="small" shape="round" fill="outline" color="secondary" onClick={() => abrirNovaVaga(unidade.id)}>
                                + Vaga
                              </IonButton>
                            )}
                          </div>

                          {unidade.vagas.length === 0 && (
                            <div style={{ color: '#aaa', fontSize: 12, padding: '8px 0' }}>Nenhuma vaga cadastrada.</div>
                          )}

                          {unidade.vagas.length > 0 && (
                            <div style={{ overflowX: 'auto' }}>
                              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                                <thead>
                                  <tr style={{ background: '#f8f9fa' }}>
                                    {['Cargo', 'Qtd', 'Salário', 'VR/dia', 'VT/dia', 'DSR', 'Periodicidade', 'Escala', 'Status', 'Ações'].map((h) => (
                                      <th key={h} style={{ padding: '8px 10px', textAlign: 'left', fontWeight: 600, color: '#555', whiteSpace: 'nowrap', borderBottom: '1px solid #e0e0e0' }}>{h}</th>
                                    ))}
                                  </tr>
                                </thead>
                                <tbody>
                                  {unidade.vagas.map((vaga) => (
                                    <tr key={vaga.id} style={{ borderBottom: '1px solid #f0f0f0', opacity: vaga.ativa ? 1 : 0.5 }}>
                                      <td style={{ padding: '8px 10px', fontWeight: 600, color: '#222', minWidth: 160 }}>
                                        {vaga.cargo}
                                        {vaga.cbo && <span style={{ fontSize: 11, color: '#1565c0', fontWeight: 700, marginLeft: 6 }}>({vaga.cbo})</span>}
                                        <div style={{ fontSize: 10, color: '#888', fontWeight: 400, marginTop: 2 }}>
                                          {vaga.adicional_noturno && '🌙 '}
                                          {vaga.periculosidade && <><IconAlert size={10} style={{ marginRight: 2 }} />Perig. </>}
                                          {vaga.insalubridade !== 'sem_risco' && `${ROTULO_INSALUBRIDADE[vaga.insalubridade]} `}
                                          {vaga.premio_incentivo > 0 && <><IconTarget size={10} style={{ marginRight: 2 }} />+{formatarMoeda(vaga.premio_incentivo)}</>}
                                        </div>
                                      </td>
                                      <td style={{ padding: '8px 10px', fontWeight: 700, color: '#2e6b32', textAlign: 'center' }}>{vaga.quantidade}</td>
                                      <td style={{ padding: '8px 10px', whiteSpace: 'nowrap' }}>{formatarMoeda(vaga.salario_base)}</td>
                                      <td style={{ padding: '8px 10px', whiteSpace: 'nowrap' }}>{formatarMoeda(vaga.valor_vr_dia)}</td>
                                      <td style={{ padding: '8px 10px', whiteSpace: 'nowrap' }}>{formatarMoeda(vaga.valor_vt_dia)}</td>
                                      <td style={{ padding: '8px 10px', whiteSpace: 'nowrap' }}>{vaga.dsr_percentual != null ? Number(vaga.dsr_percentual).toFixed(2) : '—'}%</td>
                                      <td style={{ padding: '8px 10px', whiteSpace: 'nowrap' }}>{ROTULO_PERIODICIDADE[vaga.periodicidade]}</td>
                                      <td style={{ padding: '8px 10px', whiteSpace: 'nowrap' }}>{ROTULO_ESCALA[vaga.tipo_escala as TipoEscalaParam] ?? vaga.tipo_escala}</td>
                                      <td style={{ padding: '8px 10px' }}>
                                        <span style={{ fontSize: 10, padding: '2px 8px', borderRadius: 10, fontWeight: 600,
                                          background: vaga.ativa ? '#e8f5e9' : '#ffebee', color: vaga.ativa ? '#2e7d32' : '#c62828' }}>
                                          {vaga.ativa ? 'Ativa' : 'Inativa'}
                                        </span>
                                      </td>
                                      <td style={{ padding: '6px 10px', whiteSpace: 'nowrap' }}>
                                        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                          <div style={{ display: 'flex', gap: 3 }}>
                                            {temPermissao('parametro.vagas') && (
                                              <button title="Incremento" style={{ padding: '3px 8px', background: '#e3f2fd', border: 'none', borderRadius: 4, cursor: 'pointer', color: '#1565c0', display: 'flex', alignItems: 'center', gap: 3, fontSize: 11 }}
                                                onClick={() => abrirIncremento(vaga)}><IconSettings size={12} />Vagas</button>
                                            )}
                                          </div>
                                          {temPermissao('parametro.vagas') && (
                                            <div style={{ display: 'flex', gap: 3 }}>
                                              <button title="Editar" style={{ padding: '3px 8px', background: '#f5f5f5', border: 'none', borderRadius: 4, cursor: 'pointer', color: '#333', display: 'flex', alignItems: 'center', gap: 3, fontSize: 11 }}
                                                onClick={() => abrirEditarVaga(vaga)}><IconEdit size={12} />Editar</button>
                                              <button title={vaga.ativa ? 'Inativar' : 'Ativar'} style={{ padding: '3px 8px', background: vaga.ativa ? '#ffebee' : '#e8f5e9', border: 'none', borderRadius: 4, cursor: 'pointer', color: vaga.ativa ? '#c62828' : '#2e7d32', display: 'flex', alignItems: 'center', gap: 3, fontSize: 11 }}
                                                onClick={() => handleAlternarVaga(vaga)}>
                                                {vaga.ativa ? '⏸ Inativar' : '▶ Ativar'}
                                              </button>
                                            </div>
                                          )}
                                        </div>
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            );
          })()}
        </div>
      </div>

      {/* ══ Modal: Nova / Editar Ficha ══ */}
      <IonModal className="modal-grande" isOpen={showFormUnidade} onDidDismiss={() => setShowFormUnidade(false)}>
        <div className="modal-form">
          <h2>{editandoUnidade ? 'Editar Ficha' : 'Nova Ficha de Serviço'}</h2>
          {camposAutoProposta.length > 0 && empresaSel?.proposta && (
            <div className="form-hint" style={{ background: '#f1f8e9', border: '1px solid #c5e1a5', borderRadius: 8, padding: '8px 12px', marginBottom: 12, color: '#33691e' }}>
              {camposAutoProposta.length} campo(s) preenchido(s) automaticamente pela proposta “{empresaSel.proposta.titulo}” (destacados em verde).
              Confira e complete o que não consta na proposta.
            </div>
          )}
          <div className="form-field">
            <label>Nome da unidade / ficha *</label>
            <input className="form-input" value={formUnidade.nomeUnidade} onChange={(e) => setFormUnidade((p) => ({ ...p, nomeUnidade: e.target.value }))} placeholder="Ex: UTI — Bloco A" />
          </div>
          <div className="form-section-title">Endereço (opcional)</div>
          <div className="form-row">
            <div className="form-field form-field-small">
              <label>CEP</label>
              <input
                className="form-input"
                value={formUnidade.cep}
                placeholder="00000-000"
                onChange={(e) => setFormUnidade((p) => ({ ...p, cep: formatarCEP(e.target.value) }))}
                onBlur={handleCepUnidadeBlur}
              />
              {buscandoCepUnidade && <span className="form-hint">Buscando endereço...</span>}
            </div>
            <div className="form-field">
              <label>Rua</label>
              <input className="form-input" value={formUnidade.rua} onChange={(e) => setFormUnidade((p) => ({ ...p, rua: e.target.value }))} />
            </div>
          </div>
          <div className="form-row">
            <div className="form-field form-field-small">
              <label>Número</label>
              <input className="form-input" value={formUnidade.numero} onChange={(e) => setFormUnidade((p) => ({ ...p, numero: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Complemento</label>
              <input className="form-input" value={formUnidade.complemento} onChange={(e) => setFormUnidade((p) => ({ ...p, complemento: e.target.value }))} />
            </div>
          </div>
          <div className="form-row">
            <div className="form-field">
              <label>Bairro</label>
              <input className="form-input" value={formUnidade.bairro} onChange={(e) => setFormUnidade((p) => ({ ...p, bairro: e.target.value }))} />
            </div>
            <div className="form-field">
              <label>Cidade</label>
              <input className="form-input" value={formUnidade.cidade} onChange={(e) => setFormUnidade((p) => ({ ...p, cidade: e.target.value }))} />
            </div>
            <div className="form-field form-field-small">
              <label>UF</label>
              <input className="form-input" value={formUnidade.uf} maxLength={2} onChange={(e) => setFormUnidade((p) => ({ ...p, uf: e.target.value.toUpperCase() }))} />
            </div>
          </div>
          <div className="form-field">
            <label>Contato / Responsável</label>
            <input className="form-input" value={formUnidade.contatoResponsavel} onChange={(e) => setFormUnidade((p) => ({ ...p, contatoResponsavel: e.target.value }))} />
          </div>

          <div className="form-field">
            <label>Observações Gerais</label>
            <textarea className="form-input form-textarea" rows={2} value={formUnidade.observacoes} onChange={(e) => setFormUnidade((p) => ({ ...p, observacoes: e.target.value }))} placeholder="Observações internas da unidade..." />
          </div>

          {/* Informações de Faturamento */}
          <div className="form-section-title" style={{ marginTop: 14 }}>Informações de Faturamento (PDF)</div>
          <div className="form-row">
            <div className="form-field">
              <label>Taxa do Serviço</label>
              <input className="form-input" style={estiloAutoProposta('taxaServico')} value={formUnidade.taxaServico} onChange={(e) => setFormUnidade((p) => ({ ...p, taxaServico: e.target.value }))} placeholder="Ex: 15% ou Valor" />
            </div>
            <div className="form-field">
              <label>Período da Apuração</label>
              <input className="form-input" style={estiloAutoProposta('periodoApuracao')} value={formUnidade.periodoApuracao} onChange={(e) => setFormUnidade((p) => ({ ...p, periodoApuracao: e.target.value }))} placeholder="Ex: 01 a 30" />
            </div>
          </div>
          <div className="form-row">
            <div className="form-field">
              <label>Apresentação ao Cliente</label>
              <input className="form-input" style={estiloAutoProposta('apresentacaoCliente')} value={formUnidade.apresentacaoCliente} onChange={(e) => setFormUnidade((p) => ({ ...p, apresentacaoCliente: e.target.value }))} placeholder="Ex: Dia 05" />
            </div>
            <div className="form-field">
              <label>Data de Envio Boleto</label>
              <input className="form-input" style={estiloAutoProposta('dataEnvioBoleto')} value={formUnidade.dataEnvioBoleto} onChange={(e) => setFormUnidade((p) => ({ ...p, dataEnvioBoleto: e.target.value }))} placeholder="Ex: Dia 10" />
            </div>
          </div>

          {/* Observações do Fechamento */}
          <div className="form-section-title" style={{ marginTop: 14 }}>Observações do Fechamento (PDF)</div>
          <div className="form-row">
            <div className="form-field">
              <label>Apresentação ao Faturamento</label>
              <input className="form-input" style={estiloAutoProposta('apresentacaoFaturamento')} value={formUnidade.apresentacaoFaturamento} onChange={(e) => setFormUnidade((p) => ({ ...p, apresentacaoFaturamento: e.target.value }))} placeholder="Ex: Dia 01" />
            </div>
            <div className="form-field">
              <label>Vencimento</label>
              <input className="form-input" style={estiloAutoProposta('vencimento')} value={formUnidade.vencimento} onChange={(e) => setFormUnidade((p) => ({ ...p, vencimento: e.target.value }))} placeholder="Ex: Dia 15" />
            </div>
            <div className="form-field">
              <label>Repasse ao Cooperado</label>
              <input className="form-input" style={estiloAutoProposta('repasseCooperado')} value={formUnidade.repasseCooperado} onChange={(e) => setFormUnidade((p) => ({ ...p, repasseCooperado: e.target.value }))} placeholder="Ex: Dia 20" />
            </div>
          </div>
          <div className="form-field">
            <label>Observações do Fechamento (Texto Livre)</label>
            <textarea className="form-input form-textarea" rows={2} style={estiloAutoProposta('obsFechamento')} value={formUnidade.obsFechamento} onChange={(e) => setFormUnidade((p) => ({ ...p, obsFechamento: e.target.value }))} placeholder="Informações detalhadas sobre o fechamento..." />
          </div>

          {/* Observações | Faturamento & Financeiro */}
          <div className="form-section-title" style={{ marginTop: 14 }}>Observações | Faturamento & Financeiro (PDF)</div>
          <div className="form-field">
            <label>OBSERVAÇÕES | FATURAMENTO</label>
            <textarea className="form-input form-textarea" rows={3} style={estiloAutoProposta('obsFaturamento')} value={formUnidade.obsFaturamento} onChange={(e) => setFormUnidade((p) => ({ ...p, obsFaturamento: e.target.value }))} placeholder="Observações específicas para o faturamento..." />
          </div>
          <div className="form-field">
            <label>OBSERVAÇÕES | FINANCEIRO</label>
            <textarea className="form-input form-textarea" rows={3} style={estiloAutoProposta('obsFinanceiro')} value={formUnidade.obsFinanceiro} onChange={(e) => setFormUnidade((p) => ({ ...p, obsFinanceiro: e.target.value }))} placeholder="Observações específicas para o financeiro..." />
          </div>

          {/* Responsáveis Específicos da Unidade (Opcional - PDF) */}
          <div className="form-section-title" style={{ marginTop: 14 }}>Contatos da Unidade (Opcional - Cabeçalho PDF)</div>
          <div className="form-row">
            <div className="form-field" style={{ flex: 1.5 }}>
              <label>Resp. Comercial</label>
              <input className="form-input" style={estiloAutoProposta('respComercial')} value={formUnidade.respComercial} onChange={(e) => setFormUnidade((p) => ({ ...p, respComercial: e.target.value }))} placeholder="Nome do responsável comercial" />
            </div>
            <div className="form-field">
              <label>Tel / Celular</label>
              <input className="form-input" style={estiloAutoProposta('respComercialTelefone')} value={formUnidade.respComercialTelefone} onChange={(e) => setFormUnidade((p) => ({ ...p, respComercialTelefone: e.target.value }))} placeholder="(00) 00000-0000" />
            </div>
            <div className="form-field">
              <label>E-mail</label>
              <input className="form-input" style={estiloAutoProposta('respComercialEmail')} value={formUnidade.respComercialEmail} onChange={(e) => setFormUnidade((p) => ({ ...p, respComercialEmail: e.target.value }))} placeholder="email@empresa.com" />
            </div>
          </div>
          <div className="form-row">
            <div className="form-field" style={{ flex: 1.5 }}>
              <label>Resp. Administrativo</label>
              <input className="form-input" style={estiloAutoProposta('respAdministrativo')} value={formUnidade.respAdministrativo} onChange={(e) => setFormUnidade((p) => ({ ...p, respAdministrativo: e.target.value }))} placeholder="Nome do responsável administrativo" />
            </div>
            <div className="form-field">
              <label>Tel / Celular</label>
              <input className="form-input" style={estiloAutoProposta('respAdmTelefone')} value={formUnidade.respAdmTelefone} onChange={(e) => setFormUnidade((p) => ({ ...p, respAdmTelefone: e.target.value }))} placeholder="(00) 00000-0000" />
            </div>
            <div className="form-field">
              <label>E-mail</label>
              <input className="form-input" style={estiloAutoProposta('respAdmEmail')} value={formUnidade.respAdmEmail} onChange={(e) => setFormUnidade((p) => ({ ...p, respAdmEmail: e.target.value }))} placeholder="email@empresa.com" />
            </div>
          </div>

          {erroModal && <p className="form-erro">{erroModal}</p>}
          <div className="modal-acoes">
            <IonButton fill="outline" shape="round" onClick={() => setShowFormUnidade(false)}>Cancelar</IonButton>
            <IonButton shape="round" color="secondary" onClick={handleSalvarUnidade} disabled={salvandoUnidade}>
              {salvandoUnidade ? 'Salvando...' : 'Salvar ficha'}
            </IonButton>
          </div>
        </div>
      </IonModal>

      {/* ══ Modal: Nova / Editar Vaga ══ */}
      <IonModal className="modal-grande" isOpen={showFormVaga} onDidDismiss={() => setShowFormVaga(false)}>
        <div className="modal-form">
          <h2>{editandoVaga ? 'Editar Vaga' : 'Nova Vaga'}</h2>

          {/* Pré-preenchimento a partir do cadastro primário */}
          {!editandoVaga && atividadesPrimarias.length > 0 && (
            <div className="form-field" style={{ background: '#f0f7f0', borderRadius: 8, padding: '10px 14px', marginBottom: 12 }}>
              <label style={{ color: '#2e6b32', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}><IconClipboard size={14} />Pré-preencher do cadastro primário</label>
              <select className="form-input" style={{ marginTop: 6 }} defaultValue=""
                onChange={(e) => { if (e.target.value) preencherDeCadastroPrimario(Number(e.target.value)); }}>
                <option value="">— Selecione uma atividade como modelo —</option>
                {atividadesPrimarias.map((a) => (
                  <option key={a.id} value={a.id}>{a.trabalho_titulo} · {a.cargo} ({a.quantidade} vaga{a.quantidade !== 1 ? 's' : ''})</option>
                ))}
              </select>
              <span className="form-hint">Selecionar preenche os campos com os valores padrão — você pode editá-los.</span>
            </div>
          )}

          <div className="form-row">
            <div className="form-field" style={{ flex: 2 }}>
              <label>Cargo / Função *</label>
              <input className="form-input" value={formVaga.cargo} onChange={(e) => setFormVaga((p) => ({ ...p, cargo: e.target.value }))} placeholder="Ex: Técnico de Enfermagem" />
            </div>
            <div className="form-field" style={{ flex: 1 }}>
              <label>CBO</label>
              <input className="form-input" value={formVaga.cbo ?? ''} onChange={(e) => setFormVaga((p) => ({ ...p, cbo: e.target.value }))} placeholder="Ex: 3222-05" />
            </div>
            <div className="form-field form-field-small">
              <label>Quantidade</label>
              <input className="form-input" type="number" min={1} value={formVaga.quantidade} onChange={(e) => setFormVaga((p) => ({ ...p, quantidade: Number(e.target.value) }))} />
            </div>
          </div>

          <div className="form-row">
            <div className="form-field">
              <label>Salário base (R$)</label>
              <input className="form-input" type="number" min={0} step="0.01" value={formVaga.salarioBase ?? ''} onChange={(e) => setFormVaga((p) => ({ ...p, salarioBase: e.target.value ? Number(e.target.value) : undefined }))} />
            </div>
            <div className="form-field">
              <label>Escala</label>
              <select className="form-input" value={formVaga.tipoEscala} onChange={(e) => setFormVaga((p) => ({ ...p, tipoEscala: e.target.value as TipoEscalaParam }))}>
                {(Object.entries(ROTULO_ESCALA) as [TipoEscalaParam, string][]).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div className="form-field">
              <label>Periodicidade</label>
              <select className="form-input" value={formVaga.periodicidade} onChange={(e) => setFormVaga((p) => ({ ...p, periodicidade: e.target.value as PeriodicidadeParam }))}>
                {(Object.entries(ROTULO_PERIODICIDADE) as [PeriodicidadeParam, string][]).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
          </div>

          <div className="form-row">
            <div className="form-field">
              <label>VR / dia (R$)</label>
              <input className="form-input" type="number" min={0} step="0.01" value={formVaga.valorVrDia ?? 0} onChange={(e) => setFormVaga((p) => ({ ...p, valorVrDia: Number(e.target.value) }))} />
            </div>
            <div className="form-field">
              <label>VT / dia (R$)</label>
              <input className="form-input" type="number" min={0} step="0.01" value={formVaga.valorVtDia ?? 0} onChange={(e) => setFormVaga((p) => ({ ...p, valorVtDia: Number(e.target.value) }))} />
            </div>
            <div className="form-field">
              <label>DSR (%)</label>
              <input className="form-input" type="number" min={0} max={100} step="0.01" value={formVaga.dsrPercentual ?? 16.67} onChange={(e) => setFormVaga((p) => ({ ...p, dsrPercentual: Number(e.target.value) }))} />
            </div>
          </div>

          <div className="form-row">
            <div className="form-field">
              <label>Insalubridade</label>
              <select className="form-input" value={formVaga.insalubridade} onChange={(e) => setFormVaga((p) => ({ ...p, insalubridade: e.target.value as TipoInsalubridadeParam }))}>
                {(Object.entries(ROTULO_INSALUBRIDADE) as [TipoInsalubridadeParam, string][]).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div className="form-field">
              <label>Prêmio incentivo (R$)</label>
              <input className="form-input" type="number" min={0} step="0.01" value={formVaga.premioIncentivo ?? 0} onChange={(e) => setFormVaga((p) => ({ ...p, premioIncentivo: Number(e.target.value) }))} />
            </div>
          </div>

          {/* Valores do Parâmetro do cliente (R$ por plantão/dia/mês). Vazio = o sistema calcula. */}
          <div className="form-row">
            <div className="form-field">
              <label>Insalubridade (R$ {formVaga.recebePor === 'hora' ? 'por hora' : formVaga.tipoEscala === 'mensal' ? 'por mês' : formVaga.tipoEscala === 'por_procedimento' ? 'por dia' : 'por plantão'})</label>
              <input className="form-input" type="number" min={0} step="0.01" value={formVaga.valorInsalubridade ?? ''}
                placeholder={`Calculado: ${insalubridadeDaVaga({ tipo_escala: formVaga.tipoEscala, insalubridade: formVaga.insalubridade, recebe_por: formVaga.recebePor }).toFixed(2).replace('.', ',')}`}
                onChange={(e) => setFormVaga((p) => ({ ...p, valorInsalubridade: e.target.value === '' ? null : Number(e.target.value) }))} />
            </div>
            <div className="form-field">
              <label>Adicional noturno (R${formVaga.recebePor === 'hora' ? ' por hora' : ''})</label>
              <input className="form-input" type="number" min={0} step="0.01" value={formVaga.valorAdicionalNoturno ?? ''}
                disabled={!formVaga.adicionalNoturno}
                title={formVaga.adicionalNoturno ? 'Vazio: calculado pelo sistema' : 'Marque "Adicional noturno" para informar o valor'}
                placeholder={formVaga.adicionalNoturno ? `Calculado: ${calcularAdicionalNoturno({ salario_base: formVaga.salarioBase ?? 0, tipo_escala: formVaga.tipoEscala, recebe_por: formVaga.recebePor, adicional_noturno: true, insalubridade: formVaga.insalubridade, periculosidade: formVaga.periculosidade, valor_insalubridade: formVaga.valorInsalubridade }).toFixed(2).replace('.', ',')}` : 'Não se aplica'}
                onChange={(e) => setFormVaga((p) => ({ ...p, valorAdicionalNoturno: e.target.value === '' ? null : Number(e.target.value) }))} />
            </div>
            <div className="form-field">
              <label>Ajuda de custo (R$)</label>
              <input className="form-input" type="number" min={0} step="0.01" value={formVaga.valorAjudaCusto ?? ''} placeholder="Não informado"
                onChange={(e) => setFormVaga((p) => ({ ...p, valorAjudaCusto: e.target.value === '' ? null : Number(e.target.value) }))} />
            </div>
            <div className="form-field">
              <label>Provisão D.A.R. (R$)</label>
              <input className="form-input" type="number" min={0} step="0.01" value={formVaga.valorDar ?? ''} placeholder="Não informado"
                onChange={(e) => setFormVaga((p) => ({ ...p, valorDar: e.target.value === '' ? null : Number(e.target.value) }))} />
            </div>
          </div>
          <div style={{ fontSize: 12, color: '#64748b', margin: '-4px 0 8px' }}>
            Valores do Parâmetro do cliente. Em branco, a insalubridade e o adicional noturno são calculados pelo sistema.
          </div>

          {/* Ficha do cooperado */}
          <div className="form-section-title" style={{ marginTop: 12 }}>Ficha do Cooperado</div>
          <div className="form-row">
            <div className="form-field form-field-small">
              <label>Pausa (min)</label>
              <input className="form-input" type="number" min={0} value={formVaga.tempoPausa ?? ''} placeholder="—"
                onChange={(e) => setFormVaga((p) => ({ ...p, tempoPausa: e.target.value ? Number(e.target.value) : undefined }))} />
            </div>
            <div className="form-field form-field-small">
              <label>Refeição (min)</label>
              <input className="form-input" type="number" min={0} value={formVaga.tempoRefeicao ?? ''} placeholder="—"
                onChange={(e) => setFormVaga((p) => ({ ...p, tempoRefeicao: e.target.value ? Number(e.target.value) : undefined }))} />
            </div>
            <div className="form-field">
              <label>Recebe por</label>
              <select className="form-input" value={formVaga.recebePor ?? 'mes'}
                onChange={(e) => setFormVaga((p) => ({ ...p, recebePor: e.target.value as RecebePorParam }))}>
                <option value="mes">Mês</option>
                <option value="dia">Dia</option>
                <option value="hora">Hora</option>
              </select>
            </div>
          </div>

          <div className="form-row" style={{ gap: 20, marginTop: 4 }}>
            {[
              { label: 'Adicional noturno', key: 'adicionalNoturno' as const },
              { label: 'Periculosidade', key: 'periculosidade' as const },
              { label: 'Desconta pausa', key: 'descontaPausa' as const },
              { label: 'Desconta refeição', key: 'descontaRefeicao' as const },
            ].map(({ label, key }) => (
              <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, cursor: 'pointer' }}>
                <input type="checkbox" checked={Boolean(formVaga[key])} onChange={(e) => setFormVaga((p) => ({ ...p, [key]: e.target.checked }))} />
                {label}
              </label>
            ))}
          </div>

          {/* Informações da Atividade no PDF */}
          <div className="form-section-title" style={{ marginTop: 14 }}>Detalhes Operacionais da Atividade (PDF)</div>
          <div className="form-row">
            <div className="form-field">
              <label>Tipo da Atividade</label>
              <input className="form-input" value={formVaga.tipoAtividade ?? ''} onChange={(e) => setFormVaga((p) => ({ ...p, tipoAtividade: e.target.value }))} placeholder="Ex: Assistencial / Plantão" />
            </div>
            <div className="form-field">
              <label>Horário</label>
              <input className="form-input" value={formVaga.horario ?? ''} onChange={(e) => setFormVaga((p) => ({ ...p, horario: e.target.value }))} placeholder="Ex: 07:00 às 19:00" />
            </div>
            <div className="form-field">
              <label>Intervalo</label>
              <input className="form-input" value={formVaga.intervalo ?? ''} onChange={(e) => setFormVaga((p) => ({ ...p, intervalo: e.target.value }))} placeholder="Ex: 01:00" />
            </div>
          </div>

          {/* PERFIL DA OCUPAÇÃO & INFORMAÇÕES DO RECURSOS ASSOCIATIVOS */}
          <div className="form-section-title" style={{ marginTop: 14 }}>Observações da Ocupação & Recursos Associativos (PDF)</div>
          <div className="form-field">
            <label>PERFIL DA OCUPAÇÃO</label>
            <textarea className="form-input form-textarea" rows={3} value={formVaga.perfilOcupacao ?? ''} onChange={(e) => setFormVaga((p) => ({ ...p, perfilOcupacao: e.target.value }))} placeholder="Descreva as competências técnicas, comportamentais e requisitos da ocupação..." />
          </div>
          <div className="form-field">
            <label>INFORMAÇÕES DO RECURSOS ASSOCIATIVOS</label>
            <textarea className="form-input form-textarea" rows={3} value={formVaga.recursosAssociativos ?? ''} onChange={(e) => setFormVaga((p) => ({ ...p, recursosAssociativos: e.target.value }))} placeholder="Diretrizes do RA, orientações de integração, benefícios e regras associativas..." />
          </div>

          {/* Data de início — gera agenda automaticamente */}
          <div className="form-section-title" style={{ marginTop: 12 }}>Agenda de Operação *</div>
          <div className="form-field">
            <label>Data de início da operação *</label>
            <input className="form-input" type="date" value={formVaga.dataInicio ?? ''}
              onChange={(e) => setFormVaga((p) => ({ ...p, dataInicio: e.target.value }))} />
            <span className="form-hint">
              Ao salvar, o sistema gera automaticamente as datas de plantão (12x36) para os próximos 3 meses, já marcando feriados nacionais.
              A agenda fica disponível para validação e ajuste pela área responsável.
            </span>
          </div>

          {erroModal && <p className="form-erro">{erroModal}</p>}
          <div className="modal-acoes">
            <IonButton fill="outline" shape="round" onClick={() => setShowFormVaga(false)}>Cancelar</IonButton>
            <IonButton shape="round" color="secondary" onClick={handleSalvarVaga} disabled={salvandoVaga}>
              {salvandoVaga ? 'Salvando...' : 'Salvar vaga'}
            </IonButton>
          </div>
        </div>
      </IonModal>

      {/* ══ Modal: Incremento ══ */}
      <IonModal className="modal-grande" isOpen={showIncremento} onDidDismiss={() => setShowIncremento(false)}
        style={{ '--width': '420px', '--height': 'auto' } as React.CSSProperties}>
        <div className="modal-form">
          <h2>Incremento de Vaga</h2>
          {vagaIncremento && (
            <p className="painel-subtitle" style={{ fontSize: 15, marginBottom: 20 }}>
              {vagaIncremento.cargo}
              <span style={{ fontWeight: 400, color: '#888', marginLeft: 8 }}>— Qtd atual: <strong style={{ color: '#222' }}>{vagaIncremento.quantidade}</strong></span>
            </p>
          )}

          <div className="form-field">
            <label>Data do incremento</label>
            <input className="form-input" type="date" value={formIncremento.dataIncremento} max={dataHoje()}
              onChange={(e) => setFormIncremento((p) => ({ ...p, dataIncremento: e.target.value }))} />
          </div>

          <div className="form-field">
            <label>Variação <span style={{ fontWeight: 400, color: '#888', fontSize: 12 }}>(positivo = aumento · negativo = redução)</span></label>
            <input className="form-input" type="number" value={formIncremento.delta}
              onChange={(e) => setFormIncremento((p) => ({ ...p, delta: Number(e.target.value) }))} />
            {vagaIncremento && formIncremento.delta !== 0 && (
              <span className="form-hint" style={{ color: formIncremento.delta > 0 ? '#2e7d32' : '#c62828', fontWeight: 600 }}>
                Novo total: {vagaIncremento.quantidade + formIncremento.delta}
              </span>
            )}
          </div>

          <div className="form-field">
            <label>Motivo <span style={{ fontWeight: 400, color: '#888', fontSize: 12 }}>(opcional)</span></label>
            <textarea className="form-input form-textarea" rows={3} value={formIncremento.motivo}
              onChange={(e) => setFormIncremento((p) => ({ ...p, motivo: e.target.value }))}
              placeholder="Descreva o motivo..." />
          </div>

          {incrementoHistorico.length > 0 && (
            <>
              <div className="form-section-title">Histórico de Incrementos</div>
              <div style={{ maxHeight: 180, overflowY: 'auto', fontSize: 12 }}>
                {incrementoHistorico.map((inc) => (
                  <div key={inc.id} style={{ padding: '6px 0', borderBottom: '1px solid #f0f0f0', display: 'flex', gap: 10 }}>
                    <span style={{ color: '#888', whiteSpace: 'nowrap' }}>{formatarDataBR(inc.data_incremento)}</span>
                    <span style={{ fontWeight: 600, color: inc.quantidade_nova > inc.quantidade_anterior ? '#2e7d32' : '#c62828' }}>
                      {inc.quantidade_anterior} → {inc.quantidade_nova} ({inc.quantidade_nova > inc.quantidade_anterior ? '+' : ''}{inc.quantidade_nova - inc.quantidade_anterior})
                    </span>
                    <span style={{ color: '#555' }}>{inc.motivo || '—'}</span>
                    <span style={{ color: '#aaa', marginLeft: 'auto', whiteSpace: 'nowrap' }}>{inc.registrado_por_nome}</span>
                  </div>
                ))}
              </div>
            </>
          )}

          {erroModal && <p className="form-erro">{erroModal}</p>}
          <div className="modal-acoes">
            <IonButton fill="outline" shape="round" onClick={() => setShowIncremento(false)}>Cancelar</IonButton>
            <IonButton shape="round" color="secondary" onClick={handleSalvarIncremento} disabled={salvandoIncremento || formIncremento.delta === 0}>
              {salvandoIncremento ? 'Registrando...' : 'Registrar'}
            </IonButton>
          </div>
        </div>
      </IonModal>

      {/* ══ Modal: Alterar Executivo de Contas Exclusivo ══ */}
      <IonModal isOpen={showModalExecutivo} onDidDismiss={() => { setShowModalExecutivo(false); setErroModal(''); }}
        style={{ '--width': '460px', '--height': 'auto' } as React.CSSProperties}>
        <div className="modal-form" style={{ padding: 24 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <span style={{ fontSize: 20 }}>👤</span>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#111827' }}>Alterar Executivo de Contas</h2>
          </div>
          <p style={{ fontSize: 13, color: '#4b5563', margin: '0 0 16px', lineHeight: 1.4 }}>
            Selecione o Executivo de Contas responsável pelo atendimento e gerenciamento da empresa <strong>{empresaSel?.nome_empresa}</strong>.
          </p>

          {carregandoExecutivos ? (
            <div style={{ padding: '20px 0', textAlign: 'center', color: '#6b7280', fontSize: 13 }}>
              Carregando executivos cadastrados...
            </div>
          ) : (
            <div className="form-group" style={{ marginBottom: 16, position: 'relative' }}>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#374151', textTransform: 'uppercase', marginBottom: 6 }}>
                Novo Executivo de Contas
              </label>

              <div style={{
                display: 'flex',
                alignItems: 'center',
                border: dropdownExecutivoAberto ? '1.5px solid #4a9e4f' : '1.5px solid #d1d5db',
                borderRadius: 8,
                background: '#ffffff',
                boxShadow: dropdownExecutivoAberto ? '0 0 0 3px rgba(74, 158, 79, 0.15)' : 'none',
                paddingRight: 8,
                transition: 'all 0.2s',
              }}>
                <div style={{ paddingLeft: 10, color: '#4a9e4f', display: 'flex', alignItems: 'center' }}>
                  <IconUser size={16} />
                </div>
                <input
                  type="text"
                  value={executivoNomeDigitado}
                  onChange={(e) => {
                    const val = e.target.value;
                    setExecutivoNomeDigitado(val);
                    setDropdownExecutivoAberto(true);
                    const match = executivosDisponiveis.find((u) => u.nome.trim().toLowerCase() === val.trim().toLowerCase());
                    setExecutivoIdSel(match ? match.id : '');
                  }}
                  onFocus={() => setDropdownExecutivoAberto(true)}
                  placeholder="Digite para buscar ou selecione na lista..."
                  style={{
                    width: '100%',
                    height: 42,
                    padding: '0 10px',
                    border: 'none',
                    outline: 'none',
                    fontSize: 13.5,
                    color: '#111827',
                    background: 'transparent',
                  }}
                />
                {executivoNomeDigitado && (
                  <button
                    type="button"
                    onClick={() => {
                      setExecutivoNomeDigitado('');
                      setExecutivoIdSel('');
                    }}
                    title="Limpar executivo"
                    style={{
                      background: '#eee',
                      border: 'none',
                      borderRadius: '50%',
                      width: 20,
                      height: 20,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                      color: '#666',
                      fontSize: 11,
                      fontWeight: 700,
                      marginLeft: 4,
                    }}
                  >
                    ×
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDropdownExecutivoAberto(!dropdownExecutivoAberto)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    padding: '4px',
                    color: '#888',
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    style={{ transform: dropdownExecutivoAberto ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }}
                  >
                    <polyline points="6 9 12 15 18 9"></polyline>
                  </svg>
                </button>
              </div>

              {/* Dropdown de Executivos com Busca */}
              {dropdownExecutivoAberto && (
                <div
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 4px)',
                    left: 0,
                    right: 0,
                    zIndex: 9999,
                    background: '#ffffff',
                    borderRadius: 8,
                    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.16), 0 2px 6px rgba(0, 0, 0, 0.08)',
                    border: '1px solid #dcdcdc',
                    maxHeight: 220,
                    overflowY: 'auto',
                    padding: '4px 0',
                  }}
                >
                  <div
                    onClick={() => {
                      setExecutivoIdSel('');
                      setExecutivoNomeDigitado('');
                      setDropdownExecutivoAberto(false);
                    }}
                    style={{
                      padding: '8px 12px',
                      fontSize: 13,
                      color: '#64748b',
                      cursor: 'pointer',
                      borderBottom: '1px solid #f1f5f9',
                      fontStyle: 'italic',
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.background = '#f8fafc')}
                    onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                  >
                    — Sem Executivo Definido —
                  </div>

                  {executivosDisponiveis
                    .filter((u) => {
                      if (!executivoNomeDigitado.trim()) return true;
                      const q = executivoNomeDigitado.toLowerCase().trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                      const nomeNorm = u.nome.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                      return nomeNorm.includes(q) || u.email.toLowerCase().includes(q);
                    })
                    .map((u) => {
                      const isSel = executivoIdSel === u.id || executivoNomeDigitado.trim().toLowerCase() === u.nome.trim().toLowerCase();
                      return (
                        <div
                          key={u.id}
                          onClick={() => {
                            setExecutivoIdSel(u.id);
                            setExecutivoNomeDigitado(u.nome);
                            setDropdownExecutivoAberto(false);
                          }}
                          style={{
                            padding: '8px 12px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            cursor: 'pointer',
                            background: isSel ? '#e8f5e9' : 'transparent',
                            borderLeft: isSel ? '3px solid #4a9e4f' : '3px solid transparent',
                          }}
                          onMouseEnter={(e) => {
                            if (!isSel) e.currentTarget.style.background = '#f5f7f5';
                          }}
                          onMouseLeave={(e) => {
                            if (!isSel) e.currentTarget.style.background = 'transparent';
                          }}
                        >
                          <div>
                            <div style={{ fontSize: 13, fontWeight: isSel ? 700 : 500, color: '#111827' }}>
                              {u.nome}
                            </div>
                            <div style={{ fontSize: 11, color: '#6b7280' }}>
                              {u.email}
                            </div>
                          </div>
                          <span
                            style={{
                              fontSize: 10.5,
                              fontWeight: 600,
                              padding: '2px 8px',
                              borderRadius: 10,
                              background: '#e0f2fe',
                              color: '#0369a1',
                              flexShrink: 0,
                              marginLeft: 8,
                            }}
                          >
                            Executivo de Contas
                          </span>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          )}

          {erroModal && <p className="form-erro" style={{ color: '#b91c1c', fontSize: 12.5, margin: '8px 0 14px' }}>{erroModal}</p>}

          <div className="modal-acoes" style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
            <IonButton fill="outline" shape="round" onClick={() => setShowModalExecutivo(false)} disabled={salvandoExecutivo}>
              Cancelar
            </IonButton>
            <IonButton shape="round" color="primary" onClick={handleSalvarExecutivo} disabled={salvandoExecutivo || carregandoExecutivos}>
              {salvandoExecutivo ? 'Salvando...' : 'Salvar Executivo'}
            </IonButton>
          </div>
        </div>
      </IonModal>

      {/* ══ Modal: Alterar Representante da Empresa Exclusivo ══ */}
      <IonModal isOpen={showModalRepresentante} onDidDismiss={() => { setShowModalRepresentante(false); setErroModal(''); }}
        style={{ '--width': '460px', '--height': 'auto' } as React.CSSProperties}>
        <div className="modal-form" style={{ padding: 24 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <span style={{ fontSize: 20 }}>👤</span>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#111827' }}>Alterar Representante</h2>
          </div>
          <p style={{ fontSize: 13, color: '#4b5563', margin: '0 0 16px', lineHeight: 1.4 }}>
            Informe o Representante responsável pela empresa <strong>{empresaSel?.nome_empresa}</strong>.
          </p>

          <div className="form-group" style={{ marginBottom: 16, position: 'relative' }}>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#374151', textTransform: 'uppercase', marginBottom: 6 }}>
              Novo Representante
            </label>

            <div style={{
              display: 'flex',
              alignItems: 'center',
              border: '1.5px solid #d1d5db',
              borderRadius: 8,
              background: '#ffffff',
              paddingRight: 8,
              transition: 'all 0.2s',
            }}>
              <div style={{ paddingLeft: 10, color: '#4a9e4f', display: 'flex', alignItems: 'center' }}>
                <IconUser size={16} />
              </div>
              <input
                type="text"
                value={representanteDigitado}
                onChange={(e) => setRepresentanteDigitado(e.target.value)}
                placeholder="Digite o nome do representante..."
                style={{
                  width: '100%',
                  height: 42,
                  padding: '0 10px',
                  border: 'none',
                  outline: 'none',
                  fontSize: 13.5,
                  color: '#111827',
                  background: 'transparent',
                }}
              />
              {representanteDigitado && (
                <button
                  type="button"
                  onClick={() => setRepresentanteDigitado('')}
                  title="Limpar representante"
                  style={{
                    background: '#eee',
                    border: 'none',
                    borderRadius: '50%',
                    width: 20,
                    height: 20,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    color: '#666',
                    fontSize: 11,
                    fontWeight: 700,
                    marginLeft: 4,
                  }}
                >
                  ×
                </button>
              )}
            </div>
          </div>

          {erroModal && <p className="form-erro" style={{ color: '#b91c1c', fontSize: 12.5, margin: '8px 0 14px' }}>{erroModal}</p>}

          <div className="modal-acoes" style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
            <IonButton fill="outline" shape="round" onClick={() => setShowModalRepresentante(false)} disabled={salvandoRepresentante}>
              Cancelar
            </IonButton>
            <IonButton shape="round" color="primary" onClick={handleSalvarRepresentante} disabled={salvandoRepresentante}>
              {salvandoRepresentante ? 'Salvando...' : 'Salvar Representante'}
            </IonButton>
          </div>
        </div>
      </IonModal>

      {/* ══ Modal: Supervisor Responsável (Pós-venda) ══ */}
      <IonModal isOpen={showModalSupervisor} onDidDismiss={() => { setShowModalSupervisor(false); setErroModal(''); }}
        style={{ '--width': '520px', '--height': 'auto' } as React.CSSProperties}>
        <div className="modal-form" style={{ padding: 24 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
            <span style={{ fontSize: 20 }}>👤</span>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#111827' }}>Supervisor Responsável (Pós-venda)</h2>
          </div>
          <p style={{ fontSize: 13, color: '#4b5563', margin: '0 0 16px', lineHeight: 1.4 }}>
            Supervisor que acompanha <strong>{empresaSel?.nome_empresa}</strong> depois da venda: ajusta apontamentos e reconfere
            as escalas antes do faturamento. Só aparecem supervisores ativos da região do cliente
            {empresaSel?.regiao_nome ? <> (<strong>{empresaSel.regiao_nome}</strong>)</> : null}.
          </p>

          {carregandoSupervisores ? (
            <div style={{ padding: '20px 0', textAlign: 'center', color: '#6b7280', fontSize: 13 }}>
              Carregando supervisores...
            </div>
          ) : (
            <div className="form-group" style={{ marginBottom: 16 }}>
              <label htmlFor="sel-supervisor" style={{ display: 'block', fontSize: 12, fontWeight: 700, color: '#374151', textTransform: 'uppercase', marginBottom: 6 }}>
                Supervisor
              </label>
              <select
                id="sel-supervisor"
                className="filter-input"
                value={supervisorIdSel}
                onChange={(e) => {
                  const id = e.target.value ? Number(e.target.value) : '';
                  setSupervisorIdSel(id);
                  carregarAgendaSupervisor(id);
                }}
                style={{ width: '100%', height: 42 }}
              >
                <option value="">Nenhum</option>
                {supervisoresDisponiveis.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
              </select>
              {supervisoresDisponiveis.length === 0 && (
                <p style={{ fontSize: 12, color: '#b45309', margin: '8px 0 0' }}>
                  Nenhum usuário ativo do perfil Supervisão nesta região. Cadastre em Usuários.
                </p>
              )}
            </div>
          )}

          {/* Agenda do supervisor escolhido: o pós-venda deste cliente passa a aparecer na agenda dele */}
          {!carregandoSupervisores && supervisorIdSel !== '' && (
            <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 12, background: '#f8fafc', marginBottom: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#374151', textTransform: 'uppercase', marginBottom: 6 }}>
                Agenda do supervisor — próximos compromissos
              </div>
              {carregandoAgendaSup ? (
                <div style={{ fontSize: 12.5, color: '#6b7280' }}>Carregando agenda...</div>
              ) : agendaSupervisor.length === 0 ? (
                <div style={{ fontSize: 12.5, color: '#6b7280' }}>Nenhum compromisso agendado.</div>
              ) : (
                <ul style={{ margin: 0, padding: 0, listStyle: 'none', maxHeight: 150, overflowY: 'auto' }}>
                  {agendaSupervisor.slice(0, 8).map((r) => (
                    <li key={r.id} style={{ fontSize: 12.5, padding: '3px 0', color: '#334155' }}>
                      <strong>{formatarDataBR(r.data_hora.slice(0, 10))} {r.data_hora.replace('T', ' ').slice(11, 16)}</strong>
                      {' · '}{r.nome_empresa || r.titulo}
                      <span style={{ color: '#64748b' }}> ({ROTULO_STATUS_REUNIAO[r.status] ?? r.status})</span>
                    </li>
                  ))}
                </ul>
              )}
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, marginTop: 10, color: '#1f2937', fontWeight: 600 }}>
                <input type="checkbox" checked={agendarVisitaPosVenda} onChange={(e) => setAgendarVisitaPosVenda(e.target.checked)} />
                Agendar visita de pós-venda na agenda do supervisor
              </label>
              {agendarVisitaPosVenda && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 110px', gap: 8, marginTop: 8 }}>
                  <input type="date" className="filter-input" aria-label="Data da visita" min={dataHoje()} value={visitaPosVenda.data} onChange={(e) => setVisitaPosVenda((v) => ({ ...v, data: e.target.value }))} />
                  <input type="time" className="filter-input" aria-label="Horário da visita" value={visitaPosVenda.hora} onChange={(e) => setVisitaPosVenda((v) => ({ ...v, hora: e.target.value }))} />
                  <input type="text" className="filter-input" style={{ gridColumn: '1 / -1' }} placeholder="Local (opcional): endereço do cliente, Google Meet..." value={visitaPosVenda.local} onChange={(e) => setVisitaPosVenda((v) => ({ ...v, local: e.target.value }))} />
                </div>
              )}
            </div>
          )}

          {erroModal && <p className="form-erro" style={{ color: '#b91c1c', fontSize: 12.5, margin: '8px 0 14px' }}>{erroModal}</p>}

          <div className="modal-acoes" style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
            <IonButton fill="outline" shape="round" onClick={() => setShowModalSupervisor(false)} disabled={salvandoSupervisor}>
              Cancelar
            </IonButton>
            <IonButton shape="round" color="primary" onClick={handleSalvarSupervisor} disabled={salvandoSupervisor || carregandoSupervisores}>
              {salvandoSupervisor ? 'Salvando...' : 'Salvar Supervisor'}
            </IonButton>
          </div>
        </div>
      </IonModal>

      {/* ══ Modal: Confirmação de status ══ */}
      <IonModal isOpen={showConfirmaStatus} onDidDismiss={() => setShowConfirmaStatus(false)}
        style={{ '--width': '400px', '--height': 'auto' } as React.CSSProperties}>
        <div className="modal-form">
          <h2>Alterar status</h2>
          <p style={{ fontSize: 14, color: '#333' }}>
            Confirma alterar o status de <strong>{empresaSel?.status}</strong> para <strong>{novoStatus}</strong>?
          </p>
          <p style={{ fontSize: 12, color: '#888' }}>Esta ação será registrada no log de ações da empresa.</p>
          {erroModal && <p className="form-erro">{erroModal}</p>}
          <div className="modal-acoes">
            <IonButton fill="outline" shape="round" onClick={() => setShowConfirmaStatus(false)}>Cancelar</IonButton>
            <IonButton shape="round" color="secondary" onClick={handleAlterarStatus}>Confirmar</IonButton>
          </div>
        </div>
      </IonModal>

      {/* ══ Modal: Agenda de Operação ══ */}
      <IonModal className="modal-grande" isOpen={showAgenda} onDidDismiss={() => { setShowAgenda(false); setErroModal(''); }}>
        <div className="modal-form">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 4, flexWrap: 'wrap', gap: 8 }}>
            <h2 style={{ margin: 0 }}>Agenda de Operação (Montagem Assistida)</h2>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {/* Confirmar/alternar/regerar datas da agenda da vaga: item "parametro.escalas" */}
              {agenda.some((i) => i.status === 'previsto') && temPermissao('parametro.escalas') && (
                <IonButton size="small" color="success" shape="round" onClick={handleConfirmarTodos}>
                  ✓ Confirmar todos previstos
                </IonButton>
              )}
              {vagaAgenda?.data_inicio && temPermissao('parametro.escalas') && (
                <IonButton size="small" fill="outline" shape="round" disabled={regerandoAgenda}
                  onClick={handleRegerarAgenda}>
                  {regerandoAgenda ? 'Regerando...' : '↺ Regerar agenda'}
                </IonButton>
              )}
            </div>
          </div>
          {vagaAgenda && (
            <p className="painel-subtitle">
              {vagaAgenda.cargo} · {ROTULO_ESCALA[vagaAgenda.tipo_escala as TipoEscalaParam] ?? vagaAgenda.tipo_escala}
              {vagaAgenda.data_inicio ? ` · Início: ${formatarDataBR(vagaAgenda.data_inicio)}` : ''}
            </p>
          )}

          {/* Aviso de validação */}
          <div style={{ background: '#fff8e1', border: '1px solid #ffe082', borderRadius: 8, padding: '8px 12px', marginBottom: 14, fontSize: 13, color: '#7b5800', display: 'flex', alignItems: 'flex-start', gap: 8 }}>
            <IconAlert size={14} style={{ flexShrink: 0, marginTop: 1 }} />
            As datas foram calculadas com base na escala configurada. Feriados nacionais estão identificados. Clique no status de cada data para confirmar, cancelar ou alterar.
          </div>

          {/* Legenda e Resumo */}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 12, alignItems: 'center' }}>
            {(Object.entries(STATUS_AGENDA_COR) as [StatusAgendaParam, typeof STATUS_AGENDA_COR[StatusAgendaParam]][]).map(([k, v]) => {
              const cont = agenda.filter((a) => a.status === k).length;
              return (
                <span key={k} style={{ fontSize: 11, padding: '3px 10px', borderRadius: 10, background: v.bg, color: v.color, fontWeight: 700 }}>
                  {v.label}: {cont}
                </span>
              );
            })}
            <span style={{ fontSize: 11, color: '#888', marginLeft: 'auto' }}>Clique em qualquer data para alternar status</span>
          </div>

          {carregandoAgenda && <p style={{ color: '#888', fontSize: 13 }}>Carregando agenda...</p>}
          {!carregandoAgenda && agenda.length === 0 && (
            <p style={{ color: '#aaa', fontSize: 13 }}>
              Nenhuma data na agenda. {vagaAgenda?.data_inicio ? 'Clique em "Regerar agenda" para gerar novamente.' : 'Configure a data de início na edição da vaga.'}
            </p>
          )}

          {agenda.length > 0 && (() => {
            // Agrupar por mês
            const porMes: Record<string, AgendaItem[]> = {};
            for (const item of agenda) {
              const dataLimpa = String(item.data_operacao || '').substring(0, 10);
              if (!dataLimpa || dataLimpa.length < 10) continue;
              const mes = dataLimpa.substring(0, 7);
              if (!porMes[mes]) porMes[mes] = [];
              porMes[mes].push({ ...item, data_operacao: dataLimpa });
            }
            return (
              <div style={{ maxHeight: 500, overflowY: 'auto' }}>
                {Object.entries(porMes).map(([mes, itens]) => {
                  const [ano, m] = mes.split('-').map(Number);
                  const dataMes = new Date(ano, m - 1, 1);
                  const nomeMes = isNaN(dataMes.getTime())
                    ? mes
                    : dataMes.toLocaleString('pt-BR', { month: 'long', year: 'numeric' });
                  const temPrevistos = itens.some((i) => i.status === 'previsto');
                  const confirmadosMes = itens.filter((i) => i.status === 'confirmado').length;
                  return (
                    <div key={mes} style={{ marginBottom: 20 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, paddingBottom: 4, borderBottom: '1px solid #eee' }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: '#2e6b32', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                          {nomeMes} ({itens.length} dias · {confirmadosMes} confirmados)
                        </div>
                        {temPrevistos && temPermissao('parametro.escalas') && (
                          <button
                            onClick={() => handleConfirmarMes(itens)}
                            style={{
                              fontSize: 11, fontWeight: 600, color: '#2e7d32', background: '#e8f5e9',
                              border: '1px solid #a5d6a7', borderRadius: 6, padding: '3px 8px', cursor: 'pointer',
                            }}
                          >
                            ✓ Confirmar mês
                          </button>
                        )}
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {itens.map((item) => {
                          const cor = STATUS_AGENDA_COR[item.status as StatusAgendaParam] ?? STATUS_AGENDA_COR['previsto'];
                          const dataLimpa = String(item.data_operacao || '').substring(0, 10);
                          const [anoItem, mesItem, diaItem] = dataLimpa.split('-').map(Number);
                          const dataObj = new Date(anoItem, mesItem - 1, diaItem, 12, 0, 0);
                          const dow = isNaN(dataObj.getTime())
                            ? ''
                            : dataObj.toLocaleString('pt-BR', { weekday: 'short' });
                          const diaExibicao = String(diaItem).padStart(2, '0');
                          const proxStatus: StatusAgendaParam =
                            item.status === 'previsto' ? 'confirmado'
                            : item.status === 'confirmado' ? 'cancelado'
                            : item.status === 'cancelado' ? 'feriado'
                            : 'previsto';
                          return (
                            <button
                              key={item.id}
                              title={`${cor.label}${item.observacoes ? ' — ' + item.observacoes : ''}${temPermissao('parametro.escalas') ? `\nClique para alternar (Próximo: ${STATUS_AGENDA_COR[proxStatus]?.label})` : ''}`}
                              onClick={() => handleStatusAgenda(item, proxStatus)}
                              disabled={!temPermissao('parametro.escalas')}
                              style={{
                                width: 52, padding: '6px 4px', borderRadius: 8, border: `1px solid ${cor.color}44`,
                                background: cor.bg, color: cor.color, cursor: temPermissao('parametro.escalas') ? 'pointer' : 'default',
                                textAlign: 'center', fontSize: 12, fontWeight: 600, lineHeight: 1.3,
                              }}
                            >
                              <div style={{ fontSize: 16, fontWeight: 700 }}>{diaExibicao}</div>
                              <div style={{ fontSize: 9, textTransform: 'uppercase', opacity: 0.8 }}>{dow}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}

          {erroModal && <p className="form-erro">{erroModal}</p>}
          <div className="modal-acoes">
            <IonButton fill="outline" shape="round" onClick={() => setShowAgenda(false)}>Fechar</IonButton>
          </div>
        </div>
      </IonModal>

      {/* ══ Modal: Log de ações ══ */}
      <IonModal className="modal-grande" isOpen={showLog} onDidDismiss={() => setShowLog(false)}>
        <div className="modal-form">
          <h2>Log de Ações — {empresaSel?.nome_empresa}</h2>
          {carregandoLog && <p style={{ color: '#888', fontSize: 13 }}>Carregando...</p>}
          {!carregandoLog && log.length === 0 && <p style={{ color: '#aaa', fontSize: 13 }}>Nenhuma ação registrada.</p>}
          <div style={{ maxHeight: 500, overflowY: 'auto' }}>
            {log.map((item) => (
              <div key={item.id} style={{ padding: '10px 0', borderBottom: '1px solid #f0f0f0' }}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                  <div style={{ minWidth: 120, fontSize: 11, color: '#888', paddingTop: 2 }}>
                    {new Date(item.criado_em).toLocaleString('pt-BR')}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 2 }}>
                      <span style={{ fontSize: 11, background: '#e8f5e9', color: '#2e6b32', padding: '1px 8px', borderRadius: 10, fontWeight: 600 }}>
                        {ROTULO_ACAO[item.acao] ?? item.acao}
                      </span>
                      <span style={{ fontSize: 11, color: '#888' }}>{item.usuario_nome}</span>
                    </div>
                    <p style={{ fontSize: 13, color: '#333', margin: 0 }}>{item.descricao}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="modal-acoes">
            <IonButton fill="outline" shape="round" onClick={() => setShowLog(false)}>Fechar</IonButton>
          </div>
        </div>
      </IonModal>
    </div>
  );
};

export default Parametro;
