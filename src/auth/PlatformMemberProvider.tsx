import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { Outlet, useNavigate } from 'react-router-dom'
import { signOut } from 'firebase/auth'
import { doc, onSnapshot } from 'firebase/firestore'
import { auth, db } from '../lib/firebase'
import { MSG_CONTA_INATIVADA, type PlatformMembro } from '../config/platformAcesso'
import { useAuth } from './AuthProvider'

type PlatformMemberContextValue = {
  membro: PlatformMembro | null
  /** Sem documento = usuário legado (acesso total até migrar). */
  legadoSemPerfil: boolean
  /** Falha ao ler o perfil. Não libera módulo. */
  erroPerfil: boolean
  loading: boolean
}

const PlatformMemberContext = createContext<PlatformMemberContextValue | undefined>(undefined)

export function PlatformMemberProvider() {
  const { user, loading: authLoading } = useAuth()
  const navigate = useNavigate()
  const [membro, setMembro] = useState<PlatformMembro | null>(null)
  const [legadoSemPerfil, setLegadoSemPerfil] = useState(false)
  const [erroPerfil, setErroPerfil] = useState(false)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (authLoading) return
    if (!user) {
      setMembro(null)
      setLegadoSemPerfil(false)
      setErroPerfil(false)
      setLoading(false)
      return
    }

    setLoading(true)
    const ref = doc(db, 'platformMembros', user.uid)
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (!snap.exists()) {
          setMembro(null)
          setLegadoSemPerfil(true)
          setErroPerfil(false)
          setLoading(false)
          return
        }
        const dados = snap.data() as PlatformMembro
        if (dados.ativo === false) {
          setMembro(dados)
          setLegadoSemPerfil(false)
          setErroPerfil(false)
          setLoading(false)
          void signOut(auth).finally(() => {
            navigate('/login', { replace: true, state: { motivo: 'inativa', mensagem: MSG_CONTA_INATIVADA } })
          })
          return
        }
        setMembro(dados)
        setLegadoSemPerfil(false)
        setErroPerfil(false)
        setLoading(false)
      },
      () => {
        setMembro(null)
        setLegadoSemPerfil(false)
        setErroPerfil(true)
        setLoading(false)
      },
    )
    return unsub
  }, [user, authLoading, navigate])

  const value = useMemo(
    () => ({ membro, legadoSemPerfil, erroPerfil, loading: authLoading || loading }),
    [membro, legadoSemPerfil, erroPerfil, authLoading, loading],
  )

  return (
    <PlatformMemberContext.Provider value={value}>
      <Outlet />
    </PlatformMemberContext.Provider>
  )
}

export function usePlatformMember() {
  const ctx = useContext(PlatformMemberContext)
  if (!ctx) {
    throw new Error('usePlatformMember deve ser usado dentro de PlatformMemberProvider')
  }
  return ctx
}