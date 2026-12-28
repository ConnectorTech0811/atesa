import { describe, expect, it } from 'vitest';
import type { LinhaFaturamento, VagaValoresReferencia } from '../api/escalaFaturamentoApi';
import { calcularLinhaValores, horasDoHorario, ParametrosCalculo } from './planilhaValoresFaturamento';

const linha = (o: Partial<LinhaFaturamento> = {}): LinhaFaturamento => ({
  alocacao_id: 1, origem: 'alocacao', candidato_id: 1, unidade_id: 10, vaga_id: 100, cooperado: 'TESTE', matricula: '1',
  data_inicio: '2026-01-01', desligamento: null, atividade: 'ENFERMEIRO', tipo_escala: 'plantao', competencia: '10/2026',
  local: 'X', dias_mes_total: 30, dias_mes_fechado: 3, dias_trabalhados: 3, total_horas: 36, horas_apontadas: 36,
  horas_escala: 36, horas_previstas: 36, horas_falta: 0, horas_noturnas: 0, pl_diurno: 3, pl_noturno: 0,
  hora_excedente: 0, ad_noturno: 0, inconsistencias: [], avisos: [], bonificacao: 0, desc_refeicao: 0,
  desc_estacionamento: 0, desc_farmacia: 0, reembolso: 0, ...o,
});

const vaga = (o: Partial<VagaValoresReferencia> = {}): VagaValoresReferencia => ({
  id: 100, unidade_id: 10, cargo: 'ENFERMEIRO', salario_base: 172, tipo_escala: 'plantao', recebe_por: 'dia',
  insalubridade: 'media', periculosidade: false, adicional_noturno: false, valor_vr_dia: 0, valor_vt_dia: 35,
  horario: '07:00 às 19:00', ...o,
});

const params = (o: Partial<ParametrosCalculo> = {}): ParametrosCalculo => ({
  taxaAdmPorUnidade: new Map([[10, 32]]), taxaAdmPadrao: null, issPercentual: 0, issRetido: true,
  irrf: 1.5, pis: 0.65, cofins: 3, dar: 100 / 12, salarioMinimo: 1621, ...o,
});

describe('horasDoHorario', () => {
  it('lê o horário da vaga, inclusive virando a noite', () => {
    expect(horasDoHorario('07:00 às 19:00')).toBe(12);
    expect(horasDoHorario('19:00 às 07:00')).toBe(12);
    expect(horasDoHorario('22h às 05h')).toBe(7);
    expect(horasDoHorario('')).toBeNull();
  });
});

describe('calcularLinhaValores', () => {
  it('plantão diurno: remuneração, insalubridade ÷ 15, VT, DAR 1/12, taxa adm da unidade e retenções', () => {
    const v = calcularLinhaValores(linha(), vaga(), params());
    expect(v.unidade).toBe('plantão');
    expect(v.quantidade).toBe(3);
    expect(v.remuneracao).toBe(516);
    expect(v.insalubridade).toBe(64.84); // 1621 × 20% ÷ 15 = 21,6133 × 3
    expect(v.vt).toBe(105);
    expect(v.servicos_prestados).toBe(580.84);
    expect(v.total_cooperado).toBe(685.84);
    expect(v.prov_dar).toBe(48.4);
    expect(v.taxa_adm).toBe(234.96); // (685,84 + 48,40) × 32%
    expect(v.nf).toBe(969.2);
    expect(v.ret_ir).toBe(8.71);
    expect(v.ret_pis).toBe(6.3);
    expect(v.ret_cofins).toBe(29.08);
    expect(v.ret_iss).toBe(0);
    expect(v.fatura).toBe(925.11);
    expect(v.pendencias).toEqual([]);
  });

  it('ad. noturno e hora excedente pelo valor da hora (remuneração + insalubridade ÷ horas do plantão)', () => {
    const v = calcularLinhaValores(
      linha({ pl_diurno: 0, pl_noturno: 1, ad_noturno: 7, hora_excedente: 1 }),
      vaga({ adicional_noturno: true, horario: '19:00 às 07:00' }),
      params()
    );
    // valor hora = (172 + 21,6133) / 12 = 16,1344
    expect(v.valor_hora).toBe(16.13);
    expect(v.ad_noturno).toBe(22.59); // 16,1344 × 20% × 7
    expect(v.hora_excedente).toBe(24.2); // 16,1344 × 1,5
  });

  it('avisa horas noturnas apuradas em vaga sem adicional noturno e não cobra', () => {
    const v = calcularLinhaValores(linha({ ad_noturno: 3 }), vaga(), params());
    expect(v.ad_noturno).toBe(0);
    expect(v.pendencias[0]).toMatch(/Ad\. Noturno = Não/);
  });

  it('mensal: proporcional aos dias e desconta horas de falta', () => {
    const v = calcularLinhaValores(
      linha({ dias_mes_fechado: 30, dias_trabalhados: 22, horas_falta: 11 }),
      vaga({ tipo_escala: 'mensal', salario_base: 2200, insalubridade: 'sem_risco', valor_vt_dia: 10 }),
      params()
    );
    expect(v.remuneracao).toBe(2090); // 2200 − 2200/220 × 11
    expect(v.vt).toBe(220);
  });

  it('periculosidade só sem insalubridade', () => {
    const v = calcularLinhaValores(linha({ pl_diurno: 1 }), vaga({ insalubridade: 'sem_risco', periculosidade: true }), params());
    expect(v.periculosidade).toBe(51.6);
    expect(v.insalubridade).toBe(0);
  });

  it('sem taxa na unidade usa a taxa informada na tela; sem nenhuma, aponta pendência', () => {
    expect(calcularLinhaValores(linha({ unidade_id: 99 }), vaga(), params({ taxaAdmPadrao: 14 })).taxa_adm_percentual).toBe(14);
    const sem = calcularLinhaValores(linha({ unidade_id: 99 }), vaga(), params());
    expect(sem.taxa_adm).toBe(0);
    expect(sem.pendencias).toContain('Taxa de serviço não informada no Parâmetro.');
  });

  it('linha sem vaga sai zerada com o motivo', () => {
    const v = calcularLinhaValores(linha({ vaga_id: null }), null, params());
    expect(v.nf).toBe(0);
    expect(v.pendencias[0]).toMatch(/sem vaga/);
  });
});

