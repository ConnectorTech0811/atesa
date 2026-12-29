import { describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { calcularLinhaValores, type ParametrosCalculo } from './planilhaValoresFaturamento';
import { montarPlanilhaValoresLayoutAtesa } from './planilhaValoresLayoutAtesa';
import type { LinhaFaturamento, VagaValoresReferencia } from '../api/escalaFaturamentoApi';

const p: ParametrosCalculo = {
  taxaAdmPorUnidade: new Map([[11, 15]]), taxaAdmPadrao: null, issPercentual: 2, issRetido: false,
  irrf: 1.5, pis: 0.65, cofins: 3, dar: 8.3333, salarioMinimo: 1621,
};
const vagaNot = {
  id: 28, unidade_id: 11, cargo: 'AUXILIAR DE LABORATÓRIO NOTURNO', salario_base: 70, tipo_escala: 'plantao', recebe_por: 'mes',
  insalubridade: 'pre', periculosidade: false, adicional_noturno: true, valor_vr_dia: 20, valor_vt_dia: 15,
  horario: '20:00 às 05:00', valor_insalubridade: 10.81, valor_adicional_noturno: 15.26, valor_dar: null, valor_ajuda_custo: null,
} as unknown as VagaValoresReferencia;
const linha = {
  candidato_id: 1, unidade_id: 11, vaga_id: 28, cooperado: 'COOPERADA TESTE', matricula: '1', data_inicio: '2026-07-29', desligamento: null,
  atividade: 'AUXILIAR DE LABORATÓRIO NOTURNO', tipo_escala: 'plantao', competencia: '12/2026', local: 'X', dias_mes_total: 31, dias_mes_fechado: 28,
  dias_trabalhados: 20, total_horas: 177.97, horas_apontadas: 0, horas_escala: 0, horas_previstas: 0, horas_falta: 0, horas_noturnas: 0,
  pl_diurno: 0, pl_noturno: 20, hora_excedente: 2.76, ad_noturno: 134, dias_dsr: 4, dias_folga: 4,
  inconsistencias: [], avisos: [], bonificacao: 0, desc_refeicao: 0, desc_estacionamento: 0, desc_farmacia: 0, reembolso: 0,
} as unknown as LinhaFaturamento;

describe('planilha de valores no layout ATESA', () => {
  it('gera cabeçalho, colunas, totais com rubricas e quadros-resumo', async () => {
    const v = calcularLinhaValores(linha, vagaNot, p);
    const { buffer, nome } = await montarPlanilhaValoresLayoutAtesa({
      empresa: 'GRALAB', competencia: '12/2026', linhas: [v], p,
      cabecalho: { razao_social: 'GRALAB DIAGNOSTICOS', cnpj: '22409542000155', endereco: 'RUA X, 51', emails: ['a@b.com'],
        vencimento: '28/dez', repasse: '29/dez', processo: 'PROC-1', supervisor: 'KELLY', comercial: 'RENATO' },
    });
    expect(nome).toBe('GRALAB DIAGNOSTICOS - ATESA - 12.26.xlsx');
    if (process.env.SAIDA_LAYOUT) (await import('node:fs')).writeFileSync(process.env.SAIDA_LAYOUT, Buffer.from(buffer));
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    const ws = wb.getWorksheet('FECHAMENTO')!;
    expect(String(ws.getCell('B2').value)).toContain('CNPJ: 22.409.542/0001-55');
    const titulos = (ws.getRow(6).values as unknown[]).slice(1);
    expect(titulos.slice(0, 6)).toEqual(['Qt', 'NOME COOPERADO', 'MATR.', 'INICIO', 'DL', 'FUNÇAO']);
    expect(titulos).toContain('TAXA ADM 15%');
    const rub = (ws.getRow(9).values as unknown[]).filter((x) => /^\d{4}$/.test(String(x)));
    expect(rub).toEqual(['1010', '1026', '1015', '1016', '1020', '1021', '2027', '2028']);
    const iNome = titulos.indexOf('NOME COOPERADO') + 1;
    expect(ws.getRow(7).getCell(iNome).value).toBe('COOPERADA TESTE');
    const iFat = titulos.lastIndexOf('FATURA') + 1;
    expect(ws.getRow(8).getCell(iFat).value).toBe(v.fatura);
    expect(titulos.includes('PERICULOSIDADE')).toBe(false);
  });
});
