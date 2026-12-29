// Planilha de faturamento com valores no layout padrão da ATESA (modelo "Gralab - Atesa - 12.26", 2026-12-29).
// Mesmo layout para todos os clientes: cabeçalho do cliente e do processo, colunas com os valores unitários,
// quantidades, valores do cooperado, serviços/DAR/taxa/impostos, NF, retenções e fatura; totais com as
// rubricas da folha (1010 Remun, 1026 DSR, 1015/1016 HE, 1020 Ad. noturno, 1021 Insalubridade, 2027 VT, 2028 VR).
// Os valores vêm de calcularLinhaValores (as regras de cálculo ficam lá).
import type { CabecalhoPlanilhaValores } from '../api/escalaFaturamentoApi';
import type { LinhaValores, ParametrosCalculo } from './planilhaValoresFaturamento';

type Valor = string | number | Date | null;
type Tipo = 'texto' | 'data' | 'moeda' | 'qtd' | 'num';
interface Coluna {
  titulo: string;
  largura: number;
  tipo: Tipo;
  valor: (v: LinhaValores, i: number) => Valor;
  /** Soma na linha de totais. */
  soma?: boolean;
  /** Rubrica da folha, mostrada abaixo do total. */
  rubrica?: string;
  cabecalho?: 'cinza' | 'azul' | 'vermelho' | 'branco';
  fonteVermelha?: boolean;
}

const MESES = ['JAN', 'FEV', 'MAR', 'ABR', 'MAI', 'JUN', 'JUL', 'AGO', 'SET', 'OUT', 'NOV', 'DEZ'];
const VERDE = 'FF9BBB59';
const CINZA = 'FFD9D9D9';
const CINZA_CLARO = 'FFEEECE1';
const AZUL = 'FF92CDDC';
const AMARELO = 'FFFFFFCC';
const VERMELHO = 'FFFF0000';

const dataLocal = (iso: string | null | undefined): Date | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''));
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12)) : null;
};
const num = (n: unknown) => Number(n) || 0;
const qtdOuVazio = (n: unknown) => (num(n) ? num(n) : null);

/** "12/2026" ou "2026-12" → { mm: '12', aaaa: '2026' }. */
function partesCompetencia(c: string) {
  const [mm, aaaa] = c.includes('/') ? c.split('/') : c.split('-').reverse();
  return { mm: mm.padStart(2, '0'), aaaa };
}

/** Dias de DSR/folga lançados (aba Ajuste). */
const diasDsr = (v: LinhaValores) => num(v.linha.dias_dsr) + num(v.linha.dias_folga);
/** Dias trabalhados (plantões/dias); na vaga por hora também conta os dias. */
const diasTrab = (v: LinhaValores) => num(v.linha.dias_trabalhados) || (v.unidade === 'plantão' ? v.quantidade : 0);

