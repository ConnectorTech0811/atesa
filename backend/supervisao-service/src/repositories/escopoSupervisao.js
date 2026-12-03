// ── Escopo de clientes da Supervisão nos Apontamentos (2026-12-03) ───────────
// Pedido do cliente: Apontamentos só para o perfil Supervisão, e o novo perfil Supervisão Adm vê todos os
// clientes atendidos pelos supervisores de São Paulo.
//  • Supervisão: clientes da própria carteira (empresas.supervisor_id = usuário, definido no Parâmetro).
//  • Supervisão Adm: clientes de todos os supervisores da região do usuário (ex.: São Paulo); sem região
//    cadastrada, clientes de todos os supervisores.
//  • Demais perfis: sem restrição de cliente (null). Quem acessa a aba é decidido nas rotas.
import { pool } from '../config/database.js';

export const PERFIS_APONTAMENTOS = ['administrador', 'supervisao', 'supervisao_adm'];

let colunaGarantida = null;
function garantirColuna() {
  if (!colunaGarantida) {
    colunaGarantida = pool.query('ALTER TABLE empresas ADD COLUMN supervisor_id INT NULL').catch(() => {});
  }
  return colunaGarantida;
}

/** Set de empresa_id que o usuário enxerga nos Apontamentos; null = todos. */
export async function clientesDaSupervisao(usuarioId, tipo) {
  if (tipo !== 'supervisao' && tipo !== 'supervisao_adm') return null;
  await garantirColuna();
  if (tipo === 'supervisao') {
    const [rows] = await pool.query(`SELECT id FROM empresas WHERE supervisor_id = ?`, [Number(usuarioId)]);
    return new Set(rows.map((r) => Number(r.id)));
  }
  const [[adm]] = await pool.query(`SELECT regiao_id FROM usuarios WHERE id = ?`, [Number(usuarioId)]);
  const regiaoId = adm?.regiao_id ?? null;
  const [rows] = await pool.query(
    `SELECT e.id
       FROM empresas e
       JOIN usuarios s ON s.id = e.supervisor_id AND s.tipo_usuario = 'supervisao'
      WHERE ? IS NULL OR s.regiao_id = ?`,
    [regiaoId, regiaoId]
  );
  return new Set(rows.map((r) => Number(r.id)));
}

/** Cliente do apontamento (pela alocação); null se não estiver alocado. */
export async function clienteDoApontamento(apontamentoId) {
  const [[r]] = await pool.query(
    `SELECT a.empresa_id FROM ra_apontamentos ap LEFT JOIN ra_alocacoes a ON a.id = ap.alocacao_id WHERE ap.id = ?`,
    [Number(apontamentoId)]
  );
  return r ? (r.empresa_id == null ? null : Number(r.empresa_id)) : undefined;
}

/** Recusa (403) se o cliente estiver fora do escopo. */
export function exigirClienteNoEscopo(escopo, empresaId) {
  if (!escopo) return;
  if (empresaId == null || !escopo.has(Number(empresaId))) {
    throw Object.assign(new Error('Este cliente não está na carteira de supervisão do seu usuário.'), { status: 403 });
  }
}
