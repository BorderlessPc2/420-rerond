import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { podeEscrever } from '../config/platformAcesso'
import { usePlatformMember } from '../auth/PlatformMemberProvider'
import { useNavigate, useLocation } from 'react-router-dom'
import { Plus, FileText, MapPin, Calendar, AlertCircle, Sparkles, Eye, CheckCircle, XCircle, Pencil } from 'lucide-react'
import {
  getSolicitacaoById,
  getSolicitacoesLista,
  iniciarAnaliseSolicitacao,
  podeMostrarRelatorio,
  updateSolicitacao,
  type SolicitacaoListaItem,
} from '../services/solicitacao/solicitacaoService'
import {
  listaItemRelevanteIgual,
  patchListaItemJob,
} from '../services/solicitacao/solicitacaoLista'
import { isActiveJobState, TERMINAL_JOB_STATES, type AnaliseJob } from '../models/AnaliseJob'
import type { AnaliseEtapa, EscopoAnalise, SolicitacaoWithFiles, TipoRelatorio } from '../models/Solicitacao.js'
import RelatorioViewer from '../components/RelatorioViewer'
import ModalReanalise from '../components/ModalReanalise'
import { useAnaliseJob } from '../context/AnaliseJobProvider'
import { humanizeAnaliseErrorMessage } from '../utils/analiseErrorMessage'
import { resolveAnaliseClienteEtapa } from '../utils/analiseClienteEtapa'
import { createThrottleLatest } from '../utils/throttleLatest'
import SolicitacaoLoadingSkeleton from '../components/solicitacao/SolicitacaoLoadingSkeleton'
import './Solicitacoes.css'

