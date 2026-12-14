import React, { useMemo, useState } from 'react';
import { useToast } from '../../../components/ToastContext';
import { CooperadoBusca, Dossie, OpcoesJuridico, Processo, obterDossie } from '../../../api/juridicoApi';
import { buscarSuporteCooperadoDetalhe } from '../../../api/raApi';
import { abrirDocumento } from '../../../api/beneficiosApi';
import { gerarPdfAdesaoCompleta } from '../../../utils/pdfAdesaoCooperado';
import { formatarCPF } from '../../../utils/formatters';
import ModalFormulario from '../financeiro/ModalFormulario';
import { Badge, BuscaCooperado, Ficha, PropsModal, data, dataHora, moeda } from './juridicoComum';
import { modalProcesso } from './ProcessosJuridico';
import { modalOcorrencia } from './OcorrenciasJuridico';

const ROTULO_DOC: Record<string, string> = {
  foto_3x4: 'Foto 3x4', rg_frente: 'RG (frente)', rg_verso: 'RG (verso)', cpf: 'CPF', comprovante_residencia: 'Comprovante de residência',
  comprovante_bancario: 'Comprovante bancário', cnh: 'CNH', certificado: 'Certificado', contrato: 'Contrato', outro: 'Outro',
};
const SITUACAO_PAGAMENTO: Record<string, string> = {
  em_preparacao: 'Em preparação', liberado: 'Liberado', em_lote: 'Em lote', pago: 'Pago', rejeitado: 'Rejeitado', retido: 'Retido', cancelado: 'Cancelado',
};
const esc = (v: unknown) => String(v ?? '—').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]!));

/** Linha por competência juntando jornadas do App, plantões na escala e status lançados na aba Ajuste. */
function porCompetencia(d: Dossie) {
  const mapa = new Map<string, { competencia: string; dias: number; batidas: number; plantoes: number; cancelados: number; ajustes: string[] }>();
  const linha = (c: string) => {
    if (!mapa.has(c)) mapa.set(c, { competencia: c, dias: 0, batidas: 0, plantoes: 0, cancelados: 0, ajustes: [] });
    return mapa.get(c)!;
  };
  d.jornadas.forEach((j) => { const l = linha(j.competencia); l.dias = Number(j.dias_com_registro); l.batidas = Number(j.batidas); });
  d.escalas.forEach((e) => { const l = linha(e.competencia); l.plantoes = Number(e.plantoes); l.cancelados = Number(e.cancelados); });
  d.ajustes.forEach((a) => linha(a.competencia).ajustes.push(`${a.status.replace(/_/g, ' ')}: ${a.dias}`));
  return [...mapa.values()].sort((a, b) => b.competencia.localeCompare(a.competencia));
}
const mesAno = (c: string) => `${c.slice(5, 7)}/${c.slice(0, 4)}`;

