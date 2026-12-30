// ── CNAB 240 padrão FEBRABAN: Bradesco, Santander e Sicredi (2026-12-04) ────
// Remessa de pagamentos a cooperados e leitura do arquivo retorno. Funções puras (sem banco de dados).
// Fontes: Bradesco Multipag CNAB 240 (2019, leiaute de arquivo 089 / lote 045); Santander CNAB 240 Folha de
// Pagamento (V.12.1, arquivo 060 / lote 031); Sicredi Pagamentos CNAB 240 V.3.4 (arquivo 082 / lote 042).
// Conferido campo a campo com remessas e retornos reais da cooperativa (Bradesco e Santander, dez/2026).
//
// Modalidades: Bradesco crédito em conta e TED (sem PIX no manual); Santander crédito em conta e TED
// (Pagamento a Fornecedores V11.7); Sicredi crédito em conta, TED e PIX (segmento B próprio do PIX).
import { alfa, num, seuNumero, lerSeuNumero, chavePixItau } from './itauSispag.js';

const so = (v) => String(v ?? '').replace(/\D/g, '');
const brancos = (n) => ' '.repeat(n);
const zeros = (n) => '0'.repeat(n);
const centavos = (valor, tam) => num(String(Math.round(Number(valor) * 100)), tam);
const dataDDMMAAAA = (iso) => { const [a, m, d] = String(iso).split('-'); return `${d}${m}${a}`; };
/** Texto livre (chave PIX): só ASCII imprimível, sem mudar maiúsculas. */
const livre = (v, tam) => String(v ?? '').replace(/[^\x20-\x7e]/g, '').slice(0, tam).padEnd(tam, ' ');
/** Dígito alfanumérico de 1 posição (DV de conta pode ser "X"). */
const dv = (v) => String(v ?? '').trim().toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 1).padEnd(1, ' ');

function linha(partes) {
  const l = partes.join('');
  if (l.length !== 240) throw new Error(`Registro com ${l.length} posições (esperado 240).`);
  return l;
}

/** DV da agência Bradesco: módulo 11, pesos 5-4-3-2 (resto 0 → 0; 1 → "P"). */
export function dvAgenciaBradesco(agencia) {
  const d = so(agencia).padStart(4, '0').slice(-4).split('').map(Number);
  const soma = d[0] * 5 + d[1] * 4 + d[2] * 3 + d[3] * 2;
  const r = 11 - (soma % 11);
  if (r === 11) return '0';
  if (r === 10) return 'P';
  return String(r);
}

export const PERFIS = {
  '237': {
    banco: '237', nomeBanco: 'BANCO BRADESCO S A', rotulo: 'Bradesco (Multipag CNAB 240)',
    layoutArquivo: '089', layoutLote: '045', modalidades: ['credito_conta', 'ted'],
    indicativoFormaPagamento: '01', tipoCreditoPadrao: '20',
    convenio: { max: 20, dica: 'Código do convênio Multipag (até 20 posições), informado pelo Bradesco.' },
    poupanca: true, dvAgenciaFavorecido: (f) => (f.codigo_banco === '237' ? dvAgenciaBradesco(f.agencia) : ' '),
  },
  '033': {
    // Manual "Pagamento a Fornecedores" V11.7 (jun/2026, enviado pela ATESA em 22/12/2026): mesmo leiaute (arquivo 060,
    // lote 031) para crédito em conta e TED (câmara 018, finalidade 00010). Crédito em conta segue como Folha (30),
    // igual à remessa real aceita; TED usa o tipo de "outros" (padrão 20 Fornecedores).
    banco: '033', nomeBanco: 'BANCO SANTANDER BRASIL S A', rotulo: 'Santander (Fornecedores / Folha CNAB 240)',
    layoutArquivo: '060', layoutLote: '031', modalidades: ['credito_conta', 'ted'],
    indicativoFormaPagamento: '  ', tipoCreditoPadrao: '30',
    convenio: { max: 20, formato: /^0033\d{16}$/, dica: 'Convênio de folha com 20 dígitos: 0033 + agência (4) + número do convênio (12, com zeros à esquerda).' },
    poupanca: true, dvAgenciaFavorecido: () => ' ',
    // Homologação Santander (2026-12-30): densidade do arquivo (167–171) = 00000 e
    // "data real do pagamento" do segmento A (155–162) preenchida com a data do pagamento.
    densidade: '00000', dataRealNoSegmentoA: true,
  },
  '748': {
    banco: '748', nomeBanco: 'SICREDI', rotulo: 'Sicredi (Pagamentos CNAB 240)',
    layoutArquivo: '082', layoutLote: '042', modalidades: ['credito_conta', 'ted', 'pix'],
    indicativoFormaPagamento: '  ', tipoCreditoPadrao: '20',
    convenio: { max: 7, dica: 'Código do convênio de pagamentos no Sicredi (até 7 posições).' },
    poupanca: false, dvAgenciaFavorecido: () => ' ',
  },
};

