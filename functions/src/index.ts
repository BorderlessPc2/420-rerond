import { initializeApp } from "firebase-admin/app";
import { getFirestore, FieldValue, type Query, type QueryDocumentSnapshot } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { onDocumentCreated, onDocumentUpdated } from "firebase-functions/v2/firestore";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { onObjectFinalized } from "firebase-functions/v2/storage";
import { preprocessSolicitacaoStorageObject } from "./services/solicitacaoDocumentPreprocess";
import { reindexSolicitacaoDocumentos as reindexSolicitacaoDocumentosCore } from "./services/reindexSolicitacaoDocumentos";
import { defineSecret, defineString } from "firebase-functions/params";
import { assertPodeEscrever, handleAdminPlatformMembro } from "./platformMembros";
import { handleListSolicitacoesLeve } from "./solicitacoesLista";

import {
  initOpenAI,
  analyze,
  buildFileInput,
  buildTextInput,
  type InputPart,
} from "./services/openaiService";
import {
  carregarNormasPDFParaTipo,
  getTipoProjetoConfig,
  listarRequisitosFormatados,
  type TipoRelatorio,
} from "./services/normasService";
import {
  buildInferTipoPrompt,
  buildComplementacaoSystemPrompt,
  buildComplementacaoPrompt,
  type ComplementoInput,
  type DadosFormulario,
  type EscopoAnalisePrompt,
} from "./config/prompts";
import {
  buildProfileAnalysisPrompt,
  buildProfileSystemPrompt,
  getProfileTipoProjetoNome,
  isProfileConcessionaria,
  resolveConcessionariaPromptProfile,
} from "./config/concessionariaProfiles";
import {
  complementarConferenciaDeterministica,
  type ConferenciaInput,
  type DadosExtraidosAnalise,
} from "./services/consistencyAnalyzer";
import { getRequisitosParaTipo } from "./services/normasService";
import {
  buildCustomAnalysisPromptAddon,
  getConcessionariaPerfilFromFirestore,
  getRequisitosFromPerfil,
} from "./services/concessionariaPerfilService";
import { runAnaliseJob } from "./services/analiseJobProcessor";
import { finalizeAnalysisJob } from "./services/analysisJobFinalizers";
import {
  enqueueOrStartAnalise,
  removeFromQueue,
  reorderQueue,
  ensureQueueProgress,
} from "./services/analiseQueueService";
import { JOB_LIMITS, canContinueJob, isJobStale, classifyAnalysisError, resolveContinuationHalt } from "./services/analysisPolicy";
import { verificarEvidencias } from "./services/pipeline/evidenceVerifier";
import { selectDocumentosPorPrioridade } from "./services/pipeline/documentPriority";
import { sanitizeForFirestore } from "./services/firestoreSanitizer";
import { isLikelyRateLimitError, withRetry } from "./services/pipeline";
import {
  getMissingApiKeyFailure,
  shouldClaimContinuation,
  validateAnalysisType,
} from "./services/jobGuards";

const MAX_PDFS_PROJETO = 18;
const MAX_PDF_SIZE_BYTES = 35 * 1024 * 1024;

const app = initializeApp();
const db = getFirestore(app);
const storage = getStorage(app);

const openaiApiKey = defineSecret("OPENAI_API_KEY");
const openaiModel = defineString("OPENAI_MODEL", {
  default: "gpt-4.1",
  description: "Modelo OpenAI para análises (recomendado: gpt-4.1, janela ampla).",
});

/** Garante OPENAI_MODEL nas Functions a partir do parâmetro deployado (evita gpt-4o legado). */
function applyOpenAiRuntimeParams(): void {
  const model = openaiModel.value()?.trim();
  if (model) process.env.OPENAI_MODEL = model;
}

const COLLECTION =
  process.env.FIRESTORE_SOLICITACOES_COLLECTION?.trim() || "solicitacoes";

const VALID_TIPOS: TipoRelatorio[] = ["pit", "obra_per", "obra_nao_per"];

function isValidTipo(value: unknown): value is TipoRelatorio {
  return typeof value === "string" && VALID_TIPOS.includes(value as TipoRelatorio);
}

const DEFAULT_ESCOPO_ANALISE: EscopoAnalisePrompt = {
  incluirDadosFormulario: true,
  incluirDocumentosProjeto: true,
  gerarChecklistConformidade: true,
  gerarParecerTecnico: true,
};

const OPENAI_RETRY_MAX_ATTEMPTS = 6;
const OPENAI_RETRY_BASE_DELAY_MS = 2500;

