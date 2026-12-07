import { useEffect, useMemo, useState } from 'react'
import { X, ClipboardList, FileText, Copy, Printer, FileOutput, History } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import ChecklistReportView from './ChecklistReportView'
import ChecklistConformidadeView from './ChecklistConformidadeView'
import RelatorioConformidadeView from './RelatorioConformidadeView'
import AnaliseProgressOverlay from './AnaliseProgressOverlay'
import type { ComplementoChecklistItem, ConferenciaInput, DadosExtraidosAnalise, SolicitacaoWithFiles, TipoRelatorio } from '../models/Solicitacao'
import { formatarRelatorioComplementos } from '../services/solicitacao/solicitacaoService'
import {
  getAnaliseVersao,
  listAnaliseVersoesMeta,
  type AnaliseVersaoMeta,
} from '../services/analiseVersao/analiseVersaoService'
import {
  getTipoProjetoNome,
  parseComplementosChecklist,
  parseConformidadeChecklist,
} from '../utils/checklistConformidade'
import { useOverlayDismiss } from '../hooks/useOverlayDismiss'
import SolicitacaoLoadingSkeleton from './solicitacao/SolicitacaoLoadingSkeleton'
import './RelatorioViewer.css'

const CHECKLIST_KEYS = [
  'LOCALIZACAO', 'KM_INICIO', 'KM_FIM', 'NOME_BR',
  'COORDENADAS_GEORREFERENCIAIS_E', 'COORDENADAS_GEORREFERENCIAIS_N',
  'TRACADO_FAIXA_DOMINIO', 'COTAS_TEXTOS_LEGIVEIS', 'VERIFICACAO_ESCALA',
  'MEMORIAL', 'LARGURA_PISTA_DNIT', 'LEGENDAS', 'ANOTACAO_NOTA',
  'SIGLA_ABREVIACAO', 'LOC_KM_PREFIXO', 'CARIMBO_CORRETO',
  'LIMITE_PROPRIEDADE', 'DELIMITACAO_DOMINIO_NAO_EDIFICANTE', 'ART_PDF', 'QTD_FOLHAS',
]

