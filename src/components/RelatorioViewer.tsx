import { useEffect, useMemo, useState } from 'react'
import { X, History } from 'lucide-react'
import type { AnaliseEtapa, ArquivoMeta, ConferenciaInput, DadosExtraidosAnalise, FichaAnalise, SolicitacaoWithFiles, TipoRelatorio } from '../models/Solicitacao'
import { volumesDoTipo } from '../config/volumesAnalise'
import { getFileKey } from '../config/tiposDocumento'
import { listTiposAnalise } from '../services/tipoAnalise/tipoAnaliseService'
import { addArquivosSolicitacao, reclassifyArquivoSolicitacao } from '../services/solicitacao/solicitacaoService'
import FichaAnalisePanel from './FichaAnalisePanel'
import VolumesEtapaPanel from './VolumesEtapaPanel'
import type { TipoAnalise } from '../models/TipoAnalise'
import {
  getAnaliseVersao,
  listAnaliseVersoesMeta,
  type AnaliseVersaoMeta,
} from '../services/analiseVersao/analiseVersaoService'
import {
  getTipoProjetoNome,
  parseConformidadeChecklist,
} from '../utils/checklistConformidade'
import { useOverlayDismiss } from '../hooks/useOverlayDismiss'
import SolicitacaoLoadingSkeleton from './solicitacao/SolicitacaoLoadingSkeleton'
import './RelatorioViewer.css'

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
  fichaAnalise?: FichaAnalise | null
  faseProjeto?: string | null
  interessado?: string | null
  tipoAnaliseId?: string | null
  arquivosMeta?: ArquivoMeta[]
  somenteLeitura?: boolean
  ocupado?: boolean
  onAnalisarEtapa?: (etapa: AnaliseEtapa) => void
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
  tipoAnaliseNome,
  analiseVersaoAtual,
  documentosProcessados,
  documentosOmitidos,
  goldenCaseIdsInjetados,
  feedbackIdsInjetados,
  assertividadeScore,
  dadosExtraidos,
  conferenciaInputs,
  fichaAnalise,
  faseProjeto,
  interessado,
  tipoAnaliseId,
  arquivosMeta,
  somenteLeitura,
  ocupado,
  onAnalisarEtapa,
  onRelatorioAtualizado,
}: RelatorioViewerProps) {
  const [, setParecerAtual] = useState(parecerTecnico)
  const [, setRelatorioAtual] = useState(relatorio)
  const [dadosExtraidosAtual, setDadosExtraidosAtual] = useState(dadosExtraidos)
  const [, setConferenciaAtual] = useState(conferenciaInputs)
  const [checklistAtual, setChecklistAtual] = useState(checklistConformidade)
  const [, setComplementosAtual] = useState(complementosChecklist)
  const [versoesMeta, setVersoesMeta] = useState<AnaliseVersaoMeta[]>([])
  const [versaoSelecionada, setVersaoSelecionada] = useState<number | 'atual'>('atual')
  const [carregandoVersoes, setCarregandoVersoes] = useState(false)
  const [carregandoVersaoHistorica, setCarregandoVersaoHistorica] = useState(false)
  const overlayDismiss = useOverlayDismiss(onClose)
  const [tipos, setTipos] = useState<TipoAnalise[]>([])
  const [arquivosAtuais, setArquivosAtuais] = useState<ArquivoMeta[]>(arquivosMeta ?? [])
  const [fichaAtual, setFichaAtual] = useState<FichaAnalise | null | undefined>(fichaAnalise)

  useEffect(() => {
    void listTiposAnalise().then(setTipos).catch(() => undefined)
  }, [])

  useEffect(() => {
    setArquivosAtuais(arquivosMeta ?? [])
  }, [arquivosMeta])

  useEffect(() => {
    setFichaAtual(fichaAnalise)
  }, [fichaAnalise])

  const volumes = volumesDoTipo(
    tipoAnaliseId,
    tipos.find((tipo) => tipo.id === tipoAnaliseId),
  )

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



  const tipoProjetoNome = getTipoProjetoNome(tipoRelatorio)

  const badgeVersao =
    versaoSelecionada === 'atual'
      ? versaoAtualNumero
        ? `Visualizando v${versaoAtualNumero} (atual)`
        : null
      : `Visualizando v${versaoSelecionada}${versaoAtualNumero ? ` de ${versaoAtualNumero}` : ''} (histórico)`

  const mostrarSeletorVersao = Boolean(solicitacaoId) && (versoesMeta.length > 0 || versaoAtualNumero)


  return (
    <div
      className="relatorio-viewer-overlay"
      onMouseDown={overlayDismiss.onMouseDown}
      onClick={overlayDismiss.onClick}
    >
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
          {solicitacaoId && volumes.length > 0 && (
            <VolumesEtapaPanel
              volumes={volumes}
              arquivos={arquivosAtuais.map((item) => ({
                nome: item.nome,
                volumeId: item.volumeId,
                url: item.url,
                tipoDocumento: item.tipoDocumento,
                organizacaoInconsistente: item.organizacaoInconsistente,
              }))}
              ficha={fichaAtual}
              titulo={titulo}
              somenteLeitura={somenteLeitura || visualizandoHistorico}
              ocupado={ocupado}
              onEnviar={async (volumeId, files, extras) => {
                const types = extras?.types ?? {}
                const volumeIds = extras?.volumeIds ?? Object.fromEntries(files.map((file) => [getFileKey(file), volumeId]))
                const atualizado = await addArquivosSolicitacao(
                  solicitacaoId,
                  files,
                  types,
                  undefined,
                  volumeIds,
                  extras?.flags,
                )
                setArquivosAtuais(atualizado.arquivosMeta ?? [])
                onRelatorioAtualizado?.(atualizado)
              }}
              onMoverArquivo={async (arquivo, destVolumeId) => {
                if (!arquivo.url) return
                const atualizado = await reclassifyArquivoSolicitacao(
                  solicitacaoId,
                  arquivo.url,
                  arquivo.tipoDocumento ?? 'desconhecido',
                  undefined,
                  { volumeId: destVolumeId, organizacaoInconsistente: false },
                )
                setArquivosAtuais(atualizado.arquivosMeta ?? [])
                onRelatorioAtualizado?.(atualizado)
              }}
              onAnalisarVolume={(volume) =>
                onAnalisarEtapa?.({ tipo: 'volume', volumeId: volume.id, volumeNome: volume.nome })
              }
              onCompatibilizar={() => onAnalisarEtapa?.({ tipo: 'compatibilizacao' })}
            />
          )}
          <FichaAnalisePanel
            solicitacaoId={solicitacaoId}
            titulo={titulo}
            fichaSalva={visualizandoHistorico ? null : fichaAtual}
            checklist={checklistAtual}
            somenteLeitura={somenteLeitura || visualizandoHistorico}
            identificacao={{
              concessionaria: solicitacaoInfo?.nomeConcessionaria ?? '',
              tipoProjeto: tipoAnaliseNome ?? '',
              fase: faseProjeto ?? '',
              interessado: interessado ?? solicitacaoInfo?.cliente ?? '',
              rodovia: solicitacaoInfo?.rodovia ?? '',
              kilometragem: dadosExtraidosAtual?.kilometragem ?? solicitacaoInfo?.kilometragem ?? undefined,
              municipio: dadosExtraidosAtual?.municipio ?? undefined,
              uf: dadosExtraidosAtual?.uf ?? undefined,
              numeroArt: dadosExtraidosAtual?.numeroArt ?? undefined,
              responsavelTecnico:
                dadosExtraidosAtual?.responsavelTecnico ?? solicitacaoInfo?.responsavelTecnico ?? undefined,
            }}
            onSalva={(ficha) => {
              setFichaAtual(ficha)
              onRelatorioAtualizado?.({
                id: solicitacaoId,
                titulo,
                tipoObra: solicitacaoInfo?.tipoObra ?? '',
                localizacao: solicitacaoInfo?.localizacao ?? '',
                descricao: solicitacaoInfo?.descricao ?? '',
                fichaAnalise: ficha,
              })
            }}
          />
        </div>
      </div>
    </div>
  )
}