function parseEscopoAnalise(value: unknown): EscopoAnalisePrompt {
  if (!value || typeof value !== "object") {
    return DEFAULT_ESCOPO_ANALISE;
  }

  const raw = value as Record<string, unknown>;
  const escopo: EscopoAnalisePrompt = {
    incluirDadosFormulario:
      typeof raw.incluirDadosFormulario === "boolean"
        ? raw.incluirDadosFormulario
        : DEFAULT_ESCOPO_ANALISE.incluirDadosFormulario,
    incluirDocumentosProjeto:
      typeof raw.incluirDocumentosProjeto === "boolean"
        ? raw.incluirDocumentosProjeto
        : DEFAULT_ESCOPO_ANALISE.incluirDocumentosProjeto,
    gerarChecklistConformidade:
      typeof raw.gerarChecklistConformidade === "boolean"
        ? raw.gerarChecklistConformidade
        : DEFAULT_ESCOPO_ANALISE.gerarChecklistConformidade,
    gerarParecerTecnico:
      typeof raw.gerarParecerTecnico === "boolean"
        ? raw.gerarParecerTecnico
        : DEFAULT_ESCOPO_ANALISE.gerarParecerTecnico,
  };

  if (!escopo.incluirDadosFormulario && !escopo.incluirDocumentosProjeto) {
    throw new HttpsError(
      "invalid-argument",
      "Selecione ao menos uma fonte de dados para análise.",
    );
  }

  if (!escopo.gerarChecklistConformidade && !escopo.gerarParecerTecnico) {
    throw new HttpsError(
      "invalid-argument",
      "Selecione ao menos uma saída de relatório para geração.",
    );
  }

  return escopo;
}

async function downloadStorageFile(url: string): Promise<Buffer> {
  const bucket = storage.bucket();

  if (url.includes("firebasestorage.googleapis.com") || url.includes("storage.googleapis.com")) {
    const decodedUrl = decodeURIComponent(url);
    const pathMatch = decodedUrl.match(/\/o\/(.+?)(\?|$)/);
    if (pathMatch) {
      const filePath = pathMatch[1];
      const [buffer] = await bucket.file(filePath).download();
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
    throw new Error(`Falha ao baixar arquivo: ${response.status} ${response.statusText}`);
  }
  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

function extractFilenameFromUrl(url: string): string {
  try {
    const decoded = decodeURIComponent(url);
    const segments = decoded.split("/");
    const last = segments[segments.length - 1]?.split("?")[0];
    return last || "documento.pdf";
  } catch {
    return "documento.pdf";
  }
}

function stripMarkdownFence(raw: string): string {
  let cleaned = raw.trim();
  if (cleaned.startsWith("```json")) {
    cleaned = cleaned.slice(7);
  } else if (cleaned.startsWith("```")) {
    cleaned = cleaned.slice(3);
  }
  if (cleaned.endsWith("```")) {
    cleaned = cleaned.slice(0, -3);
  }
  return cleaned.trim();
}

function extractJsonCandidates(raw: string): string[] {
  const candidates = new Set<string>();
  const trimmed = raw.trim();
  if (trimmed) candidates.add(trimmed);
  candidates.add(stripMarkdownFence(raw));

  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]?.trim()) {
    candidates.add(fenced[1].trim());
  }

  const firstBrace = raw.indexOf("{");
  const lastBrace = raw.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.add(raw.slice(firstBrace, lastBrace + 1).trim());
  }

  return Array.from(candidates).filter(Boolean);
}

function mapParsedAIResponse(parsed: Record<string, unknown>): {
  checklist: unknown[];
  parecerTecnico: string;
  dadosExtraidos: DadosExtraidosAnalise | null;
  conferenciaInputs: ConferenciaInput[];
} {
  const dadosExtraidos =
    parsed.dadosExtraidos && typeof parsed.dadosExtraidos === "object"
      ? (parsed.dadosExtraidos as DadosExtraidosAnalise)
      : null;

  const conferenciaInputs = Array.isArray(parsed.conferenciaInputs)
    ? (parsed.conferenciaInputs as ConferenciaInput[])
    : [];

  return {
    checklist: Array.isArray(parsed.checklist) ? parsed.checklist : [],
    parecerTecnico:
      typeof parsed.parecerTecnico === "string"
        ? parsed.parecerTecnico
        : "Parecer não gerado.",
    dadosExtraidos,
    conferenciaInputs,
  };
}

function parseAIResponse(raw: string): {
  checklist: unknown[];
  parecerTecnico: string;
  dadosExtraidos: DadosExtraidosAnalise | null;
  conferenciaInputs: ConferenciaInput[];
} {
  const candidates = extractJsonCandidates(raw);

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate) as Record<string, unknown>;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        continue;
      }
      return mapParsedAIResponse(parsed);
    } catch {
      // tenta próximo candidato
    }
  }

  const preview = raw.trim().slice(0, 160).replace(/\s+/g, " ");
  console.error("Resposta da IA não é JSON válido. Prévia:", preview);

  throw new HttpsError(
    "internal",
    "A IA retornou texto em vez de JSON estruturado. Tente novamente; se persistir, reduza a quantidade de PDFs ou desmarque documentos extras no escopo da análise.",
  );
}

