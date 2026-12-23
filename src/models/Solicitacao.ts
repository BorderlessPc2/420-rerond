export type TipoRelatorio = 'pit' | 'obra_per' | 'obra_nao_per'

export type TipoDocumentoAnexo =
  | 'requerimento'
  | 'memorial_descritivo'
  | 'plano_trabalho'
  | 'planta_baixa'
  | 'perfil_ocupacao'
  | 'projeto_sinalizacao'
  | 'projeto_terraplenagem'
  | 'projeto_drenagem'
  | 'projeto_pavimentacao'
  | 'projeto_topografico'
  | 'projeto_geometrico'
  | 'projeto_publicidade'
  | 'estrutura_sustentacao'
  | 'art'
  | 'cronograma'
  | 'declaracao_veracidade'
  | 'licenca_ambiental'
  | 'parecer_concessionaria'
  | 'documento_complementar'
  | 'outro'
  | 'desconhecido'

export interface ArquivoMeta {
  url: string
  nome: string
  tipoDocumento: TipoDocumentoAnexo
  /** Preenchido quando tipoDocumento === 'outro'. */
  tipoDocumentoLabel?: string
  /** Volume da entrega (pac-viabilidade, poc, …). */
  volumeId?: string
  /** Volume em que o analista soltou o arquivo, antes da auto-rota. */
  volumeRecebidoId?: string
  /** Documento reconhecido em volume diferente do drop ou da entrega misturada. */
  organizacaoInconsistente?: boolean
  mimeType?: string
  tamanhoBytes?: number
  uploadedAt?: string
}

export interface FichaIdentificacao {
  concessionaria: string
  tipoProjeto: string
  fase: string
  interessado: string
  rodovia: string
  kilometragem?: string
  municipio?: string
  uf?: string
  numeroArt?: string
  responsavelTecnico?: string
}

export interface FichaVolume {
  volumeId: string
  nome: string
  apontamentos: string
}

export interface FichaAnalise {
  identificacao: FichaIdentificacao
  apontamentos: string
  volumes?: FichaVolume[]
  compatibilizacao?: string
  parcial?: boolean
  editadoEm?: string
  editadoPor?: string
}

export interface AnaliseEtapa {
  tipo: 'volume' | 'compatibilizacao'
  volumeId?: string
  volumeNome?: string
}

export interface EscopoAnalise {
  incluirDadosFormulario: boolean
  incluirDocumentosProjeto: boolean
  gerarChecklistConformidade: boolean
  gerarParecerTecnico: boolean
}

export interface ChecklistItem {
  item: string
  categoria?: string
  status: 'OK' | 'NAO_CONFORME' | 'INFORMACAO_AUSENTE'
  situacaoEncontrada: string
  exigenciaNormativa: string
  fundamentacao: string
  orientacao: string
}

export interface ComplementoChecklistItem {
  item: string
  texto: string
}

export interface DadosExtraidosAnalise {
  rodovia?: string | null
  kilometragem?: string | null
  municipio?: string | null
  uf?: string | null
  interessado?: string | null
  numeroArt?: string | null
  responsavelTecnico?: string | null
  extensao?: string | null
  tipoIntervencao?: string | null
}

export type StatusConferenciaInput =
  | 'COMPATIVEL'
  | 'DIVERGENTE'
  | 'AUSENTE_NO_DOCUMENTO'
  | 'AUSENTE_NO_FORMULARIO'

export interface ConferenciaInput {
  campo: string
  valorFormulario?: string | null
  valorDocumento?: string | null
  status: StatusConferenciaInput
  observacao?: string
  evidencia?: {
    arquivo?: string
    pagina?: string | null
    trecho?: string | null
  }
}

export interface EvidenceVerification {
  totalItens: number
  itensFrageis: string[]
  percentualComEvidenciaCompleta: number
}

import type { AnaliseJobState } from './AnaliseJob'

