import { useEffect, useMemo, useState } from 'react'
import {
  FileSearch,
  FileText,
  Scale,
  Sparkles,
  CheckCircle2,
  Minimize2,
  Maximize2,
  EyeOff,
  X,
  ChevronDown,
  ChevronUp,
  Trash2,
} from 'lucide-react'
import type { AnaliseFilaItem, AnaliseFilaState } from '../services/solicitacao/analiseQueueClient'
import {
  type AnaliseJobState,
  JOB_STATE_LABELS,
  mapJobStateToOverlayStage,
} from '../models/AnaliseJob'
import { humanizeAnaliseJobStage } from '../utils/humanizeAnaliseJobStage'
import './AnaliseProgressOverlay.css'

export type AnaliseProgressOverlayProps = {
  active: boolean
  titulo?: string
  nomeConcessionaria?: string | null
  concessionariaId?: string | null
  jobState?: AnaliseJobState | null
  progress?: number | null
  stage?: string | null
  errorMessage?: string | null
  /** Fecha o overlay (ex.: após falha). */
  onDismiss?: () => void
  /** Reabre análise na mesma solicitação após falha. */
  onRetry?: () => void
  retryCooldownSeconds?: number
  /** Painel totalmente oculto; a análise segue em segundo plano. */
  uiHidden?: boolean
  minimized?: boolean
  onMinimize?: () => void
  onExpand?: () => void
  onHide?: () => void
  onShow?: () => void
  /** Remove o chip flutuante da tela (análise continua). */
  onDismissChip?: () => void
  /** Encerra a execução em andamento (não inicia nova análise). */
  onStopStuck?: () => void
  stoppingStuck?: boolean
  /** Fila aguardando — exibida no mesmo modal de progresso. */
  fila?: AnaliseFilaState
  filaBusy?: boolean
  onQueueRemove?: (queueItemId: string) => void
  onQueueMove?: (queueItemId: string, direction: 'up' | 'down') => void
  /** Sem job rastreado no cliente, só fila / transição. */
  queueOnly?: boolean
  /** Progresso, estágio e heartbeat parados. */
  semAvanco?: boolean
  /** A lista já mostra o aviso; o painel de encerrar fica só no toast. */
  ocultarPainelTravado?: boolean
}

type Stage = {
  id: string
  label: string
  detail: string
  targetPercent: number
  icon: 'docs' | 'normas' | 'pdf' | 'checklist' | 'parecer' | 'done'
}

const STAGES: Stage[] = [
  {
    id: 'prep',
    label: 'Preparando análise',
    detail: 'Validando escopo e metadados da solicitação',
    targetPercent: 12,
    icon: 'docs',
  },
  {
    id: 'normas',
    label: 'Carregando normas de referência',
    detail: 'ANTT/SUROD e diretrizes da concessionária',
    targetPercent: 28,
    icon: 'normas',
  },
  {
    id: 'pdfs',
    label: 'Extraindo documentos do projeto',
    detail: 'Lendo e preparando PDFs para análise',
    targetPercent: 48,
    icon: 'pdf',
  },
  {
    id: 'checklist',
    label: 'Analisando conformidade',
    detail: 'Avaliando checklist item a item com IA',
    targetPercent: 72,
    icon: 'checklist',
  },
  {
    id: 'parecer',
    label: 'Gerando relatório técnico',
    detail: 'Montando parecer no formato da concessionária',
    targetPercent: 90,
    icon: 'parecer',
  },
  {
    id: 'final',
    label: 'Finalizando',
    detail: 'Consolidando checklist, conferência e conclusão',
    targetPercent: 97,
    icon: 'done',
  },
]

function StageIcon({ kind, active }: { kind: Stage['icon']; active: boolean }) {
  const props = { size: 16, strokeWidth: 2.2 }
  const className = active ? 'apo-stage-icon apo-stage-icon-active' : 'apo-stage-icon'
  switch (kind) {
    case 'docs':
      return <FileText {...props} className={className} />
    case 'normas':
      return <Scale {...props} className={className} />
    case 'pdf':
      return <FileSearch {...props} className={className} />
    case 'checklist':
      return <CheckCircle2 {...props} className={className} />
    case 'parecer':
      return <Sparkles {...props} className={className} />
    default:
      return <CheckCircle2 {...props} className={className} />
  }
}