describe('valores informados na vaga (CPD, 2026-12-22)', () => {
  // Técnico de enfermagem noturno 12x36: R$ 140 + insalubridade 21,61 + ad. noturno 18,67 + D.A.R. 15,02 por plantão
  const vagaCpd = (o: Partial<VagaValoresReferencia> = {}) => vaga({
    salario_base: 140, tipo_escala: '12x36', insalubridade: 'pre', valor_insalubridade: 21.61, adicional_noturno: true,
    valor_adicional_noturno: 18.67, valor_dar: 15.02, valor_vr_dia: 20, valor_vt_dia: 20, horario: '19:00 as 07:00', ...o,
  });

  it('usa insalubridade, adicional noturno (por plantão noturno) e D.A.R. da vaga', () => {
    const v = calcularLinhaValores(linha({ pl_diurno: 0, pl_noturno: 15, ad_noturno: 105 }), vagaCpd(), params());
    expect(v.quantidade).toBe(15);
    expect(v.remuneracao).toBe(2100);
    expect(v.insalubridade).toBe(324.15);
    expect(v.ad_noturno).toBe(280.05);
    expect(v.prov_dar).toBe(225.3);
    expect(v.servicos_prestados).toBe(2704.2);
  });

  it('ajuda de custo entra no total do cooperado e na NF, fora de serviços, DAR e IR', () => {
    const v = calcularLinhaValores(linha({ pl_diurno: 2, pl_noturno: 0 }), vagaCpd({ salario_base: 315, adicional_noturno: false, valor_adicional_noturno: null, valor_dar: 28.05, valor_ajuda_custo: 135 }), params());
    expect(v.ajuda_custo).toBe(270);
    expect(v.servicos_prestados).toBe(673.22); // (315 + 21,61) × 2
    expect(v.prov_dar).toBe(56.1);
    expect(v.total_cooperado).toBe(673.22 + 40 + 40 + 270);
    expect(v.ret_ir).toBe(10.1); // 1,5% só sobre os serviços
    expect(v.nf).toBe(Math.round((673.22 + 80 + 270 + 56.1 + v.taxa_adm) * 100) / 100);
  });

  it('D.A.R. informada: hora excedente ainda recebe o DAR%', () => {
    const v = calcularLinhaValores(linha({ pl_diurno: 1, pl_noturno: 0, hora_excedente: 2 }), vagaCpd({ adicional_noturno: false }), params());
    expect(v.prov_dar).toBe(Math.round((15.02 + v.hora_excedente / 12) * 100) / 100);
  });

  it('sem valores informados, segue a regra anterior', () => {
    const v = calcularLinhaValores(linha({ pl_diurno: 0, pl_noturno: 1, ad_noturno: 8 }), vagaCpd({ valor_insalubridade: null, valor_adicional_noturno: null, valor_dar: null, insalubridade: 'media' }), params());
    expect(v.insalubridade).toBe(21.61);
    expect(v.ad_noturno).toBe(Math.round(((140 + 1621 * 0.2 / 15) / 12) * 0.2 * 8 * 100) / 100);
    expect(v.ajuda_custo).toBe(0);
  });
});

