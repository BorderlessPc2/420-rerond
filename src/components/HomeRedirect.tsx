import { Navigate } from 'react-router-dom'
import { rotaInicialMembro } from '../config/platformAcesso'
import { usePlatformMember } from '../auth/PlatformMemberProvider'
import ModuloLoadingSkeleton from './loading/ModuloLoadingSkeleton'

export default function HomeRedirect() {
  const { membro, legadoSemPerfil, loading } = usePlatformMember()
  if (loading) {
    return <ModuloLoadingSkeleton variant="sessao" label="Carregando início" />
  }
  const destino = legadoSemPerfil ? '/dashboard' : rotaInicialMembro(membro)
  return <Navigate to={destino} replace />
}