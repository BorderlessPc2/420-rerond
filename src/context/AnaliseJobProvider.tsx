import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router-dom'
import SolicitacaoAnaliseToast from '../components/solicitacao/SolicitacaoAnaliseToast'
import AnaliseProgressOverlay from '../components/AnaliseProgressOverlay'
import {
  findActiveAnaliseJobsLeve,
  getSolicitacaoById,
} from '../services/solicitacao/solicitacaoService'
import { subscribeAnaliseJob } from '../services/solicitacao/analiseJobService'
import {
  type AnaliseFilaState,
  reordenarFilaAnalise,
  removerDaFilaAnalise,
  subscribeAnaliseFila,
} from '../services/solicitacao/analiseQueueClient'
import { humanizeAnaliseErrorMessage } from '../utils/analiseErrorMessage'
import { isActiveJobState, type AnaliseJob } from '../models/AnaliseJob'
import { useAuth } from '../auth/AuthProvider'
import { liberarAnaliseTravada, repararFilaAnalise } from '../services/solicitacao/analiseQueueClient'
import { AVISO_ANALISE_PARADA_MS, analiseParadaPorSilencio, isAnaliseJobStale } from '../utils/analiseJobStale'

type SolicitacaoOverlayMeta = {
  titulo?: string
  nomeConcessionaria?: string | null
  concessionariaId?: string | null
  analiseJobStatus?: AnaliseJob['state'] | null
  analiseJobProgress?: number | null
  analiseRetryBlockedUntil?: Date | null
}

type AnaliseJobContextValue = {
  analisandoId: string | null
  activeJobId: string | null
  overlayActive: boolean
  analiseParada: boolean
  activeJob: AnaliseJob | null
  jobError: string | null
  retryCooldownSeconds: number
  isTracking: (solicitacaoId: string) => boolean
  beginJob: (
    solicitacaoId: string,
    jobId: string,
    meta: SolicitacaoOverlayMeta,
    initialJob?: AnaliseJob,
  ) => void
  attachActiveJob: (solicitacao: SolicitacaoOverlayMeta & { id?: string; activeAnaliseJobId?: string | null }) => void
  dismissOverlay: () => void
  clearJobError: () => void
  setRetryCooldownUntil: (until: number | null) => void
  registerOnJobCompleted: (handler: (solicitacaoId: string) => void | Promise<void>) => () => void
  registerOnJobUpdate: (handler: (solicitacaoId: string, job: AnaliseJob) => void) => () => void
}

const AnaliseJobContext = createContext<AnaliseJobContextValue | null>(null)

const OVERLAY_UI_STORAGE_KEY = 'rerond-analise-overlay-ui'

type OverlayUiPrefs = {
  oculto: boolean
  minimizado: boolean
  chipIndicadorOculto: boolean
}

function overlayUiStorageKey(solicitacaoId: string, jobId: string) {
  return `${solicitacaoId}:${jobId}`
}

function readOverlayUiPrefs(solicitacaoId: string, jobId: string): OverlayUiPrefs | null {
  try {
    const raw = sessionStorage.getItem(OVERLAY_UI_STORAGE_KEY)
    if (!raw) return null
    const all = JSON.parse(raw) as Record<string, OverlayUiPrefs>
    return all[overlayUiStorageKey(solicitacaoId, jobId)] ?? null
  } catch {
    return null
  }
}

function writeOverlayUiPrefs(solicitacaoId: string, jobId: string, prefs: OverlayUiPrefs) {
  try {
    const raw = sessionStorage.getItem(OVERLAY_UI_STORAGE_KEY)
    const all: Record<string, OverlayUiPrefs> = raw ? JSON.parse(raw) : {}
    all[overlayUiStorageKey(solicitacaoId, jobId)] = prefs
    sessionStorage.setItem(OVERLAY_UI_STORAGE_KEY, JSON.stringify(all))
  } catch {
    /* sessionStorage indisponível */
  }
}

function clearOverlayUiPrefs(solicitacaoId: string, jobId: string) {
  try {
    const raw = sessionStorage.getItem(OVERLAY_UI_STORAGE_KEY)
    if (!raw) return
    const all = JSON.parse(raw) as Record<string, OverlayUiPrefs>
    delete all[overlayUiStorageKey(solicitacaoId, jobId)]
    sessionStorage.setItem(OVERLAY_UI_STORAGE_KEY, JSON.stringify(all))
  } catch {
    /* sessionStorage indisponível */
  }
}