export const TIPOS_SERVICO = { '20': 'Pagamento a Fornecedores', '30': 'Pagamento de Salários / Folha' };

/** Problemas da conta pagadora (convênio da cooperativa no banco). */
export function problemasContaPagadora(c, banco) {
  const perfil = PERFIS[banco];
  if (!perfil) return ['Banco sem leiaute FEBRABAN cadastrado.'];
  if (!c) return [`Conta pagadora do ${perfil.rotulo.split(' (')[0]} não cadastrada.`];
  const p = [];
  if (so(c.cnpj).length !== 14) p.push('CNPJ da empresa pagadora inválido.');
  if (!String(c.razao_social ?? '').trim()) p.push('Nome da empresa pagadora não informado.');
  const conv = String(c.convenio ?? '').trim();
  if (!conv) p.push('Código do convênio não informado.');
  else if (conv.length > perfil.convenio.max) p.push(`Convênio com mais de ${perfil.convenio.max} posições.`);
  else if (perfil.convenio.formato && !perfil.convenio.formato.test(conv)) p.push(perfil.convenio.dica);
  if (!/^\d{1,5}$/.test(so(c.agencia))) p.push('Agência pagadora inválida (sem o dígito).');
  if (!/^\d{1,12}$/.test(so(c.conta))) p.push('Conta pagadora inválida (sem o dígito).');
  if (!/^[0-9A-Z]$/i.test(String(c.dac ?? '').trim())) p.push('Dígito da conta pagadora inválido.');
  return p;
}

/** Forma de lançamento do item (FEBRABAN G029). */
function formaDoItem(perfil, modalidade, f) {
  if (modalidade === 'pix') return '45';
  if (modalidade === 'ted') return '41';
  return f.tipo_conta === 'poupanca' && perfil.poupanca ? '05' : '01';
}

/** Validações do leiaute, além das regras gerais de dados bancários. */
export function problemasItem(banco) {
  const perfil = PERFIS[banco];
  return (f, modalidade) => {
    const p = [];
    if (!perfil.modalidades.includes(modalidade)) {
      p.push(`${perfil.rotulo.split(' (')[0]}: modalidade não disponível no leiaute (${perfil.modalidades.join(', ')}).`);
      return p;
    }
    const doc = so(f.titular_documento);
    if (doc.length !== 11 && doc.length !== 14) p.push('CPF/CNPJ do favorecido obrigatório.');
    if (modalidade === 'credito_conta') {
      if (f.codigo_banco !== banco) p.push(`Crédito em conta exige conta no próprio banco (${banco}).`);
      if (f.tipo_conta === 'poupanca' && !perfil.poupanca) p.push('Conta poupança: use TED ou PIX neste banco.');
    } else if (modalidade === 'ted') {
      if (f.codigo_banco === banco) p.push('Conta no mesmo banco: use crédito em conta, não TED.');
    } else if (modalidade === 'pix' && !chavePixItau(f)) {
      p.push('Chave PIX inválida.');
    }
    if (modalidade !== 'pix') {
      if (so(f.agencia).length > 5) p.push('Agência com mais de 5 dígitos.');
      if (so(f.conta).length > 12) p.push('Conta com mais de 12 dígitos.');
      if (!String(f.digito ?? '').trim()) p.push('Dígito da conta não informado.');
    }
    return p;
  };
}

/** Nome do arquivo remessa: Sicredi exige CCCDDMSS.REM / CCCCDDSS.REM (manual 3.1.11); demais, livre. */
export function nomeArquivoRemessa(banco, conta, codigoLote, sequenciaDoDia = 0, agora = new Date()) {
  if (banco !== '748') return `${codigoLote}.rem`;
  const conv = so(conta?.convenio);
  const dd = String(agora.getDate()).padStart(2, '0');
  const ss = String(Math.min(sequenciaDoDia, 99)).padStart(2, '0');
  if (conv.length === 3) return `${conv}${dd}${'123456789OND'[agora.getMonth()]}${ss}.REM`;
  if (conv.length === 4) return `${conv}${dd}${ss}.REM`;
  return `${codigoLote}.REM`;
}

