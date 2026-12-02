import { doc, onSnapshot, type Unsubscribe } from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { db, functions } from '../../lib/firebase'

export type AnaliseFilaItem = {
  id: string
  solicitacaoId: string
  titulo?: string | null
}

export type AnaliseFilaState = {
  running: { solicitacaoId: string; jobId: string; titulo?: string | null } | null
  items: AnaliseFilaItem[]
}

export function subscribeAnaliseFila(
  userId: string,
  onChange: (state: AnaliseFilaState) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const ref = doc(db, 'analiseFila', userId)
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onChange({ running: null, items: [] })
        return
      }
      const raw = snap.data() as Record<string, unknown>
      const runningRaw = raw.running as Record<string, unknown> | null | undefined
      const running =
        runningRaw?.solicitacaoId && runningRaw?.jobId
          ? {
              solicitacaoId: String(runningRaw.solicitacaoId),
              jobId: String(runningRaw.jobId),
              titulo: runningRaw.titulo ? String(runningRaw.titulo) : null,
            }
          : null
      const items = Array.isArray(raw.items)
        ? raw.items.map((item) => {
            const row = item as Record<string, unknown>
            return {
              id: String(row.id ?? ''),
              solicitacaoId: String(row.solicitacaoId ?? ''),
              titulo: row.titulo ? String(row.titulo) : null,
            }
          }).filter((item) => item.id && item.solicitacaoId)
        : []
      onChange({ running, items })
    },
    (error) => {
      console.error('Erro ao acompanhar fila de análises:', error)
      onError?.(error)
    },
  )
}

export async function removerDaFilaAnalise(queueItemId: string): Promise<void> {
  const callable = httpsCallable(functions, 'gerenciarFilaAnalise', { timeout: 30000 })
  await callable({ action: 'remove', queueItemId })
}

export async function reordenarFilaAnalise(queueItemIds: string[]): Promise<void> {
  const callable = httpsCallable(functions, 'gerenciarFilaAnalise', { timeout: 30000 })
  await callable({ action: 'reorder', queueItemIds })
}

/** Tenta destravar a fila quando há itens aguardando sem job saudável em execução. */
export async function repararFilaAnalise(): Promise<void> {
  const callable = httpsCallable(functions, 'gerenciarFilaAnalise', { timeout: 30000 })
  await callable({ action: 'repair' })
}

/** Encerra job ativo (travado ou cancelado pelo usuário). Não inicia nova análise. */
export async function liberarAnaliseTravada(
  solicitacaoId: string,
  jobId?: string,
  options?: { force?: boolean },
): Promise<{ released: boolean }> {
  const callable = httpsCallable(functions, 'gerenciarFilaAnalise', { timeout: 30000 })
  const response = await callable({
    action: 'releaseStale',
    solicitacaoId,
    ...(jobId ? { jobId } : {}),
    ...(options?.force ? { force: true } : {}),
  })
  const data = response.data as { released?: boolean } | undefined
  return { released: Boolean(data?.released) }
}