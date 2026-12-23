import {
  doc,
  onSnapshot,
  type Unsubscribe,
} from 'firebase/firestore'
import { db } from '../../lib/firebase'
import { httpsCallable } from 'firebase/functions'
import { functions } from '../../lib/firebase'
import type { EscopoAnalise } from '../../models/Solicitacao'
import {
  type AnaliseJob,
  type AnaliseJobState,
  TERMINAL_JOB_STATES,
} from '../../models/AnaliseJob'
import { extractCallableErrorMessage } from '../../utils/callableErrorMessage'

const toDate = (value: unknown): Date | undefined => {
  if (!value) return undefined
  if (value instanceof Date) return value
  if (typeof value === 'object' && value !== null && 'toDate' in value) {
    return (value as { toDate: () => Date }).toDate()
  }
  return undefined
}

const parseJob = (
  solicitacaoId: string,
  jobId: string,
  raw: Record<string, unknown>,
): AnaliseJob => ({
  id: jobId,
  solicitacaoId,
  state: (raw.state as AnaliseJobState) ?? 'queued',
  progress: typeof raw.progress === 'number' ? raw.progress : 0,
  stage: raw.stage ? String(raw.stage) : undefined,
  loteAtual: typeof raw.loteAtual === 'number' ? raw.loteAtual : undefined,
  loteTotal: typeof raw.loteTotal === 'number' ? raw.loteTotal : undefined,
  error: raw.error
    ? {
        code: String((raw.error as Record<string, unknown>).code ?? 'unknown'),
        message: String((raw.error as Record<string, unknown>).message ?? 'Erro desconhecido'),
      }
    : null,
  promptCustomizado: raw.promptCustomizado ? String(raw.promptCustomizado) : null,
  tiposProjetoPraComparar: Array.isArray(raw.tiposProjetoPraComparar)
    ? raw.tiposProjetoPraComparar.map(String)
    : undefined,
  escopoAnalise: raw.escopoAnalise as AnaliseJob['escopoAnalise'],
  createdBy: raw.createdBy ? String(raw.createdBy) : null,
  createdAt: toDate(raw.createdAt),
  startedAt: toDate(raw.startedAt),
  completedAt: toDate(raw.completedAt),
  updatedAt: toDate(raw.updatedAt),
  heartbeatAt: toDate(raw.heartbeatAt),
  deadlineAt: toDate(raw.deadlineAt),
  phase: raw.phase === 'continuation' || raw.phase === 'retry' ? raw.phase : 'initial',
  failureCategory: raw.failureCategory ? String(raw.failureCategory) : null,
  retryable: typeof raw.retryable === 'boolean' ? raw.retryable : undefined,
  attemptCount: typeof raw.attemptCount === 'number' ? raw.attemptCount : undefined,
  retryCount: typeof raw.retryCount === 'number' ? raw.retryCount : undefined,
  continuationCount: typeof raw.continuationCount === 'number' ? raw.continuationCount : undefined,
  providerCallCount: typeof raw.providerCallCount === 'number' ? raw.providerCallCount : undefined,
  retryBlockedUntil: toDate(raw.retryBlockedUntil),
  manualRetryCount: typeof raw.manualRetryCount === 'number' ? raw.manualRetryCount : undefined,
})

export type EnqueueAnaliseResult =
  | { kind: 'started'; jobId: string; solicitacaoId: string; reused?: boolean }
  | { kind: 'queued'; solicitacaoId: string; queueItemId: string; position: number }

