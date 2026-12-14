import { lazy, Suspense, useEffect, type ReactNode } from 'react'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { AuthProvider } from './auth/AuthProvider'
import { PlatformMemberProvider } from './auth/PlatformMemberProvider'
import HomeRedirect from './components/HomeRedirect'
import AcessoNegado from './views/AcessoNegado'
import Login from './views/Login'
import ProtectedRoute from './components/ProtectedRoute'
import Layout from './components/Layout'
import ModuloLoadingSkeleton from './components/loading/ModuloLoadingSkeleton'
import GestaoLoadingSkeleton from './components/gestao/GestaoLoadingSkeleton'
import SolicitacaoLoadingSkeleton from './components/solicitacao/SolicitacaoLoadingSkeleton'
import { HomeScreen, LoginScreen, RegisterScreen } from './screens'
import AnaliseJobProvider from './context/AnaliseJobProvider'
import MeuPerfil from './views/MeuPerfil'
import { ExigirSenhaAtualizada } from './views/TrocarSenha'
import './App.css'

const AdminAcessos = lazy(() => import('./views/AdminAcessos'))
const Dashboard = lazy(() => import('./views/Dashboard'))
const Solicitacoes = lazy(() => import('./views/Solicitacoes'))
const NovaSolicitacao = lazy(() => import('./views/NovaSolicitacao'))
const EditarSolicitacao = lazy(() => import('./views/EditarSolicitacao'))
const SolicitacaoRegistrada = lazy(() => import('./views/SolicitacaoRegistrada'))
const NovaConcessionaria = lazy(() => import('./views/NovaConcessionaria'))
const Clientes = lazy(() => import('./views/Clientes'))
const Processos = lazy(() => import('./views/Processos'))
const ProcessoDetalhe = lazy(() => import('./views/ProcessoDetalhe'))
const GestaoContratos = lazy(() => import('./views/GestaoContratos'))
const GestaoContratoDetalhe = lazy(() => import('./views/GestaoContratoDetalhe'))
const GestaoVisaoGeral = lazy(() => import('./views/GestaoContratoDetalhe').then((mod) => ({ default: mod.GestaoVisaoGeral })))
const GestaoProtocolos = lazy(() => import('./views/GestaoProtocolos').then((mod) => ({ default: mod.GestaoProtocolos })))
const GestaoProtocoloDetalhe = lazy(() => import('./views/GestaoProtocolos').then((mod) => ({ default: mod.GestaoProtocoloDetalhe })))
const GestaoPontos = lazy(() => import('./views/GestaoPontos'))
const GestaoPlanejamento = lazy(() => import('./views/GestaoPlanejamento'))
const GestaoCronograma = lazy(() => import('./views/GestaoCronograma'))
const GestaoMapa = lazy(() => import('./views/GestaoMapa'))
const ConfiguracoesModulares = lazy(() => import('./views/ConfiguracoesModulares'))
const EnsinarIA = lazy(() => import('./views/EnsinarIA'))
const MetricasIA = lazy(() => import('./views/MetricasIA'))

function pagina(node: ReactNode, fallback: ReactNode) {
  return <Suspense fallback={fallback}>{node}</Suspense>
}

function App() {
  useEffect(() => {
    document.getElementById('boot-splash')?.remove()
  }, [])

  return (
    <BrowserRouter>
      <AuthProvider>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/ui/login" element={<LoginScreen />} />
        <Route path="/ui/register" element={<RegisterScreen />} />
        <Route path="/ui/home" element={<HomeScreen />} />
        <Route element={<ProtectedRoute />}>
          <Route element={<PlatformMemberProvider />}>
          <Route element={<ExigirSenhaAtualizada />}>
          <Route element={<AnaliseJobProvider />}>
          <Route path="/" element={<Layout />}>
            <Route index element={<HomeRedirect />} />
            <Route path="perfil" element={<MeuPerfil />} />
            <Route path="acesso-negado" element={<AcessoNegado />} />
            <Route path="admin/acessos" element={pagina(<AdminAcessos />, <ModuloLoadingSkeleton variant="admin" label="Carregando administração de acessos" />)} />
            <Route path="dashboard" element={pagina(<Dashboard />, <ModuloLoadingSkeleton variant="dashboard" label="Carregando dashboard" />)} />
            <Route path="clientes" element={pagina(<Clientes />, <ModuloLoadingSkeleton variant="tabela" label="Carregando clientes" />)} />
            <Route path="processos" element={pagina(<Processos />, <ModuloLoadingSkeleton variant="tabela" label="Carregando processos" />)} />
            <Route path="processos/:processoId" element={pagina(<ProcessoDetalhe />, <ModuloLoadingSkeleton variant="detalhe" label="Carregando processo" />)} />
            <Route path="solicitacoes" element={pagina(<Solicitacoes />, <SolicitacaoLoadingSkeleton variant="lista" label="Carregando solicitações" />)} />
            <Route path="nova-solicitacao" element={pagina(<NovaSolicitacao />, <SolicitacaoLoadingSkeleton variant="formulario" label="Carregando nova solicitação" />)} />
            <Route path="solicitacoes/:id/editar" element={pagina(<EditarSolicitacao />, <SolicitacaoLoadingSkeleton variant="formulario" label="Carregando solicitação" />)} />
            <Route path="gestao-contratos" element={pagina(<GestaoContratos />, <GestaoLoadingSkeleton variant="contratos" label="Carregando contratos" />)} />
            <Route path="gestao-contratos/:contratoId" element={pagina(<GestaoContratoDetalhe />, <GestaoLoadingSkeleton variant="detalhe" label="Carregando contrato" />)}>
              <Route index element={<GestaoVisaoGeral />} />
              <Route path="protocolos" element={<GestaoProtocolos />} />
              <Route path="protocolos/:protocoloId" element={<GestaoProtocoloDetalhe />} />
              <Route path="pontos" element={<GestaoPontos />} />
              <Route path="planejamento" element={<GestaoPlanejamento />} />
              <Route path="cronograma" element={<GestaoCronograma />} />
              <Route path="mapa" element={<GestaoMapa />} />
            </Route>
            <Route path="configuracoes" element={pagina(<ConfiguracoesModulares />, <ModuloLoadingSkeleton variant="hub-tabs" label="Carregando configurações" />)} />
            <Route path="ensinar-ia" element={pagina(<EnsinarIA />, <ModuloLoadingSkeleton variant="ensinar-ia" label="Carregando Ensinar a IA" />)} />
            <Route path="metricas-ia" element={pagina(<MetricasIA />, <SolicitacaoLoadingSkeleton variant="metricas" label="Carregando métricas" />)} />
            <Route path="concessionarias/nova" element={pagina(<NovaConcessionaria />, <ModuloLoadingSkeleton variant="detalhe" label="Carregando organização" />)} />
            <Route path="solicitacao-registrada" element={pagina(<SolicitacaoRegistrada />, <SolicitacaoLoadingSkeleton variant="formulario" label="Carregando confirmação" />)} />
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