interface ArquivoMetaDoc {
  url: string;
  nome: string;
  tipoDocumento?: string;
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
      };
    })
    .filter((item) => item.url);
}

function buildDocumentoProjetoLabel(
  filename: string,
  arquivosMeta: ArquivoMetaDoc[],
  url?: string,
): string {
  const meta = arquivosMeta.find((m) => m.url === url || m.nome === filename);
  const tipo = meta?.tipoDocumento ?? "desconhecido";
  const nome = meta?.nome ?? filename;
  return `[DOCUMENTO DO PROJETO: tipoDocumento=${tipo}; arquivo=${nome}]`;
}

function aplicarLimitesPdf(
  pdfBuffers: Array<{ filename: string; buffer: Buffer; url?: string }>,
): {
  incluidos: Array<{ filename: string; buffer: Buffer; url?: string }>;
  omitidos: string[];
} {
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

async function inferTipoRelatorio(
  pdfBuffers: Array<{ filename: string; buffer: Buffer }>,
): Promise<TipoRelatorio> {
  const parts: InputPart[] = [];

  for (const pdf of pdfBuffers.slice(0, 2)) {
    parts.push(buildFileInput(pdf.filename, pdf.buffer));
  }
  parts.push(buildTextInput(buildInferTipoPrompt()));

  const result = await withRetry(
    () => analyze(parts, {
      maxOutputTokens: 50,
      temperature: 0,
    }),
    {
      maxAttempts: OPENAI_RETRY_MAX_ATTEMPTS,
      baseDelayMs: OPENAI_RETRY_BASE_DELAY_MS,
      isRetryable: isLikelyRateLimitError,
    },
  );

  const inferred = result.content.trim().toLowerCase();
  if (isValidTipo(inferred)) return inferred;

  if (inferred.includes("pit")) return "pit";
  if (inferred.includes("nao_per") || inferred.includes("não_per")) return "obra_nao_per";
  if (inferred.includes("per")) return "obra_per";

  return "pit";
}

export const analisarSolicitacao = onCall(
  {
    region: "southamerica-east1",
    timeoutSeconds: 60,
    memory: "256MiB",
  },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Autenticação obrigatória.");
    }
    await assertPodeEscrever(request);

    const solicitacaoId = String(request.data?.solicitacaoId ?? "").trim();
    if (!solicitacaoId) {
      throw new HttpsError("invalid-argument", "solicitacaoId é obrigatório.");
    }

    const promptCustomizadoRaw = request.data?.promptCustomizado;
    const promptCustomizado =
      typeof promptCustomizadoRaw === "string" && promptCustomizadoRaw.trim()
        ? promptCustomizadoRaw.trim()
        : undefined;

    const tiposProjetoPraCompararRaw = Array.isArray(request.data?.tiposProjetoPraComparar)
      ? request.data.tiposProjetoPraComparar
      : [];
    const tiposProjetoPraComparar = tiposProjetoPraCompararRaw
      .map((item: unknown) => String(item).trim().toLowerCase())
      .filter((item: string): item is TipoRelatorio => isValidTipo(item));

    const escopoAnalise = parseEscopoAnalise(request.data?.escopoAnalise);

    const docRef = db.collection(COLLECTION).doc(solicitacaoId);
    const snapshot = await docRef.get();
    if (!snapshot.exists) {
      throw new HttpsError("not-found", "Solicitação não encontrada.");
    }

    const data = snapshot.data()!;
    const retryBlockedUntil = data.retryBlockedUntil?.toMillis?.() ?? 0;
    if (retryBlockedUntil > Date.now()) {
      throw new HttpsError("failed-precondition", `Aguarde ${Math.ceil((retryBlockedUntil - Date.now()) / 1000)} segundos antes de tentar novamente.`);
    }
    const typeError = validateAnalysisType(
      typeof data.tipoAnaliseId === "string" ? data.tipoAnaliseId : "",
      escopoAnalise.incluirDocumentosProjeto && Array.isArray(data.arquivos) && data.arquivos.length > 0,
    );
    if (typeError) {
      throw new HttpsError("failed-precondition", typeError.message);
    }
    const activeJobId = data.activeAnaliseJobId ? String(data.activeAnaliseJobId) : null;
    const activeJobStatus = data.analiseJobStatus ? String(data.analiseJobStatus) : null;
    const activeStates = new Set([
      "uploaded",
      "queued",
      "extracting",
      "analyzing",
      "generating_report",
      "retry_waiting",
      "continuation_waiting",
    ]);

    if (activeJobId && activeJobStatus && activeStates.has(activeJobStatus)) {
      const jobSnap = await docRef.collection("analiseJobs").doc(activeJobId).get();
      const job = jobSnap.exists ? jobSnap.data()! : null;
      const heartbeatAt =
        job?.heartbeatAt?.toMillis?.() ?? job?.updatedAt?.toMillis?.()
        ?? data.heartbeatAt?.toMillis?.() ?? data.updatedAt?.toMillis?.() ?? 0;
      const deadlineAt =
        job?.deadlineAt?.toMillis?.() ?? data.deadlineAt?.toMillis?.() ?? 0;
      const statusForStale = job?.state ? String(job.state) : activeJobStatus;
      if (!isJobStale(statusForStale, heartbeatAt) && (!deadlineAt || deadlineAt > Date.now())) {
        return { jobId: activeJobId, solicitacaoId, reused: true };
      }
    }

    const titulo = typeof data.titulo === "string" ? data.titulo : "";

    let outcome;
    try {
      outcome = await enqueueOrStartAnalise({
        db,
        collection: COLLECTION,
        solicitacaoId,
        userId: request.auth!.uid,
        titulo,
        promptCustomizado,
        tiposProjetoPraComparar,
        escopoAnalise,
        solicitacaoHasActiveJob: false,
        activeJobId: null,
      });
    } catch (error) {
      console.error("enqueueOrStartAnalise failed", { solicitacaoId, error });
      const message = error instanceof Error ? error.message : "Falha ao enfileirar ou iniciar a análise.";
      throw new HttpsError("internal", message);
    }

    if (outcome.kind === "queued") {
      return {
        solicitacaoId: outcome.solicitacaoId,
        queued: true,
        queueItemId: outcome.queueItemId,
        position: outcome.position,
      };
    }

    return {
      jobId: outcome.jobId,
      solicitacaoId: outcome.solicitacaoId,
      reused: Boolean(outcome.reused),
    };
  },
);