function colunasDoLayout(linhas: LinhaValores[], p: ParametrosCalculo, taxaTitulo: string): Coluna[] {
  const temPeric = linhas.some((v) => v.periculosidade > 0);
  const temAjuda = linhas.some((v) => v.ajuda_custo > 0);
  const issRetido = p.issRetido && linhas.some((v) => v.ret_iss > 0);
  const cols: Coluna[] = [
    { titulo: 'Qt', largura: 4, tipo: 'num', valor: () => 1, soma: true },
    { titulo: 'NOME COOPERADO', largura: 34, tipo: 'texto', valor: (v) => v.linha.cooperado },
    { titulo: 'MATR.', largura: 8, tipo: 'texto', valor: (v) => v.linha.matricula || '' },
    { titulo: 'INICIO', largura: 9, tipo: 'data', valor: (v) => dataLocal(v.linha.data_inicio) },
    { titulo: 'DL', largura: 9, tipo: 'data', valor: (v) => dataLocal(v.linha.desligamento) },
    { titulo: 'FUNÇAO', largura: 34, tipo: 'texto', valor: (v) => v.linha.atividade || v.vaga?.cargo || '' },
    { titulo: 'REMUNERAÇÃO', largura: 12, tipo: 'moeda', valor: (v) => v.valor_unitario },
    { titulo: 'INSALUBRIDADE', largura: 11, tipo: 'moeda', valor: (v) => v.insalubridade_unitaria },
    { titulo: 'AD NOT', largura: 10, tipo: 'moeda', valor: (v) => v.ad_noturno_unitario },
    { titulo: 'AJUDA CUSTO VT', largura: 10, tipo: 'moeda', valor: (v) => num(v.vaga?.valor_vt_dia) },
    { titulo: 'AJUDA CUSTO VR', largura: 10, tipo: 'moeda', valor: (v) => num(v.vaga?.valor_vr_dia) },
    { titulo: 'DIAS', largura: 6, tipo: 'qtd', valor: (v) => diasTrab(v) },
    { titulo: 'DSR', largura: 6, tipo: 'qtd', valor: (v) => diasDsr(v) },
    { titulo: 'TOTAL', largura: 7, tipo: 'qtd', valor: (v) => diasTrab(v) + diasDsr(v) },
    { titulo: 'REMUN', largura: 13, tipo: 'moeda', valor: (v) => v.remuneracao, soma: true, rubrica: '1010' },
    { titulo: 'DSR', largura: 13, tipo: 'moeda', valor: (v) => v.dsr_folga, soma: true, rubrica: '1026' },
    { titulo: 'QTD EXCD 50%', largura: 7, tipo: 'qtd', valor: (v) => qtdOuVazio(v.linha.hora_excedente) },
    { titulo: 'QTD EXCD 100%', largura: 7, tipo: 'qtd', valor: (v) => qtdOuVazio(v.linha.hora_excedente_100) },
    { titulo: 'HR EXC 50%', largura: 12, tipo: 'moeda', valor: (v) => v.hora_excedente, soma: true, rubrica: '1015' },
    { titulo: 'HR EXC 100%', largura: 11, tipo: 'moeda', valor: (v) => v.hora_excedente_100, soma: true, rubrica: '1016' },
    { titulo: 'QTD NOT', largura: 6, tipo: 'qtd', valor: (v) => (v.unidade === 'plantão' ? num(v.linha.pl_noturno) || qtdOuVazio(v.linha.ad_noturno) : num(v.linha.ad_noturno)) },
    { titulo: 'ADIC NOTURNO', largura: 13, tipo: 'moeda', valor: (v) => v.ad_noturno, soma: true, rubrica: '1020' },
    { titulo: 'INSALUBRIDADE', largura: 13, tipo: 'moeda', valor: (v) => v.insalubridade, soma: true, rubrica: '1021' },
  ];
  if (temPeric) cols.push({ titulo: 'PERICULOSIDADE', largura: 13, tipo: 'moeda', valor: (v) => v.periculosidade, soma: true });
  cols.push(
    { titulo: 'AJUDA CUSTO VT', largura: 13, tipo: 'moeda', valor: (v) => v.vt, soma: true, rubrica: '2027' },
    { titulo: 'AJUDA CUSTO VR', largura: 13, tipo: 'moeda', valor: (v) => v.vr, soma: true, rubrica: '2028' },
  );
  if (temAjuda) cols.push({ titulo: 'AJUDA DE CUSTO', largura: 13, tipo: 'moeda', valor: (v) => v.ajuda_custo, soma: true });
  cols.push(
    { titulo: 'TOTAL A RECEBER', largura: 14, tipo: 'moeda', valor: (v) => v.total_cooperado, soma: true },
    { titulo: 'QTD ATRASO', largura: 8, tipo: 'qtd', valor: (v) => qtdOuVazio(v.linha.horas_falta) },
    { titulo: 'DESC DIV', largura: 9, tipo: 'moeda', valor: () => 0, soma: true, cabecalho: 'vermelho', fonteVermelha: true },
    { titulo: 'SERV PRESTADOS', largura: 13, tipo: 'moeda', valor: (v) => v.servicos_prestados, soma: true, cabecalho: 'branco' },
    { titulo: 'PROV DAR', largura: 11, tipo: 'moeda', valor: (v) => v.prov_dar, soma: true, cabecalho: 'branco' },
    { titulo: 'OUTRAS CUSTAS', largura: 11, tipo: 'moeda', valor: (v) => v.vt + v.vr + v.ajuda_custo, soma: true, cabecalho: 'branco' },
    { titulo: taxaTitulo, largura: 12, tipo: 'moeda', valor: (v) => v.taxa_adm, soma: true, cabecalho: 'branco' },
    { titulo: 'IR', largura: 9, tipo: 'moeda', valor: (v) => v.ret_ir, soma: true, cabecalho: 'branco' },
    { titulo: 'PIS', largura: 9, tipo: 'moeda', valor: (v) => v.ret_pis, soma: true, cabecalho: 'branco' },
    { titulo: 'COFINS', largura: 10, tipo: 'moeda', valor: (v) => v.ret_cofins, soma: true, cabecalho: 'branco' },
    { titulo: 'ISS', largura: 9, tipo: 'moeda', valor: (v) => v.ret_iss, soma: true, cabecalho: 'branco' },
    { titulo: 'NF', largura: 14, tipo: 'moeda', valor: (v) => v.nf, soma: true, cabecalho: 'azul' },
    { titulo: 'IR', largura: 10, tipo: 'moeda', valor: (v) => v.ret_ir, soma: true, cabecalho: 'branco', fonteVermelha: true },
    { titulo: 'PIS', largura: 10, tipo: 'moeda', valor: (v) => v.ret_pis, soma: true, cabecalho: 'branco', fonteVermelha: true },
    { titulo: 'COFINS', largura: 11, tipo: 'moeda', valor: (v) => v.ret_cofins, soma: true, cabecalho: 'branco', fonteVermelha: true },
  );
  if (issRetido) cols.push({ titulo: 'ISS', largura: 10, tipo: 'moeda', valor: (v) => v.ret_iss, soma: true, cabecalho: 'branco', fonteVermelha: true });
  cols.push({ titulo: 'FATURA', largura: 14, tipo: 'moeda', valor: (v) => v.fatura, soma: true, cabecalho: 'azul' });
  return cols;
}