function parseChecklistJson(raw: string): Record<string, string> | null {
  const trimmed = raw.trim()
  let data: unknown
  try {
    data = JSON.parse(trimmed)
  } catch {
    const match = trimmed.match(/\{[\s\S]*\}/)
    if (match) {
      try {
        data = JSON.parse(match[0])
      } catch {
        return null
      }
    } else {
      return null
    }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null
  const obj = data as Record<string, unknown>

  if (Array.isArray(obj.itens)) {
    const normalized: Record<string, string> = {}

    for (const item of obj.itens as Array<Record<string, unknown>>) {
      const nomeItem = String(item.item ?? '').trim()
      const status = String(item.status ?? '').trim().toUpperCase()
      if (!nomeItem) continue

      if (status === 'OK') {
        normalized[nomeItem] = 'ok'
        continue
      }

      const onde = String(item.onde_esta_errado ?? '').trim()
      const porQue = String(item.por_que_esta_errado ?? '').trim()
      const referencia = String(item.referencia_normativa ?? '').trim()
      const detalhes = [onde, porQue, referencia].filter(Boolean).join(' | ')

      normalized[nomeItem] = detalhes
        ? `informações não batem; ${detalhes}`
        : 'informações não batem'
    }

    return Object.keys(normalized).length ? normalized : null
  }

  const hasKey = CHECKLIST_KEYS.some((k) => k in obj)
  if (!hasKey) return null
  const out: Record<string, string> = {}
  for (const key of CHECKLIST_KEYS) {
    if (key in obj && (obj[key] === null || typeof obj[key] === 'string' || typeof obj[key] === 'number')) {
      out[key] = String(obj[key] ?? '')
    }
  }
  return Object.keys(out).length ? out : null
}

type TabId = 'parecer' | 'checklist' | 'relatorio'

interface RelatorioViewerProps {
  relatorio: string
  titulo: string
  onClose: () => void
  solicitacaoId?: string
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
  /** Nome do tipo de análise (domínio) usado na última geração. */
  tipoAnaliseNome?: string | null
  /** Versão atual da análise na solicitação (vN). */
  analiseVersaoAtual?: number | null
  /** PDFs efetivamente enviados à IA na última análise. */
  documentosProcessados?: string[] | null
  documentosOmitidos?: string[] | null
  /** Ensino injetado na última análise (transparência). */
  goldenCaseIdsInjetados?: string[] | null
  feedbackIdsInjetados?: string[] | null
  assertividadeScore?: {
    casoId: string
    percentual: number
    passouCriticos: boolean
    findingsOk?: string[]
    findingsFalhos?: string[]
    scoredAt?: string
  } | null
  dadosExtraidos?: DadosExtraidosAnalise | null
  conferenciaInputs?: ConferenciaInput[]
  onRelatorioAtualizado?: (resultado: SolicitacaoWithFiles) => void
  initialTab?: TabId
}

export default function RelatorioViewer({
  relatorio,
  titulo,
  onClose,
  solicitacaoId,
  solicitacaoInfo,
  parecerTecnico,
  checklistConformidade,
  complementosChecklist,
  tipoRelatorio,
  concessionariaId,
  tipoAnaliseNome,
  analiseVersaoAtual,
  documentosProcessados,
  documentosOmitidos,
  goldenCaseIdsInjetados,
  feedbackIdsInjetados,
  assertividadeScore,
  dadosExtraidos,
  conferenciaInputs,
  onRelatorioAtualizado,
  initialTab,
}: RelatorioViewerProps) {
  const [parecerAtual, setParecerAtual] = useState(parecerTecnico)
  const [relatorioAtual, setRelatorioAtual] = useState(relatorio)
  const [dadosExtraidosAtual, setDadosExtraidosAtual] = useState(dadosExtraidos)
  const [conferenciaAtual, setConferenciaAtual] = useState(conferenciaInputs)
  const [copiado, setCopiado] = useState(false)
  const [checklistAtual, setChecklistAtual] = useState(checklistConformidade)
  const [complementosAtual, setComplementosAtual] = useState(complementosChecklist)
  const [gerando, setGerando] = useState(false)
  const [erroGeracao, setErroGeracao] = useState<string | null>(null)
  const [versoesMeta, setVersoesMeta] = useState<AnaliseVersaoMeta[]>([])
  const [versaoSelecionada, setVersaoSelecionada] = useState<number | 'atual'>('atual')
  const [carregandoVersoes, setCarregandoVersoes] = useState(false)
  const [carregandoVersaoHistorica, setCarregandoVersaoHistorica] = useState(false)
  const overlayDismiss = useOverlayDismiss(onClose)

  useEffect(() => {
    setParecerAtual(parecerTecnico)
    setRelatorioAtual(relatorio)
    setChecklistAtual(checklistConformidade)
    setComplementosAtual(complementosChecklist)
    setDadosExtraidosAtual(dadosExtraidos)
    setConferenciaAtual(conferenciaInputs)
    setVersaoSelecionada('atual')
  }, [parecerTecnico, checklistConformidade, complementosChecklist, dadosExtraidos, conferenciaInputs, relatorio])

  useEffect(() => {
    if (!solicitacaoId) {
      setVersoesMeta([])
      return
    }
    let cancelled = false
    setCarregandoVersoes(true)
    listAnaliseVersoesMeta(solicitacaoId)
      .then((items) => {
        if (!cancelled) setVersoesMeta(items)
      })
      .finally(() => {
        if (!cancelled) setCarregandoVersoes(false)
      })
    return () => {
      cancelled = true
    }
  }, [solicitacaoId, analiseVersaoAtual])

  const versaoAtualNumero = useMemo(() => {
    if (typeof analiseVersaoAtual === 'number' && analiseVersaoAtual > 0) {
      return analiseVersaoAtual
    }
    if (versoesMeta.length > 0) {
      return Math.max(...versoesMeta.map((v) => v.versao))
    }
    return null
  }, [analiseVersaoAtual, versoesMeta])

  const visualizandoHistorico = versaoSelecionada !== 'atual'

  const handleSelecionarVersao = (value: string) => {
    if (value === 'atual') {
      setVersaoSelecionada('atual')
      setParecerAtual(parecerTecnico)
      setRelatorioAtual(relatorio)
      setChecklistAtual(checklistConformidade)
      setComplementosAtual(complementosChecklist)
      setDadosExtraidosAtual(dadosExtraidos)
      setConferenciaAtual(conferenciaInputs)
      return
    }
    const n = Number(value)
    if (!solicitacaoId || !Number.isFinite(n)) return
    setCarregandoVersaoHistorica(true)
    void getAnaliseVersao(solicitacaoId, n)
      .then((snap) => {
        if (!snap) return
        setVersaoSelecionada(n)
        setParecerAtual(snap.parecerTecnico ?? undefined)
        setRelatorioAtual(snap.relatorioIA || '')
        setChecklistAtual(snap.checklistConformidade ?? undefined)
        setComplementosAtual(undefined)
        setDadosExtraidosAtual(undefined)
        setConferenciaAtual(undefined)
      })
      .finally(() => setCarregandoVersaoHistorica(false))
  }

  const conformidadeItems = checklistAtual
    ? parseConformidadeChecklist(checklistAtual)
    : null
  const hasConformidade = !!conformidadeItems && conformidadeItems.length > 0
  const hasParecer = !!parecerAtual
  const hasRelatorioPdf = hasConformidade && !!solicitacaoId

  const hasDualView = hasConformidade && hasParecer
  const defaultTab: TabId = initialTab
    ? initialTab
    : hasRelatorioPdf
      ? 'relatorio'
      : hasParecer
        ? 'parecer'
        : 'checklist'
  const [activeTab, setActiveTab] = useState<TabId>(defaultTab)

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab)
    } else if (hasRelatorioPdf) {
      setActiveTab('relatorio')
    }
  }, [initialTab, hasRelatorioPdf, solicitacaoId])

  const legacyChecklistData = !hasParecer && !hasConformidade
    ? parseChecklistJson(relatorioAtual)
    : null
  const isLegacyChecklist = legacyChecklistData !== null

  const tipoProjetoNome = getTipoProjetoNome(tipoRelatorio)
  const complementosIniciais = parseComplementosChecklist(complementosAtual)
  const podeComplementar = !!solicitacaoId && hasConformidade && !visualizandoHistorico

  const badgeVersao =
    versaoSelecionada === 'atual'
      ? versaoAtualNumero
        ? `Visualizando v${versaoAtualNumero} (atual)`
        : null
      : `Visualizando v${versaoSelecionada}${versaoAtualNumero ? ` de ${versaoAtualNumero}` : ''} (histórico)`

  const handleCopiarParecer = async () => {
    if (!parecerAtual) return
    try {
      await navigator.clipboard.writeText(parecerAtual)
      setCopiado(true)
      setTimeout(() => setCopiado(false), 2000)
    } catch {
      // fallback silencioso
    }
  }

  const handleImprimir = () => {
    window.print()
  }

  const renderConferenciaStatus = (status: ConferenciaInput['status']) => {
    const labels: Record<ConferenciaInput['status'], string> = {
      COMPATIVEL: 'Compatível',
      DIVERGENTE: 'Divergente',
      AUSENTE_NO_DOCUMENTO: 'Ausente no documento',
      AUSENTE_NO_FORMULARIO: 'Ausente no formulário',
    }
    return labels[status] ?? status
  }

  const renderDadosExtraidos = () => {
    if (!dadosExtraidosAtual) return null
    const entries = Object.entries(dadosExtraidosAtual).filter(([, v]) => v)
    if (entries.length === 0) return null

    return (
      <details className="relatorio-extra-section" open>
        <summary>Dados extraídos dos documentos</summary>
        <dl className="relatorio-extra-dl">
          {entries.map(([key, value]) => (
            <div key={key} className="relatorio-extra-row">
              <dt>{key}</dt>
              <dd>{String(value)}</dd>
            </div>
          ))}
        </dl>
      </details>
    )
  }

  const renderConferenciaInputs = () => {
    if (!conferenciaAtual?.length) return null

    return (
      <details className="relatorio-extra-section" open>
        <summary>Conferência entre formulário e documentos</summary>
        <div className="relatorio-conferencia-list">
          {conferenciaAtual.map((item) => (
            <div key={item.campo} className={`relatorio-conferencia-item status-${item.status.toLowerCase()}`}>
              <strong>{item.campo}</strong>
              <span className="relatorio-conferencia-status">{renderConferenciaStatus(item.status)}</span>
              <p>Formulário: {item.valorFormulario ?? '—'}</p>
              <p>Documento: {item.valorDocumento ?? '—'}</p>
              {item.evidencia?.arquivo || item.evidencia?.pagina || item.evidencia?.trecho ? (
                <p className="relatorio-conferencia-evidencia">
                  Evidência: {[
                    item.evidencia.arquivo,
                    item.evidencia.pagina ? `p. ${item.evidencia.pagina}` : null,
                    item.evidencia.trecho,
                  ].filter(Boolean).join(' · ')}
                </p>
              ) : null}
              {item.observacao && <p className="relatorio-conferencia-obs">{item.observacao}</p>}
            </div>
          ))}
        </div>
      </details>
    )
  }

  const renderParecerContent = () => (
    <>
      {renderDadosExtraidos()}
      {renderConferenciaInputs()}
      {hasParecer && (
        <div className="relatorio-parecer-actions">
          <button type="button" className="relatorio-action-btn" onClick={handleCopiarParecer}>
            <Copy size={16} />
            {copiado ? 'Copiado!' : 'Copiar parecer'}
          </button>
          <button type="button" className="relatorio-action-btn" onClick={handleImprimir}>
            <Printer size={16} />
            Imprimir
          </button>
        </div>
      )}
      {parecerAtual && <ReactMarkdown remarkPlugins={[remarkGfm]}>{parecerAtual}</ReactMarkdown>}
    </>
  )

  const handleGerarRelatorio = async (complementos: ComplementoChecklistItem[]) => {
    if (!solicitacaoId || visualizandoHistorico) return

    setGerando(true)
    setErroGeracao(null)

    try {
      const resultado = await formatarRelatorioComplementos(solicitacaoId, complementos)
      setParecerAtual(resultado.parecerTecnico)
      setChecklistAtual(resultado.checklistConformidade)
      setComplementosAtual(resultado.complementosChecklist)
      setDadosExtraidosAtual(resultado.dadosExtraidos)
      setConferenciaAtual(resultado.conferenciaInputs)
      setRelatorioAtual(resultado.relatorioIA || relatorioAtual)
      setActiveTab('relatorio')
      onRelatorioAtualizado?.(resultado)
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : 'Erro ao gerar relatório com complementos.'
      setErroGeracao(message)
    } finally {
      setGerando(false)
    }
  }

  const showTabs = hasDualView || hasRelatorioPdf
  const mostrarSeletorVersao = Boolean(solicitacaoId) && (versoesMeta.length > 0 || versaoAtualNumero)

  const renderRelatorioPdf = () => {
    if (!hasRelatorioPdf || !conformidadeItems) return null
    return (
      <RelatorioConformidadeView
        compactLayout
        solicitacaoId={solicitacaoId!}
        titulo={titulo}
        checklistItems={conformidadeItems}
        checklistConformidadeRaw={checklistAtual}
        parecerTecnico={parecerAtual}
        relatorioIA={relatorioAtual}
        tipoRelatorio={tipoRelatorio}
        concessionariaId={concessionariaId}
        nomeConcessionaria={solicitacaoInfo?.nomeConcessionaria}
        nroProcessoErp={solicitacaoInfo?.nroProcessoErp}
        rodovia={solicitacaoInfo?.rodovia}
        kilometragem={solicitacaoInfo?.kilometragem}
        localizacao={solicitacaoInfo?.localizacao}
        descricao={solicitacaoInfo?.descricao}
        tipoObra={solicitacaoInfo?.tipoObra}
        responsavelTecnico={solicitacaoInfo?.responsavelTecnico}
        analistaResponsavel={solicitacaoInfo?.analistaResponsavel}
        cliente={solicitacaoInfo?.cliente}
        analisadoEm={solicitacaoInfo?.analisadoEm}
        dadosExtraidos={dadosExtraidosAtual}
        conferenciaInputs={conferenciaAtual}
      />
    )
  }

  return (
    <div
      className="relatorio-viewer-overlay"
      onMouseDown={overlayDismiss.onMouseDown}
      onClick={overlayDismiss.onClick}
    >
      <AnaliseProgressOverlay
        active={gerando}
        titulo={titulo}
        nomeConcessionaria={solicitacaoInfo?.nomeConcessionaria}
        concessionariaId={concessionariaId}
      />
      <div
        className={`relatorio-viewer-container ${hasConformidade ? 'relatorio-viewer-container-wide' : ''}`}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="relatorio-viewer-header">
          <div className="relatorio-viewer-heading">
            <h2>Análise de Conformidade</h2>
            <p className="relatorio-viewer-subtitulo" title={titulo}>
              {titulo}
            </p>
            <div className="relatorio-viewer-badges">
              {tipoAnaliseNome && (
                <span className="relatorio-viewer-tipo">
                  Tipo de análise: {tipoAnaliseNome}
                </span>
              )}
              {tipoProjetoNome && (
                <span className="relatorio-viewer-tipo">{tipoProjetoNome}</span>
              )}
              {badgeVersao && (
                <span className={`relatorio-viewer-versao ${visualizandoHistorico ? 'historico' : 'atual'}`}>
                  <History size={12} />
                  {badgeVersao}
                </span>
              )}
            </div>
          </div>
          <button className="relatorio-viewer-close" onClick={onClose} aria-label="Fechar">
            <X size={24} />
          </button>
        </header>

        <div className="relatorio-viewer-chrome">
          {mostrarSeletorVersao && (
            carregandoVersoes ? (
              <SolicitacaoLoadingSkeleton
                variant="relatorio-bar"
                label="Carregando histórico de versões da análise"
                className="relatorio-versoes-skeleton"
              />
            ) : (
              <div className="relatorio-versoes-inline">
                <label htmlFor="relatorio-versao-select">Versão</label>
                <select
                  id="relatorio-versao-select"
                  className="relatorio-versao-select"
                  value={versaoSelecionada === 'atual' ? 'atual' : String(versaoSelecionada)}
                  onChange={(e) => handleSelecionarVersao(e.target.value)}
                  disabled={carregandoVersaoHistorica}
                >
                  <option value="atual">
                    Atual{versaoAtualNumero ? ` (v${versaoAtualNumero})` : ''}
                  </option>
                  {versoesMeta
                    .filter((v) => v.versao !== versaoAtualNumero)
                    .map((v) => (
                      <option key={v.id} value={String(v.versao)}>
                        v{v.versao}
                        {v.createdAt
                          ? ` — ${v.createdAt.toLocaleString('pt-BR')}`
                          : ''}
                      </option>
                    ))}
                </select>
                {carregandoVersaoHistorica && (
                  <span className="relatorio-viewer-tipo">Carregando versão…</span>
                )}
              </div>
            )
          )}

          <details className="relatorio-viewer-more">
            <summary>Detalhes da análise</summary>
            <p className="relatorio-distincao-hint">
              O que você edita aqui muda a apresentação deste relatório. Não entra no aprendizado da IA.
            </p>
            {visualizandoHistorico && (
              <p className="relatorio-versoes-hint">
                Versão arquivada (somente leitura). Volte à versão atual para editar complementos ou
                reanalisar.
              </p>
            )}
            {(documentosProcessados?.length || goldenCaseIdsInjetados || feedbackIdsInjetados || assertividadeScore) && (
              <div className="relatorio-viewer-trace">
                {documentosProcessados && documentosProcessados.length > 0 && (
                  <p>
                    Documentos processados ({documentosProcessados.length}): {documentosProcessados.join(', ')}
                    {documentosOmitidos && documentosOmitidos.length > 0 ? ` · Omitidos: ${documentosOmitidos.join('; ')}` : ''}
                  </p>
                )}
                {(goldenCaseIdsInjetados != null || feedbackIdsInjetados != null) && (
                  <p>
                    Ensino usado
                    {goldenCaseIdsInjetados && goldenCaseIdsInjetados.length > 0 ? ` · casos (${goldenCaseIdsInjetados.length}): ${goldenCaseIdsInjetados.join(', ')}` : ' · nenhum caso de referência'}
                    {feedbackIdsInjetados && feedbackIdsInjetados.length > 0 ? ` · feedbacks (${feedbackIdsInjetados.length}): ${feedbackIdsInjetados.join(', ')}` : ''}
                  </p>
                )}
                {assertividadeScore && (
                  <p>
                    Avaliação interna: {assertividadeScore.percentual}% · itens críticos {assertividadeScore.passouCriticos ? 'atendidos' : 'com falha'}
                    {assertividadeScore.casoId ? ` · ${assertividadeScore.casoId}` : ''}
                  </p>
                )}
              </div>
            )}
          </details>
        </div>

        <div className="relatorio-viewer-body">
        {showTabs && (
          <div className="relatorio-tabs" role="tablist">
            {hasRelatorioPdf && (
              <button
                role="tab"
                aria-selected={activeTab === 'relatorio'}
                className={`relatorio-tab ${activeTab === 'relatorio' ? 'relatorio-tab-active' : ''}`}
                onClick={() => setActiveTab('relatorio')}
              >
                <FileOutput size={16} />
                Relatório PDF
              </button>
            )}
            {hasParecer && (
              <button
                role="tab"
                aria-selected={activeTab === 'parecer'}
                className={`relatorio-tab ${activeTab === 'parecer' ? 'relatorio-tab-active' : ''}`}
                onClick={() => setActiveTab('parecer')}
              >
                <FileText size={16} />
                Parecer Técnico
              </button>
            )}
            {hasConformidade && (
              <button
                role="tab"
                aria-selected={activeTab === 'checklist'}
                className={`relatorio-tab ${activeTab === 'checklist' ? 'relatorio-tab-active' : ''}`}
                onClick={() => setActiveTab('checklist')}
              >
                <ClipboardList size={16} />
                Checklist de Conformidade
              </button>
            )}
          </div>
        )}

        <div className="relatorio-viewer-content" role="tabpanel">
          {showTabs ? (
            activeTab === 'relatorio' ? (
              renderRelatorioPdf()
            ) : activeTab === 'parecer' ? (
              renderParecerContent()
            ) : (
              <ChecklistConformidadeView
                items={conformidadeItems!}
                tipoRelatorio={tipoRelatorio}
                concessionariaId={concessionariaId}
                editavel={podeComplementar}
                complementosIniciais={complementosIniciais}
                gerando={gerando}
                erroGeracao={erroGeracao}
                onGerarRelatorio={handleGerarRelatorio}
              />
            )
          ) : hasParecer ? (
            renderParecerContent()
          ) : hasConformidade ? (
            <>
              {renderRelatorioPdf()}
              <ChecklistConformidadeView
                items={conformidadeItems!}
                tipoRelatorio={tipoRelatorio}
                concessionariaId={concessionariaId}
                editavel={podeComplementar}
                complementosIniciais={complementosIniciais}
                gerando={gerando}
                erroGeracao={erroGeracao}
                onGerarRelatorio={handleGerarRelatorio}
              />
            </>
          ) : isLegacyChecklist ? (
            <ChecklistReportView
              data={legacyChecklistData}
              titulo={titulo}
              localizacao={solicitacaoInfo?.localizacao}
              tipoObra={solicitacaoInfo?.tipoObra}
              descricao={solicitacaoInfo?.descricao}
            />
          ) : (
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{relatorioAtual}</ReactMarkdown>
          )}
        </div>
        </div>
      </div>
    </div>
  )
}
