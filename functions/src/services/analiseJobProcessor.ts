import { FieldValue, type DocumentReference, getFirestore } from "firebase-admin/firestore";
import {
  aplicarResultadoNaFicha,
  apontamentosDeItens,
  identificacaoDaSolicitacao,
  parseEtapa,
  runCompatibilizacao,
} from "./fichaAnalise";
import { getStorage } from "firebase-admin/storage";
import { loadDocumentChunksFromIndex } from "./documentIndexService";
import { mapPool } from "./mapPool";
import {
  candidatesForSizeResolve,
  metaSizeBytes,
  planPdfDownloads,
  storagePathFromArquivoUrl,
  type PdfDownloadCandidate,
} from "./pdfDownloadPlan";
import {
  buildPrepFingerprint,
  mergePrepManifestSlices,
  parsePrepManifest,
  parsePrepSlices,
  prepManifestMatches,
  prepSliceStoragePath,
  type PrepManifest,
  type PrepSliceRef,
} from "./prepManifest";
import {
  applyResolvedPrepSizes,
  countSourcePdfDownloads,
  fingerprintUrlsFromPlan,
  mergeStageMs,
  prepSizesCoverPlan,
  resolvedPrepSizeMap,
  reuseNormaCustomPdf,
  type NormaCustomPrepRef,
} from "./analisePrepReuse";
import {
  initOpenAI,
  analyze,
  buildFileInput,
  buildTextInput,
  type InputPart,
} from "./openaiService";
import {
  carregarNormasPDFParaTipo,
  carregarNormasPDFPorFonteIds,
  getTipoProjetoConfig,
  listarRequisitosFormatados,
  type TipoRelatorio,
} from "./normasService";
import {
  buildInferTipoPrompt,
  type DadosFormulario,
  type EscopoAnalisePrompt,
} from "../config/prompts";
import {
  buildProfileAnalysisPrompt,
  buildProfileSystemPrompt,
  getProfileTipoProjetoNome,
  isProfileConcessionaria,
  resolveConcessionariaPromptProfile,
} from "../config/concessionariaProfiles";
import { buildEco101ExemploAnaliseBlock } from "../config/exemplosAnalise";
import { ORIENTACAO_PER_ARAGUAIA, REQ_OBRA_PER_CLIENTE } from "../config/perAmpliacoesCliente";
import {
  resolveEvalCasoIdPorTipo,
  scoreRelatorioContraEval,
} from "../config/evalAssertividadeCliente";
import {
  buildAnaliseQueryText,
} from "./embeddingService";
import {
  complementarConferenciaDeterministica,
  parseEvidencia,
  type ConferenciaInput,
  type DadosExtraidosAnalise,
} from "./consistencyAnalyzer";
import {
  planDocumentBatches,
  withRetry,
  isLikelyRateLimitError,
  mergeChecklistItems,
  mergeDadosExtraidos,
  mergeConferenciaInputs,
  consolidatePareceres,
  buildSynthesizeParecerPrompt,
  summarizeChecklistForSynthesis,
  extractPdfTextChunks,
  planPdfTextExtraction,
  selecionarChunksRelevantes,
  buildDocumentRetrievalPromptBlock,
  expandPdfsForContext,
  buildPdfPartContextLabel,
  isLikelyContextWindowError,
  splitPdfByPages,
} from "./pipeline";
import { selectDocumentosPorPrioridade } from "./pipeline/documentPriority";
import type { AnaliseStageMs, AnaliseTelemetry } from "./pipeline";
import {
  buildCustomAnalysisPromptAddon,
  getConcessionariaPerfilFromFirestore,
  getRequisitosFromPerfil,
} from "./concessionariaPerfilService";
import {
  buildTipoAnalisePromptAddon,
  formatarRequisitosTipoAnalise,
  getTipoAnaliseFromFirestore,
} from "./tipoAnaliseService";
import {
  buildFeedbackAprendizadoPromptBlock,
  listFeedbacksAprovadosParaAnalise,
} from "./feedbackAprendizadoService";
import {
  buildGoldenCasesPromptBlock,
  listGoldenCasesAprovadosParaAnalise,
} from "./goldenCaseService";
import { verificarEvidencias } from "./pipeline/evidenceVerifier";
import { sanitizeForFirestore } from "./firestoreSanitizer";
import { allocateContextBudget } from "./contextSelection/contextBudget";
import { classifyAnalysisError } from "./analysisPolicy";
import { canStartAnaliseJob } from "./jobGuards";
import { finalizeAnalysisJob } from "./analysisJobFinalizers";
import { providerCall } from "./providerCall";
import {
  BATCH_MAX_BYTES,
  BATCH_MAX_ITEMS,
  BATCH_MAX_TOKENS,
  maxOutputTokensPerBatch,
  PDF_PART_MAX_BYTES,
  PDF_PART_MAX_TOKENS,
  CONTINUATION_RUNTIME_BUDGET_MS,
} from "../config/analysisLimits";

export type AnaliseJobState =
  | "uploaded"
  | "queued"
  | "extracting"
  | "analyzing"
  | "generating_report"
  | "completed"
  | "failed";

const MAX_PDFS_PROJETO = 18;
const MAX_PDF_SIZE_BYTES = 35 * 1024 * 1024;
const DOCUMENT_RAG_MAX_PDFS = 6;
const DOCUMENT_RAG_MAX_CHUNKS = 12;
const DOCUMENT_RAG_MAX_BYTES_PER_PDF = 8 * 1024 * 1024;
const DOCUMENT_RAG_MAX_TOTAL_BYTES = 24 * 1024 * 1024;
const ANALYSIS_RETRY_MAX_ATTEMPTS = 6;
const ANALYSIS_RETRY_BASE_DELAY_MS = 2500;
const RATE_LIMIT_FALLBACK_MAX_DEPTH = 4;
const RATE_LIMIT_COOLDOWN_MS = 15000;
const VALID_TIPOS: TipoRelatorio[] = ["pit", "obra_per", "obra_nao_per"];

/** Lazy: evita getStorage() no import (quebra análise do deploy antes do initializeApp). */
function getBucket() {
  return getStorage().bucket();
}

function isValidTipo(value: unknown): value is TipoRelatorio {
  return typeof value === "string" && VALID_TIPOS.includes(value as TipoRelatorio);
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

interface ArquivoMetaDoc {
  url: string;
  nome: string;
  tipoDocumento?: string;
  volumeId?: string;
  tamanhoBytes?: number;
}

const SOLICITACAO_PROGRESS_MIRROR_MS = 2000;

async function updateJob(
  jobRef: DocumentReference,
  solicitacaoRef: DocumentReference,
  state: AnaliseJobState,
  progress: number,
  stage: string,
  extra: Record<string, unknown> = {},
  options: { mirrorSolicitacao?: boolean; loteAtual?: number; loteTotal?: number } = {},
) {
  const payload = sanitizeForFirestore({
    state,
    progress,
    stage,
    updatedAt: FieldValue.serverTimestamp(),
    heartbeatAt: FieldValue.serverTimestamp(),
    ...extra,
  });
  await Promise.all([
    jobRef.update(payload),
    jobRef.collection("progress").doc("live").set(sanitizeForFirestore({
      state,
      progress,
      stage,
      loteAtual: options.loteAtual,
      loteTotal: options.loteTotal,
      heartbeatAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    }), { merge: true }),
  ]);
  if (options.mirrorSolicitacao === false) return;
  await solicitacaoRef.update(sanitizeForFirestore({
    analiseJobStatus: state,
    analiseJobProgress: progress,
    analiseJobStage: stage,
    heartbeatAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  }));
}

async function downloadStorageFile(url: string): Promise<Buffer> {
  const bucket = getBucket();
  if (url.includes("firebasestorage.googleapis.com") || url.includes("storage.googleapis.com")) {
    const decodedUrl = decodeURIComponent(url);
    const pathMatch = decodedUrl.match(/\/o\/(.+?)(\?|$)/);
    if (pathMatch) {
      const [buffer] = await bucket.file(pathMatch[1]).download();
      return buffer;
    }
  }
  if (url.startsWith("gs://")) {
    const withoutPrefix = url.replace(/^gs:\/\/[^/]+\//, "");
    const [buffer] = await bucket.file(withoutPrefix).download();
    return buffer;
  }
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Falha ao baixar arquivo: ${response.status}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

async function resolvePdfSizeBytes(url: string, known?: number): Promise<number | undefined> {
  if (typeof known === "number" && known > 0) return known;
  const storagePath = storagePathFromArquivoUrl(url);
  if (!storagePath) return undefined;
  try {
    const [metadata] = await getBucket().file(storagePath).getMetadata();
    const size = Number(metadata.size);
    return Number.isFinite(size) && size > 0 ? size : undefined;
  } catch {
    return undefined;
  }
}

function stageTimer() {
  const started = Date.now();
  return () => Date.now() - started;
}

async function savePrepSlices(params: {
  collection: string;
  solicitacaoId: string;
  jobId: string;
  slices: Array<{
    filename: string;
    sourceFilename?: string;
    partIndex?: number;
    partCount?: number;
    pageStart?: number;
    pageEnd?: number;
    sizeBytes?: number;
    url?: string;
    tipoDocumento?: string;
    buffer: Buffer;
  }>;
}): Promise<PrepSliceRef[]> {
  const bucket = getBucket();
  return mapPool(params.slices, 3, async (slice, index) => {
    const storagePath = prepSliceStoragePath(
      params.collection,
      params.solicitacaoId,
      params.jobId,
      index,
    );
    await bucket.file(storagePath).save(slice.buffer, {
      contentType: "application/pdf",
      resumable: false,
    });
    return {
      filename: slice.filename,
      sourceFilename: slice.sourceFilename || slice.filename,
      partIndex: slice.partIndex ?? 0,
      partCount: slice.partCount ?? 1,
      pageStart: slice.pageStart ?? 1,
      pageEnd: slice.pageEnd ?? 1,
      sizeBytes: slice.sizeBytes ?? slice.buffer.length,
      url: slice.url,
      tipoDocumento: slice.tipoDocumento,
      storagePath,
    };
  });
}

function parseNormaCustomPrep(raw: unknown): NormaCustomPrepRef[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item) => item && typeof item === "object")
    .map((item) => {
      const row = item as Record<string, unknown>;
      return {
        id: String(row.id ?? ""),
        url: String(row.url ?? ""),
        sizeBytes: Number(row.sizeBytes ?? 0),
        storagePath: String(row.storagePath ?? ""),
      };
    })
    .filter((item) => item.id && item.url && item.storagePath && item.sizeBytes > 0);
}

function normaCustomPrepPath(
  collection: string,
  solicitacaoId: string,
  jobId: string,
  normaId: string,
): string {
  const safeId = normaId.replace(/[^a-zA-Z0-9_-]/g, "_") || "norma";
  return `${collection}/${solicitacaoId}/analiseJobs/${jobId}/prep/normas/${safeId}.pdf`;
}

async function loadPrepSlices(slices: PrepSliceRef[]): Promise<Array<PrepSliceRef & { buffer: Buffer }> | null> {
  if (slices.length === 0) return null;
  try {
    const bucket = getBucket();
    return await mapPool(slices, 3, async (slice) => {
      const [buffer] = await bucket.file(slice.storagePath).download();
      return { ...slice, buffer };
    });
  } catch (err) {
    console.warn("Falha ao reusar fatias de prep; o job vai fatiar de novo:", err);
    return null;
  }
}

function releaseSplitSourceBuffers(
  originals: Array<{ filename: string; buffer: Buffer }>,
  workItems: Array<{ sourceFilename?: string; filename: string; partCount?: number }>,
) {
  const splitSources = new Set(
    workItems
      .filter((item) => (item.partCount ?? 1) > 1)
      .map((item) => item.sourceFilename || item.filename),
  );
  for (const pdf of originals) {
    if (splitSources.has(pdf.filename)) {
      pdf.buffer = Buffer.alloc(0);
    }
  }
}

function extractFilenameFromUrl(url: string): string {
  try {
    const decoded = decodeURIComponent(url);
    const segments = decoded.split("/");
    return segments[segments.length - 1]?.split("?")[0] || "documento.pdf";
  } catch {
    return "documento.pdf";
  }
}

function parseArquivosMeta(value: unknown): ArquivoMetaDoc[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item) => item && typeof item === "object")
    .map((item) => {
      const raw = item as Record<string, unknown>;
      return {
        url: String(raw.url ?? ""),
        nome: String(raw.nome ?? ""),
        tipoDocumento: raw.tipoDocumento ? String(raw.tipoDocumento) : "desconhecido",
        volumeId: raw.volumeId ? String(raw.volumeId) : undefined,
        tamanhoBytes: metaSizeBytes(raw),
      };
    })
    .filter((item) => item.url);
}

