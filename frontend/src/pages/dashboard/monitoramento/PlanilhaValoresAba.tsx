import React, { useEffect, useState } from 'react';
import { useToast } from '../../../components/ToastContext';
import {
  ClienteComDados,
  OpcoesEscala,
  PlanilhaFaturamento,
  gerarPlanilhaFaturamento,
  listarClientesComDados,
  obterOpcoesEscala,
} from '../../../api/escalaFaturamentoApi';
import { dataLocalISO } from '../../../utils/formatters';
import PlanilhaValoresFaturamento from './PlanilhaValoresFaturamento';

/**
 * Planilha de Faturamento — Valores (R$), no menu Faturamento (pedido do Caio, 2026-12-30:
 * saiu de Supervisão → Produtividade e Processos por se tratar de valores).
 * As quantidades vêm da mesma apuração da planilha de produtividade (consulta, sem gravar nada).
 */
const competenciaPadrao = (() => {
  const [a, m] = dataLocalISO().split('-').map(Number);
  const d = new Date(a, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
})();

export const PlanilhaValoresAba: React.FC = () => {
  const { showToast } = useToast();
  const [opcoes, setOpcoes] = useState<OpcoesEscala>({ cooperados: [], empresas: [], alocacoes: [], vagas: [] });
  const [empresaId, setEmpresaId] = useState<number | ''>('');
  const [competencia, setCompetencia] = useState(competenciaPadrao);
  const [comDados, setComDados] = useState<Map<number, ClienteComDados> | null>(null);
  const [planilha, setPlanilha] = useState<PlanilhaFaturamento | null>(null);
  const [carregando, setCarregando] = useState(false);

  useEffect(() => {
    obterOpcoesEscala().then(setOpcoes).catch((e) => showToast(e?.message || 'Erro ao carregar empresas.', 'error'));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- carrega uma vez
  }, []);

  useEffect(() => {
    setComDados(null);
    listarClientesComDados(competencia)
      .then((l) => setComDados(new Map(l.map((c) => [c.empresa_id, c]))))
      .catch(() => setComDados(new Map()));
  }, [competencia]);

  useEffect(() => {
    setPlanilha(null);
    if (!empresaId || !/^\d{4}-\d{2}$/.test(competencia)) return;
    let ativo = true;
    setCarregando(true);
    gerarPlanilhaFaturamento({ empresaId: Number(empresaId), competencia })
      .then((p) => { if (ativo) setPlanilha(p); })
      .catch((e) => { if (ativo) showToast(e?.message || 'Erro ao apurar as quantidades.', 'error'); })
      .finally(() => { if (ativo) setCarregando(false); });
    return () => { ativo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recarrega por cliente/competência
  }, [empresaId, competencia]);

  const comInfo = opcoes.empresas.filter((e) => comDados?.has(e.id));
  const semInfo = opcoes.empresas.filter((e) => !comDados?.has(e.id));

  return (
    <>
      <div className="monitoramento-filters-card">
        <div className="filter-item" style={{ flex: 2, minWidth: 240 }}>
          <label>Cliente (empresa)</label>
          <select className="filter-select" value={empresaId} onChange={(e) => setEmpresaId(e.target.value ? Number(e.target.value) : '')}>
            <option value="">— Selecione —</option>
            {comDados ? (
              <>
                <optgroup label={`✓ Com informações (${comInfo.length})`}>
                  {comInfo.map((em) => <option key={em.id} value={em.id}>✓ {em.nome_empresa}</option>)}
                </optgroup>
                <optgroup label={`✕ Sem informações (${semInfo.length})`}>
                  {semInfo.map((em) => <option key={em.id} value={em.id}>✕ {em.nome_empresa}</option>)}
                </optgroup>
              </>
            ) : opcoes.empresas.map((em) => <option key={em.id} value={em.id}>{em.nome_empresa}</option>)}
          </select>
        </div>
        <div className="filter-item" style={{ minWidth: 160 }}>
          <label>Competência</label>
          <input type="month" className="filter-input" value={competencia} onChange={(e) => setCompetencia(e.target.value)} />
        </div>
        {carregando && <div className="filter-item" style={{ alignSelf: 'flex-end', color: '#64748b', fontSize: 13 }}>Apurando as quantidades...</div>}
      </div>

      <PlanilhaValoresFaturamento empresaId={empresaId} planilha={planilha} />
    </>
  );
};

export default PlanilhaValoresAba;
