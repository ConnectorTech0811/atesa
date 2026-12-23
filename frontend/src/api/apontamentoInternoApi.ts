// Apontamento interno (2026-12-17): marcação de ponto pelo computador dos cooperados internos (sede).
import { apiGet, apiPost, apiPut } from './httpClient';

export type TipoMarcacaoInterna = 'entrada' | 'saida_almoco' | 'retorno_almoco' | 'saida';

export const TIPOS_MARCACAO_INTERNA: TipoMarcacaoInterna[] = ['entrada', 'saida_almoco', 'retorno_almoco', 'saida'];

export const ROTULO_MARCACAO_INTERNA: Record<TipoMarcacaoInterna, string> = {
  entrada: 'Entrada',
  saida_almoco: 'Saída para almoço',
  retorno_almoco: 'Retorno do almoço',
  saida: 'Fim do expediente',
};

export interface HorarioInterno {
  entrada: string | null;
  saida_almoco: string | null;
  retorno_almoco: string | null;
  saida: string | null;
}

export type MarcasDia = Partial<Record<TipoMarcacaoInterna, string>>;

export interface ContextoApontamentoInterno {
  agora: string;
  habilitado: boolean;
  horario: HorarioInterno | null;
  previstoMin: number | null;
  gestor_nome: string | null;
  jornada: {
    data: string;
    marcas: MarcasDia;
    origens: Partial<Record<TipoMarcacaoInterna, 'computador' | 'ajuste'>>;
    proximas: { tipo: TipoMarcacaoInterna; rotulo: string; bloqueio: string | null }[];
  } | null;
  podeGerenciar: boolean;
  totalEquipe: number;
}

export interface DiaApontamentoInterno {
  data: string;
  marcas: MarcasDia;
  ajustado: boolean;
  totalMin: number | null;
  saldoMin: number | null;
  incompleto: boolean;
  observacao: { motivo: string; autor_nome: string | null; em: string } | null;
  /** Status do dia (Folga, DSR, DAR, Licença...) aplicado na Equipe (ajustes). */
  status?: { valor: string; rotulo: string; observacao: string | null; autor_nome: string | null } | null;
}

export interface OpcaoStatusDia { valor: string; rotulo: string }

export interface MesApontamentoInterno {
  usuario: { id: number; nome: string; gestor_nome: string | null; horario: HorarioInterno };
  previstoMin: number | null;
  dias: DiaApontamentoInterno[];
  statusOpcoes?: OpcaoStatusDia[];
}

export interface MembroEquipe {
  id: number;
  nome: string;
  ativo: boolean;
  gestor_nome: string | null;
  horario: HorarioInterno;
}

export interface AjusteHistorico {
  id: number;
  data: string;
  antes: MarcasDia & { status?: string | null };
  depois: MarcasDia & { status?: string | null };
  motivo: string;
  autor_nome: string | null;
  autor_perfil: string | null;
  criado_em: string;
}

const BASE = '/supervisao/apontamento-interno';

export const obterContextoApontamento = () => apiGet<ContextoApontamentoInterno>(`${BASE}/contexto`);
export const registrarMarcacao = (tipo: TipoMarcacaoInterna) =>
  apiPost<{ ok: boolean; data: string; tipo: TipoMarcacaoInterna; horario: string }>(`${BASE}/marcar`, { tipo });
export const listarMinhasMarcacoes = (mes: string) => apiGet<MesApontamentoInterno>(`${BASE}/meus?mes=${mes}`);
export const listarEquipeApontamento = () => apiGet<MembroEquipe[]>(`${BASE}/equipe`);
export const listarMarcacoesDe = (usuarioId: number, mes: string) =>
  apiGet<MesApontamentoInterno>(`${BASE}/usuarios/${usuarioId}?mes=${mes}`);
export const historicoAjustesDe = (usuarioId: number, mes: string) =>
  apiGet<AjusteHistorico[]>(`${BASE}/usuarios/${usuarioId}/historico?mes=${mes}`);
export const ajustarDiaApontamento = (
  usuarioId: number,
  data: string,
  dados: Partial<Record<TipoMarcacaoInterna, string>> & { motivo: string },
) => apiPut<{ ok: boolean }>(`${BASE}/usuarios/${usuarioId}/dias/${data}`, dados);

export const aplicarStatusDiasApontamento = (usuarioId: number, dados: { datas: string[]; status: string; observacao?: string }) =>
  apiPost<{ ok: boolean; dias: number }>(`${BASE}/usuarios/${usuarioId}/status`, dados);

export const removerStatusDiasApontamento = (usuarioId: number, datas: string[]) =>
  apiPost<{ ok: boolean; dias: number }>(`${BASE}/usuarios/${usuarioId}/status/remover`, { datas });

// ── Formatação ────────────────────────────────────────────────────────────────
/** 'AAAA-MM-DD HH:MM:SS' → 'HH:MM' (com '+1' quando cai no dia seguinte ao da jornada). */
export function horaDaMarca(valor: string | undefined, dataJornada?: string): string {
  if (!valor) return '';
  const hora = valor.slice(11, 16);
  return dataJornada && valor.slice(0, 10) !== dataJornada ? `${hora} (+1)` : hora;
}

export function formatarMinutos(min: number | null | undefined): string {
  if (min == null) return '—';
  const sinal = min < 0 ? '−' : '';
  const abs = Math.abs(min);
  return `${sinal}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}

export function textoHorario(h: HorarioInterno | null | undefined): string {
  if (!h?.entrada || !h?.saida) return 'Horário não configurado';
  const almoco = h.saida_almoco && h.retorno_almoco ? ` · almoço ${h.saida_almoco}–${h.retorno_almoco}` : '';
  return `${h.entrada}–${h.saida}${almoco}`;
}

export function mesAtualISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
