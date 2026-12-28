import React, { useEffect, useRef, useState } from 'react';
import { useToast } from '../../../components/ToastContext';
import {
  HorasMensaisSalvas, LinhaHorasMensais, ResultadoImportacao,
  excluirHorasMensais, importarHorasMensais, listarHorasMensais,
} from '../../../api/escalaFaturamentoApi';
import { lerPlanilhaHorasMensais } from '../../../utils/planilhasFaturamento';

// ── Horas do mês enviadas pelo cliente (2026-12-28) ──────────────────────────
// Para clientes que mandam só os totais do mês por cooperado (ex.: fechamento da HSM):
// dias trabalhados, total de horas, HE 50% e adicional noturno. Entram na planilha e no processo
// de faturamento como horas apontadas, na linha do cooperado com a mesma atividade.

const num = (v: unknown) => (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** '12/2026' → '2026-12' */
const compISO = (s: string) => { const m = /^(\d{1,2})\/(\d{4})$/.exec(s.trim()); return m ? `${m[2]}-${m[1].padStart(2, '0')}` : s; };

const HorasMensaisCliente: React.FC<{
  competencia: string;
  empresaId: number | '';
  nomeCliente?: string;
  podeEditar: boolean;
  onAlterado: () => void;
}> = ({ competencia, empresaId, nomeCliente, podeEditar, onAlterado }) => {
  const { showToast } = useToast();
  const [salvas, setSalvas] = useState<HorasMensaisSalvas[]>([]);
  const [lidas, setLidas] = useState<LinhaHorasMensais[] | null>(null);
  const [arquivo, setArquivo] = useState('');
  const [aviso, setAviso] = useState('');
  const [importando, setImportando] = useState(false);
  const [resultado, setResultado] = useState<ResultadoImportacao | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const carregar = async () => {
    if (!empresaId || !/^\d{4}-\d{2}$/.test(competencia)) { setSalvas([]); return; }
    try { setSalvas(await listarHorasMensais({ competencia, empresaId: Number(empresaId) })); } catch { setSalvas([]); }
  };
  useEffect(() => { carregar(); setLidas(null); setResultado(null); }, [competencia, empresaId]);

  const selecionar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const arq = e.target.files?.[0];
    e.target.value = '';
    if (!arq) return;
    setResultado(null);
    try {
      const { linhas, competencias } = await lerPlanilhaHorasMensais(arq);
      if (!linhas.length) throw new Error('Nenhuma linha com cooperado encontrada na planilha.');
      const outras = competencias.map(compISO).filter((c) => c !== competencia);
      setAviso(outras.length ? `A planilha indica a competência ${competencias.join(', ')}, diferente da selecionada (${competencia.split('-').reverse().join('/')}). Confira antes de importar.` : '');
      setLidas(linhas);
      setArquivo(arq.name);
    } catch (err) {
      setLidas(null);
      showToast(err instanceof Error ? err.message : 'Não foi possível ler a planilha.', 'error');
    }
  };

  const importar = async () => {
    if (!lidas || !empresaId) return;
    setImportando(true);
    try {
      const r = await importarHorasMensais({ competencia, empresaId: Number(empresaId), arquivo, linhas: lidas });
      setResultado(r);
      setLidas(null);
      showToast(`${r.importados} linha(s) importada(s)${r.erros.length ? ` · ${r.erros.length} com erro` : ''}.`, r.erros.length ? 'warning' : 'success');
      await carregar();
      onAlterado();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao importar.', 'error');
    } finally {
      setImportando(false);
    }
  };

  const limpar = async () => {
    if (!empresaId || !window.confirm(`Remover as horas do mês importadas de ${nomeCliente ?? 'este cliente'} na competência ${competencia.split('-').reverse().join('/')}?`)) return;
    try {
      const r = await excluirHorasMensais({ competencia, empresaId: Number(empresaId) });
      showToast(`${r.removidos} linha(s) removida(s).`, 'success');
      setResultado(null);
      await carregar();
      onAlterado();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Erro ao remover.', 'error');
    }
  };

  const total = (k: 'dias' | 'total_horas' | 'he50_horas' | 'an_horas') => salvas.reduce((s, h) => s + (Number(h[k]) || 0), 0);

  return (
    <div className="monitoramento-table-card">
      <div className="table-card-header">
        <div>
          <h3 className="table-card-title">Horas do mês enviadas pelo cliente</h3>
          <p style={{ margin: '4px 0 0 0', fontSize: 13, color: '#64748b' }}>
            Para clientes que mandam só os totais do mês (ex.: fechamento da HSM): COOPERADO · MATRÍCULA · ATIVIDADE · DIAS TRABALHADOS · TOTAL HORAS · HORA EXCED. 50% · AD NOTURNO.
            O cooperado é identificado pela matrícula (ou pelo nome) e as horas entram na planilha e no processo como horas apontadas.
            Uma nova importação substitui a anterior do mesmo cliente e competência.
          </p>
        </div>
        {podeEditar && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="btn-primary-filter" disabled={!empresaId} title={!empresaId ? 'Selecione o cliente' : undefined} onClick={() => input.current?.click()}>
              ⬆ Selecionar planilha de horas
            </button>
            <input ref={input} type="file" accept=".xlsx,.xls,.csv" style={{ display: 'none' }} onChange={selecionar} />
          </div>
        )}
      </div>

      {!empresaId && <p style={{ padding: '12px 24px', margin: 0, color: '#64748b', fontSize: 13 }}>Selecione o cliente para importar ou ver as horas do mês.</p>}

      {lidas && (
        <div style={{ padding: '14px 24px', background: '#f0f9ff', borderBottom: '1px solid #e0f2fe', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <span style={{ fontSize: 13 }}>
            <strong>{arquivo}</strong>: {lidas.length} linha(s) para <strong>{nomeCliente}</strong> na competência <strong>{competencia.split('-').reverse().join('/')}</strong>.
            {aviso && <div style={{ color: '#b45309', marginTop: 4 }}>⚠ {aviso}</div>}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn-cancel" onClick={() => setLidas(null)} disabled={importando}>Cancelar</button>
            <button type="button" className="btn-save-ajuste" onClick={importar} disabled={importando}>{importando ? 'Importando...' : 'Confirmar importação'}</button>
          </div>
        </div>
      )}

      {resultado && (resultado.erros.length > 0 || resultado.avisos.length > 0) && (
        <div style={{ padding: '14px 24px', borderBottom: '1px solid #f1f5f9', fontSize: 13 }}>
          {resultado.erros.length > 0 && (<>
            <strong style={{ color: '#b91c1c' }}>Linhas não importadas ({resultado.erros.length}):</strong>
            <ul style={{ margin: '6px 0 10px 18px', color: '#7f1d1d' }}>
              {resultado.erros.map((e, i) => <li key={i}>Linha {e.linha}{e.matricula ? ` · Mat. ${e.matricula}` : ''}{e.nome ? ` · ${e.nome}` : ''}: {e.motivo}</li>)}
            </ul>
          </>)}
          {resultado.avisos.length > 0 && (<>
            <strong style={{ color: '#b45309' }}>Avisos ({resultado.avisos.length}):</strong>
            <ul style={{ margin: '6px 0 0 18px', color: '#78350f' }}>
              {resultado.avisos.map((e, i) => <li key={i}>Linha {e.linha}{e.matricula ? ` · Mat. ${e.matricula}` : ''}{e.nome ? ` · ${e.nome}` : ''}: {e.motivo}</li>)}
            </ul>
          </>)}
        </div>
      )}

      {Boolean(empresaId) && (
        <div className="table-responsive">
          <table className="monitoramento-table">
            <thead>
              <tr>
                <th>Cooperado</th><th>Matrícula</th><th>Atividade</th>
                <th style={{ textAlign: 'right' }}>Dias</th><th style={{ textAlign: 'right' }}>Total horas</th>
                <th style={{ textAlign: 'right' }}>HE 50%</th><th style={{ textAlign: 'right' }}>Ad. noturno</th>
              </tr>
            </thead>
            <tbody>
              {salvas.length === 0 ? (
                <tr><td colSpan={7} style={{ textAlign: 'center', padding: 28, color: '#94a3b8' }}>Nenhuma hora do mês importada para este cliente na competência.</td></tr>
              ) : (<>
                {salvas.map((h) => (
                  <tr key={h.id}>
                    <td><strong>{h.cooperado_nome}</strong></td>
                    <td>{h.matricula ?? '—'}</td>
                    <td>{h.atividade ?? '—'}</td>
                    <td style={{ textAlign: 'right' }}>{num(h.dias)}</td>
                    <td style={{ textAlign: 'right' }}>{num(h.total_horas)}</td>
                    <td style={{ textAlign: 'right' }}>{num(h.he50_horas)}</td>
                    <td style={{ textAlign: 'right' }}>{num(h.an_horas)}</td>
                  </tr>
                ))}
                <tr style={{ background: '#f8fafc', fontWeight: 700 }}>
                  <td colSpan={3}>Total ({salvas.length} linha(s) · importado por {salvas[0].importado_por_nome ?? '—'}{salvas[0].arquivo ? ` · ${salvas[0].arquivo}` : ''})</td>
                  <td style={{ textAlign: 'right' }}>{num(total('dias'))}</td>
                  <td style={{ textAlign: 'right' }}>{num(total('total_horas'))}</td>
                  <td style={{ textAlign: 'right' }}>{num(total('he50_horas'))}</td>
                  <td style={{ textAlign: 'right' }}>{num(total('an_horas'))}</td>
                </tr>
              </>)}
            </tbody>
          </table>
        </div>
      )}
      {podeEditar && salvas.length > 0 && (
        <div style={{ padding: '10px 24px', textAlign: 'right' }}>
          <button type="button" onClick={limpar} style={{ color: '#dc2626', background: 'transparent', border: 'none', cursor: 'pointer', fontWeight: 600, fontSize: 13 }}>
            Remover horas importadas desta competência
          </button>
        </div>
      )}
    </div>
  );
};

export default HorasMensaisCliente;
