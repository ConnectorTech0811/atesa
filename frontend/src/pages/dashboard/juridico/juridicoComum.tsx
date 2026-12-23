import React, { useEffect, useRef, useState } from 'react';
import { dataLocalISO, formatarDataBR, formatarMoeda } from '../../../utils/formatters';
import { lerArquivoBase64 } from '../../../api/financeiroApi';
import {
  Andamento, CooperadoBusca, DocumentoJuridico, EntidadeJuridico, OpcoesJuridico, Prazo,
  adicionarAndamento, anexarDocumentoJuridico, baixarDocumentoJuridico, buscarCooperadosJuridico, mudarStatusPrazo, obterOpcoesJuridico, salvarPrazo,
} from '../../../api/juridicoApi';
import ModalFormulario, { CampoFormulario } from '../financeiro/ModalFormulario';
import { usePermissoes } from '../../../auth/PermissoesContext';
import { AssinaturaEletronica, enviarContratoParaAssinatura, listarAssinaturasContratos } from '../../../api/assinaturaApi';
import { AcoesEnvio, BadgeEnvio, emAndamento, textoSignatarios, useSituacaoD4sign } from '../assinaturaD4signComum';

// Formatos que a D4Sign aceita (2026-12-23)
const ASSINAVEL = /\.(pdf|docx?|jpe?g|png)$/i;

export type PropsModal = React.ComponentProps<typeof ModalFormulario>;

export const moeda = (v: string | number | null | undefined) => (v === null || v === undefined || v === '' ? '—' : formatarMoeda(Number(v)));
export const data = (v: string | null | undefined) => (v ? formatarDataBR(v) : '—');
export const dataHora = (v: string | null | undefined) => (v ? new Date(v.replace(' ', 'T')).toLocaleString('pt-BR') : '—');
export const opcoesDe = (dominio: Record<string, string> | undefined) => Object.entries(dominio ?? {}).map(([valor, rotulo]) => ({ valor, rotulo }));
/** Valor em reais vindo do banco ("1234.50") para o formulário ("1.234,50"). */
export const valorForm = (v: string | number | null | undefined) =>
  v === null || v === undefined || v === '' ? '' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Cores das situações (classes de Monitoramento.css)
const CLASSE: Record<string, string> = {
  ativo: 'badge-ativo', suspenso: 'badge-pendente', acordo: 'badge-em-atividade', encerrado: 'badge-inativo', arquivado: 'badge-inativo',
  pendente: 'badge-pendente', cumprido: 'badge-em-atividade', cancelado: 'badge-inativo',
  minuta: 'badge-pendente', vigente: 'badge-em-atividade', em_renovacao: 'badge-pendente', rescindido: 'badge-inativo',
  aberta: 'badge-divergente', em_analise: 'badge-pendente', respondida: 'badge-ativo', encerrada: 'badge-inativo',
  provavel: 'badge-divergente', possivel: 'badge-pendente', remoto: 'badge-em-atividade',
};
export const Badge: React.FC<{ valor: string | null | undefined; rotulos?: Record<string, string> }> = ({ valor, rotulos }) =>
  valor ? <span className={`badge-status ${CLASSE[valor] ?? 'badge-ativo'}`}><span className="badge-status-dot" />{rotulos?.[valor] ?? valor}</span> : <>—</>;

/** Dias até a data: "vencido há 3 dias", "hoje", "em 5 dias". */
export function Prazorelativo({ dias, concluido }: { dias: number | null | undefined; concluido?: boolean }) {
  if (dias === null || dias === undefined || concluido) return null;
  const n = Number(dias);
  const cor = n < 0 ? '#b91c1c' : n <= 3 ? '#b45309' : '#64748b';
  const texto = n < 0 ? `vencido há ${-n} dia(s)` : n === 0 ? 'hoje' : `em ${n} dia(s)`;
  return <small style={{ color: cor, fontWeight: n <= 3 ? 600 : 400, marginLeft: 6 }}>{texto}</small>;
}

