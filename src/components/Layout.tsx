import { useEffect, useState } from 'react'
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom'
import { LayoutDashboard, FileText, Plus, Building2, Users, FolderKanban, Menu, X, LogOut, Layers3, Brain, BarChart3, BriefcaseBusiness, Shield, CircleUserRound } from 'lucide-react'
import { logout } from '../services/auth/authService'
import { podeEscrever, podeGerirMembros, temModulo } from '../config/platformAcesso'
import { useAuth } from '../auth/AuthProvider'
import { usePlatformMember } from '../auth/PlatformMemberProvider'
import { moduloParaPathname } from '../utils/platformRota'
import './Layout.css'

export default function Layout() {
  const location = useLocation()
  const navigate = useNavigate()
  const { user } = useAuth()
  const { membro, legadoSemPerfil, erroPerfil, loading: loadingMembro } = usePlatformMember()
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)

  useEffect(() => {
    if (loadingMembro || erroPerfil || location.pathname === '/acesso-negado') return
    const modulo = moduloParaPathname(location.pathname)
    if (!modulo) return
    if (legadoSemPerfil || temModulo(membro, modulo, user?.email)) return
    navigate('/acesso-negado', { replace: true, state: { from: location.pathname } })
  }, [location.pathname, membro, legadoSemPerfil, erroPerfil, loadingMembro, navigate, user?.email])

  const show = (modulo: Parameters<typeof temModulo>[1]) =>
    !loadingMembro && !erroPerfil && (legadoSemPerfil || temModulo(membro, modulo, user?.email))
  const showAdmin = !loadingMembro && !erroPerfil && podeGerirMembros(membro, user?.email ?? null)
  const escreve = legadoSemPerfil || podeEscrever(membro)

  const handleLogout = async () => {
    await logout()
    navigate('/login', { replace: true })
  }

  const isActive = (path: string) => location.pathname === path

  const closeMobileMenu = () => setIsMobileMenuOpen(false)

  return (
    <div className={`layout-container${escreve ? '' : ' somente-leitura'}`}>
      {/* Botão hambúrguer - visível apenas no mobile */}
      <button 
        className="mobile-menu-toggle"
        onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
        aria-label="Toggle menu"
      >
        {isMobileMenuOpen ? <X size={24} /> : <Menu size={24} />}
      </button>

      {/* Backdrop - visível apenas no mobile quando menu está aberto */}
      {isMobileMenuOpen && (
        <div 
          className="mobile-backdrop"
          onClick={closeMobileMenu}
        />
      )}

      <aside className={`sidebar ${isMobileMenuOpen ? 'mobile-open' : ''}`}>
        <div className="sidebar-header">
          <img src="/logo420.png" alt="Baseinfra" className="sidebar-logo" />
        </div>
        <nav className="sidebar-nav">
          {loadingMembro && (
            <div className="nav-skeleton" aria-hidden="true">
              {Array.from({ length: 6 }, (_, index) => <span key={index} />)}
            </div>
          )}
          {erroPerfil && (
            <p className="nav-perfil-erro" role="alert">Não foi possível carregar seu acesso.</p>
          )}
          {show('dashboard') && (
            <Link
              to="/dashboard"
              className={`nav-item ${isActive('/dashboard') ? 'active' : ''}`}
              onClick={closeMobileMenu}
            >
              <LayoutDashboard size={20} />
              <span>Dashboard</span>
            </Link>
          )}
          {show('gestao_contratos') && (
            <Link
              to="/gestao-contratos"
              className={`nav-item ${location.pathname.startsWith('/gestao-contratos') ? 'active' : ''}`}
              onClick={closeMobileMenu}
            >
              <BriefcaseBusiness size={20} />
              <span>Gestão de Contratos</span>
            </Link>
          )}
          {show('solicitacoes') && (
            <Link
              to="/solicitacoes"
              className={`nav-item ${isActive('/solicitacoes') ? 'active' : ''}`}
              onClick={closeMobileMenu}
            >
              <FileText size={20} />
              <span>Solicitações</span>
            </Link>
          )}
          {show('clientes') && (
            <Link
              to="/clientes"
              className={`nav-item ${isActive('/clientes') ? 'active' : ''}`}
              onClick={closeMobileMenu}
            >
              <Users size={20} />
              <span>Clientes</span>
            </Link>
          )}
          {show('processos') && (
            <Link
              to="/processos"
              className={`nav-item ${location.pathname.startsWith('/processos') ? 'active' : ''}`}
              onClick={closeMobileMenu}
            >
              <FolderKanban size={20} />
              <span>Processos</span>
            </Link>
          )}
          {show('nova_solicitacao') && (
            <Link
              to="/nova-solicitacao"
              className={`nav-item ${isActive('/nova-solicitacao') ? 'active' : ''}`}
              onClick={closeMobileMenu}
            >
              <Plus size={20} />
              <span>Nova Solicitação</span>
            </Link>
          )}
          {show('ensinar_ia') && (
            <Link
              to="/ensinar-ia"
              className={`nav-item ${isActive('/ensinar-ia') ? 'active' : ''}`}
              onClick={closeMobileMenu}
            >
              <Brain size={20} />
              <span>Ensinar a IA</span>
            </Link>
          )}
          {show('metricas_ia') && (
            <Link
              to="/metricas-ia"
              className={`nav-item ${isActive('/metricas-ia') ? 'active' : ''}`}
              onClick={closeMobileMenu}
            >
              <BarChart3 size={20} />
              <span>Métricas IA</span>
            </Link>
          )}
          {show('configuracoes') && (
            <Link
              to="/configuracoes"
              className={`nav-item ${isActive('/configuracoes') ? 'active' : ''}`}
              onClick={closeMobileMenu}
            >
              <Layers3 size={20} />
              <span>Configurações</span>
            </Link>
          )}
          {show('concessionarias') && (
            <Link
              to="/concessionarias/nova"
              className={`nav-item ${isActive('/concessionarias/nova') ? 'active' : ''}`}
              onClick={closeMobileMenu}
            >
              <Building2 size={20} />
              <span>Nova Organização</span>
            </Link>
          )}
          {showAdmin && (
            <Link
              to="/admin/acessos"
              className={`nav-item ${location.pathname.startsWith('/admin/acessos') ? 'active' : ''}`}
              onClick={closeMobileMenu}
            >
              <Shield size={20} />
              <span>Acessos</span>
            </Link>
          )}
          <Link
            to="/perfil"
            className={`nav-item nav-item-conta ${location.pathname === '/perfil' ? 'active' : ''}`}
            onClick={closeMobileMenu}
          >
            <CircleUserRound size={20} />
            <span>Meu perfil</span>
          </Link>
          <button type="button" className="nav-item nav-item-button" onClick={handleLogout}>
            <LogOut size={20} />
            <span>Sair</span>
          </button>
        </nav>
      </aside>
      <main className="main-content">
        {erroPerfil ? (
          <p role="alert" style={{ padding: '2rem' }}>Não foi possível carregar seu acesso. Atualize a página ou entre de novo.</p>
        ) : (
          <Outlet />
        )}
      </main>
    </div>
  )
}
