import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  deleteField,
  serverTimestamp,
  updateDoc,
  type DocumentData,
  type Timestamp,
} from 'firebase/firestore'
import { deleteObject, getDownloadURL, ref, uploadBytes } from 'firebase/storage'
import { httpsCallable } from 'firebase/functions'
import type {
  AnaliseEtapa,
  ArquivoMeta,
  ComplementoChecklistItem,
  ConferenciaInput,
  DadosExtraidosAnalise,
  EscopoAnalise,
  Solicitacao,
  SolicitacaoWithFiles,
  TipoDocumentoAnexo,
} from '../../models/Solicitacao'
import { auth, db, functions, storage } from '../../lib/firebase'
import {
  enqueueAnaliseJob,
  waitForAnaliseJob,
  type EnqueueAnaliseResult,
} from './analiseJobService'
import { podeMostrarRelatorio, type SolicitacaoListaItem } from './solicitacaoLista'
import type { AnaliseJobState } from '../../models/AnaliseJob'
import { parseAnaliseEtapa, parseFichaSalva } from '../../utils/fichaAnalise'

export type { SolicitacaoListaItem } from './solicitacaoLista'
export { podeMostrarRelatorio } from './solicitacaoLista'

const listLeveCallable = () => httpsCallable(functions, 'listSolicitacoesLeve', { timeout: 60000 })

const COLLECTION_NAME =
  import.meta.env.VITE_FIRESTORE_SOLICITACOES_COLLECTION?.trim() || 'solicitacoes'

const solicitacoesRef = collection(db, COLLECTION_NAME)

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

const parseArquivos = (value: unknown): string[] => {
  if (!value) return []
  if (Array.isArray(value)) {
    return value.map((item) => String(item))
  }
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item))
      }
    } catch {
      return [value]
    }
  }
  return []
}

const parseArquivosMeta = (value: unknown): ArquivoMeta[] => {
  if (!Array.isArray(value)) return []
  return value
    .filter((item) => item && typeof item === 'object')
    .map((item) => {
      const raw = item as Record<string, unknown>
      return {
        url: String(raw.url ?? ''),
        nome: String(raw.nome ?? ''),
        tipoDocumento: (raw.tipoDocumento as TipoDocumentoAnexo) ?? 'desconhecido',
        tipoDocumentoLabel: raw.tipoDocumentoLabel
          ? String(raw.tipoDocumentoLabel)
          : undefined,
        mimeType: raw.mimeType ? String(raw.mimeType) : undefined,
        tamanhoBytes: typeof raw.tamanhoBytes === 'number' ? raw.tamanhoBytes : undefined,
        uploadedAt: raw.uploadedAt ? String(raw.uploadedAt) : undefined,
        volumeId: raw.volumeId ? String(raw.volumeId) : undefined,
        volumeRecebidoId: raw.volumeRecebidoId ? String(raw.volumeRecebidoId) : undefined,
        organizacaoInconsistente: raw.organizacaoInconsistente === true,
      }
    })
    .filter((item) => item.url)
}

const parseDadosExtraidos = (value: unknown): DadosExtraidosAnalise | undefined => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const raw = value as Record<string, unknown>
  return {
    rodovia: raw.rodovia != null ? String(raw.rodovia) : null,
    kilometragem: raw.kilometragem != null ? String(raw.kilometragem) : null,
    municipio: raw.municipio != null ? String(raw.municipio) : null,
    uf: raw.uf != null ? String(raw.uf) : null,
    interessado: raw.interessado != null ? String(raw.interessado) : null,
    numeroArt: raw.numeroArt != null ? String(raw.numeroArt) : null,
    responsavelTecnico: raw.responsavelTecnico != null ? String(raw.responsavelTecnico) : null,
    extensao: raw.extensao != null ? String(raw.extensao) : null,
    tipoIntervencao: raw.tipoIntervencao != null ? String(raw.tipoIntervencao) : null,
  }
}

const parseEvidencia = (value: unknown): ConferenciaInput['evidencia'] | undefined => {
  if (!value || typeof value !== 'object') return undefined
  const raw = value as Record<string, unknown>
  const arquivo = raw.arquivo != null ? String(raw.arquivo).trim() : ''
  const pagina = raw.pagina != null ? String(raw.pagina).trim() : ''
  const trecho = raw.trecho != null ? String(raw.trecho).trim() : ''
  if (!arquivo && !pagina && !trecho) return undefined
  return {
    arquivo: arquivo || undefined,
    pagina: pagina || null,
    trecho: trecho || null,
  }
}

const parseConferenciaInputs = (value: unknown): ConferenciaInput[] | undefined => {
  if (!Array.isArray(value)) return undefined
  return value
    .filter((item) => item && typeof item === 'object')
    .map((item) => {
      const raw = item as Record<string, unknown>
      return {
        campo: String(raw.campo ?? ''),
        valorFormulario: raw.valorFormulario != null ? String(raw.valorFormulario) : null,
        valorDocumento: raw.valorDocumento != null ? String(raw.valorDocumento) : null,
        status: raw.status as ConferenciaInput['status'],
        observacao: raw.observacao ? String(raw.observacao) : undefined,
        evidencia: parseEvidencia(raw.evidencia),
      }
    })
    .filter((item) => item.campo)
}

const parseStringArray = (value: unknown): string[] | undefined =>
  Array.isArray(value) ? value.map(String) : undefined

