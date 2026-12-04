import { Navigate, useLocation } from 'react-router-dom'
import { temModulo, type PlatformModuloId } from '../config/platformAcesso'
import { useAuth } from '../auth/AuthProvider'
import { usePlatformMember } from '../auth/PlatformMemberProvider'

export default function RequirePlatformModulo({
  modulo,
  children,
}: {
  modulo: PlatformModuloId
  children: React.ReactNode
}) {
  const location = useLocation()
  const { user } = useAuth()
  const { membro, legadoSemPerfil, loading } = usePlatformMember()

  if (loading) {
    return (
      <div className="auth-loading-screen">
        <p>Carregando permissões…</p>
      </div>
    )
  }

  if (legadoSemPerfil || temModulo(membro, modulo, user?.email)) {
    return <>{children}</>
  }

  return <Navigate to="/acesso-negado" replace state={{ from: location.pathname }} />
}