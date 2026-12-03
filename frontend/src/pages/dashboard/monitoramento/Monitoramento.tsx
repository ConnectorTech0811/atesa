import React, { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { usePermissoes } from '../../../auth/PermissoesContext';
import { useAuth } from '../../../auth/AuthContext';
import { podeVerApontamentos } from '../../../auth/acessoApontamentos';
import MonitoramentoAjuste from './MonitoramentoAjuste';
import './Monitoramento.css';
import MonitoramentoDashboard from './MonitoramentoDashboard';
import MonitoramentoCooperados from './MonitoramentoCooperados';
import MonitoramentoJornadas from './MonitoramentoJornadas';
import MonitoramentoLogsAuditoria from './MonitoramentoLogsAuditoria';
import MonitoramentoCooperadoDetalhe from './MonitoramentoCooperadoDetalhe';
import MonitoramentoApontamentos, { FiltroApontamentos } from './MonitoramentoApontamentos';

// Apontamentos (consulta, ajustes e complementos) ficam só aqui desde 2026-11-27; relatórios, regras e
// fechamento continuam no menu Supervisão (Supervisao.tsx), cujo "Ver ajustes pendentes" abre esta aba filtrada.
// Ajuste (2026-12-03): ajustes em massa por cooperado e dia, sem mexer no layout da aba Apontamentos.
export type AbaMonitoramento = 'dashboard' | 'cooperados' | 'apontamentos' | 'ajuste' | 'jornadas' | 'logs';

export const Monitoramento: React.FC = () => {
  const location = useLocation<{ filtroApontamentos?: FiltroApontamentos } | undefined>();
  const filtroInicial = location.state?.filtroApontamentos;
  const { temPermissao } = usePermissoes();
  const { usuario } = useAuth();
  // Apontamentos e Ajuste: só perfis Supervisão / Supervisão Adm (e Administrador), além do item (2026-12-03)
  const verApontamentos = podeVerApontamentos(usuario?.perfil, temPermissao);
  // Cada aba depende do seu item em Permissões e Grupos (mesma regra do servidor)
  const abaVisivel: Record<AbaMonitoramento, boolean> = {
    dashboard: temPermissao('monitoramento.dashboard'),
    cooperados: temPermissao('monitoramento.cooperados'),
    apontamentos: verApontamentos,
    ajuste: verApontamentos,
    jornadas: temPermissao('monitoramento.jornadas'),
    logs: temPermissao('monitoramento.logs'),
  };
  const abasVisiveis = (Object.keys(abaVisivel) as AbaMonitoramento[]).filter((a) => abaVisivel[a]);
  const [abaEscolhida, setAbaAtiva] = useState<AbaMonitoramento | null>(
    filtroInicial && abaVisivel.apontamentos ? 'apontamentos' : null,
  );
  // Sem escolha (ou aba bloqueada depois): primeira aba visível
  const abaAtiva: AbaMonitoramento | undefined = abaEscolhida && abaVisivel[abaEscolhida] ? abaEscolhida : abasVisiveis[0];
  const [cooperadoSelecionadoId, setCooperadoSelecionadoId] = useState<number | null>(null);

  const handleVisualizarCooperado = abaVisivel.cooperados
    ? (candidatoId: number) => { setCooperadoSelecionadoId(candidatoId); }
    : undefined;

  const handleVoltarParaCooperados = () => {
    setCooperadoSelecionadoId(null);
    setAbaAtiva('cooperados');
  };

  return (
    <div className="monitoramento-container">
      {/* ── Cabeçalho do Módulo ── */}
      <div className="monitoramento-header">
        <div className="monitoramento-title-group">
          <h1>
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#4a9e4f" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
              <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
              <line x1="8" y1="21" x2="16" y2="21" />
              <line x1="12" y1="17" x2="12" y2="21" />
            </svg>
            Monitoramento
          </h1>
          <p>Acompanhamento dos cooperados, das jornadas registradas no App e do histórico de auditoria.</p>
        </div>
      </div>

      {/* Se estiver visualizando detalhe de um cooperado específico */}
      {cooperadoSelecionadoId !== null ? (
        <MonitoramentoCooperadoDetalhe
          candidatoId={cooperadoSelecionadoId}
          onVoltar={handleVoltarParaCooperados}
        />
      ) : (
        <>
          {/* ── Menu de Abas Superior ── */}
          <div className="monitoramento-tabs-nav">
            {abaVisivel.dashboard && (
              <button
                type="button"
                className={`monitoramento-tab-btn ${abaAtiva === 'dashboard' ? 'active' : ''}`}
                onClick={() => setAbaAtiva('dashboard')}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="3" y="3" width="7" height="9" />
                  <rect x="14" y="3" width="7" height="5" />
                  <rect x="14" y="12" width="7" height="9" />
                  <rect x="3" y="16" width="7" height="5" />
                </svg>
                Dashboard de Monitoramento
              </button>
            )}

            {abaVisivel.cooperados && (
              <button
                type="button"
                className={`monitoramento-tab-btn ${abaAtiva === 'cooperados' ? 'active' : ''}`}
                onClick={() => setAbaAtiva('cooperados')}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                  <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
                Cooperados
              </button>
            )}

            {abaVisivel.apontamentos && (
              <button
                type="button"
                className={`monitoramento-tab-btn ${abaAtiva === 'apontamentos' ? 'active' : ''}`}
                onClick={() => setAbaAtiva('apontamentos')}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M9 11l3 3L22 4" />
                  <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
                </svg>
                Apontamentos
              </button>
            )}

            {abaVisivel.ajuste && (
              <button
                type="button"
                className={`monitoramento-tab-btn ${abaAtiva === 'ajuste' ? 'active' : ''}`}
                onClick={() => setAbaAtiva('ajuste')}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 20h9" />
                  <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
                </svg>
                Ajuste
              </button>
            )}

            {abaVisivel.jornadas && (
              <button
                type="button"
                className={`monitoramento-tab-btn ${abaAtiva === 'jornadas' ? 'active' : ''}`}
                onClick={() => setAbaAtiva('jornadas')}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" />
                  <polyline points="12 6 12 12 16 14" />
                </svg>
                Jornadas
              </button>
            )}

            {abaVisivel.logs && (
              <button
                type="button"
                className={`monitoramento-tab-btn ${abaAtiva === 'logs' ? 'active' : ''}`}
                onClick={() => setAbaAtiva('logs')}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                </svg>
                Logs de Auditoria
              </button>
            )}
          </div>

          {!abaAtiva && (
            <div style={{ padding: 32, color: '#666' }}>
              Nenhuma aba do Monitoramento está liberada para você em Permissões e Grupos. Fale com o administrador.
            </div>
          )}

          {/* ── Conteúdo da Aba Ativa ── */}
          {abaAtiva === 'dashboard' && (
            <MonitoramentoDashboard
              onVisualizarCooperado={handleVisualizarCooperado}
              onIrParaCooperados={abaVisivel.cooperados ? () => setAbaAtiva('cooperados') : undefined}
              onIrParaApontamentos={abaVisivel.apontamentos ? () => setAbaAtiva('apontamentos') : undefined}
            />
          )}

          {abaAtiva === 'cooperados' && (
            <MonitoramentoCooperados
              onVisualizarCooperado={setCooperadoSelecionadoId}
            />
          )}

          {abaAtiva === 'apontamentos' && (
            <MonitoramentoApontamentos
              key={location.key}
              filtroInicial={filtroInicial}
              onVisualizarCooperado={handleVisualizarCooperado}
            />
          )}

          {abaAtiva === 'ajuste' && <MonitoramentoAjuste />}

          {abaAtiva === 'jornadas' && <MonitoramentoJornadas />}

          {abaAtiva === 'logs' && (
            <MonitoramentoLogsAuditoria />
          )}
        </>
      )}
    </div>
  );
};

export default Monitoramento;