function extractRetrievalTerms(text: string, maxTerms = 60): string[] {
  const seen = new Set<string>();
  const terms: string[] = [];
  const normalized = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  for (const term of normalized.split(/\W+/)) {
    if (term.length < 5) continue;
    if (
      [
        "para",
        "como",
        "deve",
        "devem",
        "analise",
        "projeto",
        "documento",
        "documentos",
      ].includes(term)
    ) {
      continue;
    }
    if (seen.has(term)) continue;
    seen.add(term);
    terms.push(term);
    if (terms.length >= maxTerms) break;
  }
  return terms;
}

export function isPecaGraficaTipoDocumento(tipo: string): boolean {
  return new Set([
    "planta_baixa",
    "perfil_ocupacao",
    "projeto_sinalizacao",
    "projeto_geometrico",
    "projeto_drenagem",
    "projeto_terraplenagem",
    "projeto_pavimentacao",
    "projeto_topografico",
    "projeto_publicidade",
    "estrutura_sustentacao",
  ]).has(tipo);
}

export function buildDocumentoProjetoLabel(
  filename: string,
  arquivosMeta: ArquivoMetaDoc[],
  url?: string,
  sourceFilename?: string,
): string {
  const meta = arquivosMeta.find(
    (m) =>
      m.url === url ||
      m.nome === filename ||
      (sourceFilename && m.nome === sourceFilename),
  );
  const tipo = meta?.tipoDocumento ?? "desconhecido";
  const nome = meta?.nome ?? sourceFilename ?? filename;
  if (isPecaGraficaTipoDocumento(tipo)) {
    return `[PEÇA GRÁFICA — analisar desenho, cotas, FXD, km, sentido e parâmetros visuais; se estiver ilegível, marque como NÃO FOI POSSÍVEL AVALIAR/INFORMACAO_AUSENTE citando o arquivo, sem dizer que o documento está ausente | tipoDocumento=${tipo}; arquivo=${nome}]`;
  }
  return `[DOCUMENTO DO PROJETO: tipoDocumento=${tipo}; arquivo=${nome}]`;
}

function previousRevisaoLabel(current?: string | null): string | null {
  const match = String(current || "").match(/R(\d+)/i);
  if (!match) return null;
  const idx = Number(match[1]);
  if (!Number.isFinite(idx) || idx <= 0) return null;
  return `R${String(idx - 1).padStart(2, "0")}`;
}

function formatPendenciasFromChecklist(checklistRaw: unknown): string {
  if (typeof checklistRaw !== "string" || !checklistRaw.trim()) {
    return "(sem checklist na revisão anterior)";
  }
  try {
    const parsed = JSON.parse(checklistRaw) as unknown;
    if (!Array.isArray(parsed)) return checklistRaw.slice(0, 8000);
    const pendencias = parsed.filter((item) => {
      if (!item || typeof item !== "object") return false;
      const status = String((item as { status?: unknown }).status || "").toUpperCase();
      return status === "NAO_CONFORME" || status === "INFORMACAO_AUSENTE";
    });
    if (pendencias.length === 0) {
      return "(nenhuma pendência NAO_CONFORME / INFORMACAO_AUSENTE na revisão anterior)";
    }
    return pendencias
      .map((item) => {
        const row = item as Record<string, unknown>;
        return [
          `- Item: ${String(row.item ?? "")}`,
          `  Status: ${String(row.status ?? "")}`,
          `  Situação: ${String(row.situacaoEncontrada ?? "")}`,
          `  Orientação: ${String(row.orientacao ?? "")}`,
        ].join("\n");
      })
      .join("\n");
  } catch {
    return String(checklistRaw).slice(0, 8000);
  }
}

function buildBlocoContextoAnaliseAnterior(params: {
  tituloBloco: string;
  origemLabel: string;
  titulo?: string | null;
  versao?: number | null;
  checklistConformidade?: string | null;
  parecerTecnico?: string | null;
  complementosChecklist?: string | null;
  observacoesAnalista?: string | null;
}): string {
  const parecer = (params.parecerTecnico || "").trim().slice(0, 12000);
  const pendencias = formatPendenciasFromChecklist(params.checklistConformidade || undefined);
  const checklistResumo = (params.checklistConformidade || "").trim().slice(0, 10000);
  const complementos = (params.complementosChecklist || "").trim().slice(0, 4000);
  const observacoes = (params.observacoesAnalista || "").trim().slice(0, 3000);
  const versaoLabel =
    typeof params.versao === "number" && params.versao > 0 ? `v${params.versao}` : "anterior";

  return [
    params.tituloBloco,
    `Origem: ${params.origemLabel}`,
    `Versão de referência: ${versaoLabel}`,
    `Título: ${params.titulo || "não informado"}`,
    "",
    "PENDÊNCIAS / NÃO CONFORMIDADES DA ANÁLISE ANTERIOR:",
    pendencias,
    "",
    "PARECER TÉCNICO ANTERIOR (Markdown, pode estar truncado):",
    parecer || "(sem parecer anterior)",
    "",
    "CHECKLIST COMPLETO ANTERIOR (JSON, pode estar truncado):",
    checklistResumo || "(sem checklist anterior)",
    complementos
      ? `\nCOMPLEMENTOS / OBSERVAÇÕES HUMANAS DO ANALISTA (não descartar sem motivo):\n${complementos}`
      : "",
    observacoes ? `\nOBSERVAÇÕES REGISTRADAS NA SOLICITAÇÃO:\n${observacoes}` : "",
  ]
    .filter((line) => line !== "")
    .join("\n");
}

/** Memória da mesma solicitação (reanálise vN → vN+1). */
function loadContextoVersaoAnteriorMesmaSolicitacao(
  solicitacaoId: string,
  data: Record<string, unknown>,
): string | null {
  const temAnalise =
    (typeof data.parecerTecnico === "string" && data.parecerTecnico.trim()) ||
    (typeof data.checklistConformidade === "string" && data.checklistConformidade.trim()) ||
    (typeof data.relatorioIA === "string" && data.relatorioIA.trim()) ||
    (typeof data.analiseVersaoAtual === "number" && data.analiseVersaoAtual > 0);

  if (!temAnalise) return null;

  const versaoAtual =
    typeof data.analiseVersaoAtual === "number" && data.analiseVersaoAtual > 0
      ? data.analiseVersaoAtual
      : 1;

  return buildBlocoContextoAnaliseAnterior({
    tituloBloco: "CONTEXTO DA VERSÃO ANTERIOR DESTA MESMA SOLICITAÇÃO",
    origemLabel: `solicitação ${solicitacaoId} (reanálise na mesma ficha)`,
    titulo: data.titulo ? String(data.titulo) : null,
    versao: versaoAtual,
    checklistConformidade:
      typeof data.checklistConformidade === "string" ? data.checklistConformidade : null,
    parecerTecnico: typeof data.parecerTecnico === "string" ? data.parecerTecnico : null,
    complementosChecklist:
      typeof data.complementosChecklist === "string" ? data.complementosChecklist : null,
    observacoesAnalista:
      typeof data.descricao === "string"
        ? data.descricao
        : typeof data.observacoes === "string"
          ? data.observacoes
          : null,
  });
}

async function loadContextoRevisaoAnterior(
  currentSolicitacaoId: string,
  processoId?: string | null,
  numeroRevisao?: string | null,
): Promise<string | null> {
  if (!processoId) return null;
  const prevLabel = previousRevisaoLabel(numeroRevisao);
  if (!prevLabel) return null;

  const db = getFirestore();
  let snap;
  try {
    snap = await db
      .collection("solicitacoes")
      .where("processoId", "==", processoId)
      .where("numeroRevisao", "==", prevLabel)
      .limit(5)
      .get();
    if (snap.empty) return null;
  } catch (indexErr) {
    console.warn(
      "Query de revisão anterior sem índice; usando leitura do processo:",
      indexErr instanceof Error ? indexErr.message : indexErr,
    );
    snap = await db
      .collection("solicitacoes")
      .where("processoId", "==", processoId)
      .get();
  }

  type Candidate = {
    id: string;
    createdAtMs: number;
    numeroRevisao?: string;
    checklistConformidade?: string;
    parecerTecnico?: string;
    complementosChecklist?: string;
    titulo?: string;
    analiseVersaoAtual?: number;
  };

  const candidates: Candidate[] = snap.docs
    .filter((doc) => doc.id !== currentSolicitacaoId)
    .map((doc) => {
      const data = doc.data() as Record<string, unknown>;
      const createdAt = data.createdAt as { toMillis?: () => number } | undefined;
      return {
        id: doc.id,
        createdAtMs: createdAt?.toMillis?.() ?? 0,
        numeroRevisao: data.numeroRevisao ? String(data.numeroRevisao) : undefined,
        checklistConformidade:
          typeof data.checklistConformidade === "string"
            ? data.checklistConformidade
            : undefined,
        parecerTecnico:
          typeof data.parecerTecnico === "string" ? data.parecerTecnico : undefined,
        complementosChecklist:
          typeof data.complementosChecklist === "string"
            ? data.complementosChecklist
            : undefined,
        titulo: data.titulo ? String(data.titulo) : undefined,
        analiseVersaoAtual:
          typeof data.analiseVersaoAtual === "number" ? data.analiseVersaoAtual : undefined,
      };
    })
    .filter((item) => String(item.numeroRevisao || "").toUpperCase() === prevLabel);

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => b.createdAtMs - a.createdAtMs);
  const prev = candidates[0];

  return buildBlocoContextoAnaliseAnterior({
    tituloBloco: "CONTEXTO DA REVISÃO ANTERIOR DO MESMO PROCESSO",
    origemLabel: `revisão ${prevLabel} (solicitação ${prev.id})`,
    titulo: prev.titulo,
    versao: prev.analiseVersaoAtual ?? null,
    checklistConformidade: prev.checklistConformidade,
    parecerTecnico: prev.parecerTecnico,
    complementosChecklist: prev.complementosChecklist,
  });
}

/** Une memória da versão (mesma solicitação) + revisão do processo (R00→R01). */
function mergeContextosMemoria(
  contextoVersao: string | null,
  contextoRevisao: string | null,
): string | null {
  const partes = [contextoVersao, contextoRevisao].filter(
    (p): p is string => Boolean(p && p.trim()),
  );
  if (partes.length === 0) return null;
  return partes.join("\n\n═══════════════════════════════════════\n\n");
}