/**
 * Gera o arquivo remessa. `itens`: [{ item_id, valor, favorecido }]; `conta`: conta pagadora
 * (cnpj, razao_social, convenio, agencia, agencia_dv, conta, dac, tipo_pagamento, tipo_pagamento_outros, endereço);
 * `nsa`: número sequencial do arquivo (controlado pela conta pagadora).
 */
export function gerarRemessa({ banco, lote, itens, conta, dataPagamento, nsa = 1, agora = new Date() }) {
  const perfil = PERFIS[banco];
  if (!perfil) throw new Error('Banco sem leiaute FEBRABAN cadastrado.');
  const problemas = problemasContaPagadora(conta, banco);
  if (problemas.length) throw new Error(problemas.join(' '));
  if (!itens.length) throw new Error('Lote sem itens.');
  const { modalidade } = lote;
  if (!perfil.modalidades.includes(modalidade)) throw new Error(`Modalidade ${modalidade} não disponível para o banco ${banco}.`);

  const grupos = new Map();
  for (const i of itens) {
    const forma = formaDoItem(perfil, modalidade, i.favorecido);
    if (!grupos.has(forma)) grupos.set(forma, []);
    grupos.get(forma).push(i);
  }

  const tipoServico = perfil.tipoFixo
    ?? (modalidade === 'credito_conta' ? (conta.tipo_pagamento || perfil.tipoCreditoPadrao) : (conta.tipo_pagamento_outros || '20'));
  const cnpj = num(conta.cnpj, 14);
  const convenio = alfa(conta.convenio, 20);
  const agencia = num(conta.agencia, 5);
  const agenciaDv = banco === '237' ? dvAgenciaBradesco(conta.agencia) : dv(conta.agencia_dv);
  const cc = num(conta.conta, 12);
  const ccDv = dv(conta.dac);
  const empresa = [convenio, agencia, agenciaDv, cc, ccDv, ' '];
  const nome = alfa(conta.razao_social, 30);
  const p2 = (n) => String(n).padStart(2, '0');
  const dataGer = `${p2(agora.getDate())}${p2(agora.getMonth() + 1)}${agora.getFullYear()}`;
  const horaGer = `${p2(agora.getHours())}${p2(agora.getMinutes())}${p2(agora.getSeconds())}`;
  const cep = so(conta.cep).padStart(8, '0').slice(0, 8);

  const linhas = [linha([
    perfil.banco, '0000', '0', brancos(9), '2', cnpj, ...empresa, nome, alfa(perfil.nomeBanco, 30), brancos(10),
    '1', dataGer, horaGer, num(nsa, 6), perfil.layoutArquivo, perfil.densidade ?? '01600', brancos(20), brancos(20), brancos(29),
  ])];

  let nLote = 0;
  for (const [forma, grupo] of grupos) {
    nLote += 1;
    const cl = num(nLote, 4);
    linhas.push(linha([
      perfil.banco, cl, '1', 'C', num(tipoServico, 2), forma, perfil.layoutLote, ' ', '2', cnpj, ...empresa, nome, brancos(40),
      alfa(conta.endereco, 30), num(so(conta.numero).slice(0, 5) || '0', 5), alfa(conta.complemento, 15), alfa(conta.cidade, 20),
      cep.slice(0, 5), cep.slice(5, 8), alfa(conta.uf, 2), perfil.indicativoFormaPagamento, brancos(6), brancos(10),
    ]));
    let reg = 0;
    let registrosLote = 1;
    let total = 0;
    for (const i of grupo) {
      const f = i.favorecido;
      const doc = so(f.titular_documento);
      const tipoInsc = doc.length === 14 ? '2' : '1';
      reg += 1;
      const pix = modalidade === 'pix';
      const camara = pix ? '009' : modalidade === 'ted' ? '018' : '000';
      const contaFav = pix
        ? [zeros(3), zeros(5), ' ', zeros(12), ' ', ' '] // chaves 1 a 4: dados da conta opcionais (manual Sicredi)
        : [num(f.codigo_banco, 3), num(f.agencia, 5), perfil.dvAgenciaFavorecido(f), num(f.conta, 12), dv(f.digito), ' '];
      linhas.push(linha([
        perfil.banco, cl, '3', num(reg, 5), 'A', '0', '00', camara, ...contaFav, alfa(f.titular_nome, 30),
        alfa(seuNumero(lote.id, i.item_id), 20), dataDDMMAAAA(dataPagamento), 'BRL', zeros(15), centavos(i.valor, 15),
        brancos(20), perfil.dataRealNoSegmentoA ? dataDDMMAAAA(dataPagamento) : zeros(8), zeros(15), brancos(40), brancos(2),
        modalidade === 'ted' ? '00010' : brancos(5), // finalidade TED: crédito em conta
        modalidade === 'ted' ? (f.tipo_conta === 'poupanca' ? 'PP' : 'CC') : brancos(2),
        brancos(3), '0', brancos(10),
      ]));
      reg += 1;
      if (pix) {
        const k = chavePixItau(f);
        linhas.push(linha([
          // Chave CPF/CNPJ (03): o banco usa a inscrição das posições 19–32 como chave
          perfil.banco, cl, '3', num(reg, 5), 'B', alfa(k.tipo, 3), k.tipo === '03' ? (k.chave.length === 14 ? '2' : '1') : tipoInsc,
          num(k.tipo === '03' ? k.chave : doc, 14), brancos(30), brancos(65),
          livre(k.tipo === '03' ? '' : k.chave, 99), zeros(6), zeros(8),
        ]));
      } else {
        linhas.push(linha([
          perfil.banco, cl, '3', num(reg, 5), 'B', brancos(3), tipoInsc, num(doc, 14), brancos(30), zeros(5), brancos(15), brancos(15),
          brancos(20), zeros(5), brancos(3), brancos(2), dataDDMMAAAA(dataPagamento), centavos(i.valor, 15), zeros(15), zeros(15),
          zeros(15), zeros(15), brancos(15), ' ', brancos(6), brancos(8),
        ]));
      }
      registrosLote += 2;
      total += Math.round(Number(i.valor) * 100);
    }
    registrosLote += 1; // trailer do lote
    linhas.push(linha([perfil.banco, cl, '5', brancos(9), num(registrosLote, 6), num(total, 18), zeros(18), brancos(6), brancos(165), brancos(10)]));
  }
  linhas.push(linha([perfil.banco, '9999', '9', brancos(9), num(nLote, 6), num(linhas.length + 1, 6), brancos(211)]));
  return Buffer.from(`${linhas.join('\r\n')}\r\n`, 'latin1');
}

