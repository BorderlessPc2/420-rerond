/** Tipos de telemetria / planejamento da Sprint 9 (sem chamar OpenAI). */

export type PipelineStage =
  | "prep"
  | "extract"
  | "chunk"
  | "analyze"
  | "consolidate"
  | "final";

export type AnaliseStageMs = {
  download?: number;
  split?: number;
  normas?: number;
  rag?: number;
  analyze?: number;
  consolidate?: number;
  context?: number;
};

export type AnaliseTelemetry = {
  durationMs?: number;
  durationTotalMs?: number;
  totalBytes?: number;
  tokensUsed?: number | null;
  filesIncluded?: number;
  filesOmitted?: number;
  batchCount?: number;
  normasPdfCount?: number;
  normasCustomPdfIds?: string[];
  normasCustomPdfFalhas?: string[];
  downloadCount?: number;
  downloadSkippedByLimit?: number;
  continuationCount?: number;
  stageMs?: AnaliseStageMs;
  documentRag?: {
    chunks: number;
    pdfsSelected: number;
    pdfsSkipped: number;
    totalSelectedBytes: number;
    skippedReasons: Record<string, number>;
    cacheHits?: number;
  };
  failedStage?: PipelineStage | string | null;
  errorCode?: string | null;
};

export type DocumentBatchItem = {
  id: string;
  filename: string;
  sizeBytes: number;
  /** Texto ou marcador; buffers binários usam sizeBytes no planner. */
  textChars?: number;
  /** Tipagem do anexo (para prioridade de omissão). */
  tipoDocumento?: string;
};

export type PlannedBatch = {
  batchIndex: number;
  items: DocumentBatchItem[];
  estimatedTokens: number;
  totalBytes: number;
};