export const gerenciarFilaAnalise = onCall(
  {
    region: "southamerica-east1",
    timeoutSeconds: 30,
    memory: "256MiB",
  },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Autenticação obrigatória.");
    }
    await assertPodeEscrever(request);

    const action = String(request.data?.action ?? "").trim();
    const userId = request.auth.uid;

    if (action === "remove") {
      const queueItemId = String(request.data?.queueItemId ?? "").trim();
      if (!queueItemId) {
        throw new HttpsError("invalid-argument", "queueItemId é obrigatório.");
      }
      await removeFromQueue(userId, queueItemId);
      return { ok: true };
    }

    if (action === "reorder") {
      const queueItemIds = Array.isArray(request.data?.queueItemIds)
        ? request.data.queueItemIds.map((item: unknown) => String(item).trim()).filter(Boolean)
        : [];
      if (queueItemIds.length === 0) {
        throw new HttpsError("invalid-argument", "queueItemIds é obrigatório.");
      }
      await reorderQueue(userId, queueItemIds);
      return { ok: true };
    }

    if (action === "repair") {
      const collection = COLLECTION;
      await ensureQueueProgress({ db, collection, userId });
      return { ok: true };
    }

    if (action === "releaseStale") {
      const solicitacaoId = String(request.data?.solicitacaoId ?? "").trim();
      if (!solicitacaoId) {
        throw new HttpsError("invalid-argument", "solicitacaoId é obrigatório.");
      }
      const solicitacaoRef = db.collection(COLLECTION).doc(solicitacaoId);
      const solicitacaoSnap = await solicitacaoRef.get();
      if (!solicitacaoSnap.exists) {
        throw new HttpsError("not-found", "Solicitação não encontrada.");
      }
      const sol = solicitacaoSnap.data()!;
      const jobId = String(request.data?.jobId ?? sol.activeAnaliseJobId ?? "").trim();
      if (!jobId) return { released: false };
      const jobRef = solicitacaoRef.collection("analiseJobs").doc(jobId);
      const jobSnap = await jobRef.get();
      const activeStates = new Set([
        "uploaded",
        "queued",
        "extracting",
        "analyzing",
        "generating_report",
        "retry_waiting",
        "continuation_waiting",
      ]);
      if (!jobSnap.exists) {
        if (sol.activeAnaliseJobId === jobId) {
          await solicitacaoRef.set(
            {
              activeAnaliseJobId: null,
              analiseJobStatus: "stale",
              analiseJobProgress: 0,
              analiseErroCodigo: "job_missing",
              analiseErroMensagem: "A execução anterior não foi encontrada e foi encerrada.",
              updatedAt: FieldValue.serverTimestamp(),
            },
            { merge: true },
          );
          return { released: true };
        }
        return { released: false };
      }
      const job = jobSnap.data()!;
      const state = String(job.state ?? "");
      const heartbeatAt = job.heartbeatAt?.toMillis?.() ?? job.updatedAt?.toMillis?.() ?? 0;
      const deadlineAt = job.deadlineAt?.toMillis?.() ?? 0;
      const staleByPolicy = isJobStale(state, heartbeatAt) || (deadlineAt > 0 && deadlineAt <= Date.now());
      const force = request.data?.force === true;
      if (!staleByPolicy && !force) return { released: false };
      if (!activeStates.has(state) && !force) return { released: false };
      await finalizeAnalysisJob({
        jobRef,
        solicitacaoRef,
        jobId,
        state: force ? "cancelled" : "stale",
        progress: 0,
        error: {
          code: force ? "job_cancelled" : "job_stale",
          message: force
            ? "Análise encerrada pelo usuário."
            : "A análise foi interrompida por falta de atualização dentro do prazo.",
        },
      });
      return { released: true };
    }

    throw new HttpsError("invalid-argument", "action inválida. Use remove, reorder, repair ou releaseStale.");
  },
);