function aplicarLimitesPdf(
  pdfBuffers: Array<{
    filename: string;
    buffer: Buffer;
    url?: string;
    tipoDocumento?: string;
  }>,
) {
  const selected = selectDocumentosPorPrioridade(
    pdfBuffers.map((pdf) => ({
      ...pdf,
      sizeBytes: pdf.buffer.length,
    })),
    { maxCount: MAX_PDFS_PROJETO, maxBytesPerFile: MAX_PDF_SIZE_BYTES },
  );
  return {
    incluidos: selected.incluidos.map(({ sizeBytes: _s, ...rest }) => rest),
    omitidos: selected.omitidos.map((o) => o.motivo),
  };
}

function stripMarkdownFence(raw: string): string {
  let cleaned = raw.trim();
  if (cleaned.startsWith("```json")) cleaned = cleaned.slice(7);
  else if (cleaned.startsWith("```")) cleaned = cleaned.slice(3);
  if (cleaned.endsWith("```")) cleaned = cleaned.slice(0, -3);
  return cleaned.trim();
}

function parseAIResponse(raw: string) {
  const candidates = [raw.trim(), stripMarkdownFence(raw)];
  const firstBrace = raw.indexOf("{");
  const lastBrace = raw.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(raw.slice(firstBrace, lastBrace + 1).trim());
  }

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as Record<string, unknown>;
      if (!parsed || typeof parsed !== "object") continue;
      return {
        checklist: Array.isArray(parsed.checklist) ? parsed.checklist : [],
        parecerTecnico:
          typeof parsed.parecerTecnico === "string" ? parsed.parecerTecnico : "Parecer não gerado.",
        dadosExtraidos:
          parsed.dadosExtraidos && typeof parsed.dadosExtraidos === "object"
            ? (parsed.dadosExtraidos as DadosExtraidosAnalise)
            : null,
        conferenciaInputs: Array.isArray(parsed.conferenciaInputs)
          ? parsed.conferenciaInputs.map((item) => {
              const raw = item as ConferenciaInput;
              return {
                ...raw,
                evidencia: parseEvidencia(raw.evidencia),
              };
            })
          : [],
      };
    } catch {
      // próximo candidato
    }
  }
  throw new Error("A IA retornou texto em vez de JSON estruturado.");
}

async function inferTipoRelatorio(
  pdfBuffers: Array<{ filename: string; buffer: Buffer }>,
  jobRef: DocumentReference,
  solicitacaoRef: DocumentReference,
): Promise<TipoRelatorio> {
  const parts: InputPart[] = [];
  for (const pdf of pdfBuffers.slice(0, 2)) {
    parts.push(buildFileInput(pdf.filename, pdf.buffer));
  }
  parts.push(buildTextInput(buildInferTipoPrompt()));
  const result = await withRetry(
    () => providerCall({ jobRef, solicitacaoRef, parts, options: { maxOutputTokens: 50, temperature: 0 } }),
    {
      maxAttempts: ANALYSIS_RETRY_MAX_ATTEMPTS,
      baseDelayMs: ANALYSIS_RETRY_BASE_DELAY_MS,
      isRetryable: (error) => classifyAnalysisError(error).retryable,
    },
  );
  const inferred = result.content.trim().toLowerCase();
  if (isValidTipo(inferred)) return inferred;
  if (inferred.includes("pit")) return "pit";
  if (inferred.includes("nao_per")) return "obra_nao_per";
  if (inferred.includes("per")) return "obra_per";
  return "pit";
}

