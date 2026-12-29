// ── Referências de valores (R$) da planilha de faturamento ──────────────────
// A planilha de valores (card 3 do Faturamento) multiplica as quantidades apuradas
// (planilha de produtividade) pelos valores da vaga no Parâmetro. Aqui só se lê:
//  • vagas do Parâmetro do cliente (remuneração, insalubridade, ad. noturno, VR/VT);
//  • taxa administrativa = "Taxa de serviço" da ficha do Parâmetro (por unidade);
//  • ISS = alíquota da última NFS-e emitida para o cliente; sem nota, a do estado do cliente
//    em Taxas e Impostos; sem nenhuma, a tela pede para preencher;
//  • IRRF, PIS, COFINS, DAR e salário mínimo de Taxas e Impostos (parametros_sistema).
import { pool } from '../config/database.js';

const erro400 = (msg) => Object.assign(new Error(msg), { status: 400 });

/** "14%", "14,5 %", "32" → 14 / 14.5 / 32. Texto sem número → null. */
export function percentualDoTexto(texto) {
  if (texto === null || texto === undefined) return null;
  const m = String(texto).replace(/\s/g, '').match(/(\d+(?:[.,]\d+)?)/);
  if (!m) return null;
  const n = Number(m[1].replace(',', '.'));
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : null;
}

// Alíquotas em parametros_sistema vêm como fração (seed: 0,0065) ou percentual (tela Taxas: 0,65).
// Abaixo de 0,5 é fração (mesma regra do frontend, utils/aliquotas.ts). Padrões em percentual.
const PADROES = {
  irrf_geral: 1.5, pis_rc: 0.65, cofins_rc: 3, dar_pre: 8.33333333, salario_minimo_base: 1621,
};
export const emPercentual = (n) => (n > 0 && n < 0.5 ? Number((n * 100).toFixed(4)) : n);
const ISS_POR_UF = { SP: 'iss_emissao_prestacao_sp', CE: 'iss_emissao_prestacao_ce', PE: 'iss_emissao_prestacao_pe' };

async function lerParametrosSistema(chaves) {
  try {
    const [rows] = await pool.query(`SELECT chave, valor FROM parametros_sistema WHERE chave IN (?)`, [chaves]);
    return new Map(rows.map((r) => [r.chave, Number(r.valor)]));
  } catch {
    return new Map(); // tabela ausente: usa os padrões
  }
}

async function ultimaAliquotaIss(empresaId) {
  try {
    const [[nota]] = await pool.query(
      `SELECT n.aliquota_iss, n.iss_retido, n.data_emissao
         FROM faturamento_notas n
         JOIN faturamento_processos p ON p.id = n.processo_id
        WHERE p.empresa_id = ? AND n.status = 'emitida' AND n.aliquota_iss IS NOT NULL
        ORDER BY n.data_emissao DESC, n.id DESC
        LIMIT 1`,
      [empresaId]
    );
    return nota ?? null;
  } catch {
    return null; // módulo de notas ainda não inicializado neste banco
  }
}

const emReais = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