export const processAnaliseJob = onDocumentCreated(
  {
    document: `${COLLECTION}/{solicitacaoId}/analiseJobs/{jobId}`,
    region: "southamerica-east1",
    timeoutSeconds: 540,
    memory: "1GiB",
    secrets: [openaiApiKey],
  },
  async (event) => {
    const apiKey =
      openaiApiKey.value()?.trim() || process.env.OPENAI_API_KEY?.trim() || "";
    if (!apiKey) {
      const failure = getMissingApiKeyFailure();
      console.error(failure.message);
      const solicitacaoId = String(event.params.solicitacaoId ?? "");
      const jobId = String(event.params.jobId ?? "");
      if (solicitacaoId && jobId) {
        const jobRef = db.collection(COLLECTION).doc(solicitacaoId).collection("analiseJobs").doc(jobId);
        const solicitacaoRef = db.collection(COLLECTION).doc(solicitacaoId);
        await finalizeAnalysisJob({
          jobRef,
          solicitacaoRef,
          jobId,
          state: "failed",
          progress: 0,
          error: { code: failure.code, message: failure.message },
          failure: classifyAnalysisError(failure),
        });
      }
      return;
    }

    const solicitacaoId = String(event.params.solicitacaoId ?? "");
    const jobId = String(event.params.jobId ?? "");
    if (!solicitacaoId || !jobId) return;

    applyOpenAiRuntimeParams();
    await runAnaliseJob({
      solicitacaoId,
      jobId,
      apiKey,
      collection: COLLECTION,
    });
  },
);

export const watchdogAnaliseJobs = onSchedule(
  { schedule: "every 1 minutes", region: "southamerica-east1", memory: "256MiB" },
  async () => {
    const firestore = getFirestore();
    const activeStates = ["uploaded", "queued", "extracting", "analyzing", "generating_report", "retry_waiting", "continuation_waiting"];
    const pageSize = 50;
    let cursor: QueryDocumentSnapshot | undefined;
    let hasMore = true;
    const now = Date.now();

    while (hasMore) {
      let query = firestore.collectionGroup("analiseJobs")
        .where("state", "in", activeStates)
        .orderBy("__name__")
        .limit(pageSize) as Query;
      if (cursor) query = query.startAfter(cursor);
      const snapshot = await query.get();
      hasMore = snapshot.size === pageSize;
      cursor = snapshot.docs.at(-1);

      for (const jobSnapshot of snapshot.docs) {
        const data = jobSnapshot.data();
        const jobRef = jobSnapshot.ref;
        const solicitacaoRef = jobRef.parent.parent;
        if (!solicitacaoRef) continue;
        const heartbeatAt = data.heartbeatAt?.toMillis?.() ?? data.updatedAt?.toMillis?.() ?? 0;
        const deadlineAt = data.deadlineAt?.toMillis?.() ?? 0;
        if (!isJobStale(String(data.state), heartbeatAt, now) && (!deadlineAt || deadlineAt > now)) continue;
        const reason = deadlineAt && deadlineAt <= now ? "deadline_exceeded" : "heartbeat_timeout";
        await finalizeAnalysisJob({
          jobRef,
          solicitacaoRef,
          jobId: jobRef.id,
          state: "stale",
          progress: 0,
          error: {
            code: "job_stale",
            message: "A análise foi interrompida por falta de atualização dentro do prazo.",
          },
          resultFields: { staleReason: reason },
        });
      }
    }

    let orphanCursor: QueryDocumentSnapshot | undefined;
    let orphanHasMore = true;
    while (orphanHasMore) {
      let orphanQuery = firestore.collection(COLLECTION)
        .where("activeAnaliseJobId", "!=", null)
        .limit(pageSize) as Query;
      if (orphanCursor) orphanQuery = orphanQuery.startAfter(orphanCursor);
      const snapshot = await orphanQuery.get();
      orphanHasMore = snapshot.size === pageSize;
      orphanCursor = snapshot.docs.at(-1);
      for (const solicitationSnapshot of snapshot.docs) {
        const data = solicitationSnapshot.data();
        const activeJobId = typeof data.activeAnaliseJobId === "string" ? data.activeAnaliseJobId : "";
        if (!activeJobId || !activeStates.includes(String(data.analiseJobStatus))) continue;
        const jobRef = solicitationSnapshot.ref.collection("analiseJobs").doc(activeJobId);
        const jobSnapshot = await jobRef.get();
        if (jobSnapshot.exists && activeStates.includes(String(jobSnapshot.data()?.state))) continue;
        await firestore.runTransaction(async (transaction) => {
          const current = await transaction.get(solicitationSnapshot.ref);
          if (current.data()?.activeAnaliseJobId !== activeJobId) return;
          transaction.update(solicitationSnapshot.ref, {
            activeAnaliseJobId: null,
            analiseJobStatus: "stale",
            analiseJobProgress: 0,
            analiseErroCodigo: "job_missing",
            analiseErroMensagem: "A execução anterior não foi encontrada e foi encerrada.",
            updatedAt: FieldValue.serverTimestamp(),
          });
        });
      }
    }
  },
);