let opcoesEmCache: Promise<OpcoesJuridico> | null = null;
export function useOpcoesJuridico(): OpcoesJuridico | null {
  const [opcoes, setOpcoes] = useState<OpcoesJuridico | null>(null);
  useEffect(() => {
    if (!opcoesEmCache) opcoesEmCache = obterOpcoesJuridico().catch((e) => { opcoesEmCache = null; throw e; });
    opcoesEmCache.then(setOpcoes).catch(() => setOpcoes(null));
  }, []);
  return opcoes;
}

/** Busca de cooperado por nome, matrícula ou CPF. */
export const BuscaCooperado: React.FC<{
  selecionado: { id: number; nome: string } | null;
  onSelecionar: (c: CooperadoBusca | null) => void;
  placeholder?: string;
}> = ({ selecionado, onSelecionar, placeholder }) => {
  const [termo, setTermo] = useState('');
  const [resultados, setResultados] = useState<CooperadoBusca[]>([]);
  const [buscando, setBuscando] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    if (termo.trim().length < 2) { setResultados([]); return; }
    const atual = ++seq.current;
    const t = setTimeout(async () => {
      setBuscando(true);
      try {
        const r = await buscarCooperadosJuridico(termo.trim());
        if (atual === seq.current) setResultados(r);
      } catch { if (atual === seq.current) setResultados([]); }
      finally { if (atual === seq.current) setBuscando(false); }
    }, 300);
    return () => clearTimeout(t);
  }, [termo]);

  if (selecionado) {
    return (
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 10px', border: '1px solid #cbd5e1', borderRadius: 8, background: '#f8fafc' }}>
        <span style={{ flex: 1 }}>{selecionado.nome}</span>
        <button type="button" className="btn-action-obs" onClick={() => onSelecionar(null)}>Trocar</button>
      </div>
    );
  }
  return (
    <div style={{ position: 'relative' }}>
      <input type="text" value={termo} onChange={(e) => setTermo(e.target.value)} placeholder={placeholder ?? 'Nome, matrícula ou CPF (mín. 2 letras)'} />
      {(resultados.length > 0 || buscando) && (
        <div style={{ position: 'absolute', zIndex: 20, left: 0, right: 0, top: '100%', background: '#fff', border: '1px solid #cbd5e1', borderRadius: 8, maxHeight: 240, overflowY: 'auto', boxShadow: '0 6px 16px rgba(0,0,0,.08)' }}>
          {buscando && <div style={{ padding: 8, color: '#94a3b8', fontSize: 13 }}>Buscando...</div>}
          {resultados.map((c) => (
            <button key={c.id} type="button" onClick={() => { onSelecionar(c); setTermo(''); setResultados([]); }}
              style={{ display: 'block', width: '100%', textAlign: 'left', padding: '8px 10px', border: 'none', borderBottom: '1px solid #f1f5f9', background: 'none', cursor: 'pointer' }}>
              <strong>{c.nome}</strong>
              <div style={{ fontSize: 12, color: '#64748b' }}>
                Mat. {c.matricula ?? '—'} · {c.cooperativa ?? ''}{c.inativado_em ? ' · inativo' : ''}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

/** Campo de formulário com a busca de cooperado (grava candidato_id e o nome para exibição). */
export const campoCooperado = (rotulo = 'Cooperado envolvido'): CampoFormulario => ({
  nome: 'candidato_id',
  rotulo,
  tipo: 'personalizado',
  ajuda: 'Opcional. Vincula o registro ao dossiê do cooperado.',
  renderizar: (v, definir) => (
    <BuscaCooperado
      selecionado={v.candidato_id ? { id: v.candidato_id, nome: v.cooperado_nome ?? `#${v.candidato_id}` } : null}
      onSelecionar={(c) => { definir('candidato_id', c?.id ?? null); definir('cooperado_nome', c?.nome ?? null); }}
    />
  ),
});

export const campoEmpresa = (opcoes: OpcoesJuridico | null, obrigatorio = false, rotulo = 'Cliente'): CampoFormulario => ({
  nome: 'empresa_id', rotulo, tipo: 'select', obrigatorio,
  opcoes: (opcoes?.empresas ?? []).map((e) => ({ valor: e.id, rotulo: e.nome_empresa })),
});

/** Formulário de prazo/audiência (novo ou edição), já vinculado ao registro informado. */
export function modalPrazo(
  opcoes: OpcoesJuridico | null,
  vinculo: { processo_id?: number; contrato_id?: number; ocorrencia_id?: number },
  aoSalvar: () => Promise<unknown> | void,
  fechar: () => void,
  prazo?: Prazo,
): PropsModal {
  return {
    titulo: prazo ? 'Alterar prazo' : 'Novo prazo ou audiência',
    campos: [
      { nome: 'tipo', rotulo: 'Tipo', tipo: 'select', obrigatorio: true, opcoes: opcoesDe(opcoes?.tiposPrazo), largura: 'metade' },
      { nome: 'data_limite', rotulo: 'Data', tipo: 'data', obrigatorio: true, largura: 'metade' },
      { nome: 'titulo', rotulo: 'Descrição', obrigatorio: true, placeholder: 'Ex.: Contestação, Audiência de instrução, Responder notificação' },
      { nome: 'hora', rotulo: 'Hora', placeholder: 'HH:MM', largura: 'metade' },
      { nome: 'responsavel', rotulo: 'Responsável', largura: 'metade' },
      { nome: 'local', rotulo: 'Local / link', placeholder: 'Fórum, sala ou link da audiência' },
      { nome: 'observacao', rotulo: 'Observação', tipo: 'textarea' },
    ],
    valoresIniciais: prazo
      ? { tipo: prazo.tipo, data_limite: prazo.data_limite, titulo: prazo.titulo, hora: prazo.hora ?? '', responsavel: prazo.responsavel ?? '', local: prazo.local ?? '', observacao: prazo.observacao ?? '' }
      : { tipo: 'prazo' },
    rotuloConfirmar: 'Salvar prazo',
    onConfirmar: async (v) => { await salvarPrazo({ ...v, ...vinculo }, prazo?.id); await aoSalvar(); },
    onClose: fechar,
  };
}

/** Tabela de prazos com as ações de cumprir, cancelar, reabrir e alterar. */
export const TabelaPrazos: React.FC<{
  prazos: Prazo[];
  opcoes: OpcoesJuridico | null;
  setModal: (m: PropsModal | null) => void;
  onAlterado: () => Promise<unknown> | void;
  mostrarOrigem?: boolean;
  onErro: (msg: string) => void;
}> = ({ prazos, opcoes, setModal, onAlterado, mostrarOrigem, onErro }) => {
  const status = async (p: Prazo, novo: string) => {
    if (novo === 'cancelado') {
      setModal({
        titulo: 'Cancelar prazo', campos: [{ nome: 'motivo', rotulo: 'Motivo', tipo: 'textarea', obrigatorio: true }],
        onConfirmar: async (v) => { await mudarStatusPrazo(p.id, 'cancelado', v.motivo); await onAlterado(); },
        onClose: () => setModal(null),
      });
      return;
    }
    try { await mudarStatusPrazo(p.id, novo); await onAlterado(); } catch (e: any) { onErro(e?.message || 'Erro ao alterar o prazo.'); }
  };
  const origem = (p: Prazo) => p.processo_id ? `Processo ${p.processo_numero ?? `#${p.processo_id}`} · ${p.processo_assunto ?? ''}`
    : p.contrato_id ? `Contrato · ${p.contrato_empresa ?? ''} · ${p.contrato_objeto ?? ''}`
      : p.ocorrencia_id ? `Ocorrência · ${p.ocorrencia_titulo ?? ''}` : 'Avulso';
  return (
    <div className="table-responsive">
      <table className="monitoramento-table" style={{ fontSize: 12 }}>
        <thead><tr><th>Data</th><th>Tipo</th><th>Descrição</th>{mostrarOrigem && <th>Origem</th>}<th>Responsável</th><th>Situação</th><th /></tr></thead>
        <tbody>
          {prazos.length === 0 ? (
            <tr><td colSpan={mostrarOrigem ? 7 : 6} style={{ textAlign: 'center', padding: 20, color: '#94a3b8' }}>Nenhum prazo.</td></tr>
          ) : prazos.map((p) => (
            <tr key={p.id}>
              <td style={{ whiteSpace: 'nowrap' }}>{data(p.data_limite)}{p.hora ? ` ${p.hora}` : ''}<Prazorelativo dias={p.dias_restantes} concluido={p.status !== 'pendente'} /></td>
              <td>{opcoes?.tiposPrazo[p.tipo] ?? p.tipo}</td>
              <td>{p.titulo}{p.local && <div style={{ color: '#64748b' }}>{p.local}</div>}{p.observacao && <div style={{ color: '#64748b', whiteSpace: 'pre-wrap' }}>{p.observacao}</div>}</td>
              {mostrarOrigem && <td style={{ maxWidth: 260 }}>{origem(p)}</td>}
              <td>{p.responsavel ?? '—'}</td>
              <td><Badge valor={p.status} rotulos={opcoes?.statusPrazo} />{p.concluido_por_nome && <div style={{ color: '#64748b' }}>{p.concluido_por_nome} · {dataHora(p.concluido_em)}</div>}</td>
              <td style={{ whiteSpace: 'nowrap' }}>
                {p.status === 'pendente' ? (
                  <>
                    <button type="button" className="btn-action-view" onClick={() => status(p, 'cumprido')}>Cumprido</button>{' '}
                    <button type="button" className="btn-action-obs" onClick={() => setModal(modalPrazo(opcoes, {
                      processo_id: p.processo_id ?? undefined, contrato_id: p.contrato_id ?? undefined, ocorrencia_id: p.ocorrencia_id ?? undefined,
                    }, onAlterado, () => setModal(null), p))}>Alterar</button>{' '}
                    <button type="button" className="btn-action-obs" onClick={() => status(p, 'cancelado')}>Cancelar</button>
                  </>
                ) : (
                  <button type="button" className="btn-action-obs" onClick={() => status(p, 'pendente')}>Reabrir</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

/** Prazos, andamentos e anexos de um processo, contrato ou ocorrência. */
export const BlocosDoRegistro: React.FC<{
  entidade: EntidadeJuridico;
  id: number;
  prazos: Prazo[];
  andamentos: Andamento[];
  documentos: DocumentoJuridico[];
  opcoes: OpcoesJuridico | null;
  setModal: (m: PropsModal | null) => void;
  onAlterado: () => Promise<unknown> | void;
  onErro: (msg: string) => void;
}> = ({ entidade, id, prazos, andamentos, documentos, opcoes, setModal, onAlterado, onErro }) => {
  const vinculo = { processo: { processo_id: id }, contrato: { contrato_id: id }, ocorrencia: { ocorrencia_id: id } }[entidade];
  const novoAndamento = () => setModal({
    titulo: 'Registrar andamento',
    campos: [
      { nome: 'data', rotulo: 'Data', tipo: 'data', obrigatorio: true },
      { nome: 'descricao', rotulo: 'Descrição', tipo: 'textarea', obrigatorio: true, placeholder: 'Ex.: Juntada de contestação; publicação de sentença; reunião com o cliente' },
    ],
    valoresIniciais: { data: dataLocalISO() },
    onConfirmar: async (v) => { await adicionarAndamento(entidade, id, v as { data: string; descricao: string }); await onAlterado(); },
    onClose: () => setModal(null),
  });
  const novoAnexo = () => setModal({
    titulo: 'Anexar documento',
    descricao: 'PDF, imagem, Word, Excel ou e-mail, até 3 MB. O arquivo fica guardado no sistema e cada download é registrado.',
    campos: [
      { nome: 'arquivo', rotulo: 'Arquivo', tipo: 'arquivo', obrigatorio: true, aceitar: '.pdf,.png,.jpg,.jpeg,.doc,.docx,.xls,.xlsx,.txt,.eml,.msg' },
      { nome: 'descricao', rotulo: 'Descrição', placeholder: 'Ex.: Petição inicial, contrato assinado, notificação' },
    ],
    onConfirmar: async (v) => { await anexarDocumentoJuridico(entidade, id, { descricao: v.descricao, arquivo: v.arquivo }); await onAlterado(); },
    onClose: () => setModal(null),
  });

  // Assinatura eletrônica D4Sign dos anexos do contrato (2026-12-23)
  const { temPermissao } = usePermissoes();
  const assinaContrato = entidade === 'contrato' && temPermissao('juridico.contratos');
  const situacaoD4sign = useSituacaoD4sign(assinaContrato);
  const d4signAtiva = assinaContrato && Boolean(situacaoD4sign?.ativo);
  const [envios, setEnvios] = useState<Map<number, AssinaturaEletronica>>(new Map());
  const idsDocs = documentos.map((d) => d.id).join(',');
  const carregarEnvios = async () => {
    if (!d4signAtiva) return;
    try {
      const lista = await listarAssinaturasContratos(documentos.map((d) => d.id));
      const mapa = new Map<number, AssinaturaEletronica>();
      for (const e of lista) if (e.referencia_id && !mapa.has(e.referencia_id)) mapa.set(e.referencia_id, e);
      setEnvios(mapa);
    } catch { setEnvios(new Map()); }
  };
  useEffect(() => { carregarEnvios(); }, [d4signAtiva, idsDocs]); // eslint-disable-line react-hooks/exhaustive-deps
  const enviarAssinatura = (d: DocumentoJuridico) => setModal({
    titulo: 'Enviar para assinatura (D4Sign)',
    descricao: `${d.nome_arquivo}: cada pessoa recebe o pedido de assinatura por e-mail. Quando todos assinarem, o PDF assinado entra nos anexos deste contrato.`
      + (situacaoD4sign?.ambiente === 'producao' ? ' Ambiente de PRODUÇÃO: o documento tem validade jurídica e usa os créditos da conta.' : ''),
    campos: [
      { nome: 'emails', rotulo: 'E-mails de quem assina', tipo: 'textarea', obrigatorio: true, placeholder: 'Um por linha ou separados por vírgula (cliente, testemunhas...)' },
      ...(situacaoD4sign?.signatariosEmpresa
        ? [{ nome: 'incluirCooperativa', rotulo: 'Cooperativa', tipo: 'checkbox' as const, placeholder: `Incluir quem assina pela cooperativa (${situacaoD4sign.signatariosEmpresa})` }]
        : []),
    ],
    valoresIniciais: { incluirCooperativa: Boolean(situacaoD4sign?.signatariosEmpresa) },
    onConfirmar: async (v) => {
      const emails = String(v.emails || '').split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
      await enviarContratoParaAssinatura(d.id, emails, Boolean(v.incluirCooperativa));
      await carregarEnvios();
    },
    onClose: () => setModal(null),
  });

  const secao = (titulo: string, botao: React.ReactNode, corpo: React.ReactNode) => (
    <div style={{ marginTop: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        <h4 style={{ margin: 0, fontSize: 14 }}>{titulo}</h4>{botao}
      </div>
      {corpo}
    </div>
  );

  return (
    <>
      {secao('Prazos e audiências',
        <button type="button" className="btn-secondary-filter" onClick={() => setModal(modalPrazo(opcoes, vinculo, onAlterado, () => setModal(null)))}>+ Prazo</button>,
        <TabelaPrazos prazos={prazos} opcoes={opcoes} setModal={setModal} onAlterado={onAlterado} onErro={onErro} />)}
      {secao('Andamentos',
        <button type="button" className="btn-secondary-filter" onClick={novoAndamento}>+ Andamento</button>,
        andamentos.length === 0 ? <p style={{ color: '#94a3b8', fontSize: 13, margin: 0 }}>Nenhum andamento registrado.</p> : (
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
            {andamentos.map((a) => (
              <li key={a.id} style={{ marginBottom: 6 }}>
                <strong>{data(a.data)}</strong> — <span style={{ whiteSpace: 'pre-wrap' }}>{a.descricao}</span>
                <span style={{ color: '#94a3b8' }}> ({a.usuario_nome ?? '—'})</span>
              </li>
            ))}
          </ul>
        ))}
      {secao('Documentos',
        <button type="button" className="btn-secondary-filter" onClick={novoAnexo}>+ Anexo</button>,
        documentos.length === 0 ? <p style={{ color: '#94a3b8', fontSize: 13, margin: 0 }}>Nenhum documento anexado.</p> : (
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13 }}>
            {documentos.map((d) => (
              <li key={d.id}>
                <button type="button" style={{ border: 'none', background: 'none', color: '#2563eb', cursor: 'pointer', padding: 0 }}
                  onClick={() => baixarDocumentoJuridico(d.id, d.nome_arquivo).catch((e) => onErro(e?.message || 'Erro ao baixar.'))}>
                  ⬇ {d.nome_arquivo}
                </button>
                {d.descricao && <span> — {d.descricao}</span>}
                <span style={{ color: '#94a3b8' }}> ({d.enviado_por_nome ?? '—'}, {dataHora(d.criado_em)})</span>
                {d4signAtiva && (() => {
                  const e = envios.get(d.id);
                  if (e) {
                    return (
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', margin: '4px 0 8px' }} title={e.ultimo_erro || undefined}>
                        <BadgeEnvio envio={e} /><span style={{ color: '#64748b', fontSize: 12 }}>Assinam: {textoSignatarios(e)}</span>
                        <AcoesEnvio envio={e} onAlterado={async () => { await carregarEnvios(); await onAlterado(); }} onErro={onErro} />
                        {!emAndamento(e) && e.etapa !== 'concluido' && (
                          <button type="button" className="btn-secondary-filter" style={{ padding: '2px 8px', fontSize: 12 }} onClick={() => enviarAssinatura(d)}>Enviar de novo</button>
                        )}
                      </div>
                    );
                  }
                  if (!ASSINAVEL.test(d.nome_arquivo) || d.enviado_por_nome === 'D4Sign (assinatura eletrônica)') return null;
                  return (
                    <button type="button" className="btn-secondary-filter" style={{ marginLeft: 8, padding: '2px 8px', fontSize: 12 }} onClick={() => enviarAssinatura(d)}>
                      Enviar para assinatura (D4Sign)
                    </button>
                  );
                })()}
              </li>
            ))}
          </ul>
        ))}
    </>
  );
};

/** Campos de leitura em grade (detalhe dos registros). */
export const Ficha: React.FC<{ itens: [string, React.ReactNode][] }> = ({ itens }) => (
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: '10px 18px', fontSize: 13 }}>
    {itens.map(([rotulo, valor]) => (
      <div key={rotulo}>
        <div style={{ color: '#64748b', fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.3 }}>{rotulo}</div>
        <div style={{ whiteSpace: 'pre-wrap' }}>{valor === null || valor === undefined || valor === '' ? '—' : valor}</div>
      </div>
    ))}
  </div>
);

export { lerArquivoBase64 };