async function carregarLogo(): Promise<{ base64: string; extensao: 'png' | 'jpeg' } | null> {
  const marca = (window as unknown as { __MARCA__?: { logo?: string } }).__MARCA__;
  const url = marca?.logo || (marca ? '' : '/atesa_logo.png');
  if (!url || url.startsWith('data:image/svg')) return null;
  try {
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const tipo = resp.headers.get('content-type') || '';
    if (!/png|jpe?g/.test(tipo)) return null;
    const buf = new Uint8Array(await resp.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]);
    return { base64: btoa(bin), extensao: tipo.includes('png') ? 'png' : 'jpeg' };
  } catch {
    return null;
  }
}

export interface DadosPlanilhaLayout {
  empresa: string;
  competencia: string;
  linhas: LinhaValores[];
  p: ParametrosCalculo;
  cabecalho?: CabecalhoPlanilhaValores | null;
}

const fmtCnpj = (c: string | null | undefined) => {
  const d = String(c ?? '').replace(/\D/g, '');
  return d.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : String(c ?? '');
};
const nomeArquivo = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();

/** Monta o .xlsx (sem baixar): usado pelo download e pelos testes. */
export async function montarPlanilhaValoresLayoutAtesa(
  d: DadosPlanilhaLayout,
  opcoes: { marca?: string; logo?: { base64: string; extensao: 'png' | 'jpeg' } | null } = {},
): Promise<{ buffer: ArrayBuffer; nome: string }> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('FECHAMENTO', {
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 },
    views: [{ showGridLines: false }],
  });
  const cab = d.cabecalho;
  const marca = opcoes.marca || 'ATESA';
  const { mm, aaaa } = partesCompetencia(d.competencia);
  const taxas = [...new Set(d.linhas.map((v) => v.taxa_adm_percentual).filter((t): t is number => t !== null))];
  const taxaTitulo = taxas.length === 1 ? `TAXA ADM ${String(taxas[0]).replace('.', ',')}%` : 'TAXA ADM';
  const cols = colunasDoLayout(d.linhas, d.p, taxaTitulo);
  cols.forEach((c, i) => { ws.getColumn(i + 1).width = c.largura; });

  const borda = { style: 'thin' as const, color: { argb: VERDE } };
  const bordaPreta = { style: 'thin' as const, color: { argb: 'FF000000' } };
  const caixa = { top: borda, left: borda, bottom: borda, right: borda };
  const caixaPreta = { top: bordaPreta, left: bordaPreta, bottom: bordaPreta, right: bordaPreta };
  const preencher = (argb: string) => ({ type: 'pattern' as const, pattern: 'solid' as const, fgColor: { argb } });

  // ── Cabeçalho do cliente (linhas 2–4) ──
  ws.getCell('B2').value = `${(cab?.razao_social || d.empresa).toUpperCase()}${cab?.cnpj ? ` - CNPJ: ${fmtCnpj(cab.cnpj)}` : ''}`;
  ws.getCell('B2').font = { bold: true, size: 11 };
  ws.getCell('B3').value = (cab?.endereco || '').toUpperCase();
  ws.getCell('B3').font = { size: 10 };
  ws.getCell('B4').value = (cab?.emails || []).join('; ');
  ws.getCell('B4').font = { size: 9, color: { argb: 'FF0000FF' }, underline: true };
  for (let c = 2; c <= 10; c++) ws.getCell(4, c).fill = preencher(AMARELO);

  // ── Quadro do processo (à direita, a partir da coluna "AJUDA CUSTO VR" de totais) ──
  const colQuadro = Math.max(16, cols.findIndex((c) => c.titulo === 'ADIC NOTURNO') + 1);
  const quadro: [string, string, boolean][] = [
    ['Vencimento', cab?.vencimento || '', true],
    ['Repasse', cab?.repasse || '', true],
    ['SUPERVISOR', cab?.supervisor || '', false],
    ['COMERCIAL', cab?.comercial || '', false],
  ];
  quadro.forEach(([rot, val, destaque], i) => {
    const a = ws.getCell(1 + i, colQuadro);
    const b = ws.getCell(1 + i, colQuadro + 1);
    a.value = rot; b.value = val;
    a.font = { bold: destaque, size: destaque ? 10 : 8 };
    b.font = { bold: destaque, size: destaque ? 10 : 8 };
    a.alignment = { horizontal: destaque ? 'right' : 'center' };
    b.alignment = { horizontal: 'center' };
    a.border = caixa; b.border = caixa;
    if (destaque) { a.fill = preencher(AMARELO); b.fill = preencher(AMARELO); }
  });
  const c0 = colQuadro + 3;
  ws.mergeCells(1, c0, 1, c0 + 1);
  ws.getCell(1, c0).value = marca.toUpperCase();
  ws.getCell(1, c0).fill = preencher(CINZA);
  const proc: [string, string][] = [['PROCESSO', cab?.processo || ''], ['MÊS-ANO', `${MESES[Number(mm) - 1] ?? mm}-${aaaa.slice(-2)}`]];
  proc.forEach(([rot, val], i) => {
    ws.getCell(2 + i, c0).value = rot;
    ws.getCell(2 + i, c0 + 1).value = val;
    ws.getCell(2 + i, c0 + 1).fill = preencher(i === 0 ? CINZA : AMARELO);
  });
  ws.mergeCells(4, c0, 4, c0 + 1);
  ws.getCell(4, c0).value = 'FECHAMENTO';
  ws.getCell(4, c0).fill = preencher(AMARELO);
  for (let r = 1; r <= 4; r++) for (let c = c0; c <= c0 + 1; c++) {
    const cel = ws.getCell(r, c);
    cel.border = caixa;
    cel.font = { bold: true, size: 10 };
    cel.alignment = { horizontal: 'center', vertical: 'middle' };
  }

  // Logo da cooperativa (canto direito do cabeçalho)
  const logo = opcoes.logo;
  if (logo) {
    const id = wb.addImage({ base64: logo.base64, extension: logo.extensao });
    ws.addImage(id, { tl: { col: cols.length - 3, row: 0.2 }, ext: { width: 150, height: 45 } });
  }

  // ── Tabela ──
  const linhaCab = 6;
  const hdr = ws.getRow(linhaCab);
  hdr.height = 34;
  cols.forEach((c, i) => {
    const cel = hdr.getCell(i + 1);
    cel.value = c.titulo;
    cel.font = { bold: true, size: 8, color: { argb: c.cabecalho === 'vermelho' || (c.fonteVermelha && c.cabecalho === 'branco') ? VERMELHO : 'FF000000' } };
    cel.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cel.fill = preencher(c.cabecalho === 'azul' ? AZUL : c.cabecalho === 'branco' ? 'FFFFFFFF' : CINZA);
    cel.border = c.cabecalho === 'branco' || c.cabecalho === 'azul' ? caixaPreta : caixa;
  });

  const formato = (t: Tipo) => (t === 'moeda' ? '"R$" #,##0.00;-"R$" #,##0.00;"R$" -' : t === 'data' ? 'dd/mm/yy' : t === 'qtd' ? '0.0#;-0.0#;""' : undefined);
  d.linhas.forEach((v, idx) => {
    const row = ws.getRow(linhaCab + 1 + idx);
    cols.forEach((c, i) => {
      const cel = row.getCell(i + 1);
      cel.value = c.valor(v, idx) as never;
      const f = formato(c.tipo);
      const inteiro = c.titulo === 'Qt' || (c.tipo === 'qtd' && ['DIAS', 'DSR', 'QTD NOT'].includes(c.titulo));
      if (f) cel.numFmt = inteiro ? '0' : c.titulo === 'TOTAL' ? '0.0' : f;
      cel.font = { size: 9, color: { argb: c.fonteVermelha ? VERMELHO : 'FF000000' }, bold: c.titulo === 'TOTAL A RECEBER' || c.titulo === 'NF' || c.titulo === 'FATURA' };
      cel.border = c.cabecalho === 'branco' || c.cabecalho === 'azul' ? caixaPreta : caixa;
      if (c.titulo === 'TOTAL A RECEBER' || c.cabecalho === 'azul' || (c.tipo === 'qtd' && ['DIAS', 'DSR', 'TOTAL'].includes(c.titulo))) cel.fill = preencher(CINZA_CLARO);
      if (c.tipo === 'texto' && c.titulo !== 'MATR.') cel.alignment = { horizontal: c.titulo === 'FUNÇAO' ? 'center' : 'left' };
      else cel.alignment = { horizontal: c.tipo === 'moeda' ? 'right' : 'center' };
    });
  });

  // Totais + rubricas
  const rTot = linhaCab + 1 + d.linhas.length;
  const totRow = ws.getRow(rTot);
  const rubRow = ws.getRow(rTot + 1);
  cols.forEach((c, i) => {
    const cel = totRow.getCell(i + 1);
    if (c.soma) {
      const tot = d.linhas.reduce((s, v) => s + (Number(c.valor(v, 0)) || 0), 0);
      cel.value = Math.round(tot * 100) / 100;
      cel.numFmt = c.titulo === 'Qt' ? '0' : formato('moeda')!;
      cel.font = { bold: true, size: 9, color: { argb: c.fonteVermelha ? VERMELHO : 'FF000000' } };
      cel.border = c.cabecalho === 'branco' || c.cabecalho === 'azul' ? caixaPreta : caixa;
      cel.fill = preencher(c.cabecalho === 'azul' ? CINZA_CLARO : c.cabecalho === 'branco' ? 'FFF2F2F2' : CINZA_CLARO);
    }
    if (c.rubrica) {
      const r = rubRow.getCell(i + 1);
      r.value = c.rubrica;
      r.font = { size: 7 };
      r.alignment = { horizontal: 'center' };
    }
    if (c.cabecalho === 'azul' || (c.fonteVermelha && c.cabecalho === 'branco')) {
      const r = rubRow.getCell(i + 1);
      r.value = c.titulo;
      r.font = { bold: true, size: 8, color: { argb: c.fonteVermelha ? VERMELHO : 'FF000000' } };
      r.alignment = { horizontal: 'center' };
      r.fill = preencher(c.cabecalho === 'azul' ? AZUL : 'FFFFFFFF');
      r.border = caixaPreta;
    }
  });

  // Quadros-resumo: Serviços prestados, Outras custas e Impostos
  const soma = (f: (v: LinhaValores) => number) => Math.round(d.linhas.reduce((s, v) => s + f(v), 0) * 100) / 100;
  const totServ = soma((v) => v.servicos_prestados);
  const totNf = soma((v) => v.nf);
  const totImp = soma((v) => v.ret_ir + v.ret_pis + v.ret_cofins + v.ret_iss);
  const resumo: [string, number, string][] = [
    ['SERV PRESTADOS', totServ, 'SERV\nPRESTADOS'],
    ['OUTRAS CUSTAS', Math.round((totNf - totServ) * 100) / 100, 'OUTRAS\nCUSTAS'],
    ['ISS', totImp, 'IMPOSTOS'],
  ];
  resumo.forEach(([ancora, valor, rotulo]) => {
    const i = cols.findIndex((c) => c.titulo === ancora || (ancora === 'OUTRAS CUSTAS' && c.titulo.startsWith('TAXA ADM')));
    if (i < 0) return;
    const col = ancora === 'ISS' ? i : i + 1;
    const a = ws.getCell(rTot + 1, col);
    a.value = valor;
    a.numFmt = formato('moeda')!;
    a.font = { bold: true, size: 9 };
    a.fill = preencher(CINZA_CLARO);
    a.border = caixaPreta;
    const b = ws.getCell(rTot + 2, col);
    b.value = rotulo;
    b.font = { bold: true, size: 8 };
    b.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    b.border = caixaPreta;
    ws.getRow(rTot + 2).height = 24;
  });

  // Alíquotas usadas (conferência)
  const p = d.p;
  ws.getCell(rTot + 4, 2).value = `Alíquotas: DAR ${p.dar.toFixed(2).replace('.', ',')}% · IR ${p.irrf}% · PIS ${p.pis}% · COFINS ${p.cofins}% · ISS ${p.issPercentual ?? '—'}%${p.issRetido ? ' (retido)' : ' (não retido)'}`;
  ws.getCell(rTot + 4, 2).font = { size: 8, italic: true, color: { argb: 'FF666666' } };
  const pend = d.linhas.filter((v) => v.pendencias.length);
  pend.forEach((v, i) => {
    ws.getCell(rTot + 5 + i, 2).value = `Pendência — ${v.linha.cooperado}: ${v.pendencias.join(' ')}`;
    ws.getCell(rTot + 5 + i, 2).font = { size: 8, color: { argb: 'FFB45309' } };
  });

  const buffer = await wb.xlsx.writeBuffer() as ArrayBuffer;
  const nome = `${nomeArquivo(`${(cab?.razao_social || d.empresa).split(' ').slice(0, 3).join(' ')} - ${marca} - ${mm}.${aaaa.slice(-2)}`)}.xlsx`;
  return { buffer, nome };
}

export async function baixarPlanilhaValoresLayoutAtesa(d: DadosPlanilhaLayout) {
  const marca = (window as unknown as { __MARCA__?: { nome?: string } }).__MARCA__?.nome || 'ATESA';
  const { buffer: buf, nome } = await montarPlanilhaValoresLayoutAtesa(d, { marca, logo: await carregarLogo() });
  const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
