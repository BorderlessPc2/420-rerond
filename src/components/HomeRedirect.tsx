import { Navigate } from 'react-router-dom'
import { rotaInicialMembro } from '../config/platformAcesso'
import { usePlatformMember } from '../auth/PlatformMemberProvider'

export default function HomeRedirect() {
  const { membro, legadoSemPerfil, loading } = usePlatformMember()
  if (loading) {
    return (
      <div className="auth-loading-screen">
        <p>Carregando…</p>
      </div>
    )
  }
  const destino = legadoSemPerfil ? '/dashboard' : rotaInicialMembro(membro)
  return <Navigate to={destino} replace />
}