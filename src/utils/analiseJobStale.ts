import type { AnaliseJob, AnaliseJobState } from '../models/AnaliseJob'

/** Espelha `JOB_LIMITS` e `isJobStale` em `functions/src/services/analysisPolicy.ts`. */
const STALE_MS: Partial<Record<AnaliseJobState, number>> = {
  uploaded: 12 * 60_000,
  queued: 20 * 60_000,
  extracting: 20 * 60_000,
  analyzing: 45 * 60_000,
  generating_report: 30 * 60_000,
  retry_waiting: 20 * 60_000,
  continuation_waiting: 20 * 60_000,
}

/** Tempo sem mudança de progresso, estágio ou heartbeat antes de avisar na lista. */
export const AVISO_ANALISE_PARADA_MS = 45_000

export function analiseParadaPorSilencio(ultimoAvancoMs: number, agora = Date.now()): boolean {
  return agora - ultimoAvancoMs >= AVISO_ANALISE_PARADA_MS
}

export function isAnaliseJobStale(job: Pick<AnaliseJob, 'state' | 'heartbeatAt' | 'updatedAt' | 'deadlineAt'>): boolean {
  const limit = STALE_MS[job.state]
  if (!limit) return false
  const ref = job.heartbeatAt ?? job.updatedAt
  const heartbeatMs = ref instanceof Date ? ref.getTime() : 0
  if (heartbeatMs > 0 && Date.now() - heartbeatMs > limit) return true
  if (job.deadlineAt instanceof Date && job.deadlineAt.getTime() <= Date.now()) return true
  return false
}