/** Versão para impressão / PDF (Ctrl+P → Salvar como PDF). */
function imprimir(d: Dossie, meses: ReturnType<typeof porCompetencia>) {
  const c = d.cooperado;
  const tabela = (cab: string[], linhas: unknown[][]) => linhas.length
    ? `<table><thead><tr>${cab.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${linhas.map((l) => `<tr>${l.map((x) => `<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    : '<p class="vazio">Nenhum registro.</p>';
  const a = d.adesao;
  const html = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Dossiê — ${esc(c.nome)}</title>
  <style>body{font-family:Arial,sans-serif;font-size:11px;color:#0f172a;margin:24px}h1{font-size:18px;margin:0}h2{font-size:13px;margin:18px 0 6px;border-bottom:1px solid #cbd5e1;padding-bottom:3px}
  table{width:100%;border-collapse:collapse}th,td{border:1px solid #e2e8f0;padding:3px 5px;text-align:left;vertical-align:top}th{background:#f1f5f9}.vazio{color:#94a3b8}.rodape{margin-top:24px;color:#64748b;font-size:10px}</style></head><body>
  <h1>Dossiê do cooperado — ${esc(c.nome)}</h1>
  <p>Matrícula ${esc(c.matricula)} · CPF ${esc(c.cpf ? formatarCPF(c.cpf) : '')} · ${esc(c.cooperativa)} · ${c.inativado_em ? `Inativo desde ${esc(data(c.inativado_em.slice(0, 10)))}` : 'Ativo'}</p>
  <h2>Adesão</h2>${a ? tabela(['Etapa', 'Data'], [
    ['Aceite da vaga', dataHora(a.vaga_aceita_em)], ['Vídeo institucional', dataHora(a.video_assistido_em)], ['Declaração', dataHora(a.declaracao_enviada_em)],
    ['Início da adesão', dataHora(a.adesao_iniciada_em)], ['Conclusão da adesão', dataHora(a.adesao_concluida_em)],
    ['Homologação', `${dataHora(a.homologado_em)} ${a.homologado_por_nome ?? ''}`], ['IP / dispositivo', `${a.ip_registro ?? '—'} · ${a.user_agent ?? ''}`],
  ]) : '<p class="vazio">Sem registro de adesão.</p>'}
  <h2>Alocações</h2>${tabela(['Cliente', 'Unidade', 'Função', 'Início', 'Fim', 'Situação'], d.alocacoes.map((x) => [x.nome_empresa, x.nome_unidade, x.cargo, data(x.data_inicio), data(x.data_fim), x.status]))}
  <h2>Desligamentos</h2>${tabela(['Data', 'Motivo', 'Por', 'Recontratação'], d.desligamentos.map((x) => [data(x.data_desligamento), x.motivo_desligamento, x.desligado_por_nome, x.data_recontratacao ? dataHora(x.data_recontratacao) : '—']))}
  <h2>Jornadas, escalas e ajustes por mês</h2>${tabela(['Mês', 'Dias com registro no App', 'Batidas', 'Plantões na escala', 'Cancelados', 'Status lançados'], meses.map((m) => [mesAno(m.competencia), m.dias, m.batidas, m.plantoes, m.cancelados, m.ajustes.join(', ') || '—']))}
  <h2>Pagamentos</h2>${tabela(['Competência', 'Tipo', 'Créditos', 'Débitos', 'Líquido', 'Situação', 'Pago em'], d.pagamentos.map((x) => [x.competencia, x.tipo, moeda(x.valor_creditos), moeda(x.valor_debitos), moeda(x.valor_liquido), SITUACAO_PAGAMENTO[x.situacao] ?? x.situacao, data(x.data_pagamento)]))}
  <h2>Documentos entregues</h2>${tabela(['Documento', 'Arquivo', 'Enviado em', 'Validado'], d.documentos.map((x) => [ROTULO_DOC[x.tipo] ?? x.tipo, x.nome_original, dataHora(x.enviado_em), Number(x.validado) ? 'Sim' : 'Não']))}
  <h2>Processos</h2>${tabela(['Número', 'Assunto', 'Situação'], d.processos.map((x) => [x.numero, x.assunto, x.status]))}
  <h2>Notificações e ocorrências</h2>${tabela(['Data', 'Título', 'Situação'], d.ocorrencias.map((x) => [data(x.data_ocorrencia), x.titulo, x.status]))}
  <p class="rodape">Gerado em ${esc(new Date().toLocaleString('pt-BR'))} pelo módulo Jurídico. A consulta fica registrada na auditoria.</p>
  <script>window.onload=function(){window.print()}</script></body></html>`;
  const janela = window.open('', '_blank');
  if (!janela) throw new Error('Permita pop-ups para imprimir o dossiê.');
  janela.document.write(html);
  janela.document.close();
}

export const DossieCooperado: React.FC<{
  opcoes: OpcoesJuridico | null;
  podeProcessos: boolean;
  podeOcorrencias: boolean;
  abrirProcesso: (id: number) => void;
  abrirOcorrencia: (id: number) => void;
}> = ({ opcoes, podeProcessos, podeOcorrencias, abrirProcesso, abrirOcorrencia }) => {
  const { showToast } = useToast();
  const [cooperado, setCooperado] = useState<CooperadoBusca | null>(null);
  const [dossie, setDossie] = useState<Dossie | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [gerandoPdf, setGerandoPdf] = useState(false);
  const [modal, setModal] = useState<PropsModal | null>(null);
  const meses = useMemo(() => (dossie ? porCompetencia(dossie) : []), [dossie]);
  const erro = (m: string) => showToast(m, 'error');

  const carregar = async (c: CooperadoBusca | null) => {
    setCooperado(c);
    setDossie(null);
    if (!c) return;
    setCarregando(true);
    try { setDossie(await obterDossie(c.id)); } catch (e: any) { erro(e?.message || 'Erro ao montar o dossiê.'); }
    finally { setCarregando(false); }
  };

  const fichaAdesao = async () => {
    if (!dossie) return;
    setGerandoPdf(true);
    try { await gerarPdfAdesaoCompleta(await buscarSuporteCooperadoDetalhe(dossie.cooperado.id)); }
    catch (e: any) { erro(e?.message || 'Erro ao gerar a ficha de adesão.'); }
    finally { setGerandoPdf(false); }
  };

  const fixo = dossie ? { candidato_id: dossie.cooperado.id, cooperado_nome: dossie.cooperado.nome } : {};
  const c = dossie?.cooperado;
  const a = dossie?.adesao;
  const tabela = (cab: string[], linhas: React.ReactNode[][], vazio = 'Nenhum registro.') => (
    <div className="table-responsive">
      <table className="monitoramento-table" style={{ fontSize: 12 }}>
        <thead><tr>{cab.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>
          {linhas.length === 0
            ? <tr><td colSpan={cab.length} style={{ textAlign: 'center', padding: 16, color: '#94a3b8' }}>{vazio}</td></tr>
            : linhas.map((l, i) => <tr key={i}>{l.map((x, j) => <td key={j}>{x}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
  const secao = (titulo: string, corpo: React.ReactNode) => (
    <div style={{ marginTop: 20 }}><h4 style={{ margin: '0 0 8px', fontSize: 14 }}>{titulo}</h4>{corpo}</div>
  );

  return (
    <div className="monitoramento-table-card">
      <div className="table-card-header">
        <div>
          <h3 className="table-card-title">Dossiê do cooperado</h3>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748b' }}>
            Somente leitura: adesão, alocações, jornadas, escalas, pagamentos, documentos e processos do cooperado. Cada consulta fica registrada na auditoria.
          </p>
        </div>
        <div style={{ minWidth: 320 }}>
          <BuscaCooperado selecionado={cooperado} onSelecionar={carregar} placeholder="Buscar cooperado por nome, matrícula ou CPF" />
        </div>
      </div>
      <div style={{ padding: '0 24px 24px' }}>
        {carregando && <p style={{ color: '#94a3b8' }}>Montando o dossiê...</p>}
        {!cooperado && !carregando && <p style={{ color: '#94a3b8' }}>Busque um cooperado para ver o dossiê.</p>}
        {dossie && c && (
          <>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
              <button type="button" className="btn-primary-filter" disabled={gerandoPdf} onClick={fichaAdesao}>{gerandoPdf ? 'Gerando...' : '⬇ Ficha de adesão assinada (PDF)'}</button>
              <button type="button" className="btn-secondary-filter" onClick={() => { try { imprimir(dossie, meses); } catch (e: any) { erro(e.message); } }}>🖨 Imprimir dossiê</button>
              {podeProcessos && <button type="button" className="btn-secondary-filter" onClick={() => setModal(modalProcesso(opcoes, async () => carregar(cooperado), () => setModal(null), undefined, fixo))}>+ Processo deste cooperado</button>}
              {podeOcorrencias && <button type="button" className="btn-secondary-filter" onClick={() => setModal(modalOcorrencia(opcoes, [], async () => carregar(cooperado), () => setModal(null), undefined, fixo))}>+ Ocorrência deste cooperado</button>}
            </div>
            <Ficha itens={[
              ['Nome', c.nome], ['Matrícula', c.matricula], ['CPF', c.cpf ? formatarCPF(c.cpf) : null], ['Cooperativa', c.cooperativa],
              ['Situação', c.inativado_em ? `Inativo desde ${data(c.inativado_em.slice(0, 10))}` : 'Ativo'], ['Motivo da inativação', c.motivo_inativacao],
              ['Contratação', c.tipo_contratacao], ['E-mail', c.email], ['Telefone', c.telefone],
              ['Cadastro', dataHora(c.criado_em)], ['Aprovação', `${dataHora(c.aprovado_em)}${c.aprovado_por_nome ? ` · ${c.aprovado_por_nome}` : ''}`],
            ]} />

            {secao('Adesão (trilha de aceite)', a ? (
              <Ficha itens={[
                ['Situação', a.status_adesao], ['Aceite da vaga', dataHora(a.vaga_aceita_em)], ['Vídeo institucional', dataHora(a.video_assistido_em)],
                ['Declaração', dataHora(a.declaracao_enviada_em)], ['Início da adesão', dataHora(a.adesao_iniciada_em)], ['Conclusão', dataHora(a.adesao_concluida_em)],
                ['Homologação', `${dataHora(a.homologado_em)}${a.homologado_por_nome ? ` · ${a.homologado_por_nome}` : ''}`],
                ['IP de registro', a.ip_registro], ['Localização', a.latitude && a.longitude ? `${a.latitude}, ${a.longitude}` : null], ['Dispositivo', a.user_agent],
              ]} />
            ) : <p style={{ color: '#94a3b8', fontSize: 13 }}>Sem registro de adesão.</p>)}

            {secao('Alocações', tabela(['Cliente', 'Unidade', 'Função', 'Início', 'Fim', 'Situação', 'Observações'],
              dossie.alocacoes.map((x) => [x.nome_empresa ?? '—', x.nome_unidade ?? '—', x.cargo ?? '—', data(x.data_inicio), data(x.data_fim), x.status, x.observacoes ?? '—'])))}

            {dossie.desligamentos.length > 0 && secao('Desligamentos e recontratações', tabela(['Data', 'Matrícula', 'Motivo', 'Desligado por', 'Recontratação', 'Nova matrícula'],
              dossie.desligamentos.map((x) => [data(x.data_desligamento), x.matricula ?? '—', x.motivo_desligamento ?? '—', x.desligado_por_nome ?? '—',
                x.data_recontratacao ? `${dataHora(x.data_recontratacao)} · ${x.recontratado_por_nome ?? ''}` : '—', x.matricula_sucessora ?? '—'])))}

            {secao('Jornadas, escalas e ajustes por mês', tabela(['Mês', 'Dias com registro no App', 'Batidas', 'Plantões na escala', 'Cancelados', 'Status lançados (Ajuste)'],
              meses.map((m) => [mesAno(m.competencia), m.dias, m.batidas, m.plantoes, m.cancelados, m.ajustes.join(', ') || '—'])))}

            {secao('Pagamentos', tabela(['Competência', 'Tipo', 'Créditos', 'Débitos', 'Líquido', 'Situação', 'Pago em'],
              dossie.pagamentos.map((x) => [x.competencia, x.tipo, moeda(x.valor_creditos), moeda(x.valor_debitos), moeda(x.valor_liquido), SITUACAO_PAGAMENTO[x.situacao] ?? x.situacao, data(x.data_pagamento)])))}

            {secao('Documentos entregues', tabela(['Documento', 'Arquivo', 'Enviado em', 'Validado', ''],
              dossie.documentos.map((x) => [ROTULO_DOC[x.tipo] ?? x.tipo, x.nome_original, dataHora(x.enviado_em), Number(x.validado) ? 'Sim' : 'Não',
                <button key="v" type="button" className="btn-action-view" onClick={() => abrirDocumento(x.id).catch((e) => erro(e?.message || 'Erro ao abrir.'))}>Abrir</button>])))}

            {secao('Processos', tabela(['Número', 'Assunto', 'Situação', ''],
              dossie.processos.map((p: Processo) => [p.numero ?? `#${p.id}`, p.assunto, <Badge key="s" valor={p.status} rotulos={opcoes?.statusProcesso} />,
                podeProcessos ? <button key="a" type="button" className="btn-action-view" onClick={() => abrirProcesso(p.id)}>Abrir</button> : null])))}

            {secao('Notificações e ocorrências', tabela(['Data', 'Tipo', 'Título', 'Situação', ''],
              dossie.ocorrencias.map((o) => [data(o.data_ocorrencia), opcoes?.tiposOcorrencia[o.tipo] ?? o.tipo, o.titulo, <Badge key="s" valor={o.status} rotulos={opcoes?.statusOcorrencia} />,
                podeOcorrencias ? <button key="a" type="button" className="btn-action-view" onClick={() => abrirOcorrencia(o.id)}>Abrir</button> : null])))}
          </>
        )}
      </div>
      {modal && <ModalFormulario {...modal} />}
    </div>
  );
};

export default DossieCooperado;