export async function enqueueAnaliseJob(params: {
  solicitacaoId: string
  promptCustomizado?: string
  tiposProjetoPraComparar?: string[]
  escopoAnalise?: EscopoAnalise
}): Promise<EnqueueAnaliseResult> {
  const callable = httpsCallable(functions, 'analisarSolicitacao', {
    timeout: 60000,
  })

  let response
  try {
    response = await callable({
      solicitacaoId: params.solicitacaoId,
      promptCustomizado: params.promptCustomizado,
      tiposProjetoPraComparar: params.tiposProjetoPraComparar,
      escopoAnalise: params.escopoAnalise,
    })
  } catch (error) {
    throw new Error(extractCallableErrorMessage(error, 'Erro ao iniciar ou enfileirar a análise.'))
  }

  const data = response.data as {
    jobId?: string
    solicitacaoId?: string
    reused?: boolean
    queued?: boolean
    queueItemId?: string
    position?: number
  } | undefined

  if (!data?.solicitacaoId) {
    throw new Error('Resposta inválida ao enfileirar análise.')
  }

  if (data.queued) {
    return {
      kind: 'queued',
      solicitacaoId: data.solicitacaoId,
      queueItemId: String(data.queueItemId ?? ''),
      position: typeof data.position === 'number' ? data.position : 0,
    }
  }

  if (!data.jobId) {
    throw new Error('Resposta inválida ao iniciar análise.')
  }

  return {
    kind: 'started',
    jobId: data.jobId,
    solicitacaoId: data.solicitacaoId,
    reused: Boolean(data.reused),
  }
}

export function subscribeAnaliseJob(
  solicitacaoId: string,
  jobId: string,
  onChange: (job: AnaliseJob) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  const jobRef = doc(db, 'solicitacoes', solicitacaoId, 'analiseJobs', jobId)
  const liveRef = doc(db, 'solicitacoes', solicitacaoId, 'analiseJobs', jobId, 'progress', 'live')
  let latestJob: AnaliseJob | null = null
  let unsubJob: Unsubscribe | null = null

  const emit = () => {
    if (latestJob) onChange(latestJob)
  }

  const applyJobSnap = (raw: Record<string, unknown>, id: string) => {
    latestJob = parseJob(solicitacaoId, id, raw)
    emit()
  }

  const ensureJobListener = () => {
    if (unsubJob) return
    unsubJob = onSnapshot(
      jobRef,
      (snap) => {
        if (!snap.exists()) return
        applyJobSnap(snap.data() as Record<string, unknown>, snap.id)
      },
      (error) => {
        console.error('Erro ao acompanhar job de análise:', error)
        onError?.(error)
      },
    )
  }

  const unsubLive = onSnapshot(
    liveRef,
    (snap) => {
      if (!snap.exists()) {
        ensureJobListener()
        return
      }
      const live = snap.data() as Record<string, unknown>
      const state = (live.state as AnaliseJob['state']) ?? latestJob?.state ?? 'queued'
      latestJob = {
        ...(latestJob ?? parseJob(solicitacaoId, jobId, {})),
        state,
        progress: typeof live.progress === 'number' ? live.progress : latestJob?.progress ?? 0,
        stage: live.stage ? String(live.stage) : latestJob?.stage,
        loteAtual: typeof live.loteAtual === 'number' ? live.loteAtual : latestJob?.loteAtual,
        loteTotal: typeof live.loteTotal === 'number' ? live.loteTotal : latestJob?.loteTotal,
        heartbeatAt: toDate(live.heartbeatAt) ?? latestJob?.heartbeatAt,
        updatedAt: toDate(live.updatedAt) ?? latestJob?.updatedAt,
      }
      emit()
      if (TERMINAL_JOB_STATES.includes(state)) {
        ensureJobListener()
      }
    },
    () => {
      ensureJobListener()
    },
  )

  return () => {
    unsubLive()
    unsubJob?.()
  }
}

export function waitForAnaliseJob(
  solicitacaoId: string,
  jobId: string,
): Promise<AnaliseJob> {
  return new Promise((resolve, reject) => {
    const unsubscribe = subscribeAnaliseJob(
      solicitacaoId,
      jobId,
      (job) => {
        if (TERMINAL_JOB_STATES.includes(job.state)) {
          unsubscribe()
          if (job.state === 'failed') {
            reject(new Error(job.error?.message ?? 'A análise falhou.'))
            return
          }
          resolve(job)
        }
      },
      (error) => {
        unsubscribe()
        reject(error)
      },
    )
  })
}
