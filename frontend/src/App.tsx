import { Redirect, Route } from 'react-router-dom';
import { IonApp, IonRouterOutlet, setupIonicReact } from '@ionic/react';
import { IonReactRouter } from '@ionic/react-router';
import { AuthProvider } from './auth/AuthContext';
import { PermissoesProvider } from './auth/PermissoesContext';
import { ToastProvider } from './components/ToastContext';
import Login from './pages/Login';
import PortalCooperado from './pages/PortalCooperado';
import AppCooperado from './pages/AppCooperado';
import DashboardLayout from './pages/dashboard/DashboardLayout';

import '@ionic/react/css/core.css';
import '@ionic/react/css/normalize.css';
import '@ionic/react/css/structure.css';
import '@ionic/react/css/typography.css';
import '@ionic/react/css/padding.css';
import '@ionic/react/css/float-elements.css';
import '@ionic/react/css/text-alignment.css';
import '@ionic/react/css/text-transformation.css';
import '@ionic/react/css/flex-utils.css';
import '@ionic/react/css/display.css';

import './theme/variables.css';
import './theme/forms.css';

setupIonicReact();

const App: React.FC = () => (
  <IonApp>
    <AuthProvider>
      <PermissoesProvider>
      <ToastProvider>
      <IonReactRouter>
        <IonRouterOutlet animated={false}>
          <Route exact path="/login">
            <Login />
          </Route>
          <Route exact path="/cooperado/cadastro">
            <PortalCooperado />
          </Route>
          <Route exact path="/cooperado/app">
            <AppCooperado />
          </Route>
          <Route exact path="/app/cooperado">
            <AppCooperado />
          </Route>
          <Route exact path="/dashboard">
            <DashboardLayout />
          </Route>
          <Route exact path="/dashboard/usuarios">
            <DashboardLayout />
          </Route>
          <Route exact path="/dashboard/usuarios/geolocalizacao">
            <DashboardLayout />
          </Route>
          <Route exact path="/dashboard/usuarios/escalistas">
            <DashboardLayout />
          </Route>
          <Route exact path="/dashboard/geolocalizacao">
            <DashboardLayout />
          </Route>
          <Route exact path="/dashboard/usuarios/suporte">
            <DashboardLayout />
          </Route>
          <Route exact path="/dashboard/beneficios/acompanhamento">
            <DashboardLayout />
          </Route>
          <Route exact path="/dashboard/empresas">
            <DashboardLayout />
          </Route>
          <Route exact path="/dashboard/executivo">
            <DashboardLayout />
          </Route>
          <Route exact path="/dashboard/agenda">
            <DashboardLayout />
          </Route>
          <Route exact path="/dashboard/permissoes">
            <DashboardLayout />
          </Route>
          <Route exact path="/dashboard/parametro">
            <DashboardLayout />
          </Route>
          <Route exact path="/dashboard/ra">
            <DashboardLayout />
          </Route>
          <Route exact path="/dashboard/taxas">
            <DashboardLayout />
          </Route>
          <Route exact path="/dashboard/esocial-fechamento">
            <DashboardLayout />
          </Route>
          <Route exact path="/dashboard/esocial-folha">
            <DashboardLayout />
          </Route>
          <Route exact path="/dashboard/beneficios">
            <DashboardLayout />
          </Route>
          <Route path="/dashboard/monitoramento">
            <DashboardLayout />
          </Route>
          <Route path="/dashboard/supervisao">
            <DashboardLayout />
          </Route>
          <Route exact path="/dashboard/faturamento">
            <DashboardLayout />
          </Route>
          <Route exact path="/dashboard/financeiro">
            <DashboardLayout />
          </Route>
          <Route exact path="/dashboard/relatorios-financeiros">
            <DashboardLayout />
          </Route>
          <Route exact path="/dashboard/juridico">
            <DashboardLayout />
          </Route>
          {/* Sem esta rota, abrir ou recarregar (F5) /dashboard/apontamento deixava a tela em branco */}
          <Route exact path="/dashboard/apontamento">
            <DashboardLayout />
          </Route>
          <Route exact path="/">
            <Redirect to="/login" />
          </Route>
        </IonRouterOutlet>
      </IonReactRouter>
      </ToastProvider>
      </PermissoesProvider>
    </AuthProvider>
  </IonApp>
);

export default App;