export async function obterReferenciasValores(empresaId, competencia = null) {
  const emp = Number(empresaId);
  if (!emp) throw erro400('Selecione o cliente.');
  const [[empresa]] = await pool.query(
    `SELECT id, nome_empresa, uf, cnpj, rua, numero, complemento, bairro, cidade, cep, email_empresa, supervisor, executivo_nome
       FROM empresas WHERE id = ?`, [emp]);
  if (!empresa) throw Object.assign(new Error('Cliente não encontrado.'), { status: 404 });

  const [unidades] = await pool.query(
    `SELECT id, nome_unidade, taxa_servico, vencimento, repasse_cooperado, resp_adm_email, resp_comercial_email
       FROM parametro_unidades WHERE empresa_id = ? ORDER BY nome_unidade`,
    [emp]
  );
  const [vagas] = await pool.query(
    // v.* : inclui valor_insalubridade (R$ informado na vaga), coluna criada pelo parametro-service
    `SELECT v.*
       FROM parametro_vagas v
       JOIN parametro_unidades u ON u.id = v.unidade_id
      WHERE u.empresa_id = ?`,
    [emp]
  );

  const uf = String(empresa.uf || '').toUpperCase().trim();
  const chaves = [...Object.keys(PADROES), ...Object.values(ISS_POR_UF), 'iss_geral'];
  const ps = await lerParametrosSistema(chaves);
  const p = (k) => (ps.has(k) ? ps.get(k) : PADROES[k]);
  const pct = (k) => emPercentual(p(k));

  // ISS: última nota emitida → estado do cliente → sem fonte (a tela pede)
  const nota = await ultimaAliquotaIss(emp);
  let iss = { percentual: null, origem: 'nenhuma', retido: true };
  if (nota) {
    iss = { percentual: Number(nota.aliquota_iss), origem: 'nota', retido: !!Number(nota.iss_retido), data_nota: nota.data_emissao };
  } else if (ISS_POR_UF[uf] && ps.has(ISS_POR_UF[uf])) {
    iss = { percentual: emPercentual(ps.get(ISS_POR_UF[uf])), origem: 'estado', retido: true, uf };
  }

  // Cabeçalho da planilha de valores (layout ATESA, 2026-12-29): dados do cliente e do processo da competência
  let processo = null;
  if (/^\d{4}-\d{2}$/.test(String(competencia || ''))) {
    try {
      const [[pr]] = await pool.query(
        `SELECT codigo FROM faturamento_processos WHERE empresa_id = ? AND competencia = ? AND status <> 'cancelado' ORDER BY id DESC LIMIT 1`,
        [emp, competencia]
      );
      processo = pr?.codigo ?? null;
    } catch (e) {
      if (e.code !== 'ER_NO_SUCH_TABLE' && e.code !== 'ER_BAD_FIELD_ERROR') throw e;
    }
  }
  const texto = (v) => (v === null || v === undefined ? '' : String(v).trim());
  const endereco = [
    [texto(empresa.rua), texto(empresa.numero)].filter(Boolean).join(', '),
    texto(empresa.complemento), texto(empresa.bairro),
    [texto(empresa.cidade), texto(empresa.uf)].filter(Boolean).join(' - '),
    texto(empresa.cep) ? `CEP: ${texto(empresa.cep)}` : '',
  ].filter(Boolean).join(' - ');
  const emails = [...new Set(unidades.flatMap((u) => [u.resp_adm_email, u.resp_comercial_email])
    .flatMap((e) => texto(e).split(/[;,\s]+/)).filter((e) => e.includes('@')))];
  const primeira = unidades.find((u) => texto(u.vencimento) || texto(u.repasse_cooperado)) || unidades[0] || {};

  return {
    empresa_id: emp,
    uf: uf || null,
    cabecalho: {
      razao_social: texto(empresa.nome_empresa),
      cnpj: texto(empresa.cnpj) || null,
      endereco: endereco || null,
      emails: emails.length ? emails : (texto(empresa.email_empresa) ? [texto(empresa.email_empresa)] : []),
      vencimento: texto(primeira.vencimento) || null,
      repasse: texto(primeira.repasse_cooperado) || null,
      processo,
      supervisor: texto(empresa.supervisor).replace(/^supervisora?\s+/i, '') || null,
      comercial: texto(empresa.executivo_nome) || null,
    },
    unidades: unidades.map((u) => ({
      id: u.id, nome_unidade: u.nome_unidade, taxa_servico: u.taxa_servico,
      taxa_adm_percentual: percentualDoTexto(u.taxa_servico),
    })),
    vagas: vagas.map((v) => ({
      id: v.id, unidade_id: v.unidade_id, cargo: v.cargo, salario_base: v.salario_base === null ? null : Number(v.salario_base),
      tipo_escala: v.tipo_escala, recebe_por: v.recebe_por, insalubridade: v.insalubridade,
      periculosidade: !!Number(v.periculosidade), adicional_noturno: !!Number(v.adicional_noturno),
      valor_vr_dia: Number(v.valor_vr_dia) || 0, valor_vt_dia: Number(v.valor_vt_dia) || 0, horario: v.horario,
      // Valores (R$) informados na vaga; null = a planilha usa a regra padrão
      valor_insalubridade: emReais(v.valor_insalubridade),
      valor_adicional_noturno: emReais(v.valor_adicional_noturno),
      valor_dar: emReais(v.valor_dar),
      valor_ajuda_custo: emReais(v.valor_ajuda_custo),
    })),
    aliquotas: {
      irrf: pct('irrf_geral'),
      pis: pct('pis_rc'),
      cofins: pct('cofins_rc'),
      dar: pct('dar_pre'),
      iss,
    },
    salario_minimo: p('salario_minimo_base'),
  };
}
