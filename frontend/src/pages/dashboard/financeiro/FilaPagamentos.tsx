import React, { useEffect, useState } from 'react';
import '../monitoramento/Monitoramento.css';
import { useToast } from '../../../components/ToastContext';
import { dataLocalISO, formatarDataBR, formatarMoeda } from '../../../utils/formatters';
import {
  DetalhePagamento, ErroComDetalhes, ItemLote, LotePagamento, PagamentoCooperado, PendenciaPagamento, adiarCompensacao, atualizarPendenciasFila, baixarDocumentoFinanceiro,
  cancelarLotePagamento, cancelarPagamentoCooperado, confirmarPagamentoCooperado, confirmarPagamentosCooperados, criarLotePagamento, desfazerLiberacao, liberarPagamentoCooperado,
  listarFilaPagamentos, listarLotesPagamento, marcarLoteEnviado, montarFilaPagamentos, obterLotePagamento, obterPagamentoCooperado, registrarOcorrenciaLote,
  salvarDadosBancariosCooperado, solicitarDadosBancarios, importarRetornoPagamentos, obterContaPagadora, salvarContaPagadora, ResultadoRetornoPagamentos, BancoRemessa,
  ResumoCompetencia, EtapaCompetencia, resumoCompetenciasPagamento,
} from '../../../api/financeiroApi';
import ModalFormulario, { ValoresFormulario } from './ModalFormulario';
import { camposBancarios, mascaraDocumento, soDigitos, validarDocumento } from './camposBancarios';