export default function Solicitacoes() {
  const navigate = useNavigate()
  const { membro, legadoSemPerfil } = usePlatformMember()
  const escreve = legadoSemPerfil || podeEscrever(membro)
  const location = useLocation()
  const [solicitacoes, setSolicitacoes] = useState<SolicitacaoListaItem[]>([])
  const [cursorId, setCursorId] = useState<string | null>(null)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadingRelatorioId, setLoadingRelatorioId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [relatorioAberto, setRelatorioAberto] = useState<{
    solicitacaoId: string
    relatorio: string
    titulo: string
    solicitacaoInfo?: {
      localizacao?: string
      tipoObra?: string
      descricao?: string
      nomeConcessionaria?: string | null
      nroProcessoErp?: string | null
      rodovia?: string | null
      kilometragem?: string | null
      responsavelTecnico?: string | null
      analistaResponsavel?: string | null
      cliente?: string | null
      analisadoEm?: Date | string | null
    }
    parecerTecnico?: string
    checklistConformidade?: string
    complementosChecklist?: string
    tipoRelatorio?: TipoRelatorio
    concessionariaId?: string | null
    tipoAnaliseNome?: string | null
    analiseVersaoAtual?: number | null
    documentosProcessados?: string[] | null
    documentosOmitidos?: string[] | null
    goldenCaseIdsInjetados?: string[] | null
    feedbackIdsInjetados?: string[] | null
    assertividadeScore?: SolicitacaoWithFiles['assertividadeScore']
    dadosExtraidos?: SolicitacaoWithFiles['dadosExtraidos']
    conferenciaInputs?: SolicitacaoWithFiles['conferenciaInputs']
    fichaAnalise?: SolicitacaoWithFiles['fichaAnalise']
    faseProjeto?: string | null
    interessado?: string | null
    tipoAnaliseId?: string | null
    arquivosMeta?: SolicitacaoWithFiles['arquivosMeta']
  } | null>(null)
  const [modalReanaliseAberto, setModalReanaliseAberto] = useState<SolicitacaoListaItem | null>(null)
  const [aprovandoId, setAprovandoId] = useState<string | null>(null)
  const [rejeitandoId, setRejeitandoId] = useState<string | null>(null)
  const [localJobError, setLocalJobError] = useState<string | null>(null)
  const [busca, setBusca] = useState('')
  const [queueNotice, setQueueNotice] = useState<string | null>(null)
  const {
    analisandoId,
    jobError,
    overlayActive,
    analiseParada,
    beginJob,
    attachActiveJob,
    clearJobError,
    setRetryCooldownUntil,
    registerOnJobCompleted,
    registerOnJobUpdate,
    activeJob,
  } = useAnaliseJob()

  const applyJobPatch = (solicitacaoId: string, job: AnaliseJob) => {
    setSolicitacoes((prev) => {
      const i = prev.findIndex((item) => item.id === solicitacaoId)
      if (i < 0) return prev
      const next = patchListaItemJob(prev[i], {
        id: job.id,
        state: job.state,
        progress: job.progress,
        error: job.error,
        retryBlockedUntil: job.retryBlockedUntil ?? null,
        stage: job.stage ?? null,
      })
      next.analiseErroMensagem =
        job.state === 'failed' || job.state === 'blocked' || job.state === 'stale'
          ? humanizeAnaliseErrorMessage(job.error?.message ?? 'Falha na análise.')
          : next.analiseErroMensagem
      if (listaItemRelevanteIgual(prev[i], next)) return prev
      const copy = prev.slice()
      copy[i] = next
      return copy
    })
  }

  const jobThrottleRef = useRef(
    createThrottleLatest<{ solicitacaoId: string; job: AnaliseJob }>(1000, ({ solicitacaoId, job }) => {
      applyJobPatch(solicitacaoId, job)
    }),
  )

  useEffect(() => {
    const throttle = jobThrottleRef.current
    return () => throttle.cancel()
  }, [])

  useEffect(() => {
    void loadSolicitacoes()
  }, [])

  useEffect(() => {
    return registerOnJobCompleted((solicitacaoId) => {
      setSolicitacoes((prev) =>
        prev.map((item) =>
          item.id === solicitacaoId
            ? {
                ...item,
                analisadoPorIA: true,
                analisadoEm: new Date(),
                analiseJobStatus: 'completed',
                analiseJobProgress: 100,
                activeAnaliseJobId: null,
                analiseErroMensagem: null,
                temRelatorio: true,
                analiseVersaoAtual:
                  typeof item.analiseVersaoAtual === 'number'
                    ? item.analiseVersaoAtual + 1
                    : (item.analiseVersaoAtual ?? 1),
              }
            : item,
        ),
      )
      setQueueNotice('Análise concluída. Abra Ver relatório para ler o resultado.')
    })
  }, [registerOnJobCompleted])

  useEffect(() => {
    return registerOnJobUpdate((solicitacaoId, job) => {
      if (TERMINAL_JOB_STATES.includes(job.state)) {
        jobThrottleRef.current.flush({ solicitacaoId, job })
        return
      }
      jobThrottleRef.current.push({ solicitacaoId, job })
    })
  }, [registerOnJobUpdate])

  const locationState = location.state as { abrirAnaliseId?: string; filtroStatus?: string } | null
  const abrirAnaliseId = locationState?.abrirAnaliseId
  const filtroStatusInicial = locationState?.filtroStatus

  useEffect(() => {
    if (!abrirAnaliseId || solicitacoes.length === 0) return
    const sol = solicitacoes.find((s) => s.id === abrirAnaliseId)
    if (sol) {
      setModalReanaliseAberto(sol)
      navigate(location.pathname, {
        replace: true,
        state: filtroStatusInicial ? { filtroStatus: filtroStatusInicial } : {},
      })
    }
  }, [abrirAnaliseId, solicitacoes, navigate, location.pathname, filtroStatusInicial])

  const loadSolicitacoes = async () => {
    try {
      setLoading(true)
      setError(null)
      const page = await getSolicitacoesLista({ pageSize: 30 })
      setSolicitacoes(page.items)
      setCursorId(page.cursorId)
      setHasMore(page.hasMore)

      const emProcessamento = page.items.find(
        (item) => item.id && item.activeAnaliseJobId && isActiveJobState(item.analiseJobStatus),
      )
      if (emProcessamento?.id && emProcessamento.activeAnaliseJobId) {
        attachActiveJob(emProcessamento)
      }
    } catch (err: unknown) {
      console.error('Erro ao carregar solicitações:', err)
      setError(err instanceof Error ? err.message : 'Erro ao carregar solicitações. Tente novamente.')
    } finally {
      setLoading(false)
    }
  }

  const loadMore = async () => {
    if (!hasMore || loadingMore || !cursorId) return
    try {
      setLoadingMore(true)
      const page = await getSolicitacoesLista({ pageSize: 30, cursorId })
      setSolicitacoes((prev) => {
        const seen = new Set(prev.map((item) => item.id))
        return [...prev, ...page.items.filter((item) => !seen.has(item.id))]
      })
      setCursorId(page.cursorId)
      setHasMore(page.hasMore)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar mais solicitações.')
    } finally {
      setLoadingMore(false)
    }
  }

  const getStatusColor = (status?: string) => {
    switch (status) {
      case 'aprovada':
        return '#10b981'
      case 'rejeitada':
        return '#ef4444'
      case 'em_analise':
        return '#f59e0b'
      default:
        return '#6b7280'
    }
  }

  const getStatusLabel = (status?: string) => {
    switch (status) {
      case 'aprovada':
        return 'Aprovada'
      case 'rejeitada':
        return 'Rejeitada'
      case 'em_analise':
        return 'Em Análise'
      default:
        return 'Pendente'
    }
  }

  const formatDate = (date?: Date) => {
    if (!date) return '-'
    return new Date(date).toLocaleDateString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  }

  const buildRelatorioAberto = (solicitacao: SolicitacaoWithFiles) => ({
    solicitacaoId: solicitacao.id!,
    relatorio: solicitacao.relatorioIA || '',
    titulo: solicitacao.titulo,
    solicitacaoInfo: {
      localizacao: solicitacao.localizacao,
      tipoObra: solicitacao.tipoObra,
      descricao: solicitacao.descricao,
      nomeConcessionaria: solicitacao.nomeConcessionaria,
      nroProcessoErp: solicitacao.nroProcessoErp,
      rodovia: solicitacao.rodovia,
      kilometragem: solicitacao.kilometragem,
      responsavelTecnico: solicitacao.responsavelTecnico,
      analistaResponsavel: solicitacao.analistaResponsavel,
      cliente: solicitacao.cliente,
      analisadoEm: solicitacao.analisadoEm,
    },
    parecerTecnico: solicitacao.parecerTecnico,
    checklistConformidade: solicitacao.checklistConformidade,
    complementosChecklist: solicitacao.complementosChecklist,
    tipoRelatorio: solicitacao.tipoRelatorio,
    concessionariaId: solicitacao.concessionariaId,
    tipoAnaliseNome:
      solicitacao.tipoAnaliseNomeUsado ||
      solicitacao.tipoAnaliseDescricao ||
      solicitacao.tipoAnaliseId ||
      null,
    analiseVersaoAtual: solicitacao.analiseVersaoAtual ?? null,
    documentosProcessados: solicitacao.documentosProcessados ?? null,
    documentosOmitidos: solicitacao.documentosOmitidos ?? null,
    goldenCaseIdsInjetados: solicitacao.goldenCaseIdsInjetados ?? null,
    feedbackIdsInjetados: solicitacao.feedbackIdsInjetados ?? null,
    assertividadeScore: solicitacao.assertividadeScore ?? null,
    dadosExtraidos: solicitacao.dadosExtraidos,
    fichaAnalise: solicitacao.fichaAnalise,
    faseProjeto: solicitacao.faseProjeto,
    interessado: solicitacao.interessado,
    tipoAnaliseId: solicitacao.tipoAnaliseId,
    arquivosMeta: solicitacao.arquivosMeta,
    conferenciaInputs: solicitacao.conferenciaInputs,
  })

  const handleVerRelatorio = async (solicitacao: SolicitacaoListaItem) => {
    if (!solicitacao.id || loadingRelatorioId) return
    setLoadingRelatorioId(solicitacao.id)
    setLocalJobError(null)
    try {
      const detalhe = await getSolicitacaoById(solicitacao.id)
      if (!detalhe) {
        setLocalJobError('Solicitação não encontrada.')
        return
      }
      if (!detalhe.relatorioIA && !detalhe.parecerTecnico && !detalhe.checklistConformidade) {
        setLocalJobError('Esta solicitação ainda não tem relatório disponível.')
        return
      }
      setRelatorioAberto(buildRelatorioAberto(detalhe))
    } catch (err: unknown) {
      setLocalJobError(err instanceof Error ? err.message : 'Não foi possível abrir o relatório.')
    } finally {
      setLoadingRelatorioId(null)
    }
  }

  const mergeFullIntoLista = (resultado: SolicitacaoWithFiles): SolicitacaoListaItem => ({
    id: resultado.id!,
    titulo: resultado.titulo,
    tipoObra: resultado.tipoObra,
    localizacao: resultado.localizacao,
    descricao: resultado.descricao,
    status: resultado.status ?? 'pendente',
    createdAt: resultado.createdAt,
    updatedAt: resultado.updatedAt,
    analisadoPorIA: resultado.analisadoPorIA,
    analisadoEm: resultado.analisadoEm,
    nomeConcessionaria: resultado.nomeConcessionaria,
    concessionariaId: resultado.concessionariaId,
    tipoAnaliseId: resultado.tipoAnaliseId,
    tipoAnaliseNomeUsado: resultado.tipoAnaliseNomeUsado,
    tipoAnaliseDescricao: resultado.tipoAnaliseDescricao,
    tipoRelatorio: resultado.tipoRelatorio,
    analiseVersaoAtual: resultado.analiseVersaoAtual,
    analiseJobStatus: resultado.analiseJobStatus,
    analiseJobProgress: resultado.analiseJobProgress,
    activeAnaliseJobId: resultado.activeAnaliseJobId,
    analiseErroMensagem: resultado.analiseErroMensagem,
    analiseRetryBlockedUntil: resultado.analiseRetryBlockedUntil,
    processoId: resultado.processoId,
    numeroRevisao: resultado.numeroRevisao,
    temRelatorio: podeMostrarRelatorio({
      analisadoPorIA: resultado.analisadoPorIA,
      analiseVersaoAtual: resultado.analiseVersaoAtual,
      status: resultado.status ?? 'pendente',
      analiseJobStatus: resultado.analiseJobStatus,
    }),
  })

  const iniciarJobNaLista = async (
    solicitacao: { id?: string; titulo: string; nomeConcessionaria?: string | null; concessionariaId?: string | null },
    etapa?: AnaliseEtapa | null,
    extras?: {
      promptCustomizado?: string
      novosPDFs?: File[]
      tiposProjetoPraComparar?: string[]
      escopoAnalise?: EscopoAnalise
    },
  ) => {
    if (!solicitacao.id) return
    const solicitacaoId = solicitacao.id
    clearJobError()
    const outcome = await iniciarAnaliseSolicitacao(
      solicitacaoId,
      extras?.promptCustomizado,
      extras?.novosPDFs,
      extras?.tiposProjetoPraComparar,
      extras?.escopoAnalise,
      etapa,
    )
    if (outcome.kind === 'queued') {
      setLocalJobError(null)
      setQueueNotice(
        `"${solicitacao.titulo}" entrou na fila (posição ${outcome.position}). A análise atual não foi interrompida.`,
      )
      return
    }
    const { jobId } = outcome
    beginJob(solicitacaoId, jobId, {
      titulo: solicitacao.titulo,
      nomeConcessionaria: solicitacao.nomeConcessionaria,
      concessionariaId: solicitacao.concessionariaId,
      analiseJobStatus: 'queued',
      analiseJobProgress: 12,
    }, {
      id: jobId,
      solicitacaoId,
      state: 'queued',
      progress: 12,
      stage: 'prep',
    })
    setSolicitacoes((prev) =>
      prev.map((item) =>
        item.id === solicitacaoId
          ? {
              ...item,
              analiseJobStatus: 'queued',
              analiseJobProgress: 12,
              activeAnaliseJobId: jobId,
              analiseErroMensagem: null,
            }
          : item,
      ),
    )
  }

  const handleReanalisar = async (
    promptCustomizado?: string,
    novosPDFs?: File[],
    tiposProjetoPraComparar?: string[],
    escopoAnalise?: EscopoAnalise,
    etapa?: AnaliseEtapa | null,
  ) => {
    if (!modalReanaliseAberto?.id) return
    const solicitacao = modalReanaliseAberto
    try {
      await iniciarJobNaLista(solicitacao, etapa, {
        promptCustomizado,
        novosPDFs,
        tiposProjetoPraComparar,
        escopoAnalise,
      })
      setModalReanaliseAberto(null)
    } catch (error: unknown) {
      const message = humanizeAnaliseErrorMessage(
        error instanceof Error ? error.message : 'Erro ao iniciar análise.',
      )
      setLocalJobError(message)
      setSolicitacoes((prev) =>
        prev.map((item) =>
          item.id === solicitacao.id
            ? { ...item, analiseJobStatus: 'failed', analiseErroMensagem: message }
            : item,
        ),
      )
      throw new Error(message)
    }
  }

  const handleAnalisarEtapa = async (etapa: AnaliseEtapa) => {
    if (!relatorioAberto?.solicitacaoId) return
    const daLista = solicitacoes.find((item) => item.id === relatorioAberto.solicitacaoId)
    try {
      await iniciarJobNaLista(
        daLista ?? { id: relatorioAberto.solicitacaoId, titulo: relatorioAberto.titulo },
        etapa,
      )
    } catch (error: unknown) {
      setLocalJobError(
        humanizeAnaliseErrorMessage(error instanceof Error ? error.message : 'Erro ao iniciar análise.'),
      )
    }
  }

  const handleAprovar = async (solicitacao: SolicitacaoListaItem) => {
    if (!solicitacao.id) return
    setAprovandoId(solicitacao.id)
    try {
      const resultado = await updateSolicitacao(solicitacao.id, { status: 'aprovada' })
      setSolicitacoes((prev) =>
        prev.map((s) => (s.id === resultado.id ? mergeFullIntoLista(resultado) : s)),
      )
    } catch (error: unknown) {
      console.error('Erro ao aprovar solicitação:', error)
      alert('Erro ao aprovar solicitação: ' + (error instanceof Error ? error.message : 'Tente novamente'))
    } finally {
      setAprovandoId(null)
    }
  }

  const handleRejeitar = async (solicitacao: SolicitacaoListaItem) => {
    if (!solicitacao.id) return
    setRejeitandoId(solicitacao.id)
    try {
      const resultado = await updateSolicitacao(solicitacao.id, { status: 'rejeitada' })
      setSolicitacoes((prev) =>
        prev.map((s) => (s.id === resultado.id ? mergeFullIntoLista(resultado) : s)),
      )
    } catch (error: unknown) {
      console.error('Erro ao rejeitar solicitação:', error)
      alert('Erro ao rejeitar solicitação: ' + (error instanceof Error ? error.message : 'Tente novamente'))
    } finally {
      setRejeitandoId(null)
    }
  }

  const solicitacoesVisiveis = useMemo(() => {
    const termo = busca.trim().toLocaleLowerCase('pt-BR')
    if (!termo) return solicitacoes
    return solicitacoes.filter((item) =>
      [item.titulo, item.localizacao, item.nomeConcessionaria, item.status, item.tipoAnaliseNomeUsado, item.tipoObra]
        .some((value) => String(value ?? '').toLocaleLowerCase('pt-BR').includes(termo)),
    )
  }, [solicitacoes, busca])

  if (loading) {
    return <SolicitacaoLoadingSkeleton variant="lista" label="Carregando solicitações" />
  }

  const erroAnaliseBanner = localJobError ?? (!overlayActive ? jobError : null)

  return (
    <div className="solicitacoes-container">
      <div className="solicitacoes-header">
        <h1>Solicitações</h1>
        <label className="solicitacoes-busca">
          <span className="sr-only">Buscar solicitação</span>
          <input
            type="search"
            value={busca}
            placeholder="Título, local, concessionária ou status"
            onChange={(event) => setBusca(event.target.value)}
          />
        </label>
        <button
          className="btn-nova-solicitacao"
          onClick={() => navigate('/nova-solicitacao')}
          hidden={!escreve}
        >
          <Plus size={20} />
          Nova Solicitação
        </button>
      </div>

      {error && (
        <div className="error-message">
          <AlertCircle size={20} />
          <span>{error}</span>
          <button onClick={() => void loadSolicitacoes()} className="btn-retry">
            Tentar Novamente
          </button>
        </div>
      )}

      {queueNotice && (
        <div className="success-message" role="status" style={{ marginBottom: 16, display: 'flex', gap: 12, alignItems: 'center' }}>
          <Sparkles size={18} />
          <span>{queueNotice}</span>
          <button type="button" className="btn-retry" onClick={() => setQueueNotice(null)}>
            Ok
          </button>
        </div>
      )}

      {erroAnaliseBanner && (
        <div className="error-message" role="alert">
          <AlertCircle size={20} />
          <span>{erroAnaliseBanner}</span>
          <button
            type="button"
            onClick={() => {
              setLocalJobError(null)
              clearJobError()
            }}
            className="btn-retry"
          >
            Dispensar
          </button>
        </div>
      )}
      {solicitacoes.length === 0 && !error ? (
        <div className="empty-state">
          <FileText size={48} />
          <h2>Nenhuma solicitação encontrada</h2>
          <p>Comece criando sua primeira solicitação</p>
          <button
            className="btn-nova-solicitacao"
            onClick={() => navigate('/nova-solicitacao')}
          hidden={!escreve}
          >
            <Plus size={20} />
            Criar Primeira Solicitação
          </button>
        </div>
      ) : (
        <>
          {solicitacoesVisiveis.length === 0 ? (
            <div className="empty-state">
              <h2>Nenhum resultado para “{busca.trim()}”</h2>
            </div>
          ) : (
          <div className="solicitacoes-grid">
            {solicitacoesVisiveis.map((solicitacao) => {
              const tipoAnaliseLabel =
                solicitacao.tipoAnaliseNomeUsado ||
                solicitacao.tipoAnaliseDescricao ||
                solicitacao.tipoAnaliseId
              const jobAtivoNoCard =
                Boolean(solicitacao.activeAnaliseJobId)
                && isActiveJobState(solicitacao.analiseJobStatus)
              const trackingEsteCard = analisandoId === solicitacao.id
              const progressoCard = trackingEsteCard
                ? (activeJob?.progress ?? solicitacao.analiseJobProgress ?? 0)
                : (solicitacao.analiseJobProgress ?? 0)
              const mostraProgresso = trackingEsteCard || jobAtivoNoCard
              const paradaNesteCard = trackingEsteCard && analiseParada
              const stageCard = trackingEsteCard
                ? (activeJob?.stage ?? solicitacao.analiseJobStage)
                : solicitacao.analiseJobStage
              const etapaCard = mostraProgresso && stageCard
                ? resolveAnaliseClienteEtapa({
                    stage: stageCard,
                    jobState: trackingEsteCard
                      ? (activeJob?.state ?? solicitacao.analiseJobStatus)
                      : solicitacao.analiseJobStatus,
                    loteAtual: trackingEsteCard ? activeJob?.loteAtual : undefined,
                    loteTotal: trackingEsteCard ? activeJob?.loteTotal : undefined,
                  })
                : null
              const decisaoPendente =
                solicitacao.analisadoPorIA
                && solicitacao.status !== 'aprovada'
                && solicitacao.status !== 'rejeitada'
              const statusAccent = getStatusColor(solicitacao.status)

              return (
                <article
                  key={solicitacao.id}
                  className={`solicitacao-card${trackingEsteCard ? ' is-tracking' : ''}`}
                  style={{ '--card-accent': statusAccent } as CSSProperties}
                >
                  <div className="solicitacao-card-inner">
                    <header className="solicitacao-header">
                      <div className="solicitacao-title-wrap">
                        <h3>{solicitacao.interessado || solicitacao.titulo}</h3>
                        {solicitacao.nomeConcessionaria && (
                          <p className="solicitacao-concessionaria">{solicitacao.nomeConcessionaria}</p>
                        )}
                      </div>
                      <span
                        className="status-badge"
                        style={
                          {
                            '--status-accent': statusAccent,
                            backgroundColor: statusAccent,
                          } as CSSProperties
                        }
                      >
                        {getStatusLabel(solicitacao.status)}
                      </span>
                    </header>

                    <div className="solicitacao-meta">
                      {(tipoAnaliseLabel || solicitacao.faseProjeto) && (
                        <span className="solicitacao-meta-chip">
                          <FileText size={14} aria-hidden />
                          {[tipoAnaliseLabel, solicitacao.faseProjeto].filter(Boolean).join(' · ')}
                        </span>
                      )}
                      <span className="solicitacao-meta-chip">
                        <MapPin size={14} aria-hidden />
                        {[solicitacao.rodovia || solicitacao.localizacao, solicitacao.kilometragem ? `km ${solicitacao.kilometragem}` : null]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                      <span className="solicitacao-meta-chip">
                        <Calendar size={14} aria-hidden />
                        {formatDate(solicitacao.createdAt)}
                      </span>
                      {solicitacao.numeroRevisao && (
                        <span className="solicitacao-meta-chip solicitacao-meta-chip--muted">
                          {solicitacao.numeroRevisao}
                        </span>
                      )}
                    </div>

                    {solicitacao.descricao && (
                      <p className="solicitacao-descricao">{solicitacao.descricao}</p>
                    )}

                    {(solicitacao.analisadoPorIA || tipoAnaliseLabel) && (
                      <div className="solicitacao-ia-panel">
                        {solicitacao.analisadoPorIA && (
                          <div className="solicitacao-ia-badge">
                            <Sparkles size={15} aria-hidden />
                            <span className="solicitacao-ia-badge-label">Analisado por IA</span>
                            {solicitacao.analisadoEm && (
                              <time
                                className="ia-date"
                                dateTime={new Date(solicitacao.analisadoEm).toISOString()}
                              >
                                {formatDate(solicitacao.analisadoEm)}
                              </time>
                            )}
                          </div>
                        )}
                        {tipoAnaliseLabel && (
                          <p className="solicitacao-ia-tipo">
                            <span className="solicitacao-ia-tipo-kicker">Tipo de análise</span>
                            {tipoAnaliseLabel}
                          </p>
                        )}
                      </div>
                    )}

                    {mostraProgresso && (
                      <div className={`solicitacao-card-progress${paradaNesteCard ? ' is-stalled' : ''}`} aria-live="polite">
                        <div className="solicitacao-card-progress-head">
                          <span>
                            {paradaNesteCard
                              ? 'Sem avanço recente'
                              : (etapaCard?.tituloModal ?? 'Análise em andamento')}
                          </span>
                          <span>{Math.round(progressoCard)}%</span>
                        </div>
                        <div className="solicitacao-card-progress-track">
                          <span
                            className="solicitacao-card-progress-fill"
                            style={{ width: `${Math.min(100, Math.max(0, progressoCard))}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {(solicitacao.analiseJobStatus === 'failed'
                      || solicitacao.analiseJobStatus === 'blocked'
                      || solicitacao.analiseJobStatus === 'stale') && (
                      <div className="solicitacao-erro-analise" role="alert">
                        <AlertCircle size={14} aria-hidden />
                        <span>
                          {humanizeAnaliseErrorMessage(
                            solicitacao.analiseErroMensagem
                              || (analisandoId === solicitacao.id ? jobError : null)
                              || 'A última análise falhou. Edite os arquivos se precisar e use Tentar novamente.',
                          )}
                        </span>
                      </div>
                    )}

                    <footer className="solicitacao-actions">
                      <div className="solicitacao-actions-row">
                        {escreve && <button
                          type="button"
                          className="btn-ver-relatorio"
                          onClick={() => navigate(`/solicitacoes/${solicitacao.id}/editar`)}
                          title="Editar dados e arquivos"
                        >
                          <Pencil size={16} aria-hidden />
                          Abrir pasta
                        </button>}
                        {podeMostrarRelatorio(solicitacao) ? (
                          <button
                            type="button"
                            className="btn-ver-relatorio"
                            disabled={loadingRelatorioId === solicitacao.id}
                            onClick={() => void handleVerRelatorio(solicitacao)}
                          >
                            <Eye size={16} aria-hidden />
                            {loadingRelatorioId === solicitacao.id ? 'Abrindo…' : 'Ver relatório'}
                          </button>
                        ) : (
                          <span className="solicitacao-actions-spacer" aria-hidden />
                        )}
                      </div>

                      {escreve && <button
                        type="button"
                        className="btn-reanalisar solicitacao-action-primary"
                        onClick={() => {
                          if (solicitacao.id === analisandoId) return
                          const blockedUntil = solicitacao.analiseRetryBlockedUntil?.getTime() ?? 0
                          if (blockedUntil > Date.now()) {
                            setRetryCooldownUntil(blockedUntil)
                            return
                          }
                          setModalReanaliseAberto(solicitacao)
                        }}
                        disabled={
                          analisandoId === solicitacao.id
                          || Boolean((solicitacao.analiseRetryBlockedUntil?.getTime() ?? 0) > Date.now())
                        }
                      >
                        <Sparkles size={16} aria-hidden />
                        {analisandoId === solicitacao.id
                          ? (paradaNesteCard ? 'Sem avanço' : 'Analisando…')
                          : solicitacao.analiseJobStatus === 'failed'
                              || solicitacao.analiseJobStatus === 'blocked'
                              || solicitacao.analiseJobStatus === 'stale'
                            ? 'Tentar novamente'
                            : solicitacao.analisadoPorIA
                              ? 'Reanalisar'
                              : 'Primeira análise'}
                      </button>}

                      {escreve && decisaoPendente && (
                        <div className="solicitacao-actions-row solicitacao-actions-row--decisao">
                          <button
                            type="button"
                            className="btn-aprovar"
                            onClick={() => void handleAprovar(solicitacao)}
                            disabled={aprovandoId === solicitacao.id || rejeitandoId === solicitacao.id}
                            title="Aprovar solicitação após análise de IA"
                          >
                            <CheckCircle size={16} aria-hidden />
                            {aprovandoId === solicitacao.id ? 'Aprovando…' : 'Aprovar'}
                          </button>
                          <button
                            type="button"
                            className="btn-rejeitar"
                            onClick={() => void handleRejeitar(solicitacao)}
                            disabled={aprovandoId === solicitacao.id || rejeitandoId === solicitacao.id}
                            title="Rejeitar solicitação após análise de IA"
                          >
                            <XCircle size={16} aria-hidden />
                            {rejeitandoId === solicitacao.id ? 'Rejeitando…' : 'Rejeitar'}
                          </button>
                        </div>
                      )}
                    </footer>
                  </div>
                </article>
              )
            })}
          </div>
          )}
          {hasMore && (
            <div style={{ display: 'flex', justifyContent: 'center', marginTop: 20 }}>
              <button
                type="button"
                className="btn-retry"
                disabled={loadingMore}
                onClick={() => void loadMore()}
              >
                {loadingMore ? 'Carregando…' : 'Carregar mais'}
              </button>
            </div>
          )}
        </>
      )}

      {relatorioAberto && (
        <RelatorioViewer
          key={relatorioAberto.solicitacaoId}
          solicitacaoId={relatorioAberto.solicitacaoId}
          relatorio={relatorioAberto.relatorio}
          titulo={relatorioAberto.titulo}
          solicitacaoInfo={relatorioAberto.solicitacaoInfo}
          parecerTecnico={relatorioAberto.parecerTecnico}
          checklistConformidade={relatorioAberto.checklistConformidade}
          complementosChecklist={relatorioAberto.complementosChecklist}
          tipoRelatorio={relatorioAberto.tipoRelatorio}
          concessionariaId={relatorioAberto.concessionariaId}
          tipoAnaliseNome={relatorioAberto.tipoAnaliseNome}
          analiseVersaoAtual={relatorioAberto.analiseVersaoAtual}
          documentosProcessados={relatorioAberto.documentosProcessados}
          documentosOmitidos={relatorioAberto.documentosOmitidos}
          goldenCaseIdsInjetados={relatorioAberto.goldenCaseIdsInjetados}
          feedbackIdsInjetados={relatorioAberto.feedbackIdsInjetados}
          assertividadeScore={relatorioAberto.assertividadeScore}
          dadosExtraidos={relatorioAberto.dadosExtraidos}
          conferenciaInputs={relatorioAberto.conferenciaInputs}
          fichaAnalise={relatorioAberto.fichaAnalise}
          faseProjeto={relatorioAberto.faseProjeto}
          interessado={relatorioAberto.interessado}
          tipoAnaliseId={relatorioAberto.tipoAnaliseId}
          arquivosMeta={relatorioAberto.arquivosMeta}
          somenteLeitura={!escreve}
          ocupado={Boolean(analisandoId)}
          onAnalisarEtapa={(etapa) => void handleAnalisarEtapa(etapa)}
          onRelatorioAtualizado={(resultado) => {
            setSolicitacoes((prev) =>
              prev.map((s) => (s.id === resultado.id ? mergeFullIntoLista(resultado) : s)),
            )
            setRelatorioAberto((prev) =>
              prev
                ? {
                    ...prev,
                    relatorio: resultado.relatorioIA || prev.relatorio,
                    parecerTecnico: resultado.parecerTecnico,
                    checklistConformidade: resultado.checklistConformidade,
                    complementosChecklist: resultado.complementosChecklist,
                    tipoRelatorio: resultado.tipoRelatorio,
                    dadosExtraidos: resultado.dadosExtraidos,
                    conferenciaInputs: resultado.conferenciaInputs,
                    assertividadeScore: resultado.assertividadeScore ?? null,
                    goldenCaseIdsInjetados: resultado.goldenCaseIdsInjetados ?? null,
                    feedbackIdsInjetados: resultado.feedbackIdsInjetados ?? null,
                    fichaAnalise: resultado.fichaAnalise ?? prev.fichaAnalise,
                    arquivosMeta: resultado.arquivosMeta ?? prev.arquivosMeta,
                  }
                : prev,
            )
          }}
          onClose={() => setRelatorioAberto(null)}
        />
      )}

      {modalReanaliseAberto && (
        <ModalReanalise
          titulo={modalReanaliseAberto.titulo}
          tipoRelatorioAtual={modalReanaliseAberto.tipoRelatorio ?? undefined}
          tipoAnaliseId={modalReanaliseAberto.tipoAnaliseId}
          tipoAnaliseNome={
            modalReanaliseAberto.tipoAnaliseNomeUsado ||
            modalReanaliseAberto.tipoAnaliseDescricao ||
            modalReanaliseAberto.tipoAnaliseId
          }
          concessionariaId={modalReanaliseAberto.concessionariaId}
          numeroRevisao={modalReanaliseAberto.numeroRevisao}
          processoId={modalReanaliseAberto.processoId}
          primeiraAnalise={!modalReanaliseAberto.analisadoPorIA}
          onConfirm={handleReanalisar}
          onClose={() => setModalReanaliseAberto(null)}
        />
      )}
    </div>
  )
}
