import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { Outlet } from 'react-router-dom'
import { doc, onSnapshot } from 'firebase/firestore'
import { db } from '../lib/firebase'
import type { PlatformMembro } from '../config/platformAcesso'
import { useAuth } from './AuthProvider'

type PlatformMemberContextValue = {
  membro: PlatformMembro | null
  /** Sem documento = usuário legado (acesso total até migrar). */
  legadoSemPerfil: boolean
  loading: boolean
}

const PlatformMemberContext = createContext<PlatformMemberContextValue | undefined>(undefined)

export function PlatformMemberProvider() {
  const { user, loading: authLoading } = useAuth()
  const [membro, setMembro] = useState<PlatformMembro | null>(null)
  const [legadoSemPerfil, setLegadoSemPerfil] = useState(false)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (authLoading) return
    if (!user) {
      setMembro(null)
      setLegadoSemPerfil(false)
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
        } else {
          setMembro(snap.data() as PlatformMembro)
          setLegadoSemPerfil(false)
        }
        setLoading(false)
      },
      () => {
        setMembro(null)
        setLegadoSemPerfil(true)
        setLoading(false)
      },
    )
    return unsub
  }, [user, authLoading])

  const value = useMemo(
    () => ({ membro, legadoSemPerfil, loading: authLoading || loading }),
    [membro, legadoSemPerfil, authLoading, loading],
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