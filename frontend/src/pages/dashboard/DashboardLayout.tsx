import React, { useState } from 'react';
import { Redirect, Route, Switch } from 'react-router-dom';
import { IonContent, IonPage } from '@ionic/react';
import { useAuth } from '../../auth/AuthContext';
import { usePermissoes } from '../../auth/PermissoesContext';
import Sidebar from '../../components/Sidebar';
import CadastroEmpresas from './CadastroEmpresas';
import AdminUsuarios from './AdminUsuarios';
import PainelExecutivo from './PainelExecutivo';
import AgendaReuniones from './AgendaReuniones';
import AgendaSupervisao from './AgendaSupervisao';
import AgendaAdministrador from './AgendaAdministrador';
import GerenciamentoPermissoes from './GerenciamentoPermissoes';
import Parametro from './Parametro';
import Ra from './Ra';
import TaxasImpostos from './TaxasImpostos';
import Beneficios from './Beneficios';
import SuporteAdesao from './SuporteAdesao';
import CadastroGeolocalizacao from './CadastroGeolocalizacao';
import CadastroEscalistas from './CadastroEscalistas';
import Monitoramento from './Monitoramento';
import MonitoramentoEscalas from './monitoramento/MonitoramentoEscalas';
import Supervisao from './monitoramento/Supervisao';
import MonitoramentoFaturamento from './monitoramento/MonitoramentoFaturamento';
import CarteiraSupervisores from './monitoramento/CarteiraSupervisores';
import ESocialFechamento from './esocial/ESocialFechamento';
import ESocialFolhaReservada from './esocial/ESocialFolhaReservada';
import { calcularAcessoESocial } from '../../auth/acessoESocial';
import { calcularAcessoFaturamento } from '../../auth/acessoFaturamento';
import { podeVerFinanceiro } from '../../auth/acessoFinanceiro';
import Financeiro from './financeiro/Financeiro';
import RelatoriosFinanceiros from './financeiro/RelatoriosFinanceiros';
import { relatoriosPermitidos } from '../../auth/acessoRelatorios';
import { calcularAcessoEscalas } from '../../auth/acessoEscalas';
import { podeVerJuridico } from '../../auth/acessoJuridico';
import Juridico from './juridico/Juridico';
import ApontamentoInterno from './apontamento/ApontamentoInterno';
// import Ocorrencias from './Ocorrencias'; // TODO: ativar quando módulo Ocorrências for priorizado
import './DashboardLayout.css';

/** Página inicial do dashboard de acordo com o perfil do usuário logado. */
const PAGINA_INICIAL_POR_PERFIL: Record<string, string> = {
  administrador: '/dashboard/usuarios',
  consultor: '/dashboard/empresas',
  executivo_contas: '/dashboard/executivo',
  parametro: '/dashboard/parametro',
  ra: '/dashboard/ra',
  beneficios: '/dashboard/beneficios',
  supervisao: '/dashboard/monitoramento',
  supervisao_adm: '/dashboard/monitoramento',
  faturamento: '/dashboard/empresas',
  financeiro: '/dashboard/taxas',
  suporte: '/dashboard/usuarios',
  juridico: '/dashboard/juridico',
  escalista: '/dashboard/monitoramento/escalas',
};

/**
 * Rotas dos módulos customizáveis em Permissões e Grupos → módulo (ou item) exigido.
 * A liberação segue a regra única de auth/regrasPermissao.ts (MODULOS_PADRAO por perfil).
 */
const PERMISSAO_POR_ROTA: [string, string][] = [
  ['/dashboard/usuarios', 'usuarios'],
  ['/dashboard/empresas', 'empresas'],
  ['/dashboard/executivo', 'executivo'],
  ['/dashboard/agenda', 'agenda'],
  ['/dashboard/permissoes', 'permissoes'],
  ['/dashboard/parametro', 'parametro'],
  ['/dashboard/ra', 'ra'],
  ['/dashboard/beneficios', 'beneficios'],
  ['/dashboard/taxas', 'taxas.visualizar'],
  ['/dashboard/monitoramento', 'monitoramento'],
  // Menu Supervisão: mesma liberação do módulo Monitoramento
  ['/dashboard/supervisao', 'monitoramento'],
];

const PERFIS_CONHECIDOS = Object.keys(PAGINA_INICIAL_POR_PERFIL);

