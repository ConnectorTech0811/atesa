// ── Juros e multa na baixa de cobranças ─────────────────────────────────────
// Resposta da ATESA (Caio, 2026-12-22): "Juros e multa podem ser aplicados automaticamente na baixa?
// SIM, MAS PRECISAMOS TER OPÇÃO DE ISENTAR".
// Os percentuais NÃO foram informados: ficam em Taxas e Impostos (parametros_sistema), vazios/zero até
// a ATESA definir — com zero, nada é cobrado. A forma de cálculo é a usual (A CONFIRMAR com a ATESA):
//   multa = saldo × multa% (uma vez, se pago depois do vencimento)
//   juros = saldo × (juros% ao mês ÷ 30) × dias de atraso (juros simples, por dia corrido)
// O valor recebido quita primeiro os encargos e depois o saldo da cobrança.
import { pool } from '../config/database.js';
import { r2 } from './financeiroComum.js';

export const CHAVES_ENCARGOS = { multa: 'cobranca_multa', jurosMes: 'cobranca_juros_mes' };

/** Dias corridos entre o vencimento e o pagamento (0 se pago até o vencimento). */
export function diasDeAtraso(vencimento, dataPagamento) {
  const v = Date.parse(`${String(vencimento).slice(0, 10)}T00:00:00Z`);
  const p = Date.parse(`${String(dataPagamento).slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(v) || !Number.isFinite(p)) return 0;
  return Math.max(0, Math.round((p - v) / 86400000));
}

/** Multa e juros sobre o saldo, na data do pagamento. Percentuais em % (2 = 2%). */
export function calcularEncargos({ saldo, vencimento, dataPagamento, multaPct = 0, jurosMesPct = 0 }) {
  const base = r2(saldo);
  const dias = diasDeAtraso(vencimento, dataPagamento);
  if (base <= 0 || dias <= 0) return { dias, multa: 0, juros: 0, total: 0 };
  const multa = r2(base * (Number(multaPct) || 0) / 100);
  const juros = r2(base * ((Number(jurosMesPct) || 0) / 100 / 30) * dias);
  return { dias, multa, juros, total: r2(multa + juros) };
}

/** Percentuais configurados em Taxas e Impostos ({ multaPct, jurosMesPct }; 0 se não configurados). */
export async function lerPercentuaisEncargos(conn = pool) {
  try {
    const [rows] = await conn.query(`SELECT chave, valor FROM parametros_sistema WHERE chave IN (?)`, [Object.values(CHAVES_ENCARGOS)]);
    const m = new Map(rows.map((r) => [r.chave, Number(r.valor) || 0]));
    return { multaPct: m.get(CHAVES_ENCARGOS.multa) || 0, jurosMesPct: m.get(CHAVES_ENCARGOS.jurosMes) || 0 };
  } catch {
    return { multaPct: 0, jurosMesPct: 0 };
  }
}
