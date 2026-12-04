import { Link, useLocation } from 'react-router-dom'
import { rotaInicialMembro } from '../config/platformAcesso'
import { usePlatformMember } from '../auth/PlatformMemberProvider'

export default function AcessoNegado() {
  const location = useLocation()
  const { membro, legadoSemPerfil } = usePlatformMember()
  const destino = legadoSemPerfil ? '/dashboard' : rotaInicialMembro(membro)

  return (
    <section style={{ padding: '2rem', maxWidth: '32rem' }}>
      <h1>Acesso negado</h1>
      <p>Você não tem permissão para abrir esta parte do sistema.</p>
      {location.state && typeof location.state === 'object' && 'from' in location.state ? (
        <p>
          <small>Rota: {String((location.state as { from?: string }).from)}</small>
        </p>
      ) : null}
      <p>
        <Link to={destino}>Ir para sua área principal</Link>
      </p>
    </section>
  )
}