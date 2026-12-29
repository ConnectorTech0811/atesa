// ARQUIVO GERADO por frontend/scripts/gerarCalculoServidor.mjs — não edite à mão.
// Fonte: frontend/src/utils/planilhaValoresFaturamento.ts (+ adicionalNoturno.ts)

var SALARIO_MINIMO_PADRAO = 1621;
var PLANTOES_MES = 15;
var DIAS_MES = 30;
var PERCENTUAL_INSALUBRIDADE = { pre: 10, media: 20, maxima: 40, medio: 20, alto: 40 };
var HORAS_MES_INSALUBRIDADE = 220;
function valorInformado(v) {
  if (v === null || v === void 0 || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function valorInsalubridadeMensal(insalubridade, salarioMinimo = SALARIO_MINIMO_PADRAO) {
  return salarioMinimo * ((PERCENTUAL_INSALUBRIDADE[insalubridade ?? ""] ?? 0) / 100);
}
function valorInsalubridadeUnitario(tipoEscala, insalubridade, salarioMinimo = SALARIO_MINIMO_PADRAO) {
  const mensal = valorInsalubridadeMensal(insalubridade, salarioMinimo);
  if (tipoEscala === "mensal") return mensal;
  if (tipoEscala === "por_procedimento") return mensal / DIAS_MES;
  return mensal / PLANTOES_MES;
}
function insalubridadeDaVaga(v, salarioMinimo = SALARIO_MINIMO_PADRAO) {
  const informado = valorInformado(v.valor_insalubridade);
  if (informado !== null) return informado;
  if (v.recebe_por === "hora") return valorInsalubridadeMensal(v.insalubridade, salarioMinimo) / HORAS_MES_INSALUBRIDADE;
  return valorInsalubridadeUnitario(v.tipo_escala, v.insalubridade, salarioMinimo);
}

var PERCENTUAL_PERICULOSIDADE = 30;
var PERCENTUAL_AD_NOTURNO = 20;
var FATOR_HORA_EXCEDENTE = 1.5;
var FATOR_HORA_EXCEDENTE_100 = 2;
var HORAS_MES = 220;
var r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
function horasDoHorario(horario) {
  const m = String(horario ?? "").match(/(\d{1,2})[:h](\d{2})?\D+(\d{1,2})[:h](\d{2})?/);
  if (!m) return null;
  const ini = Number(m[1]) * 60 + Number(m[2] ?? 0);
  const fim = Number(m[3]) * 60 + Number(m[4] ?? 0);
  if (ini > 24 * 60 || fim > 24 * 60) return null;
  let min = fim - ini;
  if (min <= 0) min += 24 * 60;
  return min / 60;
}
function horasDaJanelaNoturna(inicio, fim) {
  const min = (s) => {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(s ?? ""));
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const a = min(inicio ?? "22:00");
  const b = min(fim ?? "05:00");
  if (a === null || b === null) return 7;
  let d = b - a;
  if (d <= 0) d += 24 * 60;
  return d / 60;
}
function parametrosDasReferencias(ref, ajustes, regras) {
  const taxaAdmPorUnidade = /* @__PURE__ */ new Map();
  for (const u of ref.unidades) if (u.taxa_adm_percentual !== null) taxaAdmPorUnidade.set(u.id, u.taxa_adm_percentual);
  return {
    taxaAdmPorUnidade,
    taxaAdmPadrao: ajustes.taxaAdmPadrao,
    issPercentual: ajustes.issPercentual,
    issRetido: ref.aliquotas.iss.retido,
    irrf: ref.aliquotas.irrf,
    pis: ref.aliquotas.pis,
    cofins: ref.aliquotas.cofins,
    dar: ref.aliquotas.dar,
    salarioMinimo: ref.salario_minimo,
    percentualAdNoturno: regras?.percentual_adicional_noturno ?? PERCENTUAL_AD_NOTURNO,
    darIncluiVt: !!regras?.dar_inclui_vt,
    horasJanelaNoturna: horasDaJanelaNoturna(regras?.noturno_inicio, regras?.noturno_fim)
  };
}
var ZERO = {
  unidade: "",
  quantidade: 0,
  valor_unitario: 0,
  insalubridade_unitaria: 0,
  ad_noturno_unitario: 0,
  valor_hora: 0,
  remuneracao: 0,
  insalubridade: 0,
  periculosidade: 0,
  ad_noturno: 0,
  hora_excedente: 0,
  hora_excedente_100: 0,
  dsr_folga: 0,
  vr: 0,
  vt: 0,
  ajuda_custo: 0,
  total_cooperado: 0,
  servicos_prestados: 0,
  prov_dar: 0,
  taxa_adm_percentual: null,
  taxa_adm: 0,
  nf: 0,
  ret_ir: 0,
  ret_pis: 0,
  ret_cofins: 0,
  ret_iss: 0,
  fatura: 0
};
function calcularLinhaValores(l, vaga, p) {
  const pendencias = [];
  if (!vaga) {
    pendencias.push(l.origem === "valores_cliente" ? "Sem aloca\xE7\xE3o neste cliente." : "Aloca\xE7\xE3o sem vaga do Par\xE2metro.");
    return { linha: l, vaga, pendencias, ...ZERO };
  }
  const salario = Number(vaga.salario_base) || 0;
  if (salario <= 0) pendencias.push("Vaga sem remunera\xE7\xE3o no Par\xE2metro.");
  const plantoes = (Number(l.pl_diurno) || 0) + (Number(l.pl_noturno) || 0);
  const insalVaga = insalubridadeDaVaga(vaga, p.salarioMinimo);
  const horasJornada = horasDoHorario(vaga.horario);
  let unidade;
  let quantidade;
  let remuneracao;
  let insalubridade;
  let insalUnit;
  let horasBase;
  let diasAjuda;
  if (vaga.tipo_escala === "mensal") {
    unidade = "m\xEAs";
    const fracao = Math.min(1, (Number(l.dias_mes_fechado) || 0) / DIAS_MES);
    quantidade = r2(fracao);
    const desconto = salario / HORAS_MES * (Number(l.horas_falta) || 0);
    remuneracao = Math.max(0, salario * fracao - desconto);
    insalubridade = insalVaga * fracao;
    insalUnit = insalVaga;
    horasBase = HORAS_MES;
    diasAjuda = Number(l.dias_trabalhados) || 0;
  } else if (vaga.recebe_por === "hora") {
    unidade = "hora";
    quantidade = Number(l.total_horas) || 0;
    remuneracao = salario * quantidade;
    insalUnit = insalVaga;
    insalubridade = insalUnit * quantidade;
    horasBase = 1;
    diasAjuda = Number(l.dias_trabalhados) || 0;
  } else if (vaga.tipo_escala === "por_procedimento") {
    unidade = "dia";
    quantidade = Number(l.dias_trabalhados) || 0;
    remuneracao = salario * quantidade;
    insalUnit = insalVaga;
    insalubridade = insalUnit * quantidade;
    horasBase = horasJornada ?? 8;
    diasAjuda = quantidade;
  } else {
    unidade = "plant\xE3o";
    quantidade = plantoes;
    remuneracao = salario * quantidade;
    insalUnit = insalVaga;
    insalubridade = insalUnit * quantidade;
    horasBase = horasJornada ?? 12;
    diasAjuda = quantidade;
  }
  const periculosidade = insalubridade === 0 && vaga.periculosidade ? remuneracao * (PERCENTUAL_PERICULOSIDADE / 100) : 0;
  const pericUnit = insalUnit === 0 && vaga.periculosidade ? salario * (PERCENTUAL_PERICULOSIDADE / 100) : 0;
  const valorHora = horasBase > 0 ? (salario + insalUnit + pericUnit) / horasBase : 0;
  const anInformado = valorInformado(vaga.valor_adicional_noturno);
  const darInformado = valorInformado(vaga.valor_dar);
  const ajudaInformada = valorInformado(vaga.valor_ajuda_custo);
  let adNoturno = 0;
  if (vaga.adicional_noturno && anInformado !== null) {
    if (unidade === "hora") {
      adNoturno = anInformado * (Number(l.ad_noturno) || 0);
    } else if (unidade === "plant\xE3o") {
      const plNoturnos = Number(l.pl_noturno) || 0;
      adNoturno = anInformado * plNoturnos;
      if (plNoturnos === 0 && Number(l.ad_noturno) > 0) {
        adNoturno = anInformado * (Number(l.ad_noturno) / (p.horasJanelaNoturna || 7));
      }
    } else {
      adNoturno = anInformado * quantidade;
    }
  } else if (vaga.adicional_noturno) {
    adNoturno = valorHora * ((p.percentualAdNoturno ?? PERCENTUAL_AD_NOTURNO) / 100) * (Number(l.ad_noturno) || 0);
  }
  if (!vaga.adicional_noturno && Number(l.ad_noturno) > 0) {
    pendencias.push(`${l.ad_noturno} h noturnas apuradas, mas a vaga est\xE1 com Ad. Noturno = N\xE3o no Par\xE2metro.`);
  }
  const horaExcedente = unidade === "hora" ? 0 : valorHora * FATOR_HORA_EXCEDENTE * (Number(l.hora_excedente) || 0);
  const horaExcedente100 = valorHora * FATOR_HORA_EXCEDENTE_100 * (Number(l.hora_excedente_100) || 0);
  const diasDsr = (Number(l.dias_dsr) || 0) + (Number(l.dias_folga) || 0);
  let dsrFolga = 0;
  if (diasDsr > 0 && unidade !== "m\xEAs") {
    if (unidade === "hora") {
      if (horasJornada === null) pendencias.push(`${diasDsr} dia(s) de DSR/folga sem hor\xE1rio na vaga para saber quantas horas pagar.`);
      dsrFolga = (salario + insalUnit + pericUnit) * (horasJornada ?? 0) * diasDsr;
    } else {
      dsrFolga = (salario + insalUnit + pericUnit) * diasDsr;
    }
  }
  const vr = (Number(vaga.valor_vr_dia) || 0) * diasAjuda;
  const vt = (Number(vaga.valor_vt_dia) || 0) * diasAjuda;
  const ajudaCusto = (ajudaInformada ?? 0) * quantidade;
  const servicos = r2(remuneracao) + r2(insalubridade) + r2(periculosidade) + r2(adNoturno) + r2(horaExcedente) + r2(horaExcedente100) + r2(dsrFolga);
  const totalCooperado = servicos + r2(vr) + r2(vt) + r2(ajudaCusto);
  const vtNoDar = p.darIncluiVt ? r2(vt) : 0;
  const provDar = darInformado !== null ? r2(darInformado * quantidade + (r2(horaExcedente) + r2(horaExcedente100) + r2(dsrFolga) + vtNoDar) * (p.dar / 100)) : r2((servicos + vtNoDar) * (p.dar / 100));
  const taxaPct = l.unidade_id != null && p.taxaAdmPorUnidade.has(l.unidade_id) ? p.taxaAdmPorUnidade.get(l.unidade_id) : p.taxaAdmPadrao;
  if (taxaPct === null) pendencias.push("Taxa de servi\xE7o n\xE3o informada no Par\xE2metro.");
  const taxaAdm = r2((totalCooperado + provDar) * ((taxaPct ?? 0) / 100));
  const nf = r2(servicos + r2(vr) + r2(vt) + r2(ajudaCusto) + provDar + taxaAdm);
  const retIr = r2(servicos * (p.irrf / 100));
  const retPis = r2(nf * (p.pis / 100));
  const retCofins = r2(nf * (p.cofins / 100));
  if (p.issPercentual === null) pendencias.push("Al\xEDquota de ISS n\xE3o informada.");
  const retIss = p.issRetido ? r2(nf * ((p.issPercentual ?? 0) / 100)) : 0;
  return {
    linha: l,
    vaga,
    pendencias,
    unidade,
    quantidade,
    valor_unitario: r2(salario),
    insalubridade_unitaria: r2(insalUnit),
    ad_noturno_unitario: vaga.adicional_noturno ? r2(anInformado ?? 0) : 0,
    valor_hora: r2(valorHora),
    remuneracao: r2(remuneracao),
    insalubridade: r2(insalubridade),
    periculosidade: r2(periculosidade),
    ad_noturno: r2(adNoturno),
    hora_excedente: r2(horaExcedente),
    hora_excedente_100: r2(horaExcedente100),
    dsr_folga: r2(dsrFolga),
    vr: r2(vr),
    vt: r2(vt),
    ajuda_custo: r2(ajudaCusto),
    total_cooperado: r2(totalCooperado),
    servicos_prestados: r2(servicos),
    prov_dar: provDar,
    taxa_adm_percentual: taxaPct,
    taxa_adm: taxaAdm,
    nf,
    ret_ir: retIr,
    ret_pis: retPis,
    ret_cofins: retCofins,
    ret_iss: retIss,
    fatura: r2(nf - retIr - retPis - retCofins - retIss)
  };
}
function calcularPlanilhaValores(linhas, ref, p) {
  const vagas = new Map(ref.vagas.map((v) => [v.id, v]));
  return linhas.map((l) => calcularLinhaValores(l, l.vaga_id != null ? vagas.get(l.vaga_id) ?? null : null, p));
}
var COLUNAS_VALORES = [
  { titulo: "QTDE", chave: "quantidade", moeda: false },
  { titulo: "VALOR UNIT.", chave: "valor_unitario", moeda: true },
  { titulo: "REMUNERA\xC7\xC3O", chave: "remuneracao", moeda: true },
  { titulo: "INSALUBRIDADE", chave: "insalubridade", moeda: true },
  { titulo: "PERICULOSIDADE", chave: "periculosidade", moeda: true },
  { titulo: "AD. NOTURNO", chave: "ad_noturno", moeda: true },
  { titulo: "HORA EXCEDENTE", chave: "hora_excedente", moeda: true },
  { titulo: "HORA EXC. 100%", chave: "hora_excedente_100", moeda: true },
  { titulo: "DSR/FOLGA", chave: "dsr_folga", moeda: true },
  { titulo: "AJUDA CUSTO VR", chave: "vr", moeda: true },
  { titulo: "AJUDA CUSTO VT", chave: "vt", moeda: true },
  { titulo: "AJUDA DE CUSTO", chave: "ajuda_custo", moeda: true },
  { titulo: "TOTAL COOPERADO", chave: "total_cooperado", moeda: true },
  { titulo: "SERV. PRESTADOS", chave: "servicos_prestados", moeda: true },
  { titulo: "PROV. DAR", chave: "prov_dar", moeda: true },
  { titulo: "TAXA ADM", chave: "taxa_adm", moeda: true },
  { titulo: "VALOR NF", chave: "nf", moeda: true },
  { titulo: "RET. IR", chave: "ret_ir", moeda: true },
  { titulo: "RET. PIS", chave: "ret_pis", moeda: true },
  { titulo: "RET. COFINS", chave: "ret_cofins", moeda: true },
  { titulo: "RET. ISS", chave: "ret_iss", moeda: true },
  { titulo: "FATURA", chave: "fatura", moeda: true }
];
function totaisValores(linhas) {
  const t = {};
  for (const c of COLUNAS_VALORES) t[c.chave] = r2(linhas.reduce((s, l) => s + (Number(l[c.chave]) || 0), 0));
  return t;
}
var limparNomeArquivo = (s) => s.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
async function baixarPlanilhaValores(dados) {
  const XLSX = await import("xlsx");
  const cab = ["COOPERADO", "MATR\xCDCULA", "ADES\xC3O", "FUN\xC7\xC3O", "LOCAL", "ESCALA", "UNIDADE", "TAXA ADM %", ...COLUNAS_VALORES.map((c) => c.titulo), "PEND\xCANCIAS"];
  const corpo = dados.linhas.map((v) => [
    v.linha.cooperado,
    v.linha.matricula,
    v.linha.data_inicio ? /* @__PURE__ */ new Date(`${v.linha.data_inicio}T12:00:00`) : null,
    v.linha.atividade,
    v.linha.local,
    v.vaga?.tipo_escala ?? "",
    v.unidade,
    v.taxa_adm_percentual,
    ...COLUNAS_VALORES.map((c) => v[c.chave]),
    v.pendencias.join(" ")
  ]);
  const t = totaisValores(dados.linhas);
  const totais = ["TOTAL", null, null, null, null, null, null, null, ...COLUNAS_VALORES.map((c) => c.chave === "quantidade" ? null : t[c.chave]), null];
  const p = dados.p;
  const rodape = [
    [],
    [`Al\xEDquotas: DAR ${p.dar.toFixed(2)}% \xB7 IR ${p.irrf}% \xB7 PIS ${p.pis}% \xB7 COFINS ${p.cofins}% \xB7 ISS ${p.issPercentual ?? "\u2014"}%${p.issRetido ? " (retido)" : " (n\xE3o retido)"}`]
  ];
  const ws = XLSX.utils.aoa_to_sheet([cab, ...corpo, totais, ...rodape], { cellDates: true, dateNF: "dd/mm/yyyy" });
  const primeiraMoeda = 8;
  const range = XLSX.utils.decode_range(ws["!ref"]);
  for (let r = 1; r <= corpo.length + 1; r++) {
    for (let c = primeiraMoeda; c < primeiraMoeda + COLUNAS_VALORES.length; c++) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (cell && typeof cell.v === "number" && COLUNAS_VALORES[c - primeiraMoeda].moeda) cell.z = "#,##0.00";
    }
  }
  ws["!cols"] = cab.map((c) => ({ wch: c === "COOPERADO" ? 38 : c === "FUN\xC7\xC3O" || c === "LOCAL" || c === "PEND\xCANCIAS" ? 28 : Math.max(10, c.length + 2) }));
  ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: corpo.length, c: range.e.c } }) };
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "faturamento");
  const [mm, aaaa] = dados.competencia.includes("/") ? dados.competencia.split("/") : dados.competencia.split("-").reverse();
  XLSX.writeFile(wb, `${limparNomeArquivo(`FATURAMENTO ${dados.empresa} - ${mm}-${aaaa}`)}.xlsx`);
}
export {
  COLUNAS_VALORES,
  FATOR_HORA_EXCEDENTE,
  FATOR_HORA_EXCEDENTE_100,
  PERCENTUAL_AD_NOTURNO,
  PERCENTUAL_PERICULOSIDADE,
  baixarPlanilhaValores,
  calcularLinhaValores,
  calcularPlanilhaValores,
  horasDaJanelaNoturna,
  horasDoHorario,
  parametrosDasReferencias,
  totaisValores
};
