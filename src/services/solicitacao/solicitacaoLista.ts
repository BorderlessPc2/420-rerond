import type { AnaliseJobState } from '../../models/AnaliseJob'
import type { Solicitacao, TipoRelatorio } from '../../models/Solicitacao'

/** Campos projetados na lista (sem textos de relatório). */
export const CAMPOS_SOLICITACAO_LISTA = [
  'titulo',
  'tipoObra',
  'localizacao',
  'descricao',
  'status',
  'createdAt',
  'updatedAt',
  'analisadoPorIA',
  'analisadoEm',
  'nomeConcessionaria',
  'concessionariaId',
  'tipoAnaliseId',
  'tipoAnaliseNomeUsado',
  'tipoAnaliseDescricao',
  'tipoRelatorio',
  'analiseVersaoAtual',
  'analiseJobStatus',
  'analiseJobProgress',
  'analiseJobStage',
  'activeAnaliseJobId',
  'analiseErroMensagem',
  'analiseRetryBlockedUntil',
  'processoId',
  'numeroRevisao',
  'interessado',
  'faseProjeto',
  'kilometragem',
  'rodovia',
] as const

export const CAMPOS_SOLICITACAO_METRICAS = [
  ...CAMPOS_SOLICITACAO_LISTA,
  'analiseErroCodigo',
  'analiseTelemetry',
  'assertividadeScore',
  'evidenceVerification',
  'documentRagChunkIds',
  'goldenCaseIdsInjetados',
  'feedbackIdsInjetados',
  'complementosChecklist',
] as const

export type SolicitacaoListaItem = {
  id: string
  titulo: string
  tipoObra: string
  localizacao: string
  descricao?: string
  status: NonNullable<Solicitacao['status']>
  createdAt?: Date
  updatedAt?: Date
  analisadoPorIA?: boolean
  analisadoEm?: Date
  nomeConcessionaria?: string | null
  concessionariaId?: string | null
  tipoAnaliseId?: string | null
  tipoAnaliseNomeUsado?: string | null
  tipoAnaliseDescricao?: string | null
  tipoRelatorio?: TipoRelatorio | null
  analiseVersaoAtual?: number | null
  analiseJobStatus?: AnaliseJobState | null
  analiseJobProgress?: number | null
  analiseJobStage?: string | null
  activeAnaliseJobId?: string | null
  analiseErroMensagem?: string | null
  analiseRetryBlockedUntil?: Date | null
  processoId?: string | null
  numeroRevisao?: string | null
  interessado?: string | null
  faseProjeto?: string | null
  kilometragem?: string | null
  rodovia?: string | null
  temRelatorio: boolean
  analiseErroCodigo?: string | null
  analiseTelemetry?: Solicitacao['analiseTelemetry']
  assertividadeScore?: Solicitacao['assertividadeScore']
  evidenceVerification?: Solicitacao['evidenceVerification']
  documentRagChunkIds?: string[] | null
  goldenCaseIdsInjetados?: string[] | null
  feedbackIdsInjetados?: string[] | null
  complementosChecklist?: string | null
  documentIndexSummary?: {
    readyCount?: number
    processingCount?: number
  } | null
  pdfCount?: number
}

export function podeMostrarRelatorio(
  item: Pick<
    SolicitacaoListaItem,
    'analisadoPorIA' | 'analiseVersaoAtual' | 'status' | 'analiseJobStatus'
  >,
): boolean {
  if (item.analisadoPorIA) return true
  if (item.analiseVersaoAtual != null) return true
  if (
    (item.status === 'aprovada' || item.status === 'rejeitada' || item.status === 'em_analise')
    && item.analiseJobStatus === 'completed'
  ) {
    return true
  }
  return false
}

export function patchListaItemJob(
  item: SolicitacaoListaItem,
  job: {
    state: AnaliseJobState
    progress: number
    id: string
    stage?: string | null
    error?: { message?: string } | null
    retryBlockedUntil?: Date | null
  },
): SolicitacaoListaItem {
  const terminal =
    job.state === 'completed'
    || job.state === 'failed'
    || job.state === 'blocked'
    || job.state === 'stale'
    || job.state === 'cancelled'
  return {
    ...item,
    analiseJobStatus: job.state,
    analiseJobProgress: job.progress,
    analiseJobStage: job.stage ?? item.analiseJobStage ?? null,
    activeAnaliseJobId: terminal ? null : job.id,
    analiseRetryBlockedUntil: job.retryBlockedUntil ?? item.analiseRetryBlockedUntil,
    analiseErroMensagem:
      job.state === 'failed' || job.state === 'blocked' || job.state === 'stale'
        ? (job.error?.message ?? item.analiseErroMensagem ?? 'Falha na análise.')
        : item.analiseErroMensagem,
    analisadoPorIA: job.state === 'completed' ? true : item.analisadoPorIA,
    temRelatorio: job.state === 'completed' ? true : item.temRelatorio,
  }
}

export function listaItemRelevanteIgual(a: SolicitacaoListaItem, b: SolicitacaoListaItem): boolean {
  return (
    a.analiseJobStatus === b.analiseJobStatus
    && a.analiseJobProgress === b.analiseJobProgress
    && a.analiseJobStage === b.analiseJobStage
    && a.activeAnaliseJobId === b.activeAnaliseJobId
    && a.analiseErroMensagem === b.analiseErroMensagem
    && a.analiseRetryBlockedUntil?.getTime() === b.analiseRetryBlockedUntil?.getTime()
    && a.analisadoPorIA === b.analisadoPorIA
    && a.temRelatorio === b.temRelatorio
    && a.status === b.status
  )
}