const parseAnaliseTelemetry = (value: unknown): Solicitacao['analiseTelemetry'] => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const raw = value as Record<string, unknown>
  const documentRagRaw =
    raw.documentRag && typeof raw.documentRag === 'object' && !Array.isArray(raw.documentRag)
      ? (raw.documentRag as Record<string, unknown>)
      : null
  return {
    durationMs: typeof raw.durationMs === 'number' ? raw.durationMs : undefined,
    durationTotalMs: typeof raw.durationTotalMs === 'number' ? raw.durationTotalMs : undefined,
    totalBytes: typeof raw.totalBytes === 'number' ? raw.totalBytes : undefined,
    tokensUsed: typeof raw.tokensUsed === 'number' ? raw.tokensUsed : raw.tokensUsed === null ? null : undefined,
    filesIncluded: typeof raw.filesIncluded === 'number' ? raw.filesIncluded : undefined,
    filesOmitted: typeof raw.filesOmitted === 'number' ? raw.filesOmitted : undefined,
    batchCount: typeof raw.batchCount === 'number' ? raw.batchCount : undefined,
    normasPdfCount: typeof raw.normasPdfCount === 'number' ? raw.normasPdfCount : undefined,
    normasCustomPdfIds: parseStringArray(raw.normasCustomPdfIds),
    normasCustomPdfFalhas: parseStringArray(raw.normasCustomPdfFalhas),
    downloadCount: typeof raw.downloadCount === 'number' ? raw.downloadCount : undefined,
    downloadSkippedByLimit: typeof raw.downloadSkippedByLimit === 'number' ? raw.downloadSkippedByLimit : undefined,
    continuationCount: typeof raw.continuationCount === 'number' ? raw.continuationCount : undefined,
    stageMs:
      raw.stageMs && typeof raw.stageMs === 'object' && !Array.isArray(raw.stageMs)
        ? {
            download: typeof (raw.stageMs as Record<string, unknown>).download === 'number'
              ? ((raw.stageMs as Record<string, unknown>).download as number)
              : undefined,
            split: typeof (raw.stageMs as Record<string, unknown>).split === 'number'
              ? ((raw.stageMs as Record<string, unknown>).split as number)
              : undefined,
            normas: typeof (raw.stageMs as Record<string, unknown>).normas === 'number'
              ? ((raw.stageMs as Record<string, unknown>).normas as number)
              : undefined,
            rag: typeof (raw.stageMs as Record<string, unknown>).rag === 'number'
              ? ((raw.stageMs as Record<string, unknown>).rag as number)
              : undefined,
            analyze: typeof (raw.stageMs as Record<string, unknown>).analyze === 'number'
              ? ((raw.stageMs as Record<string, unknown>).analyze as number)
              : undefined,
            consolidate: typeof (raw.stageMs as Record<string, unknown>).consolidate === 'number'
              ? ((raw.stageMs as Record<string, unknown>).consolidate as number)
              : undefined,
          }
        : undefined,
    documentRag: documentRagRaw
      ? {
          chunks: typeof documentRagRaw.chunks === 'number' ? documentRagRaw.chunks : 0,
          pdfsSelected:
            typeof documentRagRaw.pdfsSelected === 'number' ? documentRagRaw.pdfsSelected : 0,
          pdfsSkipped:
            typeof documentRagRaw.pdfsSkipped === 'number' ? documentRagRaw.pdfsSkipped : 0,
          totalSelectedBytes:
            typeof documentRagRaw.totalSelectedBytes === 'number'
              ? documentRagRaw.totalSelectedBytes
              : 0,
          skippedReasons:
            documentRagRaw.skippedReasons &&
            typeof documentRagRaw.skippedReasons === 'object' &&
            !Array.isArray(documentRagRaw.skippedReasons)
              ? Object.fromEntries(
                  Object.entries(documentRagRaw.skippedReasons as Record<string, unknown>).map(
                    ([key, val]) => [key, typeof val === 'number' ? val : Number(val) || 0],
                  ),
                )
              : {},
        }
      : undefined,
    failedStage: raw.failedStage != null ? String(raw.failedStage) : null,
    errorCode: raw.errorCode != null ? String(raw.errorCode) : null,
  }
}