export default function AnaliseProgressOverlay({
  active,
  titulo,
  nomeConcessionaria,
  concessionariaId,
  jobState,
  progress,
  stage,
  errorMessage,
  onDismiss,
  onRetry,
  retryCooldownSeconds = 0,
  uiHidden = false,
  minimized = false,
  onMinimize,
  onExpand,
  onHide,
  onShow,
  onDismissChip,
  onStopStuck,
  stoppingStuck = false,
  fila,
  filaBusy = false,
  onQueueRemove,
  onQueueMove,
  queueOnly = false,
  semAvanco = false,
  ocultarPainelTravado = false,
}: AnaliseProgressOverlayProps) {
  const queueItems = fila?.items ?? []
  const showQueue = queueItems.length > 0
  const [simulatedPercent, setSimulatedPercent] = useState(0)
  const [simulatedStageIndex, setSimulatedStageIndex] = useState(0)
  const usesRealJob = Boolean(jobState)
  const isFailed =
    jobState === 'failed' || jobState === 'blocked' || jobState === 'stale' || jobState === 'cancelled'

  const concessionariaLabel = useMemo(() => {
    if (nomeConcessionaria?.trim()) return nomeConcessionaria.trim()
    if (concessionariaId === 'eco101') return 'Ecovias / ECO101'
    if (concessionariaId === 'motiva') return 'Motiva'
    if (concessionariaId === 'arteris') return 'Arteris'
    return 'Concessionária'
  }, [nomeConcessionaria, concessionariaId])

  const stageIndex = useMemo(() => {
    if (!jobState) return simulatedStageIndex
    const stageId = mapJobStateToOverlayStage(jobState)
    const idx = STAGES.findIndex((stage) => stage.id === stageId)
    return idx >= 0 ? idx : simulatedStageIndex
  }, [jobState, simulatedStageIndex])

  const displayPercent = useMemo(() => {
    if (queueOnly && !usesRealJob) return 0
    if (isFailed) return 0
    if (jobState === 'completed') return 100
    if (typeof progress === 'number' && progress > 0) return Math.round(progress)
    return Math.round(simulatedPercent)
  }, [jobState, progress, simulatedPercent, queueOnly, usesRealJob])

  const current = STAGES[Math.min(stageIndex, STAGES.length - 1)]

  useEffect(() => {
    if (!active) {
      setSimulatedPercent(0)
      setSimulatedStageIndex(0)
      return
    }
    if (isFailed) onExpand?.()
  }, [active, isFailed, onExpand])

  useEffect(() => {
    if (!active || usesRealJob) {
      setSimulatedPercent(0)
      setSimulatedStageIndex(0)
      return
    }

    setSimulatedPercent(3)
    setSimulatedStageIndex(0)

    const startedAt = Date.now()
    const timer = window.setInterval(() => {
      const elapsed = Date.now() - startedAt
      let next = 3
      if (elapsed < 4000) next = 3 + (elapsed / 4000) * 20
      else if (elapsed < 12000) next = 23 + ((elapsed - 4000) / 8000) * 27
      else if (elapsed < 28000) next = 50 + ((elapsed - 12000) / 16000) * 28
      else if (elapsed < 55000) next = 78 + ((elapsed - 28000) / 27000) * 14
      else next = 92 + Math.min(5, ((elapsed - 55000) / 60000) * 5)

      setSimulatedPercent((prev) => Math.max(prev, Math.min(97, next)))

      const idx = STAGES.findIndex((s) => next < s.targetPercent)
      setSimulatedStageIndex(idx === -1 ? STAGES.length - 1 : Math.max(0, idx))
    }, 500)

    return () => window.clearInterval(timer)
  }, [active, usesRealJob])

  if (!active) return null

  const currentLabel = jobState ? JOB_STATE_LABELS[jobState] : current.label
  const liveStageDetail = humanizeAnaliseJobStage(stage)
  const compactLabel = liveStageDetail ?? currentLabel
  const currentDetail = isFailed
    ? errorMessage ?? 'Ocorreu um erro durante o processamento.'
    : semAvanco
      ? 'O progresso não mudou. A lista de solicitações continua disponível.'
      : liveStageDetail ?? current.detail

  if (uiHidden && !isFailed && onShow) {
    return (
      <div
        className="apo-hidden-chip-shell"
        aria-live="polite"
        role="group"
        aria-label="Indicador de análise em andamento"
      >
        <button
          type="button"
          className="apo-hidden-chip"
          onClick={onShow}
          aria-label={`Análise em andamento, ${displayPercent} por cento. Passe o mouse para detalhes ou clique para exibir.`}
          title="Exibir progresso da análise"
        >
          <Sparkles size={16} className="apo-hidden-chip-icon" aria-hidden />
          <span className="apo-hidden-chip-copy">
            <strong>{queueOnly ? 'Fila de análises' : semAvanco ? 'Sem avanço recente' : 'Análise em andamento'}</strong>
            <span>
              {queueOnly
                ? `${queueItems.length} aguardando`
                : `${displayPercent}% · ${compactLabel}`}
            </span>
          </span>
          <span className="apo-hidden-chip-action">Exibir</span>
        </button>
        {onDismissChip && (
          <button
            type="button"
            className="apo-hidden-chip-dismiss"
            onClick={(event) => {
              event.stopPropagation()
              onDismissChip()
            }}
            aria-label="Fechar indicador de análise"
            title="Fechar indicador"
          >
            <X size={15} aria-hidden />
          </button>
        )}
      </div>
    )
  }

  const shortTitle = titulo?.trim() || 'Solicitação'

  if (minimized && !isFailed) {
    return (
      <div className="apo-minimized" role="status" aria-live="polite">
        <button
          type="button"
          className="apo-minimized-main"
          onClick={() => onExpand?.()}
          title="Expandir progresso da análise"
        >
          <Sparkles size={16} className="apo-minimized-icon" />
          <div className="apo-minimized-copy">
            <strong>{semAvanco ? 'Sem avanço recente' : 'Análise em andamento'}</strong>
            <span>
              {displayPercent}% · {compactLabel}
            </span>
          </div>
          <div className="apo-minimized-bar" aria-hidden>
            <div className="apo-minimized-bar-fill" style={{ width: `${displayPercent}%` }} />
          </div>
        </button>
        <button
          type="button"
          className="apo-minimized-expand"
          onClick={() => onExpand?.()}
          aria-label="Expandir modal de progresso"
        >
          <Maximize2 size={16} />
        </button>
        {onHide && (
          <button
            type="button"
            className="apo-minimized-hide"
            onClick={onHide}
            aria-label="Ocultar indicador de análise"
            title="Ocultar"
          >
            <EyeOff size={16} />
          </button>
        )}
      </div>
    )
  }

  return (
    <div className="apo-overlay" role="alertdialog" aria-modal="true" aria-labelledby="apo-title">
      <div className="apo-card">
        <div className="apo-brand-row">
          <img src="/logo420.png" alt="BaseInfra" className="apo-brand-logo" />
          <div className="apo-brand-actions">
            <span className="apo-brand-badge">Análise por IA</span>
            {isFailed && onDismiss && (
              <button
                type="button"
                className="apo-icon-btn"
                onClick={onDismiss}
                aria-label="Fechar"
                title="Fechar"
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>

        <h2 id="apo-title" className="apo-title">
          {queueOnly
            ? 'Aguardando na fila'
            : jobState === 'blocked'
              ? 'Análise bloqueada'
              : jobState === 'stale'
                ? 'Análise interrompida'
                : isFailed
                  ? 'Falha na análise'
                  : semAvanco
              ? 'Análise sem avanço'
              : 'Gerando relatório técnico'}
        </h2>
        <p className="apo-subtitle">
          {queueOnly ? (
            <>
              <strong>{queueItems.length}</strong> análise{queueItems.length === 1 ? '' : 's'} na fila
              {showQueue ? ' — a próxima inicia automaticamente quando possível.' : ''}
            </>
          ) : (
            <>
              Processando <strong title={shortTitle}>{shortTitle}</strong>
              {' · '}
              <span className="apo-concessionaria">{concessionariaLabel}</span>
            </>
          )}
        </p>

        {!queueOnly && (
          <>
            <div className="apo-percent-block" aria-live="polite">
              <div className="apo-percent">{displayPercent}%</div>
              <div className="apo-current-stage">
                <StageIcon kind={current.icon} active />
                <div>
                  <div className="apo-current-label">{currentLabel}</div>
                  <div className="apo-current-detail">{currentDetail}</div>
                </div>
              </div>
            </div>

            <div
              className={semAvanco ? 'apo-bar apo-bar-stalled' : 'apo-bar'}
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={displayPercent}
              aria-label="Progresso da análise"
            >
              <div className="apo-bar-fill" style={{ width: `${displayPercent}%` }} />
              <div className="apo-bar-glow" style={{ left: `calc(${displayPercent}% - 12px)` }} />
            </div>
          </>
        )}

        {showQueue && (
          <section className="apo-queue" aria-label="Fila de análises">
            <div className="apo-queue-head">
              <strong>Na fila</strong>
              <span>{queueItems.length} aguardando</span>
            </div>
            <ol className="apo-queue-list">
              {queueItems.map((item: AnaliseFilaItem, index) => (
                <li key={item.id} className="apo-queue-item">
                  <span className="apo-queue-pos">{index + 1}</span>
                  <div className="apo-queue-copy">
                    <strong title={item.titulo || item.solicitacaoId}>
                      {item.titulo || `Solicitação ${item.solicitacaoId.slice(0, 8)}…`}
                    </strong>
                    <small>Aguardando vez</small>
                  </div>
                  {onQueueRemove && onQueueMove && (
                    <div className="apo-queue-actions">
                      <button
                        type="button"
                        disabled={filaBusy || index === 0}
                        onClick={() => onQueueMove(item.id, 'up')}
                        aria-label="Subir na fila"
                      >
                        <ChevronUp size={12} />
                      </button>
                      <button
                        type="button"
                        disabled={filaBusy || index === queueItems.length - 1}
                        onClick={() => onQueueMove(item.id, 'down')}
                        aria-label="Descer na fila"
                      >
                        <ChevronDown size={12} />
                      </button>
                      <button
                        type="button"
                        className="danger"
                        disabled={filaBusy}
                        onClick={() => onQueueRemove(item.id)}
                        aria-label="Remover da fila"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          </section>
        )}

        {!queueOnly && (
        <ol className="apo-stages">
          {STAGES.map((stage, index) => {
            const done = index < stageIndex
            const currentStage = index === stageIndex
            return (
              <li
                key={stage.id}
                className={[
                  'apo-stage',
                  done ? 'apo-stage-done' : '',
                  currentStage ? 'apo-stage-current' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <span className="apo-stage-marker">
                  {done ? <CheckCircle2 size={14} /> : <StageIcon kind={stage.icon} active={currentStage} />}
                </span>
                <span className="apo-stage-text">{stage.label}</span>
              </li>
            )
          })}
        </ol>
        )}

        {onStopStuck && !queueOnly && !isFailed && !ocultarPainelTravado && (
          <section className="apo-stuck-panel" aria-label="Encerrar análise em andamento">
            <p className="apo-stuck-title">Análise travada ou sem progresso?</p>
            <p className="apo-stuck-text">
              Você pode encerrar esta execução. Isso não inicia outra análise automaticamente — quando quiser, gere o relatório de novo na própria solicitação.
            </p>
            <button
              type="button"
              className="apo-stop-analysis-btn"
              onClick={onStopStuck}
              disabled={stoppingStuck}
            >
              {stoppingStuck ? 'Encerrando…' : 'Parar esta análise'}
            </button>
          </section>
        )}

        <p className="apo-hint">
          {queueOnly
            ? 'Você pode reordenar ou remover itens. Minimize para continuar navegando — a próxima análise inicia sozinha.'
            : isFailed
            ? jobState === 'blocked' && /cr[eé]dito|billing|cota/i.test(errorMessage ?? '')
              ? 'Corrija créditos ou billing do provedor e tente novamente manualmente.'
              : jobState === 'stale'
                ? 'A execução foi interrompida. Tente novamente manualmente.'
                : 'Edite a solicitação para ajustar PDFs se necessário e use Tentar novamente na mesma ficha — não é preciso abrir um processo novo.'
            : 'Minimize ou oculte para navegar livremente. A análise continua em segundo plano.'}
        </p>

        {(!isFailed || queueOnly) && (
          <div className="apo-running-actions">
            <button type="button" className="apo-minimize-cta" onClick={() => onMinimize?.()}>
              <Minimize2 size={15} />
              Minimizar e continuar navegando
            </button>
            {onHide && (
              <button type="button" className="apo-hide-cta" onClick={onHide}>
                <EyeOff size={15} />
                Ocultar
              </button>
            )}
          </div>
        )}

        {isFailed && (onRetry || onDismiss) && (
          <div className="apo-failed-actions">
            {onRetry && (
              <button type="button" className="apo-retry" onClick={onRetry} disabled={retryCooldownSeconds > 0}>
                {retryCooldownSeconds > 0 ? `Aguarde ${retryCooldownSeconds}s` : 'Tentar novamente'}
              </button>
            )}
            {onDismiss && (
              <button type="button" className="apo-dismiss" onClick={onDismiss}>
                Fechar
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