// ── Retorno ──────────────────────────────────────────────────────────────────
/** Ocorrências FEBRABAN (G059) usadas em pagamentos por crédito em conta, TED e PIX. */
export const OCORRENCIAS = {
  '00': 'Crédito efetivado', '01': 'Insuficiência de fundos — débito não efetuado', '02': 'Crédito cancelado pelo pagador', '03': 'Débito autorizado pela agência — efetuado',
  AA: 'Controle inválido', AB: 'Tipo de operação inválido', AC: 'Tipo de serviço inválido', AD: 'Forma de lançamento inválida', AE: 'Tipo/número de inscrição inválido',
  AF: 'Código de convênio inválido', AG: 'Agência/conta/DV da empresa inválido', AH: 'Nº sequencial do registro no lote inválido', AI: 'Código de segmento inválido',
  AJ: 'Tipo de movimento inválido', AK: 'Câmara centralizadora inválida', AL: 'Banco do favorecido inválido', AM: 'Agência do favorecido inválida',
  AN: 'Conta/DV do favorecido inválido', AO: 'Nome do favorecido não informado', AP: 'Data de lançamento inválida', AQ: 'Tipo/quantidade da moeda inválido',
  AR: 'Valor do lançamento inválido', AS: 'Aviso ao favorecido inválido', AT: 'CPF/CNPJ do favorecido inválido', AU: 'Logradouro do favorecido não informado',
  AV: 'Nº do local do favorecido não informado', AW: 'Cidade do favorecido não informada', AX: 'CEP do favorecido inválido', AY: 'UF do favorecido inválida',
  BB: 'Seu número inválido', BC: 'Nosso número inválido', BD: 'Inclusão efetuada com sucesso (agendado)', BE: 'Alteração efetuada com sucesso',
  BF: 'Exclusão efetuada com sucesso', BG: 'Agência/conta impedida legalmente ou bloqueada', HA: 'Lote não aceito', HB: 'Inscrição da empresa inválida para o contrato',
  HC: 'Convênio inexistente/inválido para o contrato', HD: 'Agência/conta da empresa inválida para o contrato', HE: 'Tipo de serviço inválido para o contrato',
  HF: 'Conta da empresa com saldo insuficiente', HG: 'Lote fora de sequência', HH: 'Lote de serviço inválido', HL: 'Versão de leiaute inválida', TA: 'Lote não aceito — totais com diferença',
  ZA: 'Agência/conta do favorecido substituída', ZB: 'Nome do favorecido divergente do titular da conta', PA: 'PIX não efetivado', PB: 'Erro no PSP do recebedor',
  PC: 'Conta do recebedor encerrada', PD: 'Tipo incorreto para a conta do recebedor', PF: 'CPF/CNPJ não confere com o titular da conta', PG: 'CPF/CNPJ do recebedor incorreto',
  PH: 'Ordem rejeitada pelo PSP do recebedor', PJ: 'Chave não cadastrada no DICT', PL: 'Forma de iniciação inválida', PM: 'Chave PIX inválida', PN: 'Chave PIX não informada',
};
const PAGO = ['00', '03'];
const AGUARDANDO = ['BD', 'BE'];

