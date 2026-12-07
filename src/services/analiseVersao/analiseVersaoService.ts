import {
  doc,
  getDoc,
  type Timestamp,
} from 'firebase/firestore'
import { httpsCallable } from 'firebase/functions'
import { db, functions } from '../../lib/firebase'
import type { AnaliseVersao } from '../../models/AnaliseVersao'

const isPermissionError = (err: unknown) => {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : ''
  const message = err instanceof Error ? err.message : String(err ?? '')
  return (
    code.includes('permission-denied') ||
    message.toLowerCase().includes('insufficient permissions') ||
    message.toLowerCase().includes('missing or insufficient permissions')
  )
}

const toDate = (value: unknown): Date | undefined => {
  if (!value) return undefined
  if (value instanceof Date) return value
  if (typeof value === 'object' && value !== null && 'toDate' in value) {
    return (value as Timestamp).toDate()
  }
  if (typeof value === 'string' || typeof value === 'number') {
    const date = new Date(value)
    if (!Number.isNaN(date.getTime())) return date
  }
  return undefined
}

const parseStringArray = (value: unknown): string[] | undefined =>
  Array.isArray(value) ? value.map(String) : undefined

const parseEvidenceVerification = (
  value: unknown,
): AnaliseVersao['evidenceVerification'] => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const raw = value as Record<string, unknown>
  return {
    totalItens: typeof raw.totalItens === 'number' ? raw.totalItens : 0,
    itensFrageis: parseStringArray(raw.itensFrageis) ?? [],
    percentualComEvidenciaCompleta:
      typeof raw.percentualComEvidenciaCompleta === 'number'
        ? raw.percentualComEvidenciaCompleta
        : 0,
  }
}

const parse = (id: string, raw: Record<string, unknown>): AnaliseVersao => ({
  id,
  solicitacaoId: String(raw.solicitacaoId ?? ''),
  versao: typeof raw.versao === 'number' ? raw.versao : Number(raw.versao) || 0,
  jobId: raw.jobId != null ? String(raw.jobId) : null,
  tipoAnaliseId: raw.tipoAnaliseId != null ? String(raw.tipoAnaliseId) : null,
  tipoRelatorio: raw.tipoRelatorio != null ? String(raw.tipoRelatorio) : null,
  parecerTecnico: raw.parecerTecnico != null ? String(raw.parecerTecnico) : null,
  checklistConformidade:
    raw.checklistConformidade != null ? String(raw.checklistConformidade) : null,
  relatorioIA: raw.relatorioIA != null ? String(raw.relatorioIA) : null,
  promptCustomizado: raw.promptCustomizado != null ? String(raw.promptCustomizado) : null,
  evidenceVerification: parseEvidenceVerification(raw.evidenceVerification),
  feedbackIdsInjetados: parseStringArray(raw.feedbackIdsInjetados),
  goldenCaseIdsInjetados: parseStringArray(raw.goldenCaseIdsInjetados),
  documentRagChunkIds: parseStringArray(raw.documentRagChunkIds),
  createdAt: toDate(raw.createdAt),
})

export type AnaliseVersaoMeta = {
  id: string
  versao: number
  createdAt?: Date
  jobId?: string | null
}

const listLeveCallable = () => httpsCallable(functions, 'listSolicitacoesLeve', { timeout: 60000 })

export async function listAnaliseVersoesMeta(solicitacaoId: string): Promise<AnaliseVersaoMeta[]> {
  try {
    const res = await listLeveCallable()({ action: 'versoesMeta', solicitacaoId })
    const data = res.data as {
      items?: Array<{ id: string; versao: number; createdAt?: string | null; jobId?: string | null }>
    }
    return (data.items ?? []).map((item) => ({
      id: item.id,
      versao: item.versao,
      createdAt: item.createdAt ? toDate(item.createdAt) : undefined,
      jobId: item.jobId ?? null,
    }))
  } catch (err) {
    if (isPermissionError(err)) return []
    console.warn('Não foi possível listar metadados de versões:', err)
    return []
  }
}

export async function getAnaliseVersao(
  solicitacaoId: string,
  versao: number,
): Promise<AnaliseVersao | null> {
  try {
    const ref = doc(db, 'solicitacoes', solicitacaoId, 'analiseVersoes', `v${versao}`)
    const snap = await getDoc(ref)
    if (!snap.exists()) return null
    return parse(snap.id, snap.data() as Record<string, unknown>)
  } catch (err) {
    if (isPermissionError(err)) return null
    console.warn('Não foi possível carregar versão de análise:', err)
    return null
  }
}
