import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { AuthProvider } from './auth/AuthProvider'
import { PlatformMemberProvider } from './auth/PlatformMemberProvider'
import HomeRedirect from './components/HomeRedirect'
import AcessoNegado from './views/AcessoNegado'
import AdminAcessos from './views/AdminAcessos'
import Login from './views/Login'
import ProtectedRoute from './components/ProtectedRoute'
import Layout from './components/Layout'
import Dashboard from './views/Dashboard'
import Solicitacoes from './views/Solicitacoes'
import NovaSolicitacao from './views/NovaSolicitacao'
import EditarSolicitacao from './views/EditarSolicitacao'
import SolicitacaoRegistrada from './views/SolicitacaoRegistrada'
import NovaConcessionaria from './views/NovaConcessionaria'
import Clientes from './views/Clientes'
import Processos from './views/Processos'
import ProcessoDetalhe from './views/ProcessoDetalhe'
import GestaoContratos from './views/GestaoContratos'
import GestaoContratoDetalhe, { GestaoVisaoGeral } from './views/GestaoContratoDetalhe'
import { GestaoProtocolos, GestaoProtocoloDetalhe } from './views/GestaoProtocolos'
import GestaoPontos from './views/GestaoPontos'
import GestaoPlanejamento from './views/GestaoPlanejamento'
import GestaoCronograma from './views/GestaoCronograma'
import GestaoMapa from './views/GestaoMapa'
import ConfiguracoesModulares from './views/ConfiguracoesModulares'
import EnsinarIA from './views/EnsinarIA'
import MetricasIA from './views/MetricasIA'
import { HomeScreen, LoginScreen, RegisterScreen } from './screens'
import AnaliseJobProvider from './context/AnaliseJobProvider'
import { ExigirSenhaAtualizada } from './views/TrocarSenha'
import './App.css'

function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
      <Routes>
        <Route path="/login" element={<Login />} />
        {/* Preview visual (sem auth / sem Firebase) — inspeção do design system */}
        <Route path="/ui/login" element={<LoginScreen />} />
        <Route path="/ui/register" element={<RegisterScreen />} />
        <Route path="/ui/home" element={<HomeScreen />} />
        <Route element={<ProtectedRoute />}>
          <Route element={<PlatformMemberProvider />}>
          <Route element={<ExigirSenhaAtualizada />}>
          <Route element={<AnaliseJobProvider />}>
          <Route path="/" element={<Layout />}>
            <Route index element={<HomeRedirect />} />
            <Route path="acesso-negado" element={<AcessoNegado />} />
            <Route path="admin/acessos" element={<AdminAcessos />} />
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="clientes" element={<Clientes />} />
            <Route path="processos" element={<Processos />} />
            <Route path="processos/:processoId" element={<ProcessoDetalhe />} />
            <Route path="solicitacoes" element={<Solicitacoes />} />
            <Route path="nova-solicitacao" element={<NovaSolicitacao />} />
            <Route path="solicitacoes/:id/editar" element={<EditarSolicitacao />} />
            <Route path="gestao-contratos" element={<GestaoContratos />} />
            <Route path="gestao-contratos/:contratoId" element={<GestaoContratoDetalhe />}>
              <Route index element={<GestaoVisaoGeral />} />
              <Route path="protocolos" element={<GestaoProtocolos />} />
              <Route path="protocolos/:protocoloId" element={<GestaoProtocoloDetalhe />} />
              <Route path="pontos" element={<GestaoPontos />} />
              <Route path="planejamento" element={<GestaoPlanejamento />} />
              <Route path="cronograma" element={<GestaoCronograma />} />
              <Route path="mapa" element={<GestaoMapa />} />
            </Route>
            <Route path="configuracoes" element={<ConfiguracoesModulares />} />
            <Route path="ensinar-ia" element={<EnsinarIA />} />
            <Route path="metricas-ia" element={<MetricasIA />} />
            <Route path="concessionarias/nova" element={<NovaConcessionaria />} />
            <Route path="solicitacao-registrada" element={<SolicitacaoRegistrada />} />
          </Route>
          </Route>
          </Route>
          </Route>
        </Route>
      </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}

export default App