const parseEvidenceVerification = (value: unknown): Solicitacao['evidenceVerification'] => {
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

const mapSolicitacao = (id: string, data: DocumentData): SolicitacaoWithFiles => {
  const arquivos = parseArquivos(data.arquivos)
  const arquivosMeta = parseArquivosMeta(data.arquivosMeta)

  return {
    id,
    titulo: String(data.titulo ?? ''),
    tipoObra: String(data.tipoObra ?? ''),
    localizacao: String(data.localizacao ?? ''),
    descricao: String(data.descricao ?? ''),
    status: (data.status as Solicitacao['status']) ?? 'pendente',
    relatorioIA: data.relatorioIA ? String(data.relatorioIA) : undefined,
    analisadoPorIA: Boolean(data.analisadoPorIA),
    analisadoEm: toDate(data.analisadoEm),
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
    createdBy: data.createdBy ? String(data.createdBy) : undefined,
    concessionariaId: data.concessionariaId != null ? String(data.concessionariaId) : undefined,
    clienteId: data.clienteId != null ? String(data.clienteId) : undefined,
    processoId: data.processoId != null ? String(data.processoId) : undefined,
    tipoAnaliseId: data.tipoAnaliseId != null ? String(data.tipoAnaliseId) : undefined,
    tipoAnaliseDescricao:
      data.tipoAnaliseDescricao != null ? String(data.tipoAnaliseDescricao) : undefined,
    tipoAnaliseIdUsado:
      data.tipoAnaliseIdUsado != null ? String(data.tipoAnaliseIdUsado) : undefined,
    tipoAnaliseNomeUsado:
      data.tipoAnaliseNomeUsado != null ? String(data.tipoAnaliseNomeUsado) : undefined,
    analiseVersaoAtual:
      typeof data.analiseVersaoAtual === 'number' ? data.analiseVersaoAtual : undefined,
    goldenCaseIdsInjetados: Array.isArray(data.goldenCaseIdsInjetados)
      ? data.goldenCaseIdsInjetados.map(String)
      : undefined,
    feedbackIdsInjetados: Array.isArray(data.feedbackIdsInjetados)
      ? data.feedbackIdsInjetados.map(String)
      : undefined,
    documentRagChunkIds: Array.isArray(data.documentRagChunkIds)
      ? data.documentRagChunkIds.map(String)
      : undefined,
    analiseErroMensagem: data.analiseErroMensagem ? String(data.analiseErroMensagem) : undefined,
    analiseErroCodigo: data.analiseErroCodigo ? String(data.analiseErroCodigo) : undefined,
    documentosProcessados: Array.isArray(data.documentosProcessados)
      ? data.documentosProcessados.map(String)
      : undefined,
    documentosOmitidos: Array.isArray(data.documentosOmitidos)
      ? data.documentosOmitidos.map(String)
      : undefined,
    analiseTelemetry: parseAnaliseTelemetry(data.analiseTelemetry),
    evidenceVerification: parseEvidenceVerification(data.evidenceVerification),
    assertividadeScore:
      data.assertividadeScore && typeof data.assertividadeScore === 'object'
        ? {
            casoId: String((data.assertividadeScore as { casoId?: string }).casoId ?? ''),
            percentual: Number((data.assertividadeScore as { percentual?: number }).percentual ?? 0),
            passouCriticos: Boolean(
              (data.assertividadeScore as { passouCriticos?: boolean }).passouCriticos,
            ),
            findingsOk: Array.isArray((data.assertividadeScore as { findingsOk?: unknown }).findingsOk)
              ? ((data.assertividadeScore as { findingsOk: unknown[] }).findingsOk.map(String))
              : undefined,
            findingsFalhos: Array.isArray(
              (data.assertividadeScore as { findingsFalhos?: unknown }).findingsFalhos,
            )
              ? ((data.assertividadeScore as { findingsFalhos: unknown[] }).findingsFalhos.map(String))
              : undefined,
            scoredAt:
              (data.assertividadeScore as { scoredAt?: string }).scoredAt != null
                ? String((data.assertividadeScore as { scoredAt?: string }).scoredAt)
                : undefined,
          }
        : undefined,
    historicoEdicoes: Array.isArray(data.historicoEdicoes)
      ? (data.historicoEdicoes as Solicitacao['historicoEdicoes'])
      : undefined,
    cliente: data.cliente ? String(data.cliente) : undefined,
    interessado: data.interessado != null ? String(data.interessado) : undefined,
    kilometragem: data.kilometragem ? String(data.kilometragem) : undefined,
    nroProcessoErp: data.nroProcessoErp ? String(data.nroProcessoErp) : undefined,
    rodovia: data.rodovia ? String(data.rodovia) : undefined,
    nomeConcessionaria: data.nomeConcessionaria ? String(data.nomeConcessionaria) : undefined,
    sentido: data.sentido ? String(data.sentido) : undefined,
    ocupacao: data.ocupacao ? String(data.ocupacao) : undefined,
    municipioEstado: data.municipioEstado ? String(data.municipioEstado) : undefined,
    uf: data.uf != null ? String(data.uf) : undefined,
    ocupacaoArea: data.ocupacaoArea ? String(data.ocupacaoArea) : undefined,
    responsavelTecnico: data.responsavelTecnico ? String(data.responsavelTecnico) : undefined,
    extensao: data.extensao != null ? String(data.extensao) : undefined,
    numeroArt: data.numeroArt != null ? String(data.numeroArt) : undefined,
    tipoIntervencaoDetalhado:
      data.tipoIntervencaoDetalhado != null ? String(data.tipoIntervencaoDetalhado) : undefined,
    faseProjeto: data.faseProjeto ? String(data.faseProjeto) : undefined,
    analistaResponsavel: data.analistaResponsavel
      ? String(data.analistaResponsavel)
      : undefined,
    memorial: data.memorial ? String(data.memorial) : undefined,
    dataRecebimento: data.dataRecebimento ? String(data.dataRecebimento) : undefined,
    numeroRevisao: data.numeroRevisao ? String(data.numeroRevisao) : undefined,
    fichaAnalise: parseFichaSalva(data.fichaAnalise),
    analiseEtapa: parseAnaliseEtapa(data.analiseEtapa),
    tipoRelatorio: data.tipoRelatorio ? (data.tipoRelatorio as Solicitacao['tipoRelatorio']) : undefined,
    parecerTecnico: data.parecerTecnico ? String(data.parecerTecnico) : undefined,
    checklistConformidade: data.checklistConformidade ? String(data.checklistConformidade) : undefined,
    complementosChecklist: data.complementosChecklist
      ? String(data.complementosChecklist)
      : undefined,
    dadosExtraidos: parseDadosExtraidos(data.dadosExtraidos),
    conferenciaInputs: parseConferenciaInputs(data.conferenciaInputs),
    analiseJobStatus: data.analiseJobStatus as Solicitacao['analiseJobStatus'],
    analiseJobProgress:
      typeof data.analiseJobProgress === 'number' ? data.analiseJobProgress : undefined,
    analiseJobStage: data.analiseJobStage != null ? String(data.analiseJobStage) : undefined,
    activeAnaliseJobId:
      data.activeAnaliseJobId != null ? String(data.activeAnaliseJobId) : undefined,
    arquivos,
    arquivosMeta: arquivosMeta.length > 0 ? arquivosMeta : undefined,
    arquivosUrls: arquivos,
  }
}

const ensureAuthenticatedUpload = async () => {
  const user = auth.currentUser
  if (!user) {
    throw new Error('Sessão expirada. Faça login novamente antes de enviar arquivos.')
  }

  // Força refresh do token para evitar storage/unauthorized com sessão aparentemente válida.
  await user.getIdToken(true)
}

const formatStorageUploadError = (error: unknown): string => {
  const code =
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code
      : ''

  if (code === 'storage/unauthorized' || code === 'storage/unauthenticated') {
    return 'Sem permissão para enviar arquivos. Faça login novamente e tente outra vez.'
  }

  if (code === 'storage/retry-limit-exceeded' || code === 'storage/unknown') {
    return 'Não foi possível enviar os arquivos para o Firebase Storage. Verifique se o Storage está ativo no projeto Firebase e se as regras foram publicadas.'
  }

  if (error instanceof Error && error.message.trim()) {
    return error.message
  }

  return 'Não foi possível enviar os arquivos para o Firebase Storage.'
}

export type ArquivoUploadFlags = Record<
  string,
  { volumeRecebidoId?: string; organizacaoInconsistente?: boolean }
>

const uploadSolicitacaoFiles = async (
  solicitacaoId: string,
  files: File[],
  fileDocumentTypes?: Record<string, TipoDocumentoAnexo>,
  fileVolumeIds?: Record<string, string>,
  fileFlags?: ArquivoUploadFlags,
): Promise<{ urls: string[]; metas: ArquivoMeta[] }> => {
  await ensureAuthenticatedUpload()

  const uploads = files.map(async (file) => {
    const safeName = file.name.replace(/[^\w.\-]+/g, '_')
    const storageRef = ref(
      storage,
      `solicitacoes/${solicitacaoId}/${Date.now()}-${safeName}`,
    )

    try {
      const snapshot = await uploadBytes(storageRef, file, {
        contentType: file.type || undefined,
      })
      const url = await getDownloadURL(snapshot.ref)
      const fileKey = `${file.name}-${file.size}-${file.lastModified}`
      const flags = fileFlags?.[fileKey]
      const meta: ArquivoMeta = {
        url,
        nome: file.name,
        tipoDocumento: fileDocumentTypes?.[fileKey] ?? 'desconhecido',
        mimeType: file.type || undefined,
        tamanhoBytes: file.size,
        uploadedAt: new Date().toISOString(),
        volumeId: fileVolumeIds?.[fileKey],
        volumeRecebidoId: flags?.volumeRecebidoId,
        organizacaoInconsistente: flags?.organizacaoInconsistente,
      }
      return { url, meta }
    } catch (error: unknown) {
      throw new Error(formatStorageUploadError(error))
    }
  })

  const results = await Promise.all(uploads)
  return {
    urls: results.map((item) => item.url),
    metas: results.map((item) => item.meta),
  }
}

const buildCreatePayload = (
  solicitacao: Omit<Solicitacao, 'id' | 'createdAt' | 'updatedAt'>,
) => ({
  titulo: solicitacao.titulo,
  tipoObra: solicitacao.tipoObra,
  localizacao: solicitacao.localizacao,
  descricao: solicitacao.descricao,
  status: solicitacao.status ?? 'pendente',
  relatorioIA: solicitacao.relatorioIA ?? null,
  analisadoPorIA: solicitacao.analisadoPorIA ?? false,
  analisadoEm: solicitacao.analisadoEm ?? null,
  createdBy: solicitacao.createdBy ?? auth.currentUser?.uid ?? null,
  concessionariaId: solicitacao.concessionariaId ?? null,
  clienteId: solicitacao.clienteId ?? null,
  processoId: solicitacao.processoId ?? null,
  tipoAnaliseId: solicitacao.tipoAnaliseId ?? null,
  tipoAnaliseDescricao: solicitacao.tipoAnaliseDescricao ?? null,
  analiseVersaoAtual: solicitacao.analiseVersaoAtual ?? null,
  historicoEdicoes: solicitacao.historicoEdicoes ?? [],
  cliente: solicitacao.cliente ?? null,
  interessado: solicitacao.interessado ?? null,
  kilometragem: solicitacao.kilometragem ?? null,
  nroProcessoErp: solicitacao.nroProcessoErp ?? null,
  rodovia: solicitacao.rodovia ?? null,
  nomeConcessionaria: solicitacao.nomeConcessionaria ?? null,
  sentido: solicitacao.sentido ?? null,
  ocupacao: solicitacao.ocupacao ?? null,
  municipioEstado: solicitacao.municipioEstado ?? null,
  uf: solicitacao.uf ?? null,
  ocupacaoArea: solicitacao.ocupacaoArea ?? null,
  responsavelTecnico: solicitacao.responsavelTecnico ?? null,
  extensao: solicitacao.extensao ?? null,
  numeroArt: solicitacao.numeroArt ?? null,
  tipoIntervencaoDetalhado: solicitacao.tipoIntervencaoDetalhado ?? null,
  faseProjeto: solicitacao.faseProjeto ?? null,
  analistaResponsavel: solicitacao.analistaResponsavel ?? null,
  memorial: solicitacao.memorial ?? null,
  dataRecebimento: solicitacao.dataRecebimento ?? null,
  numeroRevisao: solicitacao.numeroRevisao ?? null,
  tipoRelatorio: solicitacao.tipoRelatorio ?? null,
  parecerTecnico: solicitacao.parecerTecnico ?? null,
  checklistConformidade: solicitacao.checklistConformidade ?? null,
  complementosChecklist: solicitacao.complementosChecklist ?? null,
  arquivos: [],
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
})

export const createSolicitacao = async (
  solicitacao: Omit<Solicitacao, 'id' | 'createdAt' | 'updatedAt'>,
  files: File[] = [],
  fileDocumentTypes?: Record<string, TipoDocumentoAnexo>,
  fileDocumentLabels?: Record<string, string>,
  fileVolumeIds?: Record<string, string>,
  fileFlags?: ArquivoUploadFlags,
): Promise<string> => {
  let createdId: string | null = null

  try {
    const created = await addDoc(solicitacoesRef, buildCreatePayload(solicitacao))
    createdId = created.id

    if (files.length === 0) {
      return created.id
    }

    const { urls: arquivos, metas: arquivosMetaRaw } = await uploadSolicitacaoFiles(
      created.id,
      files,
      fileDocumentTypes,
      fileVolumeIds,
      fileFlags,
    )
    const arquivosMeta = arquivosMetaRaw.map((meta, index) => {
      const file = files[index]
      const key = file ? `${file.name}-${file.size}-${file.lastModified}` : ''
      const label = key ? fileDocumentLabels?.[key]?.trim() : undefined
      if (label) return { ...meta, tipoDocumentoLabel: label }
      return meta
    })
    await updateDoc(doc(db, COLLECTION_NAME, created.id), {
      arquivos,
      arquivosMeta,
      updatedAt: serverTimestamp(),
    })

    return created.id
  } catch (error: unknown) {
    if (createdId) {
      try {
        await deleteDoc(doc(db, COLLECTION_NAME, createdId))
      } catch (rollbackError: unknown) {
        console.error('Erro ao reverter solicitação sem anexos:', rollbackError)
      }
    }

    console.error('Erro ao criar solicitação:', error)
    const message = error instanceof Error ? error.message : 'Erro ao criar solicitação.'
    throw new Error(message)
  }
}

/** @deprecated Preferir `getSolicitacoesLista` / `getSolicitacoesListaTodas` — baixa documentos completos. */
export const getAllSolicitacoes = async (): Promise<SolicitacaoWithFiles[]> => {
  try {
    const snapshot = await getDocs(query(solicitacoesRef, orderBy('createdAt', 'desc')))
    return snapshot.docs.map((item) => mapSolicitacao(item.id, item.data()))
  } catch (error: unknown) {
    console.error('Erro ao buscar solicitações:', error)
    const message = error instanceof Error ? error.message : 'Erro ao buscar solicitações.'
    throw new Error(message)
  }
}

const mapSolicitacaoLista = (id: string, data: DocumentData): SolicitacaoListaItem => {
  const item: SolicitacaoListaItem = {
    id,
    titulo: String(data.titulo ?? ''),
    tipoObra: String(data.tipoObra ?? ''),
    localizacao: String(data.localizacao ?? ''),
    descricao: data.descricao != null ? String(data.descricao) : undefined,
    status: (data.status as Solicitacao['status']) ?? 'pendente',
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
    analisadoPorIA: Boolean(data.analisadoPorIA),
    analisadoEm: toDate(data.analisadoEm),
    nomeConcessionaria: data.nomeConcessionaria != null ? String(data.nomeConcessionaria) : null,
    concessionariaId: data.concessionariaId != null ? String(data.concessionariaId) : null,
    tipoAnaliseId: data.tipoAnaliseId != null ? String(data.tipoAnaliseId) : null,
    tipoAnaliseNomeUsado: data.tipoAnaliseNomeUsado != null ? String(data.tipoAnaliseNomeUsado) : null,
    tipoAnaliseDescricao: data.tipoAnaliseDescricao != null ? String(data.tipoAnaliseDescricao) : null,
    tipoRelatorio: data.tipoRelatorio ? (data.tipoRelatorio as Solicitacao['tipoRelatorio']) : null,
    analiseVersaoAtual: typeof data.analiseVersaoAtual === 'number' ? data.analiseVersaoAtual : null,
    analiseJobStatus: data.analiseJobStatus as AnaliseJobState | undefined,
    analiseJobProgress: typeof data.analiseJobProgress === 'number' ? data.analiseJobProgress : undefined,
    analiseJobStage: data.analiseJobStage != null ? String(data.analiseJobStage) : null,
    activeAnaliseJobId: data.activeAnaliseJobId != null ? String(data.activeAnaliseJobId) : null,
    analiseErroMensagem: data.analiseErroMensagem ? String(data.analiseErroMensagem) : null,
    analiseRetryBlockedUntil: toDate(data.analiseRetryBlockedUntil) ?? null,
    processoId: data.processoId != null ? String(data.processoId) : null,
    numeroRevisao: data.numeroRevisao != null ? String(data.numeroRevisao) : null,
    interessado: data.interessado != null ? String(data.interessado) : null,
    faseProjeto: data.faseProjeto != null ? String(data.faseProjeto) : null,
    kilometragem: data.kilometragem != null ? String(data.kilometragem) : null,
    rodovia: data.rodovia != null ? String(data.rodovia) : null,
    temRelatorio: false,
    analiseErroCodigo: data.analiseErroCodigo != null ? String(data.analiseErroCodigo) : null,
    analiseTelemetry: data.analiseTelemetry as Solicitacao['analiseTelemetry'],
    assertividadeScore: data.assertividadeScore as Solicitacao['assertividadeScore'],
    evidenceVerification: data.evidenceVerification
      ? parseEvidenceVerification(data.evidenceVerification)
      : undefined,
    documentRagChunkIds: Array.isArray(data.documentRagChunkIds)
      ? data.documentRagChunkIds.map(String)
      : null,
    goldenCaseIdsInjetados: Array.isArray(data.goldenCaseIdsInjetados)
      ? data.goldenCaseIdsInjetados.map(String)
      : null,
    feedbackIdsInjetados: Array.isArray(data.feedbackIdsInjetados)
      ? data.feedbackIdsInjetados.map(String)
      : null,
    complementosChecklist: data.complementosChecklist != null ? String(data.complementosChecklist) : null,
  }
  item.temRelatorio = podeMostrarRelatorio(item)
  return item
}

export type GetSolicitacoesListaOptions = {
  pageSize?: number
  /** Id do último documento da página anterior (cursor opaco da callable). */
  cursorId?: string | null
  includeMetricasFields?: boolean
}

export type GetSolicitacoesListaResult = {
  items: SolicitacaoListaItem[]
  cursorId: string | null
  hasMore: boolean
}

export const getSolicitacoesLista = async (
  options: GetSolicitacoesListaOptions = {},
): Promise<GetSolicitacoesListaResult> => {
  const pageSize = Math.min(50, Math.max(1, options.pageSize ?? 30))
  try {
    const res = await listLeveCallable()({
      action: 'lista',
      pageSize,
      cursorId: options.cursorId ?? null,
      includeMetricasFields: Boolean(options.includeMetricasFields),
    })
    const data = res.data as {
      items?: Record<string, unknown>[]
      cursorId?: string | null
      hasMore?: boolean
    }
    return {
      items: (data.items ?? []).map((raw) =>
        mapSolicitacaoLista(String(raw.id ?? ''), raw as DocumentData),
      ),
      cursorId: data.cursorId ?? null,
      hasMore: Boolean(data.hasMore),
    }
  } catch (error: unknown) {
    console.error('Erro ao buscar lista de solicitações:', error)
    const message = error instanceof Error ? error.message : 'Erro ao buscar solicitações.'
    throw new Error(message)
  }
}

export const getSolicitacoesListaTodas = async (
  options: Omit<GetSolicitacoesListaOptions, 'cursorId'> = {},
): Promise<SolicitacaoListaItem[]> => {
  const items: SolicitacaoListaItem[] = []
  let cursorId: string | null = null
  let hasMore = true
  while (hasMore) {
    const page = await getSolicitacoesLista({ ...options, cursorId })
    items.push(...page.items)
    cursorId = page.cursorId
    hasMore = page.hasMore
    if (!page.cursorId) break
  }
  return items
}

/** Fallback leve para anexar job órfão sem baixar a coleção. */
export const findActiveAnaliseJobsLeve = async (): Promise<SolicitacaoListaItem[]> => {
  try {
    const res = await listLeveCallable()({ action: 'jobsAtivos' })
    const data = res.data as { items?: Record<string, unknown>[] }
    return (data.items ?? []).map((raw) =>
      mapSolicitacaoLista(String(raw.id ?? ''), raw as DocumentData),
    )
  } catch (error: unknown) {
    console.error('Erro ao buscar jobs ativos leves:', error)
    return []
  }
}

export const getSolicitacaoById = async (id: string): Promise<SolicitacaoWithFiles | null> => {
  try {
    const snapshot = await getDoc(doc(db, COLLECTION_NAME, id))
    if (!snapshot.exists()) {
      return null
    }

    return mapSolicitacao(snapshot.id, snapshot.data())
  } catch (error: unknown) {
    console.error('Erro ao buscar solicitação:', error)
    throw new Error('Erro ao buscar solicitação. Tente novamente.')
  }
}

export const updateSolicitacao = async (
  id: string,
  updates: Partial<Solicitacao>,
): Promise<SolicitacaoWithFiles> => {
  try {
    const refDoc = doc(db, COLLECTION_NAME, id)
    const existing = await getDoc(refDoc)
    if (!existing.exists()) {
      throw new Error('Solicitação não encontrada')
    }

    const payload: Record<string, unknown> = {
      ...updates,
      updatedAt: serverTimestamp(),
    }

    if (updates.arquivos) {
      payload.arquivos = updates.arquivos
    }

    await updateDoc(refDoc, payload)
    const updated = await getDoc(refDoc)
    return mapSolicitacao(updated.id, updated.data() ?? {})
  } catch (error: unknown) {
    console.error('Erro ao atualizar solicitação:', error)
    const message = error instanceof Error ? error.message : 'Erro ao atualizar solicitação.'
    throw new Error(message)
  }
}

export const appendHistoricoEdicao = async (
  id: string,
  resumo: string,
): Promise<void> => {
  const atual = await getSolicitacaoById(id)
  if (!atual) throw new Error('Solicitação não encontrada')
  const entrada = {
    em: new Date().toISOString(),
    por: auth.currentUser?.email ?? auth.currentUser?.uid ?? null,
    resumo,
  }
  await updateSolicitacao(id, {
    historicoEdicoes: [...(atual.historicoEdicoes ?? []), entrada],
  })
}

export const addArquivosSolicitacao = async (
  id: string,
  files: File[],
  fileDocumentTypes?: Record<string, TipoDocumentoAnexo>,
  fileDocumentLabels?: Record<string, string>,
  fileVolumeIds?: Record<string, string>,
  fileFlags?: ArquivoUploadFlags,
): Promise<SolicitacaoWithFiles> => {
  const atual = await getSolicitacaoById(id)
  if (!atual) throw new Error('Solicitação não encontrada')
  if (files.length === 0) return atual

  const { urls, metas } = await uploadSolicitacaoFiles(
    id,
    files,
    fileDocumentTypes,
    fileVolumeIds,
    fileFlags,
  )
  const metasComLabel = metas.map((meta) => {
    const key = Object.keys(fileDocumentLabels ?? {}).find((k) =>
      k.startsWith(meta.nome),
    )
    const label =
      fileDocumentLabels?.[`${meta.nome}-${meta.tamanhoBytes}`] ||
      (key ? fileDocumentLabels?.[key] : undefined)
    if (meta.tipoDocumento === 'outro' && label) {
      return { ...meta, tipoDocumentoLabel: label }
    }
    return meta
  })

  const updated = await updateSolicitacao(id, {
    arquivos: [...(atual.arquivos ?? []), ...urls],
    arquivosMeta: [...(atual.arquivosMeta ?? []), ...metasComLabel],
  })
  await appendHistoricoEdicao(id, `Adicionou ${files.length} arquivo(s).`)
  return (await getSolicitacaoById(id)) ?? updated
}

export const removeArquivoSolicitacao = async (
  id: string,
  arquivoUrl: string,
): Promise<SolicitacaoWithFiles> => {
  const atual = await getSolicitacaoById(id)
  if (!atual) throw new Error('Solicitação não encontrada')

  const arquivos = (atual.arquivos ?? []).filter((url) => url !== arquivoUrl)
  const arquivosMeta = (atual.arquivosMeta ?? []).filter((meta) => meta.url !== arquivoUrl)

  try {
    // Best-effort: remove do Storage se for path do Firebase
    if (arquivoUrl.includes('firebasestorage.googleapis.com')) {
      const pathMatch = decodeURIComponent(arquivoUrl).match(/\/o\/([^?]+)/)
      if (pathMatch?.[1]) {
        await deleteObject(ref(storage, pathMatch[1].replace(/%2F/g, '/')))
      }
    }
  } catch (err) {
    console.warn('Arquivo removido do registro; limpeza no Storage falhou:', err)
  }

  const updated = await updateSolicitacao(id, { arquivos, arquivosMeta })
  await appendHistoricoEdicao(id, `Removeu arquivo.`)
  return (await getSolicitacaoById(id)) ?? updated
}

/**
 * Substitui um arquivo existente (remove o antigo + adiciona o novo) numa única ação.
 */
export const replaceArquivoSolicitacao = async (
  id: string,
  arquivoUrlAntigo: string,
  novoFile: File,
  tipoDocumento?: TipoDocumentoAnexo,
  tipoDocumentoLabel?: string,
): Promise<SolicitacaoWithFiles> => {
  const atual = await getSolicitacaoById(id)
  if (!atual) throw new Error('Solicitação não encontrada')

  const metaAntigo = (atual.arquivosMeta ?? []).find((m) => m.url === arquivoUrlAntigo)
  const tipo =
    tipoDocumento ??
    metaAntigo?.tipoDocumento ??
    ('desconhecido' as TipoDocumentoAnexo)
  const label =
    tipoDocumentoLabel ??
    (tipo === 'outro' ? metaAntigo?.tipoDocumentoLabel : undefined)
  const nomeAntigo = metaAntigo?.nome || 'arquivo'

  const arquivosSemAntigo = (atual.arquivos ?? []).filter((url) => url !== arquivoUrlAntigo)
  const metasSemAntigo = (atual.arquivosMeta ?? []).filter((meta) => meta.url !== arquivoUrlAntigo)

  try {
    if (arquivoUrlAntigo.includes('firebasestorage.googleapis.com')) {
      const pathMatch = decodeURIComponent(arquivoUrlAntigo).match(/\/o\/([^?]+)/)
      if (pathMatch?.[1]) {
        await deleteObject(ref(storage, pathMatch[1].replace(/%2F/g, '/')))
      }
    }
  } catch (err) {
    console.warn('Substituição: limpeza do Storage do arquivo antigo falhou:', err)
  }

  const fileKey = `${novoFile.name}-${novoFile.size}-${novoFile.lastModified}`
  const { urls, metas } = await uploadSolicitacaoFiles(id, [novoFile], {
    [fileKey]: tipo,
  })
  const metasFinais = metas.map((meta) =>
    meta.tipoDocumento === 'outro' && label
      ? { ...meta, tipoDocumentoLabel: label }
      : meta,
  )

  const updated = await updateSolicitacao(id, {
    arquivos: [...arquivosSemAntigo, ...urls],
    arquivosMeta: [...metasSemAntigo, ...metasFinais],
  })
  await appendHistoricoEdicao(
    id,
    `Substituiu arquivo "${nomeAntigo}" por "${novoFile.name}".`,
  )
  return (await getSolicitacaoById(id)) ?? updated
}

export const reclassifyArquivoSolicitacao = async (
  id: string,
  arquivoUrl: string,
  tipoDocumento: TipoDocumentoAnexo,
  tipoDocumentoLabel?: string,
  volume?: { volumeId?: string; organizacaoInconsistente?: boolean },
): Promise<SolicitacaoWithFiles> => {
  const atual = await getSolicitacaoById(id)
  if (!atual) throw new Error('Solicitação não encontrada')

  const arquivosMeta = (atual.arquivosMeta ?? []).map((meta) =>
    meta.url === arquivoUrl
      ? {
          ...meta,
          tipoDocumento,
          tipoDocumentoLabel:
            tipoDocumento === 'outro' ? tipoDocumentoLabel?.trim() || meta.tipoDocumentoLabel : undefined,
          ...(volume?.volumeId != null ? { volumeId: volume.volumeId } : {}),
          ...(volume?.organizacaoInconsistente != null
            ? { organizacaoInconsistente: volume.organizacaoInconsistente }
            : {}),
        }
      : meta,
  )

  const updated = await updateSolicitacao(id, { arquivosMeta })
  await appendHistoricoEdicao(
    id,
    `Reclassificou arquivo para ${tipoDocumento === 'outro' ? tipoDocumentoLabel || 'Outro' : tipoDocumento}.`,
  )
  return (await getSolicitacaoById(id)) ?? updated
}

export const deleteSolicitacao = async (id: string): Promise<void> => {
  try {
    await deleteDoc(doc(db, COLLECTION_NAME, id))
  } catch (error: unknown) {
    console.error('Erro ao deletar solicitação:', error)
    const message = error instanceof Error ? error.message : 'Erro ao deletar solicitação.'
    throw new Error(message)
  }
}

export const iniciarAnaliseSolicitacao = async (
  id: string,
  promptCustomizado?: string,
  novosPDFs?: File[],
  tiposProjetoPraComparar?: string[],
  escopoAnalise?: EscopoAnalise,
  etapa?: AnaliseEtapa | null,
): Promise<EnqueueAnaliseResult> => {
  if (novosPDFs?.length) {
    const solicitacaoAtual = await getSolicitacaoById(id)
    if (!solicitacaoAtual) {
      throw new Error('Solicitação não encontrada')
    }

    const { urls: novasUrls, metas: novasMetas } = await uploadSolicitacaoFiles(
      id,
      novosPDFs,
      undefined,
      etapa?.volumeId
        ? Object.fromEntries(novosPDFs.map((file) => [`${file.name}-${file.size}-${file.lastModified}`, etapa.volumeId!]))
        : undefined,
    )
    const arquivosAtualizados = [...(solicitacaoAtual.arquivos ?? []), ...novasUrls]
    const arquivosMetaAtualizados = [
      ...(solicitacaoAtual.arquivosMeta ?? []),
      ...novasMetas,
    ]

    await updateDoc(doc(db, COLLECTION_NAME, id), {
      arquivos: arquivosAtualizados,
      arquivosMeta: arquivosMetaAtualizados,
      analiseJobStatus: 'uploaded',
      updatedAt: serverTimestamp(),
    })
  }

  await updateDoc(doc(db, COLLECTION_NAME, id), {
    analiseEtapa: etapa ?? deleteField(),
    updatedAt: serverTimestamp(),
  })

  return enqueueAnaliseJob({
    solicitacaoId: id,
    promptCustomizado,
    tiposProjetoPraComparar,
    escopoAnalise,
  })
}

export const analisarSolicitacaoComIA = async (
  id: string,
  promptCustomizado?: string,
  novosPDFs?: File[],
  tiposProjetoPraComparar?: string[],
  escopoAnalise?: EscopoAnalise,
): Promise<SolicitacaoWithFiles> => {
  try {
    const outcome = await iniciarAnaliseSolicitacao(
      id,
      promptCustomizado,
      novosPDFs,
      tiposProjetoPraComparar,
      escopoAnalise,
    )

    if (outcome.kind === 'queued') {
      throw new Error(
        `Análise enfileirada na posição ${outcome.position}. Aguarde a conclusão da análise em andamento.`,
      )
    }

    const { jobId, solicitacaoId } = outcome

    await waitForAnaliseJob(solicitacaoId, jobId)

    const resultado = await getSolicitacaoById(solicitacaoId)
    if (!resultado) {
      throw new Error('Solicitação não encontrada após a análise.')
    }

    return resultado
  } catch (error: unknown) {
    console.error('Erro ao analisar solicitação:', error)
    const message =
      error instanceof Error
        ? error.message
        : 'A análise por IA estará disponível após o deploy das Cloud Functions.'
    throw new Error(message)
  }
}

export const formatarRelatorioComplementos = async (
  id: string,
  complementosChecklist: ComplementoChecklistItem[],
): Promise<SolicitacaoWithFiles> => {
  try {
    const callable = httpsCallable(functions, 'formatarRelatorioComplementos', {
      timeout: 300000,
    })
    const response = await callable({
      solicitacaoId: id,
      complementosChecklist,
    })

    const data = response.data as SolicitacaoWithFiles | undefined
    if (!data?.id) {
      throw new Error('Resposta inválida da Cloud Function de formatação.')
    }

    return {
      ...data,
      createdAt: toDate(data.createdAt),
      updatedAt: toDate(data.updatedAt),
      analisadoEm: toDate(data.analisadoEm),
      arquivos: parseArquivos(data.arquivos),
      arquivosUrls: parseArquivos(data.arquivos),
    }
  } catch (error: unknown) {
    console.error('Erro ao formatar relatório com complementos:', error)
    const message =
      error instanceof Error
        ? error.message
        : 'Erro ao atualizar relatório com complementos.'
    throw new Error(message)
  }
}