export async function runAnaliseJob(params: {
  solicitacaoId: string;
  jobId: string;
  apiKey: string;
  collection?: string;
}) {
  const db = getFirestore();
  const COLLECTION = params.collection?.trim() || "solicitacoes";
  const solicitacaoRef = db.collection(COLLECTION).doc(params.solicitacaoId);
  const jobRef = solicitacaoRef.collection("analiseJobs").doc(params.jobId);

  initOpenAI(params.apiKey);
  const startedMs = Date.now();
  let lastStage: AnaliseTelemetry["failedStage"] = "prep";
  let totalBytes = 0;
  let filesIncluded = 0;
  let filesOmitted = 0;
  let normasPdfCount = 0;
  let downloadCount = 0;
  let downloadSkippedByLimit = 0;
  const stageMs: AnaliseStageMs = {};
  const normasCustomPdfIds: string[] = [];
  const normasCustomPdfFalhas: string[] = [];
  let jobStartedAtMs = startedMs;
  let continuationCount = 0;
  let previousStageMs: AnaliseStageMs | undefined;
  let previousDownloadCount = 0;

  try {
    const jobSnap = await jobRef.get();
    if (!jobSnap.exists) {
      throw new Error("Job de análise não encontrado.");
    }
    const jobData = jobSnap.data()!;
    const startedAtRaw = jobData.startedAt as { toMillis?: () => number } | undefined;
    jobStartedAtMs = startedAtRaw?.toMillis?.() ?? startedMs;
    continuationCount = Number(jobData.continuationCount ?? 0);
    previousStageMs =
      jobData.stageMsAccum && typeof jobData.stageMsAccum === "object"
        ? (jobData.stageMsAccum as AnaliseStageMs)
        : undefined;
    previousDownloadCount = Number(jobData.downloadCountAccum ?? 0);
    const continuation = jobData.continuation as { claimId?: string } | undefined;
    if (!canStartAnaliseJob({
      state: typeof jobData.state === "string" ? jobData.state : undefined,
      phase: typeof jobData.phase === "string" ? jobData.phase : undefined,
      continuation,
    })) {
      console.log(`Job ${params.jobId} ignorado (state=${jobData.state})`);
      return;
    }

    if (!jobData.startedAt) {
      await jobRef.update(sanitizeForFirestore({ startedAt: FieldValue.serverTimestamp() }));
    }
    await solicitacaoRef.update(sanitizeForFirestore({
      status: "em_analise",
      activeAnaliseJobId: params.jobId,
      updatedAt: FieldValue.serverTimestamp(),
    }));

    const snapshot = await solicitacaoRef.get();
    if (!snapshot.exists) throw new Error("Solicitação não encontrada.");
    const data = snapshot.data()!;
    const etapa = parseEtapa(data.analiseEtapa);
    if (etapa?.tipo === "compatibilizacao") {
      await runCompatibilizacao({
        jobRef,
        solicitacaoRef,
        jobId: params.jobId,
        data,
      });
      return;
    }

    const escopoAnalise = (jobData.escopoAnalise ?? {}) as EscopoAnalisePrompt;
    const tiposProjetoPraComparar = Array.isArray(jobData.tiposProjetoPraComparar)
      ? jobData.tiposProjetoPraComparar.filter((item: unknown) => isValidTipo(item))
      : [];
    let promptCustomizado =
      typeof jobData.promptCustomizado === "string" ? jobData.promptCustomizado.trim() : "";
    if (etapa?.tipo === "volume") {
      const nomeVolume = etapa.volumeNome || etapa.volumeId || "volume";
      promptCustomizado = `${promptCustomizado}\n\nETAPA: analise somente ${nomeVolume}. Não exija documento de outro volume que esta solicitação ainda não enviou nesta etapa.`.trim();
    }

    const arquivos: string[] = Array.isArray(data.arquivos) ? data.arquivos : [];
    const arquivosMeta = parseArquivosMeta(data.arquivosMeta);
    const concessionariaId = data.concessionariaId ? String(data.concessionariaId) : null;
    const tipoAnaliseIdEarly =
      typeof data.tipoAnaliseId === "string" ? data.tipoAnaliseId.trim() : "";
    const tipoAnalisePromise = getTipoAnaliseFromFirestore(tipoAnaliseIdEarly || null);
    const perfilFirestore = await getConcessionariaPerfilFromFirestore(concessionariaId);
    const promptProfileFromFirestore =
      perfilFirestore?.promptProfile &&
      ["eco101", "motiva", "arteris"].includes(perfilFirestore.promptProfile)
        ? perfilFirestore.promptProfile
        : null;
    const promptProfileRaw =
      promptProfileFromFirestore ?? resolveConcessionariaPromptProfile(concessionariaId);
    const promptProfile =
      promptProfileRaw === "custom" ? "default" : promptProfileRaw;
    const isProfile =
      isProfileConcessionaria(concessionariaId) || Boolean(perfilFirestore?.perfilCompleto);

    const existingManifest = parsePrepManifest(jobData.prepManifest);
    const pdfUrls = arquivos.filter((url) => url.toLowerCase().includes(".pdf"));
    const volumeId = etapa?.tipo === "volume" ? etapa.volumeId : null;
    const storedSizes =
      jobData.prepResolvedSizes && typeof jobData.prepResolvedSizes === "object"
        ? (jobData.prepResolvedSizes as Record<string, number>)
        : undefined;
    const roughCandidates = applyResolvedPrepSizes(
      pdfUrls.map((url) => {
        const meta = arquivosMeta.find((m) => m.url === url);
        return {
          url,
          filename: meta?.nome || extractFilenameFromUrl(url),
          tipoDocumento: meta?.tipoDocumento,
          volumeId: meta?.volumeId,
          sizeBytes: metaSizeBytes(meta),
        } satisfies PdfDownloadCandidate;
      }),
      storedSizes,
    );
    const sizedPool = candidatesForSizeResolve(roughCandidates, volumeId);
    const downloadTimer = stageTimer();
    if (continuationCount > 0) {
      await updateJob(
        jobRef,
        solicitacaoRef,
        "analyzing",
        typeof jobData.progress === "number" ? jobData.progress : 68,
        "continuation",
      );
    } else {
      await updateJob(
        jobRef,
        solicitacaoRef,
        "extracting",
        18,
        "tamanhos",
      );
    }
    const sizedCandidates = prepSizesCoverPlan(sizedPool, storedSizes)
      ? applyResolvedPrepSizes(sizedPool, storedSizes)
      : await mapPool(sizedPool, 6, async (item) => ({
          ...item,
          sizeBytes: await resolvePdfSizeBytes(item.url, item.sizeBytes),
        }));
    const downloadPlan = planPdfDownloads(sizedCandidates, {
      volumeId,
      maxCount: MAX_PDFS_PROJETO,
      maxBytesPerFile: MAX_PDF_SIZE_BYTES,
    });
    downloadSkippedByLimit = downloadPlan.omittedByLimit.length;
    const fingerprint = buildPrepFingerprint({
      urls: fingerprintUrlsFromPlan(downloadPlan.toDownload),
      etapaTipo: etapa?.tipo ?? null,
      etapaVolumeId: etapa?.volumeId ?? null,
      tipoRelatorio: typeof data.tipoRelatorio === "string" ? data.tipoRelatorio : null,
    });
    const reusedPrep = prepManifestMatches(existingManifest, fingerprint);
    const continuingWithPrep = continuationCount > 0 && reusedPrep;
    await updateJob(
      jobRef,
      solicitacaoRef,
      continuingWithPrep ? "analyzing" : "extracting",
      continuingWithPrep ? 68 : 28,
      continuingWithPrep ? "continuation" : "pdfs",
    );
    void jobRef.set(
      sanitizeForFirestore({ prepResolvedSizes: resolvedPrepSizeMap(sizedCandidates) }),
      { merge: true },
    ).catch(() => undefined);

    let pdfBuffers: Array<{
      filename: string;
      buffer: Buffer;
      url?: string;
      tipoDocumento?: string;
      sourceFilename: string;
      partIndex: number;
      partCount: number;
      pageStart: number;
      pageEnd: number;
      sizeBytes: number;
    }> = [];
    let pdfBuffersLimited: Array<{
      filename: string;
      buffer: Buffer;
      url: string;
      tipoDocumento?: string;
    }> = [];
    let pdfsOmitidos = downloadPlan.omittedByLimit;
    let splitNotices: string[] = reusedPrep ? existingManifest!.splitNotices : [];

    const savedSlices = parsePrepSlices(jobData.prepManifest);
    const splitSources = new Set(
      savedSlices.map((slice) => slice.sourceFilename || slice.filename),
    );
    const cachedSlices = reusedPrep && savedSlices.length > 0
      ? await loadPrepSlices(savedSlices)
      : null;
    let skipSplit = false;
    let sliceRefsForManifest: PrepSliceRef[] = reusedPrep ? savedSlices : [];

    const downloadItems = async (items: PdfDownloadCandidate[]) => {
      const pdfBuffersRaw: Array<{
        filename: string;
        buffer: Buffer;
        url: string;
        tipoDocumento?: string;
      }> = [];
      let baixados = 0;
      let lastMirrorMs = 0;
      let mirrorLock = Promise.resolve();
      await mapPool(items, 3, async (item, index) => {
        let mirror = false;
        const previous = mirrorLock;
        mirrorLock = previous.then(() => {
          const now = Date.now();
          if (index === 0 || now - lastMirrorMs >= SOLICITACAO_PROGRESS_MIRROR_MS) {
            lastMirrorMs = now;
            mirror = true;
          }
        });
        await mirrorLock;
        void updateJob(
          jobRef,
          solicitacaoRef,
          continuingWithPrep ? "analyzing" : "extracting",
          continuingWithPrep
            ? 68
            : 28 + Math.round((baixados / Math.max(items.length, 1)) * 16),
          continuingWithPrep
            ? "continuation"
            : `pdf ${index + 1}/${items.length}: ${item.filename}`,
          {},
          { mirrorSolicitacao: mirror },
        ).catch(() => undefined);
        try {
          const buffer = await downloadStorageFile(item.url);
          pdfBuffersRaw.push({
            filename: item.filename,
            buffer,
            url: item.url,
            tipoDocumento: item.tipoDocumento,
          });
        } catch (err) {
          console.error(`Erro ao baixar PDF: ${item.url}`, err);
        } finally {
          baixados += 1;
        }
      });
      return pdfBuffersRaw;
    };

    if (cachedSlices && cachedSlices.length > 0) {
      const loadedSlices = cachedSlices.map((slice) => ({
        filename: slice.filename,
        buffer: slice.buffer,
        url: slice.url,
        tipoDocumento: slice.tipoDocumento,
        sourceFilename: slice.sourceFilename,
        partIndex: slice.partIndex,
        partCount: slice.partCount,
        pageStart: slice.pageStart,
        pageEnd: slice.pageEnd,
        sizeBytes: slice.sizeBytes || slice.buffer.length,
      }));
      const unsplitItems = downloadPlan.toDownload.filter(
        (item) => !splitSources.has(item.filename),
      );
      const unsplitRaw = unsplitItems.length > 0 ? await downloadItems(unsplitItems) : [];
      const limitedUnsplit = aplicarLimitesPdf(unsplitRaw);
      pdfBuffersLimited = [
        ...limitedUnsplit.incluidos.map((pdf) => ({
          filename: pdf.filename,
          buffer: pdf.buffer,
          url: pdf.url || "",
          tipoDocumento: pdf.tipoDocumento,
        })),
      ];
      const seen = new Set<string>();
      for (const slice of loadedSlices) {
        const key = slice.url || slice.sourceFilename;
        if (seen.has(key)) continue;
        seen.add(key);
        pdfBuffersLimited.push({
          filename: slice.sourceFilename,
          buffer: slice.buffer,
          url: slice.url || "",
          tipoDocumento: slice.tipoDocumento,
        });
      }
      pdfBuffers = [
        ...limitedUnsplit.incluidos.map((pdf) => ({
          filename: pdf.filename,
          buffer: pdf.buffer,
          url: pdf.url,
          tipoDocumento: pdf.tipoDocumento,
          sourceFilename: pdf.filename,
          partIndex: 0,
          partCount: 1,
          pageStart: 1,
          pageEnd: 1,
          sizeBytes: pdf.buffer.length,
        })),
        ...loadedSlices,
      ];
      downloadCount = countSourcePdfDownloads(pdfBuffers);
      pdfsOmitidos = existingManifest!.pdfsOmitidos;
      skipSplit = true;
      console.log(`Job ${params.jobId}: reusando ${cachedSlices.length} fatias de prep.`);
    } else if (reusedPrep) {
      const pdfBuffersRaw = await downloadItems(downloadPlan.toDownload);
      downloadCount = pdfBuffersRaw.length;
      const limited = aplicarLimitesPdf(pdfBuffersRaw);
      pdfBuffersLimited = limited.incluidos.map((pdf) => ({
        filename: pdf.filename,
        buffer: pdf.buffer,
        url: pdf.url || "",
        tipoDocumento: pdf.tipoDocumento,
      }));
      pdfsOmitidos = [...downloadPlan.omittedByLimit, ...limited.omitidos];
      downloadSkippedByLimit = pdfsOmitidos.length;
      pdfBuffers = pdfBuffersLimited.map((pdf) => ({
        filename: pdf.filename,
        buffer: pdf.buffer,
        url: pdf.url,
        tipoDocumento: pdf.tipoDocumento,
        sourceFilename: pdf.filename,
        partIndex: 0,
        partCount: 1,
        pageStart: 1,
        pageEnd: 1,
        sizeBytes: pdf.buffer.length,
      }));
      skipSplit = true;
    } else {
      const pdfBuffersRaw = await downloadItems(downloadPlan.toDownload);
      downloadCount = pdfBuffersRaw.length;
      const limited = aplicarLimitesPdf(pdfBuffersRaw);
      pdfBuffersLimited = limited.incluidos.map((pdf) => ({
        filename: pdf.filename,
        buffer: pdf.buffer,
        url: pdf.url || "",
        tipoDocumento: pdf.tipoDocumento,
      }));
      pdfsOmitidos = [...downloadPlan.omittedByLimit, ...limited.omitidos];
      downloadSkippedByLimit = pdfsOmitidos.length;
    }
    stageMs.download = downloadTimer();
    lastStage = "extract";

    const splitTimer = stageTimer();
    if (!skipSplit && pdfBuffers.length === 0) {
      await updateJob(jobRef, solicitacaoRef, "extracting", 46, "fatiando");
      const splitOpts = {
        maxBytesPerPart: PDF_PART_MAX_BYTES,
        maxTokensPerPart: PDF_PART_MAX_TOKENS,
        overlapPages: 1,
        maxParts: 8,
      };
      pdfBuffers = await expandPdfsForContext(pdfBuffersLimited, splitOpts);
      splitNotices = [];
      const bySource = new Map<string, number>();
      for (const p of pdfBuffers) {
        const src = p.sourceFilename || p.filename;
        if ((p.partCount ?? 1) > 1) {
          bySource.set(src, p.partCount ?? 1);
        }
      }
      for (const [src, count] of bySource) {
        splitNotices.push(
          `${src} (dividido em ${count} partes por tamanho/contexto — análise consolidada)`,
        );
      }
      if (splitNotices.length > 0) {
        console.log(`PDFs grandes fatiados: ${splitNotices.join("; ")}`);
      }
      try {
        const splitOnly = pdfBuffers.filter((item) => (item.partCount ?? 1) > 1);
        sliceRefsForManifest = splitOnly.length > 0
          ? await savePrepSlices({
              collection: COLLECTION,
              solicitacaoId: params.solicitacaoId,
              jobId: params.jobId,
              slices: splitOnly,
            })
          : [];
        await jobRef.update(sanitizeForFirestore({
          prepManifest: {
            ...(existingManifest && reusedPrep ? existingManifest : {}),
            fingerprint,
            slices: sliceRefsForManifest,
            pdfsOmitidos,
            splitNotices,
          },
          updatedAt: FieldValue.serverTimestamp(),
        }));
      } catch (sliceErr) {
        console.warn(
          "Não foi possível gravar fatias de prep; a continuação vai fatiar de novo:",
          sliceErr instanceof Error ? sliceErr.message : sliceErr,
        );
      }
    }
    stageMs.split = splitTimer();
    const pdfsOmitidosComAviso = [...pdfsOmitidos, ...splitNotices];

    totalBytes = pdfBuffers.reduce((sum, pdf) => sum + pdf.buffer.length, 0);
    filesIncluded = pdfBuffersLimited.length;
    filesOmitted = pdfsOmitidos.length;
    lastStage = "chunk";

    let tipoBase: TipoRelatorio;
    if (reusedPrep && isValidTipo(existingManifest?.tipoRelatorio)) {
      tipoBase = existingManifest!.tipoRelatorio as TipoRelatorio;
    } else if (isValidTipo(data.tipoRelatorio)) {
      tipoBase = data.tipoRelatorio;
    } else if (pdfBuffersLimited.length > 0) {
      await updateJob(jobRef, solicitacaoRef, continuingWithPrep ? "analyzing" : "extracting", 50, "tipo");
      tipoBase = await inferTipoRelatorio(pdfBuffersLimited, jobRef, solicitacaoRef);
    } else {
      tipoBase = perfilFirestore?.tipoProjetoPadrao ?? "pit";
    }

    const tiposAnalise = Array.from(
      new Set<TipoRelatorio>(
        tiposProjetoPraComparar.length > 0 ? tiposProjetoPraComparar : [tipoBase],
      ),
    );

    const tiposConfig = tiposAnalise.map((tipo) => {
      const config = getTipoProjetoConfig(tipo);
      if (!config) throw new Error(`Configuração não encontrada para tipo: ${tipo}`);
      return { tipo, config };
    });

    await updateJob(jobRef, solicitacaoRef, "analyzing", 55, "normas");
    const normasTimer = stageTimer();

    const tipoAnaliseId = tipoAnaliseIdEarly;
    const tipoAnaliseDescricao =
      typeof data.tipoAnaliseDescricao === "string"
        ? data.tipoAnaliseDescricao.trim()
        : "";
    const tipoAnaliseDoc = await tipoAnalisePromise;

    const normasMap = new Map<
      string,
      { fonte: (ReturnType<typeof carregarNormasPDFParaTipo>[number])["fonte"]; buffer: Buffer }
    >();

    // Prioridade de normas: TipoAnalise → perfil concessionária → fallback por tipoRelatorio
    const normasDoTipo = tipoAnaliseDoc?.normasFontes?.filter(Boolean) ?? [];
    if (normasDoTipo.length > 0) {
      for (const norma of carregarNormasPDFPorFonteIds(normasDoTipo)) {
        normasMap.set(norma.fonte.id, norma);
      }
    } else if (perfilFirestore?.normasFontes?.length) {
      for (const norma of carregarNormasPDFPorFonteIds(perfilFirestore.normasFontes)) {
        normasMap.set(norma.fonte.id, norma);
      }
    } else {
      for (const tipo of tiposAnalise) {
        for (const norma of carregarNormasPDFParaTipo(tipo)) {
          normasMap.set(norma.fonte.id, norma);
        }
      }
    }
    // Normas custom do perfil com PDF (Storage/URL) — anexar como arquivo, não só texto
    if (perfilFirestore?.normasCustom?.length) {
      const customPendentes = perfilFirestore.normasCustom.filter((norma) => {
        if (!perfilFirestore.normasFontes.includes(norma.id)) return false;
        if (!norma.arquivoUrl?.trim()) return false;
        if (normasMap.has(norma.id)) return false;
        return true;
      });
      const storedNormasCustom = parseNormaCustomPrep(jobData.prepNormasCustom);
      const customBaixadas = await mapPool(customPendentes, 3, async (norma) => {
        const stored = storedNormasCustom.find((item) => item.id === norma.id);
        if (reusedPrep && stored && reuseNormaCustomPdf(norma, storedNormasCustom)) {
          try {
            const currentSize = await resolvePdfSizeBytes(norma.arquivoUrl!.trim(), undefined);
            if (reuseNormaCustomPdf(norma, storedNormasCustom, currentSize ?? stored.sizeBytes)) {
              const [buffer] = await getBucket().file(stored.storagePath).download();
              if (buffer?.length === stored.sizeBytes) return { norma, buffer, failed: false };
            }
          } catch (err) {
            console.warn(
              `Falha ao reusar norma custom ${norma.id}; o PDF será lido de novo:`,
              err instanceof Error ? err.message : err,
            );
          }
        }
        try {
          const buffer = await downloadStorageFile(norma.arquivoUrl!.trim());
          if (!buffer?.length) return { norma, buffer: null as Buffer | null, failed: false };
          return { norma, buffer, failed: false };
        } catch (err) {
          console.warn(
            `Falha ao baixar norma custom ${norma.id}:`,
            err instanceof Error ? err.message : err,
          );
          return { norma, buffer: null as Buffer | null, failed: true };
        }
      });
      for (const item of customBaixadas) {
        if (item.failed || !item.buffer) {
          if (item.failed) normasCustomPdfFalhas.push(item.norma.id);
          continue;
        }
        normasMap.set(item.norma.id, {
          fonte: {
            id: item.norma.id,
            titulo: item.norma.titulo,
            orgao: item.norma.orgao,
            ano: item.norma.ano ?? 0,
            pdf: item.norma.arquivoNome || `${item.norma.id}.pdf`,
            descricao: item.norma.descricao,
            requerPdf: true,
          },
          buffer: item.buffer,
        });
        normasCustomPdfIds.push(item.norma.id);
      }
      if (!reusedPrep && customBaixadas.some((item) => item.buffer?.length)) {
        try {
          const bucket = getBucket();
          const refs: NormaCustomPrepRef[] = [];
          for (const item of customBaixadas) {
            if (!item.buffer?.length || !item.norma.arquivoUrl?.trim()) continue;
            const storagePath = normaCustomPrepPath(
              COLLECTION,
              params.solicitacaoId,
              params.jobId,
              item.norma.id,
            );
            await bucket.file(storagePath).save(item.buffer, {
              contentType: "application/pdf",
              resumable: false,
            });
            refs.push({
              id: item.norma.id,
              url: item.norma.arquivoUrl.trim(),
              sizeBytes: item.buffer.length,
              storagePath,
            });
          }
          if (refs.length > 0) {
            await jobRef.set(sanitizeForFirestore({ prepNormasCustom: refs }), { merge: true });
          }
        } catch (normaPrepErr) {
          console.warn(
            "Não foi possível gravar normas custom de prep:",
            normaPrepErr instanceof Error ? normaPrepErr.message : normaPrepErr,
          );
        }
      }
    }

    const normasPDFs = Array.from(normasMap.values());
    normasPdfCount = normasPDFs.length;
    stageMs.normas = normasTimer();

    const dadosForm: DadosFormulario = {
      titulo: data.titulo ?? "",
      tipoObra: data.tipoObra ?? "",
      localizacao: data.localizacao ?? "",
      descricao: data.descricao ?? "",
      concessionariaId,
      cliente: data.cliente,
      interessado: data.interessado,
      kilometragem: data.kilometragem,
      nroProcessoErp: data.nroProcessoErp,
      rodovia: data.rodovia,
      nomeConcessionaria: data.nomeConcessionaria,
      sentido: data.sentido,
      ocupacao: data.ocupacao,
      municipioEstado: data.municipioEstado,
      uf: data.uf,
      ocupacaoArea: data.ocupacaoArea,
      responsavelTecnico: data.responsavelTecnico,
      extensao: data.extensao,
      numeroArt: data.numeroArt,
      tipoIntervencaoDetalhado: data.tipoIntervencaoDetalhado,
      faseProjeto: data.faseProjeto,
      analistaResponsavel: data.analistaResponsavel,
      memorial: data.memorial,
      dataRecebimento: data.dataRecebimento,
      numeroRevisao: data.numeroRevisao,
    };

    const requisitosDoTipo = formatarRequisitosTipoAnalise(tipoAnaliseDoc);
    const requisitosPerfil = getRequisitosFromPerfil(perfilFirestore);
    const formatarRequisitosLegado = (tipo: TipoRelatorio) => {
      if (requisitosPerfil.length > 0) {
        return requisitosPerfil
          .map((r) => {
            const cat = r.categoria ? ` [${r.categoria}]` : "";
            return `- ${r.id}: ${r.descricao}${cat}`;
          })
          .join("\n");
      }
      return listarRequisitosFormatados(tipo, concessionariaId);
    };

    // Prioridade de checklist: TipoAnalise → perfil → catálogo PIT/PER (legado)
    let requisitosFormatados: string;
    if (requisitosDoTipo) {
      requisitosFormatados = `### ${tipoAnaliseDoc!.nome} (${tipoAnaliseDoc!.id})\n${requisitosDoTipo}`;
    } else if (isProfile) {
      requisitosFormatados = formatarRequisitosLegado(tipoBase);
    } else {
      requisitosFormatados = tiposConfig
        .map(
          ({ tipo, config }) =>
            `### ${config.nome} (${tipo})\n${formatarRequisitosLegado(tipo)}`,
        )
        .join("\n\n");
    }

    const usaObraPer =
      tipoBase === "obra_per" ||
      tiposAnalise.includes("obra_per") ||
      tiposConfig.some(({ tipo }) => tipo === "obra_per");
    if (usaObraPer) {
      const perReqs = REQ_OBRA_PER_CLIENTE.map((r) => {
        const cat = r.categoria ? ` [${r.categoria}]` : "";
        return `- ${r.id}: ${r.descricao}${cat}`;
      }).join("\n");
      requisitosFormatados += `\n\n### Ampliações PER — Via Araguaia (cliente)\n${perReqs}`;
    }

    const tiposProjetoNome = [
      tipoAnaliseDoc ? `Tipo de análise: ${tipoAnaliseDoc.nome}` : null,
      perfilFirestore?.nome ??
        getProfileTipoProjetoNome(promptProfile) ??
        tiposConfig.map(({ config }) => config.nome).join(", "),
    ]
      .filter(Boolean)
      .join(" · ");

    const systemPrompt = buildProfileSystemPrompt(promptProfile);
    const promptCustomizadoComPerfilBase = [
      promptCustomizado,
      buildTipoAnalisePromptAddon(tipoAnaliseDoc, tipoAnaliseDescricao || null),
      perfilFirestore?.perfilCompleto ? buildCustomAnalysisPromptAddon(perfilFirestore) : "",
      usaObraPer ? ORIENTACAO_PER_ARAGUAIA : "",
    ]
      .filter(Boolean)
      .join("\n");

    const storedPrepContext =
      jobData.prepContext && typeof jobData.prepContext === "object"
        ? (jobData.prepContext as Record<string, unknown>)
        : null;
    const reusePrepContext =
      reusedPrep && storedPrepContext && storedPrepContext.fingerprint === fingerprint;

    let contextoMemoriaAnterior: string | null = null;
    if (reusePrepContext) {
      contextoMemoriaAnterior =
        typeof storedPrepContext.contextoMemoriaAnterior === "string"
          ? storedPrepContext.contextoMemoriaAnterior
          : null;
    } else {
      try {
        const contextoVersao = loadContextoVersaoAnteriorMesmaSolicitacao(
          params.solicitacaoId,
          data as Record<string, unknown>,
        );
        let contextoRevisao: string | null = null;
        try {
          contextoRevisao = await loadContextoRevisaoAnterior(
            params.solicitacaoId,
            data.processoId ? String(data.processoId) : null,
            data.numeroRevisao ? String(data.numeroRevisao) : null,
          );
        } catch (ctxErr) {
          console.warn("Falha ao carregar contexto da revisão anterior do processo:", ctxErr);
        }
        contextoMemoriaAnterior = mergeContextosMemoria(contextoVersao, contextoRevisao);
        if (contextoMemoriaAnterior) {
          console.log(
            `Contexto de memória/reanálise carregado para solicitação ${params.solicitacaoId}` +
              `${contextoVersao ? " [versão]" : ""}${contextoRevisao ? " [revisão]" : ""}`,
          );
        }
      } catch (ctxErr) {
        console.warn("Falha ao carregar contexto de memória da análise anterior:", ctxErr);
      }
    }

    let feedbackBlock = "";
    let feedbackIdsInjetados: string[] = [];
    let goldenBlock = "";
    let goldenCaseIdsInjetados: string[] = [];
    let documentRagBlock = "";
    let documentRagChunkIds: string[] = [];
    let documentRagTelemetry: NonNullable<AnaliseTelemetry["documentRag"]> = {
      chunks: 0,
      pdfsSelected: 0,
      pdfsSkipped: 0,
      totalSelectedBytes: 0,
      skippedReasons: {},
    };
    const ragQueryText = buildAnaliseQueryText({
      tipoAnaliseId,
      tipoAnaliseNome: tipoAnaliseDoc?.nome ?? null,
      titulo: data.titulo ? String(data.titulo) : null,
      descricao: data.descricao ? String(data.descricao) : null,
      tipoObra: data.tipoObra ? String(data.tipoObra) : null,
      rodovia: data.rodovia ? String(data.rodovia) : null,
      kilometragem: data.kilometragem ? String(data.kilometragem) : null,
      municipioEstado: data.municipioEstado ? String(data.municipioEstado) : null,
      memorial: data.memorial ? String(data.memorial) : null,
      faseProjeto: data.faseProjeto ? String(data.faseProjeto) : null,
      tipoIntervencaoDetalhado: data.tipoIntervencaoDetalhado
        ? String(data.tipoIntervencaoDetalhado)
        : null,
    });

    const ragTimer = stageTimer();
    if (!(reusedPrep && existingManifest)) {
      await updateJob(
        jobRef,
        solicitacaoRef,
        continuingWithPrep ? "analyzing" : "extracting",
        58,
        "rag",
      );
    }
    if (reusedPrep && existingManifest) {
      documentRagBlock = existingManifest.documentRagBlock;
      documentRagChunkIds = existingManifest.documentRagChunkIds;
      if (existingManifest.documentRagTelemetry) {
        documentRagTelemetry = existingManifest.documentRagTelemetry;
      }
      console.log(`Job ${params.jobId}: reusando RAG do manifesto de prep.`);
    } else if (escopoAnalise.incluirDocumentosProjeto && pdfBuffersLimited.length > 0) {
      try {
        const extractionPlan = planPdfTextExtraction(pdfBuffersLimited, {
          maxPdfs: DOCUMENT_RAG_MAX_PDFS,
          maxBytesPerPdf: DOCUMENT_RAG_MAX_BYTES_PER_PDF,
          maxTotalBytes: DOCUMENT_RAG_MAX_TOTAL_BYTES,
        });
        documentRagTelemetry = {
          chunks: 0,
          pdfsSelected: extractionPlan.selected.length,
          pdfsSkipped: extractionPlan.skipped.length,
          totalSelectedBytes: extractionPlan.totalSelectedBytes,
          skippedReasons: extractionPlan.skipped.reduce<Record<string, number>>(
            (acc, item) => {
              acc[item.reason] = (acc[item.reason] ?? 0) + 1;
              return acc;
            },
            {},
          ),
        };

        const indexed = await loadDocumentChunksFromIndex(
          db,
          params.solicitacaoId,
          extractionPlan.selected
            .filter((pdf) => Boolean(pdf.url))
            .map((pdf) => ({ url: pdf.url as string, sizeBytes: pdf.buffer.length })),
          COLLECTION,
        );
        const urlsNoIndice = new Set(
          extractionPlan.selected
            .map((pdf) => pdf.url)
            .filter((url): url is string => Boolean(url) && !indexed.missUrls.some((miss) => miss.url === url)),
        );
        const faltantes = extractionPlan.selected.filter((pdf) => !pdf.url || !urlsNoIndice.has(pdf.url));
        const extraidos = faltantes.length
          ? await extractPdfTextChunks(faltantes, {
              maxChunksPerPdf: 5,
              maxTextCharsPerPdf: 50_000,
            })
          : [];
        const chunks = [...indexed.chunks, ...extraidos];
        documentRagTelemetry.cacheHits = indexed.cacheHits;
        const selectedChunks = await selecionarChunksRelevantes({
          chunks,
          query: ragQueryText || requisitosFormatados,
          checklistTerms: extractRetrievalTerms(requisitosFormatados),
          maxChunks: DOCUMENT_RAG_MAX_CHUNKS,
          maxChunksPerDocument: 2,
        });
        documentRagBlock = buildDocumentRetrievalPromptBlock(selectedChunks);
        documentRagChunkIds = selectedChunks.map((chunk) => chunk.id);
        documentRagTelemetry.chunks = documentRagChunkIds.length;
        if (documentRagChunkIds.length > 0) {
          console.log(
            `RAG documental: ${documentRagChunkIds.length} chunks recuperados para ${params.solicitacaoId}`,
          );
        }
      } catch (ragDocErr) {
        console.warn("RAG documental falhou; seguindo com PDFs anexados:", ragDocErr);
      }
    }
    stageMs.rag = ragTimer();
    releaseSplitSourceBuffers(pdfBuffersLimited, pdfBuffers);

    const manifestoPrep: PrepManifest = {
      fingerprint,
      tipoRelatorio: tipoBase,
      normaIds: normasPDFs.map((norma) => norma.fonte.id),
      pdfsOmitidos,
      splitNotices,
      documentRagBlock,
      documentRagChunkIds,
      documentRagTelemetry,
      slices: sliceRefsForManifest,
    };
    try {
      const jobAfterPrep = await jobRef.get();
      const mergedManifest = mergePrepManifestSlices(
        manifestoPrep,
        jobAfterPrep.data()?.prepManifest,
      );
      manifestoPrep.slices = mergedManifest.slices.length > 0
        ? mergedManifest.slices
        : sliceRefsForManifest;
      await jobRef.update(sanitizeForFirestore({
        prepManifest: manifestoPrep,
        updatedAt: FieldValue.serverTimestamp(),
      }));
    } catch (manifestErr) {
      console.warn(
        "Falha ao gravar manifesto de prep:",
        manifestErr instanceof Error ? manifestErr.message : manifestErr,
      );
    }

    const contextTimer = stageTimer();
    if (!reusePrepContext) {
      await updateJob(jobRef, solicitacaoRef, "analyzing", 62, "contexto");
    }
    if (reusePrepContext) {
      feedbackBlock = typeof storedPrepContext.feedbackBlock === "string" ? storedPrepContext.feedbackBlock : "";
      goldenBlock = typeof storedPrepContext.goldenBlock === "string" ? storedPrepContext.goldenBlock : "";
      feedbackIdsInjetados = Array.isArray(storedPrepContext.feedbackIdsInjetados)
        ? storedPrepContext.feedbackIdsInjetados.map(String)
        : [];
      goldenCaseIdsInjetados = Array.isArray(storedPrepContext.goldenCaseIdsInjetados)
        ? storedPrepContext.goldenCaseIdsInjetados.map(String)
        : [];
    } else if (tipoAnaliseId) {
      const [feedbacksResult, goldensResult] = await Promise.allSettled([
        listFeedbacksAprovadosParaAnalise({
          tipoAnaliseId,
          organizacaoId: concessionariaId,
          concessionariaId,
          maxItems: 12,
          queryText: ragQueryText,
        }),
        listGoldenCasesAprovadosParaAnalise({
          tipoAnaliseId,
          organizacaoId: concessionariaId,
          concessionariaId,
          maxItems: 5,
          queryText: ragQueryText,
        }),
      ]);
      if (feedbacksResult.status === "fulfilled") {
        const feedbacks = feedbacksResult.value;
        feedbackBlock = buildFeedbackAprendizadoPromptBlock(feedbacks);
        feedbackIdsInjetados = feedbacks.map((item) => item.id);
        if (feedbackIdsInjetados.length > 0) {
          console.log(
            `Feedbacks aprovados injetados (${feedbackIdsInjetados.length}) para tipo ${tipoAnaliseId}: ${feedbackIdsInjetados.join(", ")}`,
          );
        }
      } else {
        console.warn("Falha ao carregar feedbacks de aprendizado:", feedbacksResult.reason);
      }
      if (goldensResult.status === "fulfilled") {
        const goldens = goldensResult.value;
        goldenBlock = buildGoldenCasesPromptBlock(goldens);
        goldenCaseIdsInjetados = goldens.map((item) => item.id);
        if (goldenCaseIdsInjetados.length > 0) {
          console.log(
            `Golden cases injetados (${goldenCaseIdsInjetados.length}) para tipo ${tipoAnaliseId}: ${goldenCaseIdsInjetados.join(", ")}`,
          );
        }
      } else {
        console.warn("Falha ao carregar golden cases:", goldensResult.reason);
      }
    }
    stageMs.context = contextTimer();
    void jobRef.set(sanitizeForFirestore({
      prepContext: {
        fingerprint,
        feedbackBlock,
        goldenBlock,
        contextoMemoriaAnterior,
        feedbackIdsInjetados,
        goldenCaseIdsInjetados,
      },
    }), { merge: true }).catch(() => undefined);

    const contextBudget = allocateContextBudget({
      maxTokens: BATCH_MAX_TOKENS,
      blocks: {
        system: systemPrompt.length / 4,
        requisitos: requisitosFormatados.length / 4,
        normas: normasPDFs.length * 500,
        memoria: (contextoMemoriaAnterior ?? "").length / 4,
        golden: goldenBlock.length / 4,
        feedback: feedbackBlock.length / 4,
        rag: documentRagBlock.length / 4,
        pdf: BATCH_MAX_TOKENS,
      },
      outputReserve: maxOutputTokensPerBatch(isProfile),
    });
    const limitContextBlock = (value: string, tokens: number) =>
      value.length <= tokens * 4 ? value : `${value.slice(0, Math.max(0, tokens * 4 - 1))}…`;
    const budgetedMemory = limitContextBlock(
      contextoMemoriaAnterior ?? "",
      contextBudget.blocks.memoria,
    );
    const budgetedGolden = limitContextBlock(goldenBlock, contextBudget.blocks.golden);
    const budgetedFeedback = limitContextBlock(feedbackBlock, contextBudget.blocks.feedback);
    const budgetedRag = limitContextBlock(documentRagBlock, contextBudget.blocks.rag);

    const analysisPrompt = buildProfileAnalysisPrompt({
      profile: promptProfile,
      dados: dadosForm,
      requisitosFormatados,
      tiposAnalise,
      tiposProjetoNome,
      escopo: escopoAnalise,
      promptCustomizado:
        [promptCustomizadoComPerfilBase, budgetedRag].filter(Boolean).join("\n\n") ||
        undefined,
      contextoRevisaoAnterior: budgetedMemory || undefined,
      feedbackAprendizado: budgetedFeedback || undefined,
      goldenCases: budgetedGolden || undefined,
      exemploSaidaEsperada:
        promptProfile === "eco101" ? buildEco101ExemploAnaliseBlock() : undefined,
    });

    await updateJob(jobRef, solicitacaoRef, "analyzing", 68, "checklist");

    const sharedParts: InputPart[] = [buildTextInput(systemPrompt)];
    for (const norma of normasPDFs) {
      sharedParts.push(buildFileInput(norma.fonte.pdf, norma.buffer));
      sharedParts.push(
        buildTextInput(`[NORMA DE REFERÊNCIA: ${norma.fonte.titulo} — ${norma.fonte.orgao}]`),
      );
    }
    if (pdfsOmitidos.length > 0) {
      sharedParts.push(
        buildTextInput(`[AVISO: PDFs omitidos por limite: ${pdfsOmitidos.join("; ")}]`),
      );
    }
    if (splitNotices.length > 0) {
      sharedParts.push(
        buildTextInput(
          `[AVISO: documentos grandes fatiados para caber no contexto: ${splitNotices.join("; ")}. Trate partes do mesmo arquivo como um documento contínuo na consolidação.]`,
        ),
      );
    }
    if (normasCustomPdfIds.length > 0) {
      sharedParts.push(
        buildTextInput(
          `[NORMAS CUSTOMIZADAS COM PDF ANEXADO NESTA CHAMADA: ${normasCustomPdfIds.join(", ")}]`,
        ),
      );
    }
    if (normasCustomPdfFalhas.length > 0) {
      sharedParts.push(
        buildTextInput(
          `[AVISO: normas customizadas selecionadas, mas sem PDF anexado por falha de download: ${normasCustomPdfFalhas.join(", ")}. Use os metadados textuais do perfil e indique a limitação se precisar citar o conteúdo do PDF.]`,
        ),
      );
    }

    const pdfItemsForPlan = pdfBuffers.map((pdf, index) => ({
      id: String(index),
      filename: pdf.filename,
      sizeBytes: pdf.buffer.length,
      tipoDocumento: (pdf as { tipoDocumento?: string }).tipoDocumento,
    }));
    const plannedBatches =
      escopoAnalise.incluirDocumentosProjeto && pdfBuffers.length > 0
        ? planDocumentBatches(pdfItemsForPlan, {
            maxTokensPerBatch: BATCH_MAX_TOKENS,
            maxBytesPerBatch: BATCH_MAX_BYTES,
            maxItemsPerBatch: BATCH_MAX_ITEMS,
          })
        : [{ batchIndex: 0, items: [], estimatedTokens: 0, totalBytes: 0 }];

    await jobRef.update(sanitizeForFirestore({
      batchPlan: {
        count: plannedBatches.length,
        batches: plannedBatches.map((b) => ({
          batchIndex: b.batchIndex,
          filenames: b.items.map((it) => it.filename),
          estimatedTokens: b.estimatedTokens,
          totalBytes: b.totalBytes,
        })),
      },
      updatedAt: FieldValue.serverTimestamp(),
    }));

    type PdfWorkItem = (typeof pdfBuffers)[number];

    type BatchParsed = {
      batchIndex: number;
      filenames: string[];
      tokensUsed?: number;
      checklist: unknown[];
      parecerTecnico: string;
      dadosExtraidos: DadosExtraidosAnalise | null;
      conferenciaInputs: ConferenciaInput[];
      rawContent: string;
    };

    const savedBatchResults = Array.isArray(jobData.batchResults)
      ? (jobData.batchResults as Array<Record<string, unknown>>)
      : [];
    const batchResults: BatchParsed[] = savedBatchResults
      .map((saved, index) => ({
        batchIndex: typeof saved.batchIndex === "number" ? saved.batchIndex : index,
        filenames: Array.isArray(saved.filenames)
          ? saved.filenames.map((name) => String(name))
          : [],
        tokensUsed: typeof saved.tokensUsed === "number" ? saved.tokensUsed : undefined,
        checklist: Array.isArray(saved.checklist) ? saved.checklist : [],
        parecerTecnico:
          typeof saved.parecerTecnico === "string" ? saved.parecerTecnico : "",
        dadosExtraidos:
          saved.dadosExtraidos && typeof saved.dadosExtraidos === "object"
            ? (saved.dadosExtraidos as DadosExtraidosAnalise)
            : null,
        conferenciaInputs: Array.isArray(saved.conferenciaInputs)
          ? (saved.conferenciaInputs as ConferenciaInput[])
          : [],
        rawContent: typeof saved.rawContent === "string" ? saved.rawContent : "",
      }))
      .filter((saved) => saved.checklist.length > 0 || saved.parecerTecnico || saved.rawContent);

    const completedSourceBatches = new Set(
      batchResults
        .map((saved) => saved.batchIndex)
        .filter((index) => Number.isInteger(index) && index >= 0),
    );

    const maxOut = maxOutputTokensPerBatch(isProfile);

    const appendPdfParts = (
      parts: InputPart[],
      sourcePdfs: PdfWorkItem[],
    ) => {
      for (const pdf of sourcePdfs) {
        parts.push(buildFileInput(pdf.filename, pdf.buffer));
        parts.push(
          buildTextInput(
            buildDocumentoProjetoLabel(
              pdf.filename,
              arquivosMeta,
              pdf.url,
              pdf.sourceFilename,
            ),
          ),
        );
        const partLabel = buildPdfPartContextLabel(pdf);
        if (partLabel) parts.push(buildTextInput(partLabel));
      }
    };

    const runAnalyzeCall = async (parts: InputPart[]) =>
      withRetry(
        () => providerCall({
          jobRef,
          solicitacaoRef,
          parts,
          options: { maxOutputTokens: maxOut, temperature: 0.1, jsonMode: true },
        }),
        {
          maxAttempts: ANALYSIS_RETRY_MAX_ATTEMPTS,
          baseDelayMs: ANALYSIS_RETRY_BASE_DELAY_MS,
          isRetryable: (error) => classifyAnalysisError(error).retryable,
        },
      );

    /**
     * Analisa um conjunto de PDFs. Se estourar contexto, fatia novamente e
     * reanalisa em subpassagens (sem derrubar o job).
     */
    const analyzePdfSetWithContextFallback = async (
      sourcePdfs: PdfWorkItem[],
      loteHint: string,
      depth = 0,
    ): Promise<BatchParsed[]> => {
      const parts: InputPart[] = [...sharedParts];
      if (escopoAnalise.incluirDocumentosProjeto) {
        appendPdfParts(parts, sourcePdfs);
      }
      if (loteHint) parts.push(buildTextInput(loteHint));
      parts.push(buildTextInput(analysisPrompt));

      try {
        const result = await runAnalyzeCall(parts);
        const parsedBatch = parseAIResponse(result.content);
        return [
          {
            batchIndex: 0,
            filenames: sourcePdfs.map((p) => p.filename),
            tokensUsed: result.tokensUsed,
            checklist: parsedBatch.checklist,
            parecerTecnico: parsedBatch.parecerTecnico,
            dadosExtraidos: parsedBatch.dadosExtraidos,
            conferenciaInputs: parsedBatch.conferenciaInputs,
            rawContent: result.content,
          },
        ];
      } catch (err) {
        const shouldSplitForRateLimit =
          isLikelyRateLimitError(err) &&
          depth < RATE_LIMIT_FALLBACK_MAX_DEPTH &&
          sourcePdfs.length > 0;
        if (shouldSplitForRateLimit) {
          console.warn(
            `Rate limit/429 (depth=${depth}); aguardando e reduzindo lote de ${sourcePdfs.length} PDF(s).`,
            err instanceof Error ? err.message : err,
          );
          await sleep(RATE_LIMIT_COOLDOWN_MS * (depth + 1));

          if (sourcePdfs.length === 1) {
            const only = sourcePdfs[0];
            const finer = await splitPdfByPages(only.buffer, only.sourceFilename || only.filename, {
              maxBytesPerPart: Math.max(2 * 1024 * 1024, Math.floor(only.buffer.length / 2)),
              maxTokensPerPart: Math.max(25_000, Math.floor(PDF_PART_MAX_TOKENS / 3)),
              overlapPages: 1,
              maxParts: 8,
            });
            if (finer.length <= 1) throw err;
            const results: BatchParsed[] = [];
            for (let s = 0; s < finer.length; s++) {
              const slice = finer[s];
              const item: PdfWorkItem = {
                ...only,
                filename: slice.filename,
                buffer: slice.buffer,
                sourceFilename: slice.sourceFilename,
                partIndex: slice.partIndex,
                partCount: slice.partCount,
                pageStart: slice.pageStart,
                pageEnd: slice.pageEnd,
                sizeBytes: slice.sizeBytes,
              };
              const sub = await analyzePdfSetWithContextFallback(
                [item],
                `[RECORTE ${s + 1}/${finer.length} apos limite/rate 429 - consolidar com os demais.]`,
                depth + 1,
              );
              results.push(...sub);
              if (s < finer.length - 1) await sleep(RATE_LIMIT_COOLDOWN_MS);
            }
            return results;
          }

          const mid = Math.ceil(sourcePdfs.length / 2);
          const groups = [sourcePdfs.slice(0, mid), sourcePdfs.slice(mid)].filter(
            (group) => group.length > 0,
          );
          const results: BatchParsed[] = [];
          for (let g = 0; g < groups.length; g++) {
            const sub = await analyzePdfSetWithContextFallback(
              groups[g],
              `[SUBLOTE ${g + 1}/${groups.length} apos limite/rate 429 - consolidar com os demais.]`,
              depth + 1,
            );
            results.push(...sub);
            if (g < groups.length - 1) await sleep(RATE_LIMIT_COOLDOWN_MS);
          }
          return results;
        }

        if (!isLikelyContextWindowError(err) || depth >= 2 || sourcePdfs.length === 0) {
          throw err;
        }
        console.warn(
          `Contexto estourado (depth=${depth}); fatiando ${sourcePdfs.length} PDF(s) e reanalisando…`,
          err instanceof Error ? err.message : err,
        );

        // 1 PDF no lote: fatia o arquivo. Vários: analisa um a um.
        if (sourcePdfs.length === 1) {
          const only = sourcePdfs[0];
          const finer = await splitPdfByPages(only.buffer, only.sourceFilename || only.filename, {
            maxBytesPerPart: Math.max(4 * 1024 * 1024, Math.floor(only.buffer.length / 2)),
            maxTokensPerPart: Math.max(40_000, Math.floor(PDF_PART_MAX_TOKENS / 2)),
            overlapPages: 1,
            maxParts: 4,
          });
          if (finer.length <= 1) throw err;
          const results: BatchParsed[] = [];
          for (let s = 0; s < finer.length; s++) {
            const slice = finer[s];
            const item: PdfWorkItem = {
              ...only,
              filename: slice.filename,
              buffer: slice.buffer,
              sourceFilename: slice.sourceFilename,
              partIndex: slice.partIndex,
              partCount: slice.partCount,
              pageStart: slice.pageStart,
              pageEnd: slice.pageEnd,
              sizeBytes: slice.sizeBytes,
            };
            const sub = await analyzePdfSetWithContextFallback(
              [item],
              `[RECORTE ${s + 1}/${finer.length} após overflow de contexto — consolidar com os demais.]`,
              depth + 1,
            );
            results.push(...sub);
          }
          return results;
        }

        const results: BatchParsed[] = [];
        for (let p = 0; p < sourcePdfs.length; p++) {
          const sub = await analyzePdfSetWithContextFallback(
            [sourcePdfs[p]],
            `[SUBLOTE ${p + 1}/${sourcePdfs.length} após overflow — um arquivo por chamada.]`,
            depth + 1,
          );
          results.push(...sub);
        }
        return results;
      }
    };

    lastStage = "analyze";
    const analyzeTimer = stageTimer();

    for (let i = 0; i < plannedBatches.length; i++) {
      if (completedSourceBatches.has(i)) {
        console.log(`Job ${params.jobId}: lote ${i + 1}/${plannedBatches.length} ja processado; pulando.`);
        continue;
      }

      const batch = plannedBatches[i];
      const pdfsInBatch =
        batch.items.length > 0
          ? batch.items
              .map((it) => pdfBuffers[Number(it.id)])
              .filter(Boolean)
          : escopoAnalise.incluirDocumentosProjeto
            ? []
            : [];

      const sourcePdfs =
        escopoAnalise.incluirDocumentosProjeto
          ? pdfsInBatch.length > 0
            ? pdfsInBatch
            : pdfBuffers
          : [];

      const loteHint =
        plannedBatches.length > 1 || sourcePdfs.some((p) => (p.partCount ?? 1) > 1)
          ? `[LOTE ${i + 1}/${plannedBatches.length} — analisar estes PDFs/partes: ${sourcePdfs
              .map((p) => p.filename)
              .join(", ")}. Outros lotes/partes serão analisados em passagens separadas e consolidados depois. Não declare ausência só porque a informação pode estar em outro lote/parte.]`
          : "";

      const progress = Math.min(84, 68 + Math.round((i / plannedBatches.length) * 16));
      await updateJob(
        jobRef,
        solicitacaoRef,
        "analyzing",
        progress,
        "checklist",
        {},
        plannedBatches.length > 1
          ? { loteAtual: i + 1, loteTotal: plannedBatches.length }
          : {},
      );

      const parsedList = await analyzePdfSetWithContextFallback(sourcePdfs, loteHint, 0);
      for (const parsed of parsedList) {
        batchResults.push({
          ...parsed,
          batchIndex: i,
        });
      }
      completedSourceBatches.add(i);

      await jobRef.update(sanitizeForFirestore({
        batchResults: batchResults.map((b) => ({
          batchIndex: b.batchIndex,
          filenames: b.filenames,
          tokensUsed: b.tokensUsed ?? null,
          checklist: b.checklist,
          parecerTecnico: b.parecerTecnico,
          dadosExtraidos: b.dadosExtraidos,
          conferenciaInputs: b.conferenciaInputs,
        })),
        continuation: {
          completedBatches: Array.from(completedSourceBatches).sort((a, b) => a - b),
          plannedBatches: plannedBatches.length,
          lastBatchIndex: i,
        },
        updatedAt: FieldValue.serverTimestamp(),
      }));

      const hasMoreBatches = i < plannedBatches.length - 1;
      if (hasMoreBatches && Date.now() - startedMs > CONTINUATION_RUNTIME_BUDGET_MS) {
        await updateJob(jobRef, solicitacaoRef, "queued", progress, "continuation", {
          continuation: {
            requested: true,
            reason: "runtime_budget",
            completedBatches: Array.from(completedSourceBatches).sort((a, b) => a - b),
            plannedBatches: plannedBatches.length,
            lastBatchIndex: i,
            requestedAt: FieldValue.serverTimestamp(),
          },
          stageMsAccum: mergeStageMs(previousStageMs, stageMs),
          downloadCountAccum: previousDownloadCount + downloadCount,
        });
        console.log(
          `Job ${params.jobId}: execucao pausada para continuacao apos lote ${i + 1}/${plannedBatches.length}.`,
        );
        return;
      }
    }

    stageMs.analyze = analyzeTimer();
    await updateJob(jobRef, solicitacaoRef, "generating_report", 88, "parecer");
    lastStage = "consolidate";
    const consolidateTimer = stageTimer();

    const mergedChecklist = mergeChecklistItems(batchResults.map((b) => b.checklist));
    const mergedDados = mergeDadosExtraidos(
      batchResults.map((b) => b.dadosExtraidos as Record<string, unknown> | null),
    ) as DadosExtraidosAnalise | null;
    const mergedConferencia = mergeConferenciaInputs(
      batchResults.map((b) => b.conferenciaInputs),
    ) as ConferenciaInput[];

    let mergedParecer = consolidatePareceres(
      batchResults.map((b) => ({ filenames: b.filenames, parecer: b.parecerTecnico })),
    );
    let synthesizeTokens = 0;

    if (batchResults.length > 1 && escopoAnalise.gerarParecerTecnico) {
      try {
        const synthPrompt = buildSynthesizeParecerPrompt(
          batchResults.map((b) => ({ filenames: b.filenames, parecer: b.parecerTecnico })),
          summarizeChecklistForSynthesis(mergedChecklist),
        );
        const synth = await withRetry(
          () => providerCall({
            jobRef,
            solicitacaoRef,
            parts: [buildTextInput(synthPrompt)],
            options: { maxOutputTokens: maxOut, temperature: 0.1 },
          }),
          {
            maxAttempts: 4,
            baseDelayMs: ANALYSIS_RETRY_BASE_DELAY_MS,
            isRetryable: (error) => classifyAnalysisError(error).retryable,
          },
        );
        const synthesized = synth.content?.trim();
        if (synthesized && synthesized.length > 80) {
          mergedParecer = synthesized;
          synthesizeTokens = typeof synth.tokensUsed === "number" ? synth.tokensUsed : 0;
        }
      } catch (synthErr) {
        console.warn(
          "Síntese de parecer multi-lote falhou; usando concatenação:",
          synthErr instanceof Error ? synthErr.message : synthErr,
        );
      }
    }

    const checklistFinal = escopoAnalise.gerarChecklistConformidade ? mergedChecklist : [];
    const evidenceVerification = verificarEvidencias(checklistFinal);
    const parecerFinal = escopoAnalise.gerarParecerTecnico ? mergedParecer : "";
    const conferenciaFinal = complementarConferenciaDeterministica(
      mergedConferencia,
      {
        interessado: dadosForm.interessado,
        rodovia: dadosForm.rodovia,
        kilometragem: dadosForm.kilometragem,
        municipioEstado: dadosForm.municipioEstado,
        uf: dadosForm.uf,
        extensao: dadosForm.extensao,
        numeroArt: dadosForm.numeroArt,
        responsavelTecnico: dadosForm.responsavelTecnico,
        tipoIntervencaoDetalhado: dadosForm.tipoIntervencaoDetalhado,
      },
      mergedDados,
    );
    const resultContent =
      batchResults.length === 1
        ? batchResults[0].rawContent
        : JSON.stringify({
            modo: "multi_lote",
            lotes: batchResults.length,
            consolidado: {
              checklist: checklistFinal,
              parecerTecnico: parecerFinal,
              dadosExtraidos: mergedDados,
              conferenciaInputs: conferenciaFinal,
            },
          });
    const tokensUsedTotal =
      batchResults.reduce(
        (sum, b) => sum + (typeof b.tokensUsed === "number" ? b.tokensUsed : 0),
        0,
      ) + synthesizeTokens;
    const result = { content: resultContent, tokensUsed: tokensUsedTotal || undefined };

    // Snapshot da versão anterior (se existir) + grava versão atual antes de sobrescrever no doc pai
    const snapAntes = await solicitacaoRef.get();
    const dataAntes = snapAntes.data() || {};

    const evalCasoId = resolveEvalCasoIdPorTipo(tipoAnaliseId || dataAntes.tipoAnaliseId || null);
    let assertividadeScore: {
      casoId: string;
      percentual: number;
      passouCriticos: boolean;
      findingsOk: string[];
      findingsFalhos: string[];
      scoredAt: string;
    } | null = null;
    if (evalCasoId) {
      const textoScore = [
        parecerFinal || "",
        escopoAnalise.gerarChecklistConformidade ? JSON.stringify(checklistFinal) : "",
      ].join("\n");
      const scored = scoreRelatorioContraEval(evalCasoId, textoScore);
      if (scored) {
        assertividadeScore = {
          casoId: scored.casoId,
          percentual: scored.percentual,
          passouCriticos: scored.passouCriticos,
          findingsOk: scored.findingsOk ?? [],
          findingsFalhos: scored.findingsFalhos ?? [],
          scoredAt: new Date().toISOString(),
        };
      }
    }

    const versaoAnterior =
      typeof dataAntes.analiseVersaoAtual === "number" ? dataAntes.analiseVersaoAtual : 0;
    const novaVersao = versaoAnterior + 1;
    const versoesRef = solicitacaoRef.collection("analiseVersoes");

    if (
      versaoAnterior > 0 ||
      dataAntes.parecerTecnico ||
      dataAntes.checklistConformidade ||
      dataAntes.relatorioIA
    ) {
      // Preserva o estado anterior como versão N (se ainda não havia contador, vira v1)
      const versaoParaArquivar = versaoAnterior > 0 ? versaoAnterior : 1;
      await versoesRef.doc(`v${versaoParaArquivar}`).set(
        sanitizeForFirestore(
        {
          solicitacaoId: params.solicitacaoId,
          versao: versaoParaArquivar,
          jobId: dataAntes.activeAnaliseJobId ?? null,
          tipoAnaliseId: dataAntes.tipoAnaliseId ?? null,
          tipoRelatorio: dataAntes.tipoRelatorio ?? null,
          parecerTecnico: dataAntes.parecerTecnico ?? null,
          checklistConformidade: dataAntes.checklistConformidade ?? null,
          relatorioIA: dataAntes.relatorioIA ?? null,
          createdAt: FieldValue.serverTimestamp(),
          arquivadoEm: FieldValue.serverTimestamp(),
        },
        ),
        { merge: true },
      );
    }

    const versaoCorrente = versaoAnterior > 0 ? novaVersao : 1;
    await versoesRef.doc(`v${versaoCorrente}`).set(sanitizeForFirestore({
      solicitacaoId: params.solicitacaoId,
      versao: versaoCorrente,
      jobId: params.jobId,
      tipoAnaliseId: tipoAnaliseId || dataAntes.tipoAnaliseId || null,
      tipoAnaliseNome: tipoAnaliseDoc?.nome ?? null,
      tipoRelatorio: tipoBase,
      parecerTecnico: escopoAnalise.gerarParecerTecnico ? parecerFinal : null,
      checklistConformidade: escopoAnalise.gerarChecklistConformidade
        ? JSON.stringify(checklistFinal)
        : null,
      relatorioIA: result.content,
      promptCustomizado: promptCustomizado || null,
      feedbackIdsInjetados,
      goldenCaseIdsInjetados,
      documentRagChunkIds,
      evidenceVerification,
      createdAt: FieldValue.serverTimestamp(),
      ...(assertividadeScore ? { assertividadeScore } : {}),
    }));

    lastStage = "consolidate";
    stageMs.consolidate = consolidateTimer();
    const telemetry: AnaliseTelemetry = {
      durationMs: Date.now() - startedMs,
      durationTotalMs: Date.now() - jobStartedAtMs,
      totalBytes,
      tokensUsed: result.tokensUsed ?? null,
      filesIncluded,
      filesOmitted,
      batchCount: batchResults.length,
      normasPdfCount,
      normasCustomPdfIds,
      normasCustomPdfFalhas,
      downloadCount: previousDownloadCount + downloadCount,
      downloadSkippedByLimit,
      continuationCount,
      stageMs: mergeStageMs(previousStageMs, stageMs),
      documentRag: documentRagTelemetry,
      failedStage: null,
      errorCode: null,
    };

    await solicitacaoRef.update(sanitizeForFirestore({
      status: "em_analise",
      tipoRelatorio: tipoBase,
      tiposProjetoComparados: tiposAnalise,
      tipoAnaliseIdUsado: tipoAnaliseId || null,
      tipoAnaliseNomeUsado: tipoAnaliseDoc?.nome ?? null,
      escopoAnalise,
      relatorioIA: result.content,
      dadosExtraidos: mergedDados,
      conferenciaInputs: conferenciaFinal,
      checklistConformidade: escopoAnalise.gerarChecklistConformidade
        ? JSON.stringify(checklistFinal)
        : null,
      parecerTecnico: escopoAnalise.gerarParecerTecnico ? parecerFinal : null,
      analisadoPorIA: true,
      analisadoEm: FieldValue.serverTimestamp(),
      analiseJobStatus: "completed",
      analiseJobProgress: 100,
      fichaAnalise: aplicarResultadoNaFicha({
        anterior: dataAntes.fichaAnalise,
        identificacao: identificacaoDaSolicitacao(
          { ...dataAntes, tipoAnaliseNomeUsado: tipoAnaliseDoc?.nome ?? dataAntes.tipoAnaliseNomeUsado },
          mergedDados as Record<string, unknown>,
        ),
        apontamentos: apontamentosDeItens(checklistFinal),
        etapa: parseEtapa(dataAntes.analiseEtapa),
        tipoAnaliseId: typeof dataAntes.tipoAnaliseId === "string" ? dataAntes.tipoAnaliseId : null,
        volumesEsperados: (tipoAnaliseDoc?.volumes ?? [])
          .map((volume) => volume.id)
          .filter(Boolean),
      }),
      analiseEtapa: FieldValue.delete(),
      analiseVersaoAtual: versaoCorrente,
      feedbackIdsInjetados,
      goldenCaseIdsInjetados,
      documentRagChunkIds,
      documentosProcessados: [
        ...new Set(pdfBuffers.map((pdf) => pdf.sourceFilename || pdf.filename)),
      ],
      documentosOmitidos: pdfsOmitidosComAviso,
      analiseErroCodigo: null,
      analiseErroMensagem: null,
      analiseTelemetry: telemetry,
      evidenceVerification,
      ...(assertividadeScore
        ? { assertividadeScore }
        : { assertividadeScore: FieldValue.delete() }),
      updatedAt: FieldValue.serverTimestamp(),
    }));

    await finalizeAnalysisJob({
      jobRef,
      solicitacaoRef,
      jobId: params.jobId,
      state: "completed",
      progress: 100,
      resultFields: {
        analiseTelemetry: telemetry,
        evidenceVerification,
        documentRagChunkIds,
      },
    });
  } catch (error: unknown) {
    console.error(`Job ${params.jobId} falhou:`, error);

    const classified = classifyAnalysisError(error);
    const code = classified.code;
    const message = classified.message;

    const telemetry: AnaliseTelemetry = {
      durationMs: Date.now() - startedMs,
      durationTotalMs: Date.now() - jobStartedAtMs,
      totalBytes,
      tokensUsed: null,
      filesIncluded,
      filesOmitted,
      normasPdfCount,
      normasCustomPdfIds,
      normasCustomPdfFalhas,
      downloadCount: previousDownloadCount + downloadCount,
      downloadSkippedByLimit,
      continuationCount,
      stageMs: mergeStageMs(previousStageMs, stageMs),
      failedStage: lastStage,
      errorCode: code,
    };

    await finalizeAnalysisJob({
      jobRef,
      solicitacaoRef,
      jobId: params.jobId,
      state: "failed",
      progress: 0,
      error: { code, message },
      failure: classified,
      resultFields: { analiseTelemetry: telemetry },
    });
  }
}