export interface Solicitacao {
  id?: string
  titulo: string
  tipoObra: string
  localizacao: string
  descricao: string
  arquivos?: string[]
  arquivosMeta?: ArquivoMeta[]
  status?: 'pendente' | 'em_analise' | 'aprovada' | 'rejeitada'
  analiseJobStatus?: AnaliseJobState
  analiseJobProgress?: number
  analiseJobStage?: string | null
  activeAnaliseJobId?: string | null
  analiseRetryBlockedUntil?: Date | null
  retryBlockedUntil?: Date | null
  manualRetryCount?: number
  analiseErroCodigo?: string | null
  analiseErroMensagem?: string | null
  relatorioIA?: string
  analisadoPorIA?: boolean
  analisadoEm?: Date
  createdAt?: Date
  updatedAt?: Date
  createdBy?: string
  tipoRelatorio?: TipoRelatorio
  parecerTecnico?: string
  checklistConformidade?: string
  complementosChecklist?: string
  dadosExtraidos?: DadosExtraidosAnalise | null
  conferenciaInputs?: ConferenciaInput[]
  concessionariaId?: string | null
  /** Vínculo com cadastro persistente em `clientes` (Sprint 1). */
  clienteId?: string | null
  /** Vínculo com processo/atendimento (Sprint 2). */
  processoId?: string | null
  /** Tipo de análise isolado (ocupação, acesso, PAC, outro…). */
  tipoAnaliseId?: string | null
  /** Descrição livre quando tipoAnaliseId = outro / custom. */
  tipoAnaliseDescricao?: string | null
  /** Metadados gravados pela última análise (transparência). */
  tipoAnaliseIdUsado?: string | null
  tipoAnaliseNomeUsado?: string | null
  /** Versão corrente da análise IA (snapshot em subcoleção). */
  analiseVersaoAtual?: number | null
  /** IDs de golden cases aprovados injetados na última análise. */
  goldenCaseIdsInjetados?: string[] | null
  /** IDs de feedbacks aprovados injetados na última análise. */
  feedbackIdsInjetados?: string[] | null
  documentRagChunkIds?: string[] | null
  documentosProcessados?: string[] | null
  documentosOmitidos?: string[] | null
  /** Telemetria da última análise (Sprint 9/13). */
  analiseTelemetry?: {
    durationMs?: number
    durationTotalMs?: number
    totalBytes?: number
    tokensUsed?: number | null
    filesIncluded?: number
    filesOmitted?: number
    batchCount?: number
    normasPdfCount?: number
    normasCustomPdfIds?: string[]
    normasCustomPdfFalhas?: string[]
    downloadCount?: number
    downloadSkippedByLimit?: number
    continuationCount?: number
    stageMs?: {
      download?: number
      split?: number
      normas?: number
      rag?: number
      analyze?: number
      consolidate?: number
    }
    documentRag?: {
      chunks: number
      pdfsSelected: number
      pdfsSkipped: number
      totalSelectedBytes: number
      skippedReasons: Record<string, number>
    }
    failedStage?: string | null
    errorCode?: string | null
  } | null
  /** Qualidade de evidência/localização/justificativa da última análise. */
  evidenceVerification?: EvidenceVerification | null
  /** Score lexical vs eval de assertividade (quando tipo mapeado). */
  assertividadeScore?: {
    casoId: string
    percentual: number
    passouCriticos: boolean
    findingsOk?: string[]
    findingsFalhos?: string[]
    scoredAt?: string
  } | null
  /** Histórico leve de edições manuais (P11). */
  historicoEdicoes?: Array<{
    em: string
    por?: string | null
    resumo: string
  }>
  // Overview Dados do cliente
  cliente?: string
  interessado?: string | null
  kilometragem?: string
  nroProcessoErp?: string
  rodovia?: string
  nomeConcessionaria?: string
  sentido?: string
  ocupacao?: string
  municipioEstado?: string
  uf?: string | null
  ocupacaoArea?: string
  responsavelTecnico?: string
  extensao?: string | null
  numeroArt?: string | null
  tipoIntervencaoDetalhado?: string | null
  faseProjeto?: string
  analistaResponsavel?: string
  memorial?: string
  dataRecebimento?: string
  numeroRevisao?: string
  fichaAnalise?: FichaAnalise | null
  analiseEtapa?: AnaliseEtapa | null
}

export interface SolicitacaoWithFiles extends Solicitacao {
  arquivosUrls?: string[]
}