describe('vaga que recebe por hora (HSM, 2026-12-22)', () => {
  // Auxiliar de enfermagem 5x1: R$ 14,30/h + insalubridade 1,66/h + ad. noturno 3,19/h + VT 11,50/dia
  const vagaHsm = (o: Partial<VagaValoresReferencia> = {}) => vaga({
    salario_base: 14.3, tipo_escala: 'plantao', recebe_por: 'hora', insalubridade: 'media', valor_insalubridade: 1.66,
    adicional_noturno: true, valor_adicional_noturno: 3.19, valor_vr_dia: 0, valor_vt_dia: 11.5, horario: '06:00 às 14:20', ...o,
  });

  it('remuneração, insalubridade e ad. noturno por hora trabalhada; VT por dia; sem hora excedente à parte', () => {
    const v = calcularLinhaValores(linha({ dias_trabalhados: 25, total_horas: 180, ad_noturno: 40, hora_excedente: 10 }), vagaHsm(), params());
    expect(v.unidade).toBe('hora');
    expect(v.quantidade).toBe(180);
    expect(v.remuneracao).toBe(2574); // 14,30 × 180
    expect(v.insalubridade).toBe(298.8); // 1,66 × 180
    expect(v.ad_noturno).toBe(127.6); // 3,19 × 40
    expect(v.hora_excedente).toBe(0);
    expect(v.vt).toBe(287.5); // 11,50 × 25
  });

  it('sem valores informados: insalubridade = mínimo × 20% ÷ 220 e ad. noturno = 20% de (remuneração + insalubridade)', () => {
    const v = calcularLinhaValores(linha({ dias_trabalhados: 1, total_horas: 10, ad_noturno: 5 }), vagaHsm({ valor_insalubridade: null, valor_adicional_noturno: null }), params());
    const insalHora = (1621 * 0.2) / 220;
    expect(v.insalubridade).toBe(Math.round(insalHora * 10 * 100) / 100);
    expect(v.ad_noturno).toBe(Math.round((14.3 + insalHora) * 0.2 * 5 * 100) / 100);
  });
});

describe('regras confirmadas pela ATESA (2026-12-22)', () => {
  // Valor da hora do plantão de 12 h: (172 + 21,6133) ÷ 12 = 16,1344
  it('hora excedente 100% = 2× o valor da hora', () => {
    const v = calcularLinhaValores(linha({ hora_excedente_100: 2 }), vaga(), params());
    expect(v.hora_excedente_100).toBe(64.54);
    expect(v.servicos_prestados).toBe(580.84 + 64.54);
  });

  it('DSR e Folga valem uma unidade (remuneração + insalubridade) cada; falta e licença não geram valor', () => {
    const v = calcularLinhaValores(linha({ dias_dsr: 1, dias_folga: 1, dias_nao_exerceu: 2, dias_licenca: 3 }), vaga(), params());
    expect(v.dsr_folga).toBe(387.23); // 2 × 193,6133
    expect(v.servicos_prestados).toBe(r2(580.84 + 387.23));
    expect(v.prov_dar).toBe(r2((580.84 + 387.23) / 12)); // DSR entra na base da DAR
  });

  it('DSR na vaga mensal já está no salário', () => {
    const v = calcularLinhaValores(linha({ dias_dsr: 4, dias_mes_fechado: 30 }), vaga({ tipo_escala: 'mensal', salario_base: 3000 }), params());
    expect(v.dsr_folga).toBe(0);
  });

  it('adicional noturno usa o % do cliente (ex.: 30%)', () => {
    const l = linha({ pl_diurno: 0, pl_noturno: 1, ad_noturno: 7 });
    const vg = vaga({ adicional_noturno: true, horario: '19:00 às 07:00' });
    const v20 = calcularLinhaValores(l, vg, params());
    const v30 = calcularLinhaValores(l, vg, params({ percentualAdNoturno: 30 }));
    expect(v20.ad_noturno).toBe(22.59); // 16,1344 × 20% × 7
    expect(v30.ad_noturno).toBe(33.88); // 16,1344 × 30% × 7
  });

  it('DAR inclui o VT só no cliente marcado; ajuda de custo nunca entra', () => {
    const vg = vaga({ valor_ajuda_custo: 50 });
    const sem = calcularLinhaValores(linha(), vg, params());
    const com = calcularLinhaValores(linha(), vg, params({ darIncluiVt: true }));
    expect(sem.prov_dar).toBe(48.4); // 580,84 ÷ 12
    expect(com.prov_dar).toBe(r2((580.84 + 105) / 12));
  });
});

function r2(n: number) { return Math.round((n + Number.EPSILON) * 100) / 100; }

describe('adicional noturno em plantão diurno (GRALAB, 2026-12-28)', () => {
  const vagaDiurna = vaga({
    salario_base: 70, tipo_escala: 'plantao', insalubridade: 'pre', valor_insalubridade: 10.81, adicional_noturno: true,
    valor_adicional_noturno: 15.26, horario: '11:00 às 20:00',
  });

  it('paga o valor da vaga proporcional às horas noturnas (÷ 7 h da janela 22h–5h), sem pendência', () => {
    const v = calcularLinhaValores(linha({ pl_diurno: 3, pl_noturno: 0, ad_noturno: 2 }), vagaDiurna, params());
    expect(v.ad_noturno).toBe(r2(15.26 * 2 / 7));
    expect(v.pendencias.some((p) => p.includes('noturn'))).toBe(false);
  });

  it('plantão noturno continua com o valor cheio por plantão', () => {
    const v = calcularLinhaValores(linha({ pl_diurno: 0, pl_noturno: 4, ad_noturno: 28 }), { ...vagaDiurna, horario: '20:00 às 05:00' }, params());
    expect(v.ad_noturno).toBe(r2(15.26 * 4));
  });
});