const DashboardLayout: React.FC = () => {
  const { usuario } = useAuth();
  const { permissoes, temPermissao } = usePermissoes();
  const [collapsed, setCollapsed] = useState(false);

  if (!usuario) {
    return <Redirect to="/login" />;
  }

  function podeAcessarRota(caminho: string): boolean {
    if (!usuario) return false;
    if (usuario.perfil === 'administrador') return true;
    // Escalista: nenhuma outra tela além das Escalas (o servidor também bloqueia as demais rotas)
    if (usuario.perfil === 'escalista') return false;
    if (caminho.startsWith('/dashboard/esocial-fechamento')) {
      return calcularAcessoESocial(usuario.perfil, permissoes).podeFechar;
    }
    if (caminho.startsWith('/dashboard/esocial-folha')) {
      return calcularAcessoESocial(usuario.perfil, permissoes).podeFolha;
    }
    // Módulos customizáveis: mesma regra do servidor (temPermissao → regrasPermissao.ts)
    const regra = PERMISSAO_POR_ROTA.find(([rota]) => caminho.startsWith(rota));
    return regra ? temPermissao(regra[1]) : false;
  }

  if (!PERFIS_CONHECIDOS.includes(usuario.perfil)) {
    return (
      <IonPage>
        <IonContent className="dashboard-content" fullscreen>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%', flexDirection: 'column', gap: 8, color: '#666' }}>
             <p style={{ fontSize: 16, fontWeight: 600 }}>Acesso não configurado</p>
             <p style={{ fontSize: 13 }}>Seu perfil ({usuario.perfil}) não tem acesso ao painel. Contate o administrador.</p>
          </div>
        </IonContent>
      </IonPage>
    );
  }

  const paginaInicial = PAGINA_INICIAL_POR_PERFIL[usuario.perfil];

  /** Sem acesso: volta à página inicial; se a própria página inicial foi bloqueada, mostra o aviso (evita tela em branco). */
  const semAcesso = (rota: string) => (rota === paginaInicial
    ? <div style={{ padding: 32, color: '#666' }}>Seu acesso a este módulo foi bloqueado em Permissões e Grupos. Fale com o administrador.</div>
    : <Redirect to={paginaInicial} />);

  return (
    <IonPage>
      <IonContent className="dashboard-content" fullscreen>
        <div className="dashboard-layout">
          <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((prev) => !prev)} />
          <main className="dashboard-main">
            <Switch>
              <Route exact path="/dashboard/empresas">
                {podeAcessarRota('/dashboard/empresas') ? <CadastroEmpresas /> : semAcesso('/dashboard/empresas')}
              </Route>
              <Route exact path="/dashboard/usuarios">
                {podeAcessarRota('/dashboard/usuarios') ? <AdminUsuarios /> : semAcesso('/dashboard/usuarios')}
              </Route>
              <Route exact path="/dashboard/usuarios/geolocalizacao">
                {(usuario.perfil === 'administrador' || usuario.perfil === 'suporte' || podeAcessarRota('/dashboard/usuarios')) ? (
                  <CadastroGeolocalizacao />
                ) : (
                  <Redirect to={paginaInicial} />
                )}
              </Route>
              <Route exact path="/dashboard/geolocalizacao">
                <Redirect to="/dashboard/usuarios/geolocalizacao" />
              </Route>
              <Route exact path="/dashboard/usuarios/escalistas">
                {usuario.perfil === 'administrador' || usuario.perfil === 'suporte' ? <CadastroEscalistas /> : <Redirect to={paginaInicial} />}
              </Route>
              <Route exact path="/dashboard/usuarios/suporte">
                <Redirect to="/dashboard/beneficios/acompanhamento" />
              </Route>
              <Route exact path="/dashboard/beneficios/acompanhamento">
                {podeAcessarRota('/dashboard/beneficios') ? <SuporteAdesao /> : semAcesso('/dashboard/beneficios')}
              </Route>
              <Route exact path="/dashboard/executivo">
                {podeAcessarRota('/dashboard/executivo') ? <PainelExecutivo /> : semAcesso('/dashboard/executivo')}
              </Route>
              <Route exact path="/dashboard/agenda">
                {!podeAcessarRota('/dashboard/agenda') ? (
                  semAcesso('/dashboard/agenda')
                ) : (usuario.perfil === 'supervisao' || usuario.perfil === 'supervisao_adm') ? (
                  // Visualização estilo Google Agenda: perfil Supervisão
                  <AgendaSupervisao />
                ) : usuario.perfil === 'administrador' ? (
                  // Administrador vê as duas agendas (executivos e supervisão)
                  <AgendaAdministrador />
                ) : (
                  <AgendaReuniones />
                )}
              </Route>
              <Route exact path="/dashboard/permissoes">
                {podeAcessarRota('/dashboard/permissoes') ? <GerenciamentoPermissoes /> : semAcesso('/dashboard/permissoes')}
              </Route>
              <Route exact path="/dashboard/parametro">
                {podeAcessarRota('/dashboard/parametro') ? <Parametro /> : semAcesso('/dashboard/parametro')}
              </Route>
              <Route exact path="/dashboard/ra">
                {podeAcessarRota('/dashboard/ra') ? <Ra /> : semAcesso('/dashboard/ra')}
              </Route>
              <Route exact path="/dashboard/esocial-fechamento">
                {podeAcessarRota('/dashboard/esocial-fechamento') ? <ESocialFechamento /> : semAcesso('/dashboard/esocial-fechamento')}
              </Route>
              <Route exact path="/dashboard/esocial-folha">
                {podeAcessarRota('/dashboard/esocial-folha') ? <ESocialFolhaReservada /> : semAcesso('/dashboard/esocial-folha')}
              </Route>
              <Route exact path="/dashboard/taxas">
                {podeAcessarRota('/dashboard/taxas') ? <TaxasImpostos /> : semAcesso('/dashboard/taxas')}
              </Route>
              <Route exact path="/dashboard/beneficios">
                {podeAcessarRota('/dashboard/beneficios') ? <Beneficios /> : semAcesso('/dashboard/beneficios')}
              </Route>
              {/* Escalas (lançamento, pacientes/locais e histórico de substituições): submenu do Monitoramento */}
              <Route exact path="/dashboard/monitoramento/escalas">
                {calcularAcessoEscalas(usuario.perfil, permissoes) ? <MonitoramentoEscalas />
                  : paginaInicial === '/dashboard/monitoramento/escalas'
                    ? <div style={{ padding: 32, color: '#666' }}>Seu acesso às Escalas foi bloqueado em Permissões e Grupos. Contate o administrador.</div>
                    : <Redirect to={paginaInicial} />}
              </Route>
              <Route exact path="/dashboard/faturamento">
                {calcularAcessoFaturamento(usuario.perfil, permissoes) ? <MonitoramentoFaturamento /> : <Redirect to={paginaInicial} />}
              </Route>
              <Route exact path="/dashboard/financeiro">
                {podeVerFinanceiro(usuario.perfil, permissoes) ? <Financeiro /> : <Redirect to={paginaInicial} />}
              </Route>
              <Route exact path="/dashboard/relatorios-financeiros">
                {relatoriosPermitidos(usuario.perfil, permissoes).length ? <RelatoriosFinanceiros /> : <Redirect to={paginaInicial} />}
              </Route>
              <Route exact path="/dashboard/juridico">
                {podeVerJuridico(usuario.perfil, permissoes) ? <Juridico />
                  : paginaInicial === '/dashboard/juridico'
                    ? <div style={{ padding: 32, color: '#666' }}>Seu acesso ao Jurídico foi bloqueado em Permissões e Grupos. Fale com o administrador.</div>
                    : <Redirect to={paginaInicial} />}
              </Route>
              {/* Apontamento interno: vale por usuário (Cadastro de Usuários), não por perfil; a tela confere a liberação */}
              <Route exact path="/dashboard/apontamento">
                <ApontamentoInterno />
              </Route>
              <Route exact path="/dashboard/supervisao">
                {podeAcessarRota('/dashboard/supervisao') ? <Supervisao /> : semAcesso('/dashboard/supervisao')}
              </Route>
              <Route exact path="/dashboard/supervisao/carteira">
                {podeAcessarRota('/dashboard/supervisao') ? <CarteiraSupervisores /> : semAcesso('/dashboard/supervisao')}
              </Route>
              {/* Endereços antigos (Escalas já foi submenu da Supervisão) */}
              <Route exact path="/dashboard/supervisao/escalas">
                <Redirect to="/dashboard/monitoramento/escalas" />
              </Route>
              <Route exact path="/dashboard/monitoramento/faturamento">
                <Redirect to="/dashboard/faturamento" />
              </Route>
              <Route path="/dashboard/monitoramento">
                {podeAcessarRota('/dashboard/monitoramento') ? <Monitoramento /> : semAcesso('/dashboard/monitoramento')}
              </Route>
              {/* <Route exact path="/dashboard/ocorrencias"> TODO: ativar quando módulo Ocorrências for priorizado
                {podeAcessarRota('/dashboard/ocorrencias') ? <Ocorrencias /> : semAcesso('/dashboard/ocorrencias')}
              </Route> */}
              <Route>
                <Redirect to={paginaInicial} />
              </Route>
            </Switch>
          </main>
        </div>
      </IonContent>
    </IonPage>
  );
};

export default DashboardLayout;
