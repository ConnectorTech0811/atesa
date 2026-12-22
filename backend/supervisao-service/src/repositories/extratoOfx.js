// ── Extrato bancário OFX (funções puras) ────────────────────────────────────
// Resposta do Caio (2026-12-22): extrato em "OFX para todos os bancos", para conciliar o saldo das contas.
// Lê OFX 1.x (SGML, sem tags de fechamento) e 2.x (XML). Não depende do banco: usa os campos padrão
// BANKACCTFROM, STMTTRN (TRNTYPE, DTPOSTED, TRNAMT, FITID, CHECKNUM, MEMO, NAME) e LEDGERBAL.
import { r2 } from './financeiroComum.js';

function decodificar(buffer) {
  const inicio = buffer.subarray(0, 400).toString('latin1');
  const utf8 = /CHARSET:\s*UTF-?8|encoding="utf-8"/i.test(inicio) && !/CHARSET:\s*1252/i.test(inicio);
  return buffer.toString(utf8 ? 'utf8' : 'latin1');
}

/** Valor de uma tag no trecho (SGML ou XML): <TAG>valor[</TAG>] */
function tag(trecho, nome) {
  const m = new RegExp(`<${nome}>([^<\\r\\n]*)`, 'i').exec(trecho);
  return m ? m[1].trim() : null;
}

/** 20261221, 20261221120000, 20261221120000[-3:BRT] → 2026-12-21 */
function dataOfx(v) {
  const m = /^(\d{4})(\d{2})(\d{2})/.exec(String(v ?? ''));
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCMonth() === +m[2] - 1 ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** "-1.234,56", "1234.56", "-150" → número */
function valorOfx(v) {
  let s = String(v ?? '').trim().replace(/\s/g, '');
  if (!s) return NaN;
  if (s.includes(',') && s.includes('.')) s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (s.includes(',')) s = s.replace(',', '.');
  return Number(s);
}

/**
 * { ok, erros, conta: { banco_codigo, agencia, conta }, periodo: { inicio, fim }, saldo: { valor, data }, lancamentos: [...] }
 * lancamento: { fitid, data, tipo: 'credito'|'debito', valor (positivo), documento, descricao, trntype }
 */
export function lerOfx(buffer) {
  const txt = decodificar(buffer);
  if (!/<OFX>/i.test(txt)) return { ok: false, erros: ['O arquivo não é um extrato OFX (tag <OFX> não encontrada).'] };
  const conta = /<BANKACCTFROM>([\s\S]*?)(<\/BANKACCTFROM>|<BANKTRANLIST>)/i.exec(txt)?.[1] ?? '';
  const bancoId = String(tag(conta, 'BANKID') ?? '').replace(/\D/g, '');
  const banco = bancoId ? bancoId.slice(-3).padStart(3, '0') : null;
  const erros = [];
  const lancamentos = [];
  const blocos = txt.split(/<STMTTRN>/i).slice(1);
  blocos.forEach((b, i) => {
    const trecho = b.split(/<\/STMTTRN>|<\/BANKTRANLIST>/i)[0];
    const data = dataOfx(tag(trecho, 'DTPOSTED'));
    const valor = valorOfx(tag(trecho, 'TRNAMT'));
    if (!data || !Number.isFinite(valor)) { erros.push(`Lançamento ${i + 1}: data ou valor inválido.`); return; }
    if (valor === 0) return;
    const memo = tag(trecho, 'MEMO');
    const nome = tag(trecho, 'NAME');
    const documento = tag(trecho, 'CHECKNUM') || tag(trecho, 'REFNUM');
    const fitid = tag(trecho, 'FITID') || `${data}|${r2(valor).toFixed(2)}|${documento ?? ''}|${memo ?? ''}|${i}`;
    lancamentos.push({
      fitid: fitid.slice(0, 120), data, tipo: valor > 0 ? 'credito' : 'debito', valor: r2(Math.abs(valor)),
      documento: documento ? documento.slice(0, 60) : null,
      descricao: [nome, memo].filter(Boolean).filter((v, k, a) => a.indexOf(v) === k).join(' — ').slice(0, 300) || null,
      trntype: (tag(trecho, 'TRNTYPE') || '').slice(0, 20) || null,
    });
  });
  if (!blocos.length) erros.push('O extrato não tem lançamentos (STMTTRN).');
  const saldoBloco = /<LEDGERBAL>([\s\S]*?)(<\/LEDGERBAL>|<AVAILBAL>|<\/STMTRS>)/i.exec(txt)?.[1] ?? '';
  const saldo = valorOfx(tag(saldoBloco, 'BALAMT'));
  return {
    ok: erros.length === 0,
    erros,
    conta: { banco_codigo: banco, agencia: (tag(conta, 'BRANCHID') || '').slice(0, 20) || null, conta: (tag(conta, 'ACCTID') || '').slice(0, 30) || null },
    periodo: { inicio: dataOfx(tag(txt, 'DTSTART')), fim: dataOfx(tag(txt, 'DTEND')) },
    saldo: { valor: Number.isFinite(saldo) ? r2(saldo) : null, data: dataOfx(tag(saldoBloco, 'DTASOF')) },
    lancamentos,
  };
}

const diasEntre = (a, b) => Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000;

/**
 * Sugestão de conciliação: mesmo valor e data até `tolerancia` dias; só sugere quando há UM candidato
 * (com dois ou mais, o usuário escolhe). candidatos: [{ tipo, id, valor, data, descricao, sentido }]
 */
export function sugerirConciliacao(lancamento, candidatos, tolerancia = 3) {
  const sentido = lancamento.tipo === 'credito' ? 'entrada' : 'saida';
  const ok = candidatos.filter((c) => c.sentido === sentido && r2(c.valor) === r2(lancamento.valor) && c.data && diasEntre(c.data, lancamento.data) <= tolerancia);
  return ok.length === 1 ? ok[0] : null;
}