export const continueAnaliseJob = onDocumentUpdated(
  {
    document: `${COLLECTION}/{solicitacaoId}/analiseJobs/{jobId}`,
    region: "southamerica-east1",
    timeoutSeconds: 540,
    memory: "1GiB",
    secrets: [openaiApiKey],
  },
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after) return;
    if (before.continuation?.requested || !after.continuation?.requested) return;
    if (after.state !== "continuation_waiting" && after.state !== "queued") return;
    const now = Date.now();
    const deadlineAt = after.deadlineAt?.toMillis?.() ?? 0;
    const solicitacaoId = String(event.params.solicitacaoId ?? "");
    const jobId = String(event.params.jobId ?? "");
    if (!solicitacaoId || !jobId) return;
    const continuationRef = db.collection(COLLECTION).doc(solicitacaoId).collection("analiseJobs").doc(jobId);
    const solicitacaoRef = db.collection(COLLECTION).doc(solicitacaoId);
    const halt = resolveContinuationHalt({
      stale: isJobStale(
        "continuation_waiting",
        after.heartbeatAt?.toMillis?.() ?? after.updatedAt?.toMillis?.() ?? now,
        now,
      ),
      deadlineExceeded: Boolean(deadlineAt && deadlineAt <= now),
      canContinue: canContinueJob({
        continuationCount: Number(after.continuationCount ?? 0),
        maxContinuations: Number(after.maxContinuations ?? JOB_LIMITS.maxContinuations),
        deadlineAtMs: deadlineAt || now,
        providerCallCount: Number(after.providerCallCount ?? 0),
        maxProviderCalls: Number(after.maxProviderCalls ?? JOB_LIMITS.maxProviderCalls),
        retryable: after.retryable !== false,
      }),
    });
    if (halt) {
      await finalizeAnalysisJob({
        jobRef: continuationRef,
        solicitacaoRef,
        jobId,
        state: halt.state,
        progress: 0,
        error: { code: halt.code, message: halt.message },
      });
      return;
    }
    const claimId = `${jobId}:${Date.now()}`;
    let claimed = false;
    await db.runTransaction(async (transaction) => {
      const [current, solicitacaoSnapshot] = await Promise.all([
        transaction.get(continuationRef),
        transaction.get(db.collection(COLLECTION).doc(solicitacaoId)),
      ]);
      const data = current.data() ?? {};
      const solicitacao = solicitacaoSnapshot.data() ?? {};
      const continuation = data.continuation as { requested?: boolean; claimId?: string } | undefined;
      const continuationCount = Number(data.continuationCount ?? 0);
      const maxContinuations = Number(data.maxContinuations ?? JOB_LIMITS.maxContinuations);
      const providerCallCount = Number(data.providerCallCount ?? 0);
      const maxProviderCalls = Number(data.maxProviderCalls ?? JOB_LIMITS.maxProviderCalls);
      const deadlineAtMs = data.deadlineAt?.toMillis?.() ?? 0;
      if (
        !current.exists ||
        solicitacao.activeAnaliseJobId !== jobId ||
        continuation?.claimId ||
        !shouldClaimContinuation(undefined, { requested: continuation?.requested, claimId: claimId }) ||
        !canContinueJob({ continuationCount, maxContinuations, deadlineAtMs, providerCallCount, maxProviderCalls, retryable: data.retryable !== false })
      ) return;
      transaction.update(continuationRef, {
        state: "analyzing",
        phase: "continuation",
        "continuation.claimId": claimId,
        continuationCount: FieldValue.increment(1),
        updatedAt: FieldValue.serverTimestamp(),
        heartbeatAt: FieldValue.serverTimestamp(),
      });
      claimed = true;
    });
    if (!claimed) return;

    const apiKey =
      openaiApiKey.value()?.trim() || process.env.OPENAI_API_KEY?.trim() || "";
    if (!apiKey) {
      const failure = getMissingApiKeyFailure();
      console.error(failure.message);
      await finalizeAnalysisJob({
        jobRef: continuationRef,
        solicitacaoRef: db.collection(COLLECTION).doc(solicitacaoId),
        jobId,
        state: "failed",
        progress: 0,
        error: { code: failure.code, message: failure.message },
        failure: classifyAnalysisError(failure),
      });
      return;
    }

    applyOpenAiRuntimeParams();
    await runAnaliseJob({
      solicitacaoId,
      jobId,
      apiKey,
      collection: COLLECTION,
    });
  },
);