const descreverOcorrencias = (campo) => {
  const cods = (String(campo ?? '').match(/.{1,2}/g) || []).map((c) => c.trim()).filter(Boolean);
  return cods.map((codigo) => ({ codigo, descricao: OCORRENCIAS[codigo] ?? `Ocorrência ${codigo} (ver tabela de ocorrências do manual do banco)` }));
};

export function classificar(ocorrencias, tipoMovimento = '0') {
  if (tipoMovimento === '3') return 'devolvido'; // estorno/devolução pela câmara
  const cods = ocorrencias.map((o) => o.codigo);
  const outros = cods.filter((c) => !PAGO.includes(c) && !AGUARDANDO.includes(c) && c !== 'ZA');
  if (outros.length) return 'rejeitado';
  if (cods.some((c) => PAGO.includes(c))) return 'pago';
  return 'aguardando';
}

const isoDeDDMMAAAA = (s) => (/^\d{8}$/.test(s) && s !== '00000000' ? `${s.slice(4, 8)}-${s.slice(2, 4)}-${s.slice(0, 2)}` : null);

/** Lê o arquivo retorno FEBRABAN do banco. Mesmo formato de saída do leitor do Itaú. */
export function lerRetorno(buffer, banco) {
  let txt = buffer.toString('latin1');
  if (txt.charCodeAt(0) === 0xef && txt.charCodeAt(1) === 0xbb && txt.charCodeAt(2) === 0xbf) txt = txt.slice(3);
  const linhas = txt.split(/\r?\n/).filter((l) => l.trim() !== '');
  const erros = [];
  if (!linhas.length) return { erros: ['Arquivo vazio.'] };
  linhas.forEach((l, n) => { if (l.length !== 240) erros.push(`Linha ${n + 1}: ${l.length} posições (o CNAB 240 tem 240).`); });
  if (erros.length) return { erros: erros.slice(0, 20) };
  const h = linhas[0];
  if (h.slice(0, 3) !== banco || h[7] !== '0') return { erros: [`O arquivo não começa com o header de arquivo do banco ${banco}.`] };
  if (h[142] !== '2') return { erros: ['Este é um arquivo de remessa, não de retorno. Importe o arquivo que o banco devolveu.'] };
  if (linhas[linhas.length - 1][7] !== '9') erros.push('Trailer de arquivo não encontrado (arquivo incompleto?).');

  const cabecalho = {
    banco, cnpj: h.slice(18, 32), convenio: h.slice(32, 52).trim(), agencia: h.slice(52, 57), conta: h.slice(58, 70), dac: h[70],
    geradoEm: isoDeDDMMAAAA(h.slice(143, 151)), nsa: Number(h.slice(157, 163)) || null,
  };
  const lotes = [];
  const pagamentos = [];
  for (const l of linhas) {
    const tipo = l[7];
    if (tipo === '1') {
      lotes.push({ lote: l.slice(3, 7), forma: l.slice(11, 13), ocorrencias: descreverOcorrencias(l.slice(230, 240)) });
    } else if (tipo === '3' && l[13] === 'A') {
      const ocorrencias = descreverOcorrencias(l.slice(230, 240));
      const seu = l.slice(73, 93).trim();
      pagamentos.push({
        seuNumero: seu, ref: lerSeuNumero(seu), favorecido: l.slice(43, 73).trim(), documento: null,
        dataPrevista: isoDeDDMMAAAA(l.slice(93, 101)), valor: Number(l.slice(119, 134)) / 100,
        nossoNumero: l.slice(134, 154).trim(), dataEfetiva: isoDeDDMMAAAA(l.slice(154, 162)), valorEfetivo: Number(l.slice(162, 177)) / 100,
        ocorrencias, resultado: classificar(ocorrencias, l[14]),
      });
    } else if (tipo === '3' && l[13] === 'B' && pagamentos.length) {
      pagamentos[pagamentos.length - 1].documento = l.slice(18, 32);
    }
  }
  if (!pagamentos.length) erros.push('Nenhum pagamento (segmento A) no arquivo.');
  return { erros, cabecalho, lotes, pagamentos };
}