const competenciaAnterior = (() => {
  const [a, m] = dataLocalISO().split('-').map(Number);
  const d = new Date(a, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
})();
const SITUACAO: Record<string, [string, string]> = {
  em_preparacao: ['Em preparação', 'badge-pendente'], liberado: ['Liberado', 'badge-ativo'], em_lote: ['Em lote (aguardando banco)', 'badge-ativo'],
  pago: ['✓ Pago', 'badge-em-atividade'], rejeitado: ['Rejeitado pelo banco', 'badge-divergente'], retido: ['Retido', 'badge-divergente'], cancelado: ['Cancelado', 'badge-inativo'],
};
const MODALIDADES = [{ valor: 'credito_conta', rotulo: 'Crédito em conta (mesmo banco)' }, { valor: 'ted', rotulo: 'TED' }, { valor: 'pix', rotulo: 'PIX' }];
const SITUACOES_ABERTAS = ['em_preparacao', 'retido', 'rejeitado'];
const PENDENCIAS_BANCARIAS = ['sem_dados_bancarios', 'dados_bancarios_invalidos'];
/** Onde cada pendência se resolve. `aba`: aba do Financeiro com o caminho direto. */
const CAMINHO_PENDENCIA: Record<string, { como: string; aba?: [string, string] }> = {
  sem_dados_bancarios: { como: 'Se você já tem os dados, cadastre aqui. Se não tem, envie a solicitação: o setor de Benefícios recebe o alerta e coleta com o cooperado.' },
  dados_bancarios_invalidos: { como: 'Corrija aqui ou envie a solicitação para o setor de Benefícios conferir com o cooperado.' },
  liquido_nao_positivo: { como: 'Abra o pagamento pelo código, na lista, e use "Adiar" em um dos descontos.' },
  bloqueio_pagamento: { como: 'O bloqueio é encerrado em Lançamentos de cooperados → Bloqueios de pagamento.', aba: ['lancamentos', 'Ir para Bloqueios'] },
  situacao_cadastral: { como: 'A situação do cooperado é regularizada pelo setor de Benefícios, na ficha do cooperado.' },
  sem_processo_vinculado: { como: 'O setor de Faturamento precisa aprovar o processo da competência com este cooperado. Depois clique em "Atualizar pendências".' },
  recebimento_nao_confirmado: { como: 'Registre o recebimento da cobrança do cliente em Cobranças / Recebimentos. Depois clique em "Atualizar pendências".', aba: ['cobrancas', 'Ir para Cobranças'] },
};
/** Cor e próximo passo de cada etapa do mês no caminho até o arquivo do banco (2026-12-15). */
const ETAPA_MES: Record<EtapaCompetencia, { cor: string; fundo: string; borda: string; passo: string; aba?: [string, string] }> = {
  gerar_arquivo: { cor: '#166534', fundo: '#f0fdf4', borda: '#86efac', passo: 'Marque os liberados abaixo e clique em "Gerar lote de pagamento".' },
  resolver_pendencias: { cor: '#92400e', fundo: '#fffbeb', borda: '#fcd34d', passo: 'Resolva as pendências de cada cooperado na fila e clique em Liberar.' },
  montar_fila: { cor: '#1d4ed8', fundo: '#eff6ff', borda: '#93c5fd', passo: 'Clique em "Montar fila" para trazer os créditos lançados.' },
  gerar_lancamentos: { cor: '#6d28d9', fundo: '#f5f3ff', borda: '#c4b5fd', passo: 'Em Lançamentos de cooperados, abra a prévia deste mês e confirme os lançamentos.', aba: ['lancamentos', 'Ir para Lançamentos'] },
  aguardando_banco: { cor: '#475569', fundo: '#f8fafc', borda: '#cbd5e1', passo: 'O arquivo já foi gerado. Importe o retorno do banco ou confirme cada item como pago.' },
  concluido: { cor: '#475569', fundo: '#f8fafc', borda: '#e2e8f0', passo: 'Todos os pagamentos do mês já foram confirmados.' },
};
const nomeMes = (c: string) => {
  const [a, m] = c.split('-').map(Number);
  const t = new Date(a, m - 1, 1).toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' }).replace('.', '').replace(' de ', '/');
  return t.charAt(0).toUpperCase() + t.slice(1);
};
const moeda = (v: string | number | null) => (v === null ? '—' : formatarMoeda(Number(v)));
const Badge: React.FC<{ s: string }> = ({ s }) => <span className={`badge-status ${SITUACAO[s]?.[1] ?? 'badge-inativo'}`}><span className="badge-status-dot" />{SITUACAO[s]?.[0] ?? s}</span>;

interface Props { podeExcecao: boolean; abasVisiveis: string[]; onIrPara: (aba: string) => void }

export const FilaPagamentos: React.FC<Props> = ({ podeExcecao, abasVisiveis, onIrPara }) => {
  const { showToast } = useToast();
  const [competencia, setCompetencia] = useState(competenciaAnterior);
  const [situacao, setSituacao] = useState('');
  const [todos, setTodos] = useState<PagamentoCooperado[]>([]);
  const [guia, setGuia] = useState<{ pagamento: PagamentoCooperado; pendencias: PendenciaPagamento[] } | null>(null);
  const [detalhe, setDetalhe] = useState<DetalhePagamento | null>(null);
  const [marcados, setMarcados] = useState<Set<number>>(new Set());
  const [lotes, setLotes] = useState<LotePagamento[]>([]);
  const [loteAberto, setLoteAberto] = useState<{ lote: LotePagamento; itens: ItemLote[] } | null>(null);
  const [modal, setModal] = useState<React.ComponentProps<typeof ModalFormulario> | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [retorno, setRetorno] = useState<ResultadoRetornoPagamentos | null>(null);
  // Situação da conta pagadora de cada banco com remessa (Itaú, Bradesco, Santander, Sicredi)
  const [contasBancos, setContasBancos] = useState<{ banco: BancoRemessa; problemas: string[] }[]>([]);
  const carregarContas = async () => {
    try {
      const { bancos } = await obterContaPagadora('341');
      const lista = await Promise.all(bancos.map(async (b) => ({ banco: b, problemas: (await obterContaPagadora(b.codigo)).problemas })));
      setContasBancos(lista);
    } catch { setContasBancos([]); }
  };
  useEffect(() => { carregarContas(); }, []);
  // Meses com algo a fazer até o arquivo do banco (2026-12-15): evita trocar de mês às cegas
  const [meses, setMeses] = useState<ResumoCompetencia[] | null>(null);
  const carregarMeses = async () => {
    try { setMeses(await resumoCompetenciasPagamento()); } catch { setMeses(null); }
  };
  useEffect(() => { carregarMeses(); }, []);

  const carregar = async () => {
    try {
      const [f, l] = await Promise.all([listarFilaPagamentos({ competencia }), listarLotesPagamento()]);
      setTodos(f);
      setLotes(l);
      carregarMeses();
      setMarcados(new Set());
      if (detalhe) setDetalhe(await obterPagamentoCooperado(detalhe.pagamento.id).catch(() => null));
      if (loteAberto) setLoteAberto(await obterLotePagamento(loteAberto.lote.id).catch(() => null));
    } catch (err: any) { showToast(err?.message || 'Erro ao carregar a fila.', 'error'); }
  };
  useEffect(() => { carregar(); setDetalhe(null); setSituacao(''); }, [competencia]);

  const executar = async (acao: () => Promise<unknown>, sucesso: string) => {
    setOcupado(true);
    try { await acao(); showToast(sucesso, 'success'); await carregar(); }
    catch (err: any) { showToast(err?.message || 'Não foi possível concluir a ação.', 'error'); }
    finally { setOcupado(false); }
  };
  const abrir = (cfg: Omit<React.ComponentProps<typeof ModalFormulario>, 'onClose' | 'onConfirmar'> & { acao: (v: ValoresFormulario) => Promise<unknown>; sucesso: string }) =>
    setModal({ ...cfg, onConfirmar: async (v) => { await cfg.acao(v); showToast(cfg.sucesso, 'success'); await carregar(); }, onClose: () => setModal(null) });
  const pedirMotivo = (titulo: string, acao: (m: string) => Promise<unknown>, sucesso: string, descricao?: string) =>
    abrir({ titulo, descricao, campos: [{ nome: 'motivo', rotulo: 'Motivo', tipo: 'textarea', obrigatorio: true }], acao: (v) => acao(v.motivo), sucesso });

  const corrigirDados = (p: PagamentoCooperado) => {
    setGuia(null);
    abrir({
      titulo: `Dados bancários — ${p.cooperado_nome}`,
      descricao: 'Informe a conta bancária ou a chave PIX. A alteração vai para a ficha do cooperado e fica no histórico. Depois, libere o pagamento.',
      campos: [
        { nome: 'banco', rotulo: 'Banco', tipo: 'banco', campoCodigo: 'codigoBanco' },
        // Conta de terceiro (o cliente aceita crédito em conta de outra pessoa): a chave PIX CPF é conferida no servidor
        ...camposBancarios({ tiposPix: ['cpf', 'email', 'telefone', 'aleatoria'], documentoTitular: null }),
        { nome: 'titularNome', rotulo: 'Titular da conta (só se não for o cooperado)', largura: 'metade', ajuda: 'Deixe em branco quando a conta é do próprio cooperado.' },
        { nome: 'titularDocumento', rotulo: 'CPF/CNPJ do titular', largura: 'metade', numerico: true, formatar: mascaraDocumento,
          validar: (v, x) => (x.titularNome && !v ? 'Informe o CPF/CNPJ do titular.' : v ? validarDocumento(v) : null) },
      ],
      valoresIniciais: { banco: p.banco ?? '', codigoBanco: p.codigo_banco ?? '', agencia: p.agencia ?? '', conta: p.conta ?? '', digito: p.digito ?? '', tipoConta: p.tipo_conta ?? '', tipoPix: p.tipo_pix ?? '', chavePix: p.chave_pix ?? '',
        titularNome: p.conta_titular_nome ?? '', titularDocumento: p.conta_titular_documento ?? '' },
      acao: (v) => salvarDadosBancariosCooperado(p.candidato_id, v),
      sucesso: 'Dados bancários salvos.',
    });
  };
  const solicitarDados = (p: PagamentoCooperado) => {
    setGuia(null);
    abrir({
      titulo: `Solicitar dados bancários — ${p.cooperado_nome}`,
      descricao: 'O setor de Benefícios recebe um alerta para coletar os dados com o cooperado. A solicitação fica aberta nesta fila e se encerra sozinha quando os dados forem cadastrados.',
      campos: [{ nome: 'mensagem', rotulo: 'Observação para o setor', tipo: 'textarea' }],
      rotuloConfirmar: 'Enviar solicitação',
      acao: (v) => solicitarDadosBancarios(p.id, v.mensagem),
      sucesso: 'Solicitação enviada ao setor de Benefícios.',
    });
  };
  const liberarExcecao = (p: PagamentoCooperado, pendencias: PendenciaPagamento[]) => {
    setGuia(null);
    abrir({
      titulo: `Liberar ${p.codigo} por exceção`,
      descricao: <>Pendências: <ul style={{ margin: '4px 0 0 18px' }}>{pendencias.map((x) => <li key={x.codigo}>{x.descricao}</li>)}</ul>A exceção fica registrada com seu nome e a justificativa.</>,
      campos: [{ nome: 'motivo', rotulo: 'Justificativa da exceção', tipo: 'textarea', obrigatorio: true }],
      acao: (v) => liberarPagamentoCooperado(p.id, { excecao: true, motivo: v.motivo }),
      sucesso: 'Pagamento liberado por exceção.',
    });
  };

  /** Conta pagadora (convênio) da cooperativa no banco escolhido. */
  const editarConta = async (codigo: string) => {
    try {
      const { conta, tiposPagamento, bancos } = await obterContaPagadora(codigo);
      const info = bancos.find((b) => b.codigo === codigo);
      const itau = codigo === '341';
      const temTed = info?.modalidades.includes('ted') || info?.modalidades.includes('pix');
      const opcoesTipo = Object.entries(tiposPagamento).map(([valor, rotulo]) => ({ valor, rotulo: `${valor} — ${rotulo}` }));
      abrir({
        titulo: `Conta pagadora — ${info?.rotulo ?? codigo}`,
        descricao: <>Conta da cooperativa debitada nas remessas deste banco, com os dados do convênio. Agência e conta sem o dígito.
          {' '}Modalidades do leiaute: {info?.modalidades.map((m) => MODALIDADES.find((x) => x.valor === m)?.rotulo ?? m).join(', ')}.</>,
        campos: [
          { nome: 'cnpj', rotulo: 'CNPJ da empresa pagadora', obrigatorio: true, numerico: true, formatar: soDigitos(14), largura: 'metade' },
          { nome: 'razaoSocial', rotulo: 'Nome da empresa (como no banco)', obrigatorio: true, largura: 'metade' },
          ...(info?.convenio ? [{ nome: 'convenio', rotulo: 'Código do convênio', obrigatorio: true, ajuda: info.convenio } as const] : []),
          { nome: 'agencia', rotulo: 'Agência (sem o dígito)', obrigatorio: true, numerico: true, formatar: soDigitos(itau ? 4 : 5), largura: 'metade' },
          ...(info?.usaAgenciaDv ? [{ nome: 'agenciaDv', rotulo: 'Dígito da agência (se houver)', largura: 'metade' } as const] : []),
          { nome: 'conta', rotulo: 'Conta (sem o dígito)', obrigatorio: true, numerico: true, formatar: soDigitos(itau ? 6 : 12), largura: 'metade' },
          { nome: 'dac', rotulo: 'Dígito da conta', obrigatorio: true, largura: 'metade' },
          // Santander também escolhe (2026-12-29): convênio de Folha = 30; de Fornecedores = 20
          { nome: 'tipoPagamento', rotulo: 'Tipo de pagamento — crédito em conta', tipo: 'select', obrigatorio: true, largura: 'metade', opcoes: opcoesTipo,
            ajuda: itau ? 'Salários (30) só vale para crédito em conta no Itaú.'
              : codigo === '033' ? 'Convênio de Folha de Pagamento: 30. Convênio de Fornecedores: 20.' : 'Confirme com o banco o tipo contratado.' } as const,
          ...(temTed ? [{ nome: 'tipoPagamentoOutros', rotulo: 'Tipo de pagamento — TED/PIX', tipo: 'select', largura: 'metade',
            opcoes: opcoesTipo.filter((o) => o.valor !== '30'), ajuda: 'Padrão: 20 — Fornecedores.' } as const] : []),
          ...(temTed ? [{ nome: 'tarifaTed', rotulo: 'Tarifa de TED cobrada do cooperado (R$)', largura: 'metade', placeholder: '12,00',
            ajuda: 'Descontada do valor creditado em pagamentos por TED (outros bancos). Crédito no mesmo banco é isento.' } as const] : []),
          ...(itau ? [] : [{ nome: 'nsa', rotulo: 'Último número de arquivo (NSA) enviado', numerico: true, formatar: soDigitos(6), largura: 'metade',
            ajuda: codigo === '033' ? 'A próxima remessa usa este número + 1. No Santander, NSA de 1 a 10 é processado como teste (se contratado).'
              : 'A próxima remessa usa este número + 1. Para continuar a numeração do sistema anterior, informe o último NSA usado.' } as const]),
          { nome: 'endereco', rotulo: 'Endereço', largura: 'metade' }, { nome: 'numero', rotulo: 'Número', largura: 'metade' },
          { nome: 'complemento', rotulo: 'Complemento', largura: 'metade' }, { nome: 'cidade', rotulo: 'Cidade', largura: 'metade' },
          { nome: 'cep', rotulo: 'CEP', numerico: true, formatar: soDigitos(8), largura: 'metade' }, { nome: 'uf', rotulo: 'UF', largura: 'metade' },
        ],
        valoresIniciais: {
          cnpj: conta?.cnpj ?? '', razaoSocial: conta?.razao_social ?? '', convenio: conta?.convenio ?? '', agencia: conta?.agencia ?? '', agenciaDv: conta?.agencia_dv ?? '',
          conta: conta?.conta ?? '', dac: conta?.dac ?? '', tipoPagamento: conta?.tipo_pagamento ?? (itau ? '30' : '20'), tipoPagamentoOutros: conta?.tipo_pagamento_outros ?? '20',
          tarifaTed: conta?.tarifa_ted != null ? String(conta.tarifa_ted).replace('.', ',') : '12,00', nsa: conta?.nsa != null ? String(conta.nsa) : '',
          endereco: conta?.endereco ?? '', numero: conta?.numero ?? '', complemento: conta?.complemento ?? '', cidade: conta?.cidade ?? '', cep: conta?.cep ?? '', uf: conta?.uf ?? '',
        },
        rotuloConfirmar: 'Salvar',
        acao: async (v) => { await salvarContaPagadora(codigo, v); await carregarContas(); },
        sucesso: 'Conta pagadora salva.',
      });
    } catch (err) { showToast(err instanceof Error ? err.message : 'Erro ao carregar a conta pagadora.', 'error'); }
  };
  const importarRetorno = () => abrir({
    titulo: 'Importar retorno do banco',
    descricao: 'Envie o arquivo retorno (Itaú, Bradesco, Santander ou Sicredi) que o banco disponibiliza depois de processar a remessa. O banco é reconhecido pelo próprio arquivo. Pagamentos efetuados ficam "pagos", rejeitados voltam para correção e agendados continuam aguardando. Pode importar o mesmo arquivo de novo: o que já foi tratado é ignorado.',
    campos: [{ nome: 'arquivo', rotulo: 'Arquivo retorno (.ret ou .txt)', tipo: 'arquivo', aceitar: '.ret,.txt,.RET,.TXT', obrigatorio: true }],
    rotuloConfirmar: 'Importar',
    acao: async (v) => {
      // O servidor trata o que couber em cada chamada; repete enquanto houver itens restantes.
      let total: ResultadoRetornoPagamentos | null = null;
      for (let rodada = 0; rodada < 60; rodada++) {
        const r = await importarRetornoPagamentos(v.arquivo);
        total = total ? { ...r, pagos: total.pagos + r.pagos, rejeitados: total.rejeitados + r.rejeitados, avisos: [...new Set([...total.avisos, ...r.avisos])] } : r;
        if (!r.restantes || (r.pagos + r.rejeitados === 0)) break;
      }
      setRetorno(total);
    },
    sucesso: 'Retorno importado.',
  });

  const liberar = async (p: PagamentoCooperado) => {
    setOcupado(true);
    try {
      await liberarPagamentoCooperado(p.id);
      showToast(`${p.codigo} liberado. Agora pague e confirme, ou gere um lote.`, 'success');
      await carregar();
    } catch (err) {
      const e = err as ErroComDetalhes;
      if (e.pendencias?.length) {
        await carregar();
        setGuia({ pagamento: p, pendencias: e.pendencias });
      } else showToast(e.message, 'error');
    } finally { setOcupado(false); }
  };

  const fila = situacao ? todos.filter((p) => p.situacao === situacao) : todos;
  const liberados = fila.filter((p) => p.situacao === 'liberado');
  const selecionados = fila.filter((p) => marcados.has(p.id));
  const totalSelecionado = selecionados.reduce((s, p) => s + Number(p.valor_liquido), 0);
  const contagem = (s: string) => {
    const itens = todos.filter((p) => p.situacao === s);
    return { n: itens.length, total: itens.reduce((t, p) => t + Number(p.valor_liquido), 0) };
  };

  return (
    <>
      <div className="monitoramento-table-card">
        <div className="table-card-header">
          <div>
            <h3 className="table-card-title">Fila de pagamentos dos cooperados</h3>
            <p style={{ margin: '4px 0 0 0', fontSize: 13, color: '#64748b' }}>
              <strong>Como pagar:</strong> 1. Monte a fila · 2. Resolva as pendências · 3. Clique em Liberar · 4. Faça o pagamento no banco (individual ou por lote) · 5. Confirme como pago.
              O cooperado passa para a situação Pago só na confirmação.
            </p>
            <p style={{ margin: '4px 0 0 0', fontSize: 13, color: '#64748b' }}>
              Por padrão, o pagamento só é liberado com o recebimento do cliente confirmado (todas as cobranças dos processos de faturamento do cooperado pagas).
              Cooperados inativos, desligados ou bloqueados ficam retidos, sem perder valores. Exceções só para perfis autorizados, com justificativa.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input type="month" className="filter-input" value={competencia} onChange={(e) => setCompetencia(e.target.value)} />
            <button type="button" className="btn-primary-filter" disabled={ocupado} onClick={() => executar(async () => {
              const r = await montarFilaPagamentos(competencia);
              r.avisos.forEach((a) => showToast(a, 'warning'));
            }, 'Fila montada com os lançamentos pendentes.')}>Montar fila</button>
            <button type="button" className="btn-secondary-filter" disabled={ocupado} onClick={() => executar(() => atualizarPendenciasFila(competencia), 'Pendências atualizadas.')}>↻ Atualizar pendências</button>
          </div>
        </div>
        {meses !== null && (
          <div style={{ padding: '12px 24px', borderTop: '1px solid #f1f5f9' }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: '#334155', marginBottom: 8 }}>
              Meses com movimento <span style={{ fontWeight: 400, color: '#64748b' }}>· clique para abrir o mês</span>
            </div>
            {meses.length === 0 ? (
              <div style={{ fontSize: 13, color: '#92400e', background: '#fffbeb', border: '1px solid #fcd34d', borderRadius: 8, padding: '8px 12px' }}>
                Nenhum mês tem pagamentos a gerar. O caminho começa pela remuneração do mês: importe a remuneração em Benefícios → eSocial,
                depois confirme os lançamentos em Lançamentos de cooperados e volte aqui para montar a fila.
              </div>
            ) : (
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {meses.map((m) => {
                  const e = ETAPA_MES[m.etapa];
                  const ativo = m.competencia === competencia;
                  const detalhe = m.etapa === 'gerar_arquivo' ? `${m.pagamentos.liberado} liberado(s) · ${moeda(m.valor_liberado)}`
                    : m.etapa === 'resolver_pendencias' ? `${m.pagamentos.em_preparacao + m.pagamentos.retido + m.pagamentos.rejeitado} na fila`
                      : m.etapa === 'montar_fila' ? `${m.creditos_pendentes} cooperado(s) · ${moeda(m.valor_creditos_pendentes)}`
                        : m.etapa === 'gerar_lancamentos' ? `${m.remuneracoes} remuneração(ões)`
                          : m.etapa === 'aguardando_banco' ? `${m.pagamentos.em_lote} em lote` : `${m.pagamentos.pago} pago(s)`;
                  return (
                    <button key={m.competencia} type="button" title={e.passo} onClick={() => setCompetencia(m.competencia)}
                      style={{ textAlign: 'left', cursor: 'pointer', borderRadius: 8, padding: '6px 10px', background: e.fundo, color: e.cor,
                        border: `${ativo ? 2 : 1}px solid ${ativo ? e.cor : e.borda}`, fontSize: 12, lineHeight: 1.35 }}>
                      <strong style={{ fontSize: 13 }}>{nomeMes(m.competencia)}</strong><br />{m.rotulo}<br /><span style={{ opacity: 0.85 }}>{detalhe}</span>
                    </button>
                  );
                })}
              </div>
            )}
            {(() => {
              const atual = meses.find((m) => m.competencia === competencia);
              if (!atual) {
                return meses.length > 0 && (
                  <div style={{ marginTop: 8, fontSize: 13, color: '#64748b' }}>
                    {nomeMes(competencia)} não tem remuneração importada, lançamentos nem pagamentos. Escolha um dos meses acima.
                  </div>
                );
              }
              const e = ETAPA_MES[atual.etapa];
              return (
                <div style={{ marginTop: 8, fontSize: 13, color: e.cor }}>
                  <strong>{nomeMes(atual.competencia)}:</strong> {e.passo}
                  {e.aba && abasVisiveis.includes(e.aba[0]) && <> <button type="button" className="btn-action-view" onClick={() => onIrPara(e.aba![0])}>{e.aba[1]}</button></>}
                </div>
              );
            })()}
          </div>
        )}
        {todos.length > 0 && (
          <div style={{ padding: '10px 24px', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className={situacao === '' ? 'btn-primary-filter' : 'btn-secondary-filter'} onClick={() => setSituacao('')}>Todos ({todos.length})</button>
            {Object.entries(SITUACAO).filter(([k]) => contagem(k).n > 0).map(([k, [rotulo]]) => (
              <button key={k} type="button" className={situacao === k ? 'btn-primary-filter' : 'btn-secondary-filter'} onClick={() => setSituacao(situacao === k ? '' : k)}>
                {rotulo} ({contagem(k).n} · {moeda(contagem(k).total)})
              </button>
            ))}
          </div>
        )}
        {liberados.length > 0 && (
          <div style={{ padding: '10px 24px', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', background: '#f8fafc' }}>
            <label style={{ fontSize: 13, display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="checkbox" checked={selecionados.length === liberados.length} onChange={(e) => setMarcados(new Set(e.target.checked ? liberados.map((p) => p.id) : []))} /> Todos os liberados
            </label>
            <span style={{ fontSize: 13 }}>{marcados.size} selecionado(s) · {moeda(totalSelecionado)}</span>
            <button type="button" className="btn-action-view" disabled={ocupado || marcados.size === 0} onClick={() => abrir({
              titulo: `Marcar ${marcados.size} pagamento(s) como pago(s)`,
              descricao: `Use quando o pagamento já foi feito no banco, fora de lote. Total: ${moeda(totalSelecionado)}. Para anexar o comprovante, use "Confirmar pago" em cada cooperado.`,
              campos: [{ nome: 'dataPagamento', rotulo: 'Data do pagamento', tipo: 'data', obrigatorio: true }, { nome: 'motivo', rotulo: 'Observação', tipo: 'textarea' }],
              valoresIniciais: { dataPagamento: dataLocalISO() },
              acao: (v) => confirmarPagamentosCooperados({ ids: [...marcados], dataPagamento: v.dataPagamento, motivo: v.motivo }), sucesso: 'Pagamentos confirmados.',
            })}>Marcar como pagos</button>
            <button type="button" className="btn-save-ajuste" disabled={ocupado || marcados.size === 0} onClick={() => abrir({
              titulo: 'Gerar lote de pagamento',
              descricao: 'Com a conta pagadora do banco cadastrada, gera o arquivo de remessa CNAB 240 para enviar pelo internet banking: Itaú (crédito em conta, TED, PIX), Bradesco (crédito em conta, TED), Santander (crédito em conta — folha) e Sicredi (crédito em conta, TED, PIX). Sem conta cadastrada ou em outro banco: planilha de conferência (CSV). Em TED, a tarifa cadastrada na conta pagadora é descontada do valor creditado. Gerar o lote não conclui os pagamentos: eles ficam pagos com o retorno do banco ou a confirmação de cada item.',
              campos: [
                { nome: 'modalidade', rotulo: 'Modalidade', tipo: 'select', obrigatorio: true, opcoes: MODALIDADES },
                { nome: 'bancoCodigo', rotulo: 'Banco pagador', tipo: 'select', obrigatorio: true,
                  opcoes: [{ valor: '341', rotulo: '341 — Itaú' }, { valor: '237', rotulo: '237 — Bradesco' }, { valor: '033', rotulo: '033 — Santander' }, { valor: '748', rotulo: '748 — Sicredi' }],
                  ajuda: 'Conta da cooperativa que será debitada. Crédito em conta exige favorecido com conta no mesmo banco.' },
                { nome: 'dataPagamento', rotulo: 'Data do pagamento', tipo: 'data', obrigatorio: true },
              ],
              valoresIniciais: { modalidade: 'pix', bancoCodigo: '341', dataPagamento: dataLocalISO() },
              acao: async (v) => {
                const r = await criarLotePagamento({ modalidade: v.modalidade, bancoCodigo: v.bancoCodigo || undefined, pagamentoIds: [...marcados], dataPagamento: v.dataPagamento });
                if (r.aviso) showToast(r.aviso, 'warning');
                else showToast(`Remessa ${r.arquivo}${r.nsa ? ` (NSA ${r.nsa})` : ''} gerada${r.tarifaTed ? `; tarifa de TED de R$ ${r.tarifaTed.toFixed(2).replace('.', ',')} descontada de cada pagamento` : ''}.`, 'success');
              },
              sucesso: 'Lote gerado.',
            })}>Gerar lote</button>
          </div>
        )}
        <div className="table-responsive">
          <table className="monitoramento-table" style={{ fontSize: 12 }}>
            <thead><tr><th /><th>Pagamento</th><th>Cooperado</th><th>Dados bancários</th><th style={{ textAlign: 'right' }}>Créditos</th><th style={{ textAlign: 'right' }}>Descontos</th><th style={{ textAlign: 'right' }}>Líquido</th><th>Situação / pendências</th><th /></tr></thead>
            <tbody>
              {fila.length === 0 ? <tr><td colSpan={9} style={{ textAlign: 'center', padding: 24, color: '#94a3b8' }}>Nenhum pagamento nesta competência. Veja acima, em "Meses com movimento", quais meses têm o que gerar.</td></tr>
                : fila.map((p) => (
                  <tr key={p.id} style={{ background: detalhe?.pagamento.id === p.id ? '#f0fdf4' : undefined }}>
                    <td>{p.situacao === 'liberado' && <input type="checkbox" checked={marcados.has(p.id)} onChange={() => { const s = new Set(marcados); if (s.has(p.id)) s.delete(p.id); else s.add(p.id); setMarcados(s); }} />}</td>
                    <td><button type="button" style={{ border: 'none', background: 'none', color: '#2563eb', cursor: 'pointer', padding: 0, fontWeight: 600 }}
                      onClick={async () => setDetalhe(detalhe?.pagamento.id === p.id ? null : await obterPagamentoCooperado(p.id))}>{p.codigo}</button>
                      <div style={{ color: '#64748b' }}>{p.tipo === 'adiantamento' ? 'Adiantamento' : 'Repasse'}</div></td>
                    <td><strong>{p.cooperado_nome}</strong>{p.matricula && <div style={{ color: '#64748b' }}>Mat. {p.matricula}</div>}</td>
                    <td>{p.conta ? `${p.codigo_banco ?? ''} ag ${p.agencia} cc ${p.conta}-${p.digito ?? ''}` : ''}{p.chave_pix && <div>PIX {p.tipo_pix}: {p.chave_pix}</div>}{!p.conta && !p.chave_pix && <span style={{ color: '#b91c1c' }}>Não cadastrados</span>}
                      {p.solicitacao_em && <div style={{ color: '#92400e' }}>Solicitados ao setor de Benefícios em {formatarDataBR(p.solicitacao_em)} ({p.solicitacao_por_nome})</div>}
                      {SITUACOES_ABERTAS.includes(p.situacao) && (
                        <div style={{ marginTop: 4 }}>
                          <button type="button" className="btn-action-edit" disabled={ocupado} onClick={() => corrigirDados(p)}>Corrigir</button>{' '}
                          {!p.solicitacao_em && p.pendencias.some((x) => PENDENCIAS_BANCARIAS.includes(x.codigo)) && <button type="button" className="btn-action-obs" disabled={ocupado} onClick={() => solicitarDados(p)}>Solicitar ao setor</button>}
                        </div>
                      )}
                      {p.situacao === 'liberado' && <div style={{ color: '#64748b' }}>Para alterar, desfaça a liberação.</div>}
                    </td>
                    <td style={{ textAlign: 'right' }}>{moeda(p.valor_creditos)}</td>
                    <td style={{ textAlign: 'right' }}>{moeda(p.valor_debitos)}</td>
                    <td style={{ textAlign: 'right' }}><strong>{moeda(p.valor_liquido)}</strong></td>
                    <td style={{ maxWidth: 300 }}>
                      <Badge s={p.situacao} />
                      {p.excecao ? <div style={{ color: '#b45309' }}>Exceção: {p.excecao_motivo} ({p.excecao_por_nome})</div> : null}
                      {p.motivo_situacao && <div style={{ color: '#64748b' }}>{p.motivo_situacao}</div>}
                      {['em_preparacao', 'retido', 'rejeitado'].includes(p.situacao) && p.pendencias.map((x) => (
                        <div key={x.codigo} style={{ color: x.excepcionavel ? '#92400e' : '#b91c1c' }}>• {x.descricao}</div>
                      ))}
                      {p.situacao === 'liberado' && <div style={{ color: '#64748b' }}>Pronto para pagar: pague no banco e confirme, ou selecione para gerar lote.</div>}
                      {p.situacao === 'em_lote' && <div style={{ color: '#64748b' }}>Confirme "Pago" ou "Rejeitado" no lote, abaixo.</div>}
                      {p.data_pagamento && <div style={{ color: '#64748b' }}>Pago em {formatarDataBR(p.data_pagamento)} ({p.confirmado_por_nome})</div>}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {['em_preparacao', 'retido', 'rejeitado'].includes(p.situacao) && <button type="button" className="btn-action-view" disabled={ocupado} onClick={() => liberar(p)}>Liberar</button>}{' '}
                      {p.situacao === 'liberado' && (
                        <>
                          <button type="button" className="btn-action-view" disabled={ocupado} onClick={() => abrir({
                            titulo: `Confirmar pagamento ${p.codigo}`, descricao: `Pagamento feito fora de lote (ex.: PIX manual). Valor ${moeda(p.valor_liquido)}.`,
                            campos: [
                              { nome: 'dataPagamento', rotulo: 'Data do pagamento', tipo: 'data', obrigatorio: true },
                              { nome: 'comprovante', rotulo: 'Comprovante', tipo: 'arquivo', aceitar: '.pdf,.png,.jpg,.jpeg' },
                              { nome: 'motivo', rotulo: 'Observação', tipo: 'textarea' },
                            ],
                            valoresIniciais: { dataPagamento: dataLocalISO() },
                            acao: (v) => confirmarPagamentoCooperado(p.id, { ...v, comprovante: v.comprovante || undefined }), sucesso: 'Pagamento confirmado.',
                          })}>Confirmar pago</button>{' '}
                          <button type="button" className="btn-action-edit" disabled={ocupado} onClick={() => pedirMotivo(`Desfazer liberação de ${p.codigo}`, (m) => desfazerLiberacao(p.id, m), 'Liberação desfeita.')}>Desfazer</button>{' '}
                        </>
                      )}
                      {['em_preparacao', 'liberado', 'retido', 'rejeitado'].includes(p.situacao) && (
                        <button type="button" className="btn-action-obs" disabled={ocupado} onClick={() => pedirMotivo(`Cancelar ${p.codigo}`, (m) => cancelarPagamentoCooperado(p.id, m), 'Pagamento cancelado.',
                          p.tipo === 'repasse' ? 'Os lançamentos voltam a ficar pendentes para um próximo pagamento.' : 'O adiantamento e a compensação dele são cancelados.')}>Cancelar</button>
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        {detalhe && (
          <div style={{ padding: '14px 24px', borderTop: '2px solid #e2e8f0' }}>
            <h4 style={{ margin: '0 0 6px' }}>{detalhe.pagamento.codigo} — {detalhe.pagamento.cooperado_nome}</h4>
            {detalhe.pagamento.processos_vinculados.length > 0 && (
              <div style={{ fontSize: 12, color: '#64748b' }}>Processos vinculados: {detalhe.pagamento.processos_vinculados.map((x) => `${x.codigo} [${x.cobrancas.join(', ') || 'sem cobranças'}]`).join(' · ')}</div>
            )}
            <table className="monitoramento-table" style={{ fontSize: 12, marginTop: 6 }}>
              <thead><tr><th>Competência</th><th>Descrição</th><th>Origem</th><th style={{ textAlign: 'right' }}>Crédito</th><th style={{ textAlign: 'right' }}>Débito</th><th>Situação</th><th /></tr></thead>
              <tbody>
                {detalhe.lancamentos.map((l) => (
                  <tr key={l.id}>
                    <td>{l.competencia}</td><td>{l.descricao}</td><td>{l.origem}</td>
                    <td style={{ textAlign: 'right' }}>{l.tipo === 'credito' ? moeda(l.valor) : ''}</td>
                    <td style={{ textAlign: 'right' }}>{l.tipo === 'debito' ? moeda(l.valor) : ''}</td>
                    <td>{l.situacao}</td>
                    <td>{l.tipo === 'debito' && l.situacao === 'reservado' && ['em_preparacao', 'retido', 'rejeitado'].includes(detalhe.pagamento.situacao) && (
                      <button type="button" className="btn-action-edit" onClick={() => abrir({
                        titulo: 'Adiar este desconto', descricao: 'O desconto sai deste pagamento e volta a ficar pendente a partir da competência informada.',
                        campos: [{ nome: 'compensarAPartir', rotulo: 'Descontar a partir de (AAAA-MM)', obrigatorio: true }, { nome: 'motivo', rotulo: 'Motivo', tipo: 'textarea', obrigatorio: true }],
                        acao: (v) => adiarCompensacao(l.id, v.compensarAPartir, v.motivo), sucesso: 'Desconto adiado.',
                      })}>Adiar</button>
                    )}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <details style={{ marginTop: 8, fontSize: 12 }}>
              <summary>Histórico ({detalhe.historico.length})</summary>
              {detalhe.historico.map((h) => (
                <div key={h.id}>{new Date(h.criado_em.replace(' ', 'T')).toLocaleString('pt-BR')} · <strong>{h.usuario_nome}</strong> · {h.acao}{h.motivo ? ` · ${h.motivo}` : ''}</div>
              ))}
            </details>
          </div>
        )}
      </div>

      <div className="monitoramento-table-card">
        <div className="table-card-header">
          <div>
            <h3 className="table-card-title">Lotes de pagamento / remessas</h3>
            <p style={{ margin: '4px 0 0 0', fontSize: 13, color: '#64748b' }}>
              Remessa CNAB 240 e leitura automática do retorno: Itaú, Bradesco, Santander e Sicredi. O arquivo é baixado aqui e enviado pelo internet banking.
              Cada pagamento só fica "pago" com o retorno do banco ou a confirmação do item. Um pagamento não pode estar em dois lotes ativos.
            </p>
            {contasBancos.filter((c) => c.problemas.length > 0).map((c) => (
              <p key={c.banco.codigo} style={{ margin: '4px 0 0 0', fontSize: 12, color: '#92400e' }}>
                {c.banco.rotulo}: conta pagadora incompleta ({c.problemas.join(' ')}). Até ser cadastrada, lotes deste banco geram a planilha de conferência.
              </p>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {contasBancos.map((c) => (
              <button key={c.banco.codigo} type="button" className="btn-action-edit" disabled={ocupado} onClick={() => editarConta(c.banco.codigo)}
                title={c.problemas.length ? `Incompleta: ${c.problemas.join(' ')}` : 'Conta pagadora cadastrada'}>
                Conta {c.banco.rotulo.split(' (')[0]} {c.problemas.length ? '⚠' : '✓'}
              </button>
            ))}
            <button type="button" className="btn-action-view" disabled={ocupado} onClick={importarRetorno}>Importar retorno do banco</button>
          </div>
        </div>
        {retorno && (
          <div style={{ margin: '0 24px 12px', padding: 12, borderRadius: 8, border: '1px solid #bbf7d0', background: '#f0fdf4', fontSize: 13 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <strong>Retorno {retorno.arquivo}: {retorno.total} pagamento(s) no arquivo</strong>
              <button type="button" style={{ border: 'none', background: 'none', cursor: 'pointer' }} onClick={() => setRetorno(null)} aria-label="Fechar">✕</button>
            </div>
            <div>✓ {retorno.pagos} pago(s) · ✗ {retorno.rejeitados} rejeitado(s) · ⏳ {retorno.agendados} agendado(s) · {retorno.jaTratados} já tratado(s){retorno.naoEncontrados ? ` · ${retorno.naoEncontrados} não encontrado(s)` : ''}{retorno.restantes ? ` · ${retorno.restantes} restante(s): importe o arquivo de novo` : ''}</div>
            {retorno.avisos.length > 0 && <ul style={{ margin: '6px 0 0 18px', color: '#92400e' }}>{retorno.avisos.map((a) => <li key={a}>{a}</li>)}</ul>}
          </div>
        )}
        <div className="table-responsive">
          <table className="monitoramento-table" style={{ fontSize: 12 }}>
            <thead><tr><th>Lote</th><th>Modalidade</th><th>Arquivo</th><th style={{ textAlign: 'right' }}>Itens</th><th style={{ textAlign: 'right' }}>Total</th><th>Situação</th><th /></tr></thead>
            <tbody>
              {lotes.length === 0 ? <tr><td colSpan={7} style={{ textAlign: 'center', padding: 20, color: '#94a3b8' }}>Nenhum lote gerado.</td></tr>
                : lotes.map((l) => (
                  <React.Fragment key={l.id}>
                    <tr style={{ background: loteAberto?.lote.id === l.id ? '#f0fdf4' : undefined }}>
                      <td><button type="button" style={{ border: 'none', background: 'none', color: '#2563eb', cursor: 'pointer', padding: 0, fontWeight: 600 }}
                        onClick={async () => setLoteAberto(loteAberto?.lote.id === l.id ? null : await obterLotePagamento(l.id))}>{l.codigo}</button>
                        <div style={{ color: '#64748b' }}>{new Date(l.gerado_em.replace(' ', 'T')).toLocaleString('pt-BR')} · {l.gerado_por_nome}</div></td>
                      <td>{MODALIDADES.find((m) => m.valor === l.modalidade)?.rotulo}{l.banco_codigo ? ` · ${l.banco_codigo}` : ''}{l.data_pagamento && <div style={{ color: '#64748b' }}>Pagar em {formatarDataBR(l.data_pagamento)}</div>}</td>
                      <td>{l.leiaute === 'conferencia_csv' ? 'Planilha de conferência' : `Remessa ${l.leiaute}`}{l.documento_id && (
                        <button type="button" style={{ marginLeft: 6, border: 'none', background: 'none', color: '#2563eb', cursor: 'pointer' }}
                          onClick={() => baixarDocumentoFinanceiro(l.documento_id!, `${l.codigo}${l.leiaute === 'conferencia_csv' ? '-conferencia.csv' : '.rem'}`).catch((e) => showToast(e?.message || 'Erro.', 'error'))}>⬇</button>
                      )}</td>
                      <td style={{ textAlign: 'right' }}>{l.total_itens}{Number(l.itens_rejeitados) ? ` (${l.itens_rejeitados} rejeitado)` : ''}</td>
                      <td style={{ textAlign: 'right' }}>{moeda(l.valor_total)}</td>
                      <td>{{ gerado: 'Gerado', enviado: `Enviado (${l.enviado_por_nome ?? ''})`, processado: 'Processado', cancelado: `Cancelado: ${l.motivo_cancelamento ?? ''}` }[l.situacao] ?? l.situacao}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {l.situacao === 'gerado' && <button type="button" className="btn-action-view" disabled={ocupado} onClick={() => executar(() => marcarLoteEnviado(l.id), 'Envio registrado.')}>Marcar enviado</button>}{' '}
                        {['gerado', 'enviado'].includes(l.situacao) && !Number(l.itens_confirmados) && !Number(l.itens_rejeitados) && (
                          <button type="button" className="btn-action-obs" disabled={ocupado} onClick={() => pedirMotivo(`Cancelar ${l.codigo}`, (m) => cancelarLotePagamento(l.id, m), 'Lote cancelado.',
                            l.situacao === 'enviado' ? 'O lote já foi enviado: confirme no banco que nenhum pagamento foi efetuado.' : 'Os pagamentos voltam para "liberado".')}>Cancelar</button>
                        )}
                      </td>
                    </tr>
                    {loteAberto?.lote.id === l.id && (
                      <tr><td colSpan={7} style={{ background: '#f8fafc', padding: 0 }}>
                        <table className="monitoramento-table" style={{ fontSize: 12, margin: 0 }}>
                          <tbody>
                            {loteAberto.itens.map((i) => (
                              <tr key={i.id}>
                                <td>{i.pagamento_codigo}</td><td>{i.cooperado_nome}</td>
                                <td>{l.modalidade === 'pix' ? `PIX ${i.favorecido.tipo_pix}: ${i.favorecido.chave_pix}` : `${i.favorecido.codigo_banco} ag ${i.favorecido.agencia} cc ${i.favorecido.conta}-${i.favorecido.digito}`}</td>
                                <td style={{ textAlign: 'right' }}>{moeda(i.valor)}{Number(i.tarifa || 0) > 0 && <div style={{ color: '#64748b' }}>tarifa TED {moeda(i.tarifa!)}</div>}</td>
                                <td>{i.situacao}{i.ocorrencia_descricao && ` — ${i.ocorrencia_codigo ? `${i.ocorrencia_codigo} ` : ''}${i.ocorrencia_descricao}`}</td>
                                <td style={{ whiteSpace: 'nowrap' }}>{i.situacao === 'incluido' && l.situacao !== 'cancelado' && (
                                  <>
                                    <button type="button" className="btn-action-view" onClick={() => abrir({
                                      titulo: `Confirmar pagamento de ${i.cooperado_nome}`,
                                      campos: [
                                        { nome: 'dataPagamento', rotulo: 'Data do pagamento', tipo: 'data', obrigatorio: true },
                                        { nome: 'codigo', rotulo: 'Código da ocorrência (retorno)', largura: 'metade' },
                                        { nome: 'descricao', rotulo: 'Observação', largura: 'metade' },
                                        { nome: 'comprovante', rotulo: 'Comprovante', tipo: 'arquivo', aceitar: '.pdf,.png,.jpg,.jpeg' },
                                      ],
                                      acao: (v) => registrarOcorrenciaLote(i.id, { situacao: 'confirmado', ...v, comprovante: v.comprovante || undefined }), sucesso: 'Pagamento confirmado.',
                                    })}>Pago</button>{' '}
                                    <button type="button" className="btn-action-obs" onClick={() => abrir({
                                      titulo: `Rejeição do banco — ${i.cooperado_nome}`, descricao: 'O pagamento volta para correção (ex.: dados bancários) e precisa ser liberado de novo.',
                                      campos: [{ nome: 'codigo', rotulo: 'Código da ocorrência' }, { nome: 'descricao', rotulo: 'Motivo da rejeição', tipo: 'textarea', obrigatorio: true }],
                                      acao: (v) => registrarOcorrenciaLote(i.id, { situacao: 'rejeitado', ...v }), sucesso: 'Rejeição registrada.',
                                    })}>Rejeitado</button>
                                  </>
                                )}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </td></tr>
                    )}
                  </React.Fragment>
                ))}
            </tbody>
          </table>
        </div>
      </div>
      {modal && <ModalFormulario {...modal} />}
      {guia && (
        <div className="modal-overlay-custom" onClick={() => setGuia(null)}>
          <div className="modal-dialog-custom" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 640 }}>
            <div className="modal-dialog-header">
              <h3>{guia.pagamento.codigo} ainda não pode ser liberado</h3>
              <button type="button" className="modal-close-btn" onClick={() => setGuia(null)} aria-label="Fechar">✕</button>
            </div>
            <div className="modal-dialog-body" style={{ maxHeight: '65vh', overflowY: 'auto', fontSize: 13 }}>
              <p style={{ margin: 0 }}><strong>{guia.pagamento.cooperado_nome}</strong> · líquido {moeda(guia.pagamento.valor_liquido)}. Resolva o que falta:</p>
              {guia.pendencias.map((x) => {
                const caminho = CAMINHO_PENDENCIA[x.codigo];
                return (
                  <div key={x.codigo} style={{ padding: 12, borderRadius: 8, border: `1px solid ${x.excepcionavel ? '#fde68a' : '#fecaca'}`, background: x.excepcionavel ? '#fffbeb' : '#fef2f2' }}>
                    <strong>{x.descricao}</strong>
                    {caminho && <div style={{ marginTop: 4, color: '#475569' }}>{caminho.como}</div>}
                    <div style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {PENDENCIAS_BANCARIAS.includes(x.codigo) && <button type="button" className="btn-action-edit" onClick={() => corrigirDados(guia.pagamento)}>Corrigir dados bancários</button>}
                      {PENDENCIAS_BANCARIAS.includes(x.codigo) && (guia.pagamento.solicitacao_em
                        ? <span style={{ color: '#92400e' }}>Solicitação enviada em {formatarDataBR(guia.pagamento.solicitacao_em)} ({guia.pagamento.solicitacao_por_nome}).</span>
                        : <button type="button" className="btn-action-obs" onClick={() => solicitarDados(guia.pagamento)}>Solicitar ao setor responsável</button>)}
                      {caminho?.aba && abasVisiveis.includes(caminho.aba[0]) && <button type="button" className="btn-action-view" onClick={() => { setGuia(null); onIrPara(caminho.aba![0]); }}>{caminho.aba[1]}</button>}
                    </div>
                  </div>
                );
              })}
              {guia.pendencias.every((x) => x.excepcionavel) && (podeExcecao
                ? <p style={{ margin: 0 }}>Se o pagamento precisa sair antes disso, você pode liberar por exceção, com justificativa.</p>
                : <p style={{ margin: 0, color: '#64748b' }}>A liberação por exceção é feita pelo Administrador ou por usuário com essa permissão em Permissões e Grupos.</p>)}
            </div>
            <div className="modal-dialog-footer">
              <button type="button" className="btn-cancel" onClick={() => setGuia(null)}>Fechar</button>
              {podeExcecao && guia.pendencias.every((x) => x.excepcionavel) && <button type="button" className="btn-save-ajuste" onClick={() => liberarExcecao(guia.pagamento, guia.pendencias)}>Liberar por exceção</button>}
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default FilaPagamentos;