interface ComplementoPayload {
  item: string;
  texto: string;
}

function parseComplementos(value: unknown): ComplementoPayload[] {
  if (!Array.isArray(value)) return [];

  return value
    .map((entry) => {
      if (!entry || typeof entry !== "object") return null;
      const raw = entry as Record<string, unknown>;
      const item = String(raw.item ?? "").trim().toUpperCase();
      const texto = String(raw.texto ?? "").trim();
      if (!item || !texto) return null;
      return { item, texto };
    })
    .filter((entry): entry is ComplementoPayload => entry !== null);
}

function mapComplementosComDescricao(
  complementos: ComplementoPayload[],
  tipo: TipoRelatorio,
): ComplementoInput[] {
  const requisitos = getRequisitosParaTipo(tipo);
  const descricaoPorId = new Map(
    requisitos.map((req) => [req.id, req.descricao]),
  );

  return complementos.map((c) => ({
    item: c.item,
    texto: c.texto,
    descricao: descricaoPorId.get(c.item) ?? c.item.replace(/_/g, " "),
  }));
}

export const formatarRelatorioComplementos = onCall(
  {
    region: "southamerica-east1",
    timeoutSeconds: 300,
    memory: "512MiB",
    secrets: [openaiApiKey],
  },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Autenticação obrigatória.");
    }
    await assertPodeEscrever(request);

    const solicitacaoId = String(request.data?.solicitacaoId ?? "").trim();
    if (!solicitacaoId) {
      throw new HttpsError("invalid-argument", "solicitacaoId é obrigatório.");
    }

    const complementos = parseComplementos(request.data?.complementosChecklist);
    if (complementos.length === 0) {
      throw new HttpsError(
        "invalid-argument",
        "Informe ao menos um complemento com texto.",
      );
    }

    const apiKey =
      openaiApiKey.value()?.trim() || process.env.OPENAI_API_KEY?.trim() || "";
    if (!apiKey) {
      throw new HttpsError(
        "failed-precondition",
        "OPENAI_API_KEY não configurada.",
      );
    }
    applyOpenAiRuntimeParams();
    initOpenAI(apiKey);

    const docRef = db.collection(COLLECTION).doc(solicitacaoId);
    const snapshot = await docRef.get();
    if (!snapshot.exists) {
      throw new HttpsError("not-found", "Solicitação não encontrada.");
    }

    const data = snapshot.data()!;
    const checklistAnterior =
      typeof data.checklistConformidade === "string"
        ? data.checklistConformidade
        : "[]";
    const parecerAnterior =
      typeof data.parecerTecnico === "string" ? data.parecerTecnico : "";

    if (!checklistAnterior || checklistAnterior === "[]") {
      throw new HttpsError(
        "failed-precondition",
        "A solicitação precisa de uma análise prévia antes de complementar.",
      );
    }

    let tipoBase: TipoRelatorio;
    if (isValidTipo(data.tipoRelatorio)) {
      tipoBase = data.tipoRelatorio;
    } else {
      tipoBase = "pit";
    }

    const tipoConfig = getTipoProjetoConfig(tipoBase);
    const requisitosFormatados = listarRequisitosFormatados(tipoBase);
    const tiposProjetoNome = tipoConfig?.nome ?? tipoBase;

    const dadosForm: DadosFormulario = {
      titulo: data.titulo ?? "",
      tipoObra: data.tipoObra ?? "",
      localizacao: data.localizacao ?? "",
      descricao: data.descricao ?? "",
      concessionariaId: data.concessionariaId ? String(data.concessionariaId) : null,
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

    const complementosEnriquecidos = mapComplementosComDescricao(
      complementos,
      tipoBase,
    );

    const systemPrompt = buildComplementacaoSystemPrompt();
    const complementacaoPrompt = buildComplementacaoPrompt(
      dadosForm,
      tiposProjetoNome,
      requisitosFormatados,
      checklistAnterior,
      parecerAnterior,
      complementosEnriquecidos,
    );

    const parts: InputPart[] = [
      buildTextInput(systemPrompt),
      buildTextInput(complementacaoPrompt),
    ];

    console.log(
      `Formatando relatório com ${complementos.length} complemento(s) para ${solicitacaoId}`,
    );

    const result = await withRetry(
      () => analyze(parts, {
        maxOutputTokens: 12000,
        temperature: 0.1,
        jsonMode: true,
      }),
      {
        maxAttempts: OPENAI_RETRY_MAX_ATTEMPTS,
        baseDelayMs: OPENAI_RETRY_BASE_DELAY_MS,
        isRetryable: isLikelyRateLimitError,
      },
    );

    const { checklist, parecerTecnico } = parseAIResponse(result.content);
    const complementosSerializados = JSON.stringify(complementos);
    const evidenceVerification = verificarEvidencias(checklist);
    const versoesRef = docRef.collection("analiseVersoes");
    const versaoAnterior = typeof data.analiseVersaoAtual === "number" ? data.analiseVersaoAtual : 0;
    if (data.relatorioIA || data.checklistConformidade || data.parecerTecnico) {
      const versaoArquivada = versaoAnterior > 0 ? versaoAnterior : 1;
      await versoesRef.doc(`v${versaoArquivada}`).set(sanitizeForFirestore({
        solicitacaoId,
        versao: versaoArquivada,
        relatorioIA: data.relatorioIA ?? null,
        checklistConformidade: data.checklistConformidade ?? null,
        parecerTecnico: data.parecerTecnico ?? null,
        arquivadoEm: FieldValue.serverTimestamp(),
      }), { merge: true });
    }
    const versaoAtual = versaoAnterior > 0 ? versaoAnterior + 1 : 1;
    await versoesRef.doc(`v${versaoAtual}`).set(sanitizeForFirestore({
      solicitacaoId,
      versao: versaoAtual,
      relatorioIA: result.content,
      checklistConformidade: JSON.stringify(checklist),
      parecerTecnico,
      evidenceVerification,
      createdAt: FieldValue.serverTimestamp(),
    }));

    await docRef.update(sanitizeForFirestore({
      status: "em_analise",
      checklistConformidade: JSON.stringify(checklist),
      parecerTecnico,
      complementosChecklist: complementosSerializados,
      relatorioIA: result.content,
      analiseVersaoAtual: versaoAtual,
      evidenceVerification,
      analisadoPorIA: true,
      analisadoEm: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    }));

    const updatedSnap = await docRef.get();
    const updatedData = updatedSnap.data()!;

    return {
      id: solicitacaoId,
      ...updatedData,
      arquivos: Array.isArray(updatedData.arquivos) ? updatedData.arquivos : [],
      createdAt: updatedData.createdAt?.toDate?.()?.toISOString() ?? null,
      updatedAt: updatedData.updatedAt?.toDate?.()?.toISOString() ?? null,
      analisadoEm: updatedData.analisadoEm?.toDate?.()?.toISOString() ?? null,
    };
  },
);