function applyOverlayUiPrefs(
  prefs: OverlayUiPrefs,
  setters: {
    setOverlayOculto: (v: boolean) => void
    setOverlayMinimizado: (v: boolean) => void
    setChipIndicadorOculto: (v: boolean) => void
  },
) {
  setters.setOverlayOculto(prefs.oculto)
  setters.setOverlayMinimizado(prefs.minimizado)
  setters.setChipIndicadorOculto(prefs.chipIndicadorOculto)
}

export function useAnaliseJob() {
  const ctx = useContext(AnaliseJobContext)
  if (!ctx) throw new Error('useAnaliseJob deve ser usado dentro de AnaliseJobProvider')
  return ctx
}

export default function AnaliseJobProvider() {
  const navigate = useNavigate()
  const location = useLocation()
  const { user } = useAuth()
  const [analisandoId, setAnalisandoId] = useState<string | null>(null)
  const [activeJobId, setActiveJobId] = useState<string | null>(null)
  const [activeJob, setActiveJob] = useState<AnaliseJob | null>(null)
  const [jobError, setJobError] = useState<string | null>(null)
  const [meta, setMeta] = useState<SolicitacaoOverlayMeta>({})
  const [retryCooldownUntil, setRetryCooldownUntil] = useState<number | null>(null)
  const [retryCooldownSeconds, setRetryCooldownSeconds] = useState(0)
  const [overlayOculto, setOverlayOculto] = useState(false)
  const [overlayMinimizado, setOverlayMinimizado] = useState(false)
  const [chipIndicadorOculto, setChipIndicadorOculto] = useState(false)
  const trackingRef = useRef<{ solicitacaoId: string | null; jobId: string | null }>({
    solicitacaoId: null,
    jobId: null,
  })
  const onJobCompletedRef = useRef<((solicitacaoId: string) => void | Promise<void>) | null>(null)
  const onJobUpdateRef = useRef<((solicitacaoId: string, job: AnaliseJob) => void) | null>(null)
  const releaseAttemptRef = useRef<string | null>(null)
  const paradaPeloUsuarioRef = useRef(false)
  const [fila, setFila] = useState<AnaliseFilaState>({ running: null, items: [] })
  const [filaBusy, setFilaBusy] = useState(false)
  const [parandoAnalise, setParandoAnalise] = useState(false)
  const [analiseParada, setAnaliseParada] = useState(false)
  const [toastParadaDispensado, setToastParadaDispensado] = useState(false)
  const ultimoAvancoRef = useRef(Date.now())
  const minimizouPorParadaRef = useRef(false)
  const activeJobRef = useRef(activeJob)
  activeJobRef.current = activeJob
  const filaRunningRef = useRef<string | null>(null)
  const filaRef = useRef<AnaliseFilaState>({ running: null, items: [] })
  const repairAttemptedRef = useRef<string | null>(null)
  const orphanJobProbeRef = useRef(false)
  const [filaPronta, setFilaPronta] = useState(false)

  const dismissOverlay = useCallback(() => {
    const { solicitacaoId, jobId } = trackingRef.current
    if (solicitacaoId && jobId) clearOverlayUiPrefs(solicitacaoId, jobId)
    setAnalisandoId(null)
    setActiveJobId(null)
    setActiveJob(null)
    setJobError(null)
    setOverlayOculto(false)
    setOverlayMinimizado(false)
    setChipIndicadorOculto(false)
    trackingRef.current = { solicitacaoId: null, jobId: null }
    releaseAttemptRef.current = null
  }, [])

  const pararAnaliseEmAndamento = useCallback(() => {
    if (!analisandoId || !activeJobId || parandoAnalise) return
    paradaPeloUsuarioRef.current = true
    setParandoAnalise(true)
    void liberarAnaliseTravada(analisandoId, activeJobId, { force: true })
      .then(({ released }) => {
        if (released) {
          dismissOverlay()
        } else {
          paradaPeloUsuarioRef.current = false
          setJobError('Não foi possível encerrar esta análise. Tente novamente em instantes.')
        }
      })
      .catch((error) => {
        console.error('Erro ao parar análise:', error)
        paradaPeloUsuarioRef.current = false
        setJobError('Não foi possível encerrar esta análise. Tente novamente em instantes.')
      })
      .finally(() => setParandoAnalise(false))
  }, [activeJobId, analisandoId, dismissOverlay, parandoAnalise])

  const beginJob = useCallback((
    solicitacaoId: string,
    jobId: string,
    nextMeta: SolicitacaoOverlayMeta,
    initialJob?: AnaliseJob,
  ) => {
    setJobError(null)
    setMeta(nextMeta)
    setOverlayOculto(false)
    setOverlayMinimizado(false)
    setChipIndicadorOculto(false)
    writeOverlayUiPrefs(solicitacaoId, jobId, {
      oculto: false,
      minimizado: false,
      chipIndicadorOculto: false,
    })
    trackingRef.current = { solicitacaoId, jobId }
    setAnalisandoId(solicitacaoId)
    setActiveJobId(jobId)
    setActiveJob(initialJob ?? {
      id: jobId,
      solicitacaoId,
      state: 'queued',
      progress: nextMeta.analiseJobProgress ?? 12,
    })
  }, [])

  const attachActiveJob = useCallback((solicitacao: SolicitacaoOverlayMeta & { id?: string; activeAnaliseJobId?: string | null }) => {
    if (!solicitacao.id || !solicitacao.activeAnaliseJobId) return
    if (!isActiveJobState(solicitacao.analiseJobStatus)) return

    const solicitacaoId = solicitacao.id
    const jobId = solicitacao.activeAnaliseJobId
    const jaRastreando =
      (trackingRef.current.solicitacaoId === solicitacaoId && trackingRef.current.jobId === jobId)
      || (analisandoId === solicitacaoId && activeJobId === jobId)

    setMeta({
      titulo: solicitacao.titulo,
      nomeConcessionaria: solicitacao.nomeConcessionaria,
      concessionariaId: solicitacao.concessionariaId,
      analiseJobStatus: solicitacao.analiseJobStatus,
      analiseJobProgress: solicitacao.analiseJobProgress,
      analiseRetryBlockedUntil: solicitacao.analiseRetryBlockedUntil ?? null,
    })

    if (jaRastreando) {
      const saved = readOverlayUiPrefs(solicitacaoId, jobId)
      if (saved) {
        applyOverlayUiPrefs(saved, {
          setOverlayOculto,
          setOverlayMinimizado,
          setChipIndicadorOculto,
        })
      }
      trackingRef.current = { solicitacaoId, jobId }
      return
    }

    const saved = readOverlayUiPrefs(solicitacaoId, jobId)
    if (saved) {
      applyOverlayUiPrefs(saved, {
        setOverlayOculto,
        setOverlayMinimizado,
        setChipIndicadorOculto,
      })
    } else {
      setOverlayOculto(false)
      setOverlayMinimizado(false)
      setChipIndicadorOculto(false)
    }

    trackingRef.current = { solicitacaoId, jobId }
    setAnalisandoId(solicitacaoId)
    setActiveJobId(jobId)
    setJobError(null)
  }, [analisandoId, activeJobId])

  const registerOnJobCompleted = useCallback((handler: (solicitacaoId: string) => void | Promise<void>) => {
    onJobCompletedRef.current = handler
    return () => {
      if (onJobCompletedRef.current === handler) onJobCompletedRef.current = null
    }
  }, [])

  const registerOnJobUpdate = useCallback((handler: (solicitacaoId: string, job: AnaliseJob) => void) => {
    onJobUpdateRef.current = handler
    return () => {
      if (onJobUpdateRef.current === handler) onJobUpdateRef.current = null
    }
  }, [])

  useEffect(() => {
    filaRef.current = fila
  }, [fila])

  useEffect(() => {
    if (!user?.uid) {
      setFila({ running: null, items: [] })
      setFilaPronta(false)
      orphanJobProbeRef.current = false
      return
    }
    setFilaPronta(false)
    return subscribeAnaliseFila(
      user.uid,
      (state) => {
        setFila(state)
        setFilaPronta(true)
      },
    )
  }, [user?.uid])

  useEffect(() => {
    if (!user?.uid || !filaPronta || orphanJobProbeRef.current) return
    if (fila.running?.jobId || trackingRef.current.jobId) {
      orphanJobProbeRef.current = true
      return
    }
    orphanJobProbeRef.current = true
    void findActiveAnaliseJobsLeve()
      .then((items) => {
        const emProcessamento = items.find(
          (item) => item.id && item.activeAnaliseJobId && isActiveJobState(item.analiseJobStatus),
        )
        if (emProcessamento?.id && emProcessamento.activeAnaliseJobId) {
          attachActiveJob(emProcessamento)
        }
      })
      .catch((error) => {
        console.error('Erro ao sincronizar análise ativa (leve):', error)
        orphanJobProbeRef.current = false
      })
  }, [user?.uid, filaPronta, fila.running?.jobId, attachActiveJob])

  useEffect(() => {
    if (!user?.uid || fila.items.length === 0) return
    const waitingWithoutRunner = !fila.running?.jobId
    if (!waitingWithoutRunner) return
    const stuckKey = `${fila.items.length}:idle`
    if (repairAttemptedRef.current === stuckKey) return
    const timer = window.setTimeout(() => {
      repairAttemptedRef.current = stuckKey
      void repararFilaAnalise().catch((error) => {
        console.error('Erro ao reparar fila de análises:', error)
        repairAttemptedRef.current = null
      })
    }, 4000)
    return () => window.clearTimeout(timer)
  }, [fila.items.length, fila.running?.jobId, user?.uid])

  useEffect(() => {
    if (!fila.running) {
      filaRunningRef.current = null
    }
  }, [fila.running])

  useEffect(() => {
    const running = fila.running
    if (!running?.solicitacaoId || !running.jobId) return
    const key = `${running.solicitacaoId}:${running.jobId}`
    if (filaRunningRef.current === key) return
    if (
      trackingRef.current.solicitacaoId === running.solicitacaoId
      && trackingRef.current.jobId === running.jobId
    ) {
      filaRunningRef.current = key
      return
    }
    filaRunningRef.current = key
    beginJob(
      running.solicitacaoId,
      running.jobId,
      {
        titulo: running.titulo ?? undefined,
        analiseJobStatus: 'queued',
        analiseJobProgress: 12,
      },
      { id: running.jobId, solicitacaoId: running.solicitacaoId, state: 'queued', progress: 12 },
    )
    if (running.titulo) {
      void getSolicitacaoById(running.solicitacaoId)
        .then((sol) => {
          if (!sol) return
          if (
            trackingRef.current.solicitacaoId !== running.solicitacaoId
            || trackingRef.current.jobId !== running.jobId
          ) {
            return
          }
          setMeta((prev) => ({
            ...prev,
            titulo: prev.titulo || sol.titulo,
            nomeConcessionaria: sol.nomeConcessionaria,
            concessionariaId: sol.concessionariaId,
            analiseRetryBlockedUntil: sol.analiseRetryBlockedUntil ?? prev.analiseRetryBlockedUntil,
          }))
        })
        .catch(() => undefined)
      return
    }
    void getSolicitacaoById(running.solicitacaoId)
      .then((sol) => {
        if (
          trackingRef.current.solicitacaoId !== running.solicitacaoId
          || trackingRef.current.jobId !== running.jobId
        ) {
          return
        }
        beginJob(
          running.solicitacaoId,
          running.jobId,
          {
            titulo: running.titulo || sol?.titulo,
            nomeConcessionaria: sol?.nomeConcessionaria,
            concessionariaId: sol?.concessionariaId,
            analiseJobStatus: sol?.analiseJobStatus ?? 'queued',
            analiseJobProgress: sol?.analiseJobProgress ?? 12,
          },
          {
            id: running.jobId,
            solicitacaoId: running.solicitacaoId,
            state: sol?.analiseJobStatus && isActiveJobState(sol.analiseJobStatus) ? sol.analiseJobStatus : 'queued',
            progress: sol?.analiseJobProgress ?? 12,
          },
        )
      })
      .catch(() => undefined)
  }, [fila.running, beginJob])

  const handleRemoveFromQueue = useCallback(async (queueItemId: string) => {
    setFilaBusy(true)
    try {
      await removerDaFilaAnalise(queueItemId)
    } finally {
      setFilaBusy(false)
    }
  }, [])

  const handleMoveInQueue = useCallback(async (queueItemId: string, direction: 'up' | 'down') => {
    const index = fila.items.findIndex((item) => item.id === queueItemId)
    if (index < 0) return
    const target = direction === 'up' ? index - 1 : index + 1
    if (target < 0 || target >= fila.items.length) return
    const next = [...fila.items]
    const [moved] = next.splice(index, 1)
    next.splice(target, 0, moved)
    setFilaBusy(true)
    try {
      await reordenarFilaAnalise(next.map((item) => item.id))
    } finally {
      setFilaBusy(false)
    }
  }, [fila.items])

  useEffect(() => {
    if (!analisandoId || !activeJobId) return

    const unsubscribe = subscribeAnaliseJob(
      analisandoId,
      activeJobId,
      async (job) => {
        if (
          isAnaliseJobStale(job)
          && job.state !== 'completed'
          && job.state !== 'failed'
          && job.state !== 'blocked'
          && job.state !== 'stale'
          && job.state !== 'cancelled'
        ) {
          const key = `${analisandoId}:${activeJobId}`
          if (releaseAttemptRef.current !== key) {
            releaseAttemptRef.current = key
            try {
              await liberarAnaliseTravada(analisandoId, activeJobId)
            } catch (error) {
              console.error('Erro ao liberar análise travada:', error)
              releaseAttemptRef.current = null
            }
          }
        }
        setActiveJob(job)
        onJobUpdateRef.current?.(analisandoId, job)
        setMeta((prev) => ({
          ...prev,
          analiseJobStatus: job.state,
          analiseJobProgress: job.progress,
          analiseRetryBlockedUntil: job.retryBlockedUntil ?? prev.analiseRetryBlockedUntil ?? null,
        }))
        if (job.state === 'cancelled' && paradaPeloUsuarioRef.current) {
          paradaPeloUsuarioRef.current = false
          dismissOverlay()
          return
        }

        setJobError(
          job.state === 'failed' || job.state === 'blocked' || job.state === 'stale'
            ? humanizeAnaliseErrorMessage(job.error?.message ?? 'Falha na análise.')
            : null,
        )
        if (job.state === 'failed' || job.state === 'blocked' || job.state === 'stale') {
          setOverlayOculto(false)
          setOverlayMinimizado(false)
          setChipIndicadorOculto(false)
        }

        if (job.state === 'completed') {
          const id = analisandoId
          try {
            if (onJobCompletedRef.current) await onJobCompletedRef.current(id)
            else await getSolicitacaoById(id)
          } catch (error) {
            console.error('Erro ao finalizar análise:', error)
          }
          const { items, running } = filaRef.current
          const hasQueueWaiters = items.length > 0
          const promoting =
            running?.jobId && running.jobId !== activeJobId
          if (!hasQueueWaiters && !promoting) {
            dismissOverlay()
          } else {
            setAnalisandoId(null)
            setActiveJobId(null)
            setActiveJob(null)
            trackingRef.current = { solicitacaoId: null, jobId: null }
          }
        }
      },
      (error) => {
        setJobError(humanizeAnaliseErrorMessage(error.message))
        setActiveJob((prev) => (prev ? { ...prev, state: 'failed', progress: 0 } : prev))
      },
    )

    return unsubscribe
  }, [analisandoId, activeJobId, dismissOverlay])

  useEffect(() => {
    if (!retryCooldownUntil) {
      setRetryCooldownSeconds(0)
      return
    }
    const update = () => {
      const seconds = Math.max(0, Math.ceil((retryCooldownUntil - Date.now()) / 1000))
      setRetryCooldownSeconds(seconds)
      if (seconds === 0) setRetryCooldownUntil(null)
    }
    update()
    const timer = window.setInterval(update, 1000)
    return () => window.clearInterval(timer)
  }, [retryCooldownUntil])

  useEffect(() => {
    const solicitacaoId = trackingRef.current.solicitacaoId
    const jobId = trackingRef.current.jobId
    if (!solicitacaoId || !jobId) return
    writeOverlayUiPrefs(solicitacaoId, jobId, {
      oculto: overlayOculto,
      minimizado: overlayMinimizado,
      chipIndicadorOculto,
    })
  }, [overlayOculto, overlayMinimizado, chipIndicadorOculto])

  const overlayActive = Boolean(analisandoId && activeJobId)
  const hasQueuePanel = fila.items.length > 0
  const queueOnly = !overlayActive && hasQueuePanel
  const shellActive = overlayActive || hasQueuePanel
  const jobState = activeJob?.state ?? meta.analiseJobStatus ?? null
  const isFailed =
    jobState === 'failed' || jobState === 'blocked' || jobState === 'stale'
  const assinaturaAvanco = `${activeJob?.state ?? ''}|${activeJob?.progress ?? ''}|${activeJob?.stage ?? ''}|${activeJob?.heartbeatAt?.getTime() ?? 0}`

  useEffect(() => {
    ultimoAvancoRef.current = Date.now()
    setAnaliseParada(false)
    setToastParadaDispensado(false)
    minimizouPorParadaRef.current = false
  }, [assinaturaAvanco, activeJobId])

  useEffect(() => {
    if (!overlayActive || isFailed) {
      setAnaliseParada(false)
      return
    }
    const job = activeJobRef.current
    if (job && isAnaliseJobStale(job)) {
      setAnaliseParada(true)
      return
    }
    const restante = Math.max(0, AVISO_ANALISE_PARADA_MS - (Date.now() - ultimoAvancoRef.current))
    const timer = window.setTimeout(() => {
      if (analiseParadaPorSilencio(ultimoAvancoRef.current)) setAnaliseParada(true)
    }, restante)
    return () => window.clearTimeout(timer)
  }, [assinaturaAvanco, overlayActive, isFailed])

  useEffect(() => {
    if (!analiseParada) return
    if (minimizouPorParadaRef.current || overlayMinimizado || overlayOculto) return
    minimizouPorParadaRef.current = true
    setOverlayMinimizado(true)
  }, [analiseParada, overlayMinimizado, overlayOculto])

  const retryFailedAnalysis = () => {
    if (!analisandoId) return
    const blockedUntil =
      activeJob?.retryBlockedUntil?.getTime()
      ?? meta.analiseRetryBlockedUntil?.getTime()
      ?? 0
    if (blockedUntil > Date.now()) {
      setRetryCooldownUntil(blockedUntil)
      return
    }
    const id = analisandoId
    dismissOverlay()
    navigate('/solicitacoes', { state: { abrirAnaliseId: id } })
  }

  const value: AnaliseJobContextValue = {
    analisandoId,
    activeJobId,
    overlayActive,
    analiseParada,
    activeJob,
    jobError,
    retryCooldownSeconds,
    isTracking: (solicitacaoId) => analisandoId === solicitacaoId,
    beginJob,
    attachActiveJob,
    dismissOverlay,
    clearJobError: () => setJobError(null),
    setRetryCooldownUntil,
    registerOnJobCompleted,
    registerOnJobUpdate,
  }

  return (
    <AnaliseJobContext.Provider value={value}>
      <Outlet />
      <AnaliseProgressOverlay
        active={shellActive && !(overlayOculto && chipIndicadorOculto)}
        queueOnly={queueOnly}
        fila={fila}
        filaBusy={filaBusy}
        onQueueRemove={(id) => void handleRemoveFromQueue(id)}
        onQueueMove={(id, direction) => void handleMoveInQueue(id, direction)}
        titulo={meta.titulo}
        nomeConcessionaria={meta.nomeConcessionaria}
        concessionariaId={meta.concessionariaId}
        jobState={jobState}
        progress={activeJob?.progress ?? meta.analiseJobProgress ?? null}
        stage={activeJob?.stage ?? null}
        loteAtual={activeJob?.loteAtual ?? null}
        loteTotal={activeJob?.loteTotal ?? null}
        errorMessage={jobError}
        onDismiss={isFailed ? dismissOverlay : undefined}
        onRetry={isFailed ? retryFailedAnalysis : undefined}
        onStopStuck={
          overlayActive
          && !isFailed
          && jobState !== 'cancelled'
          && (jobState === 'uploaded'
            || jobState === 'queued'
            || jobState === 'extracting'
            || jobState === 'analyzing'
            || jobState === 'generating_report'
            || jobState === 'retry_waiting'
            || jobState === 'continuation_waiting')
            ? pararAnaliseEmAndamento
            : undefined
        }
        stoppingStuck={parandoAnalise}
        retryCooldownSeconds={retryCooldownSeconds}
        minimized={overlayMinimizado}
        uiHidden={overlayOculto && !chipIndicadorOculto}
        onMinimize={() => {
          setOverlayMinimizado(true)
          setOverlayOculto(false)
        }}
        onExpand={() => setOverlayMinimizado(false)}
        onHide={() => {
          setOverlayOculto(true)
          setOverlayMinimizado(false)
          setChipIndicadorOculto(false)
        }}
        onShow={() => {
          setOverlayOculto(false)
          setOverlayMinimizado(false)
          setChipIndicadorOculto(false)
        }}
        onDismissChip={() => setChipIndicadorOculto(true)}
        semAvanco={analiseParada}
        ocultarPainelTravado={location.pathname === '/solicitacoes' && analiseParada && !toastParadaDispensado}
      />
      {location.pathname === '/solicitacoes' && analiseParada && !toastParadaDispensado && overlayActive && !isFailed && (
        <SolicitacaoAnaliseToast
          titulo={meta.titulo ?? ''}
          progresso={Math.round(activeJob?.progress ?? meta.analiseJobProgress ?? 0)}
          encerrando={parandoAnalise}
          onContinuar={() => setToastParadaDispensado(true)}
          onEncerrar={() => void pararAnaliseEmAndamento()}
        />
      )}
    </AnaliseJobContext.Provider>
  )
}