/** Bucket em us-east1 — trigger na mesma região (não usar southamerica-east1). */
export const reindexSolicitacaoDocumentos = onCall(
  {
    region: "southamerica-east1",
    timeoutSeconds: 540,
    memory: "1GiB",
  },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError("unauthenticated", "Autenticação obrigatória.");
    }
    await assertPodeEscrever(request);
    const solicitacaoId = request.data?.solicitacaoId;
    if (typeof solicitacaoId !== "string" || !solicitacaoId.trim()) {
      throw new HttpsError("invalid-argument", "Informe solicitacaoId.");
    }
    return reindexSolicitacaoDocumentosCore({ db, solicitacaoId: solicitacaoId.trim() });
  },
);

export const onSolicitacaoArquivosMetaUpdated = onDocumentUpdated(
  {
    document: `${COLLECTION}/{solicitacaoId}`,
    region: "southamerica-east1",
    timeoutSeconds: 120,
    memory: "512MiB",
  },
  async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!after) return;
    const beforeMeta = JSON.stringify(before?.arquivosMeta ?? null);
    const afterMeta = JSON.stringify(after.arquivosMeta ?? null);
    if (beforeMeta === afterMeta) return;
    await reindexSolicitacaoDocumentosCore({ db, solicitacaoId: event.params.solicitacaoId });
  },
);

export const preprocessSolicitacaoDocument = onObjectFinalized(
  {
    bucket: "rerond-c747b.firebasestorage.app",
    region: "us-east1",
    timeoutSeconds: 300,
    memory: "1GiB",
  },
  async (event) => {
    const storagePath = event.data.name;
    const bucketName = event.data.bucket;
    if (!storagePath || !bucketName) return;
    const sizeBytes = Number(event.data.size ?? 0);
    await preprocessSolicitacaoStorageObject({ storagePath, bucketName, sizeBytes });
  },
);

export const adminPlatformMembro = onCall(
  {
    region: "southamerica-east1",
    timeoutSeconds: 60,
    memory: "256MiB",
  },
  async (request) => handleAdminPlatformMembro(request),
);

export const listSolicitacoesLeve = onCall(
  {
    region: "southamerica-east1",
    timeoutSeconds: 60,
    memory: "256MiB",
  },
  async (request) => handleListSolicitacoesLeve(request),
);
