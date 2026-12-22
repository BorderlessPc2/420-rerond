"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.listSolicitacoesLeve = exports.adminPlatformMembro = exports.preprocessSolicitacaoDocument = exports.onSolicitacaoArquivosMetaUpdated = exports.reindexSolicitacaoDocumentos = exports.formatarRelatorioComplementos = exports.continueAnaliseJob = exports.watchdogAnaliseJobs = exports.processAnaliseJob = exports.gerenciarFilaAnalise = exports.analisarSolicitacao = void 0;
const app_1 = require("firebase-admin/app");
const firestore_1 = require("firebase-admin/firestore");
const storage_1 = require("firebase-admin/storage");
const https_1 = require("firebase-functions/v2/https");
const firestore_2 = require("firebase-functions/v2/firestore");
const scheduler_1 = require("firebase-functions/v2/scheduler");
const storage_2 = require("firebase-functions/v2/storage");
const solicitacaoDocumentPreprocess_1 = require("./services/solicitacaoDocumentPreprocess");
const reindexSolicitacaoDocumentos_1 = require("./services/reindexSolicitacaoDocumentos");
const params_1 = require("firebase-functions/params");
const platformMembros_1 = require("./platformMembros");
const solicitacoesLista_1 = require("./solicitacoesLista");
const openaiService_1 = require("./services/openaiService");
const normasService_1 = require("./services/normasService");
const prompts_1 = require("./config/prompts");
const normasService_2 = require("./services/normasService");
const analiseJobProcessor_1 = require("./services/analiseJobProcessor");
const analysisJobFinalizers_1 = require("./services/analysisJobFinalizers");
const analiseQueueService_1 = require("./services/analiseQueueService");
const analysisPolicy_1 = require("./services/analysisPolicy");
const evidenceVerifier_1 = require("./services/pipeline/evidenceVerifier");
const documentPriority_1 = require("./services/pipeline/documentPriority");
const firestoreSanitizer_1 = require("./services/firestoreSanitizer");
const pipeline_1 = require("./services/pipeline");
const jobGuards_1 = require("./services/jobGuards");
const MAX_PDFS_PROJETO = 18;
const MAX_PDF_SIZE_BYTES = 35 * 1024 * 1024;
const app = (0, app_1.initializeApp)();
const db = (0, firestore_1.getFirestore)(app);
const storage = (0, storage_1.getStorage)(app);
const openaiApiKey = (0, params_1.defineSecret)("OPENAI_API_KEY");
const openaiModel = (0, params_1.defineString)("OPENAI_MODEL", {
    default: "gpt-4.1",
    description: "Modelo OpenAI para análises (recomendado: gpt-4.1, janela ampla).",
});
/** Garante OPENAI_MODEL nas Functions a partir do parâmetro deployado (evita gpt-4o legado). */
function applyOpenAiRuntimeParams() {
    const model = openaiModel.value()?.trim();
    if (model)
        process.env.OPENAI_MODEL = model;
}
const COLLECTION = process.env.FIRESTORE_SOLICITACOES_COLLECTION?.trim() || "solicitacoes";
const VALID_TIPOS = ["pit", "obra_per", "obra_nao_per"];
function isValidTipo(value) {
    return typeof value === "string" && VALID_TIPOS.includes(value);
}
const DEFAULT_ESCOPO_ANALISE = {
    incluirDadosFormulario: true,
    incluirDocumentosProjeto: true,
    gerarChecklistConformidade: true,
    gerarParecerTecnico: true,
};
const OPENAI_RETRY_MAX_ATTEMPTS = 6;
const OPENAI_RETRY_BASE_DELAY_MS = 2500;
function parseEscopoAnalise(value) {
    if (!value || typeof value !== "object") {
        return DEFAULT_ESCOPO_ANALISE;
    }
    const raw = value;
    const escopo = {
        incluirDadosFormulario: typeof raw.incluirDadosFormulario === "boolean"
            ? raw.incluirDadosFormulario
            : DEFAULT_ESCOPO_ANALISE.incluirDadosFormulario,
        incluirDocumentosProjeto: typeof raw.incluirDocumentosProjeto === "boolean"
            ? raw.incluirDocumentosProjeto
            : DEFAULT_ESCOPO_ANALISE.incluirDocumentosProjeto,
        gerarChecklistConformidade: typeof raw.gerarChecklistConformidade === "boolean"
            ? raw.gerarChecklistConformidade
            : DEFAULT_ESCOPO_ANALISE.gerarChecklistConformidade,
        gerarParecerTecnico: typeof raw.gerarParecerTecnico === "boolean"
            ? raw.gerarParecerTecnico
            : DEFAULT_ESCOPO_ANALISE.gerarParecerTecnico,
    };
    if (!escopo.incluirDadosFormulario && !escopo.incluirDocumentosProjeto) {
        throw new https_1.HttpsError("invalid-argument", "Selecione ao menos uma fonte de dados para análise.");
    }
    if (!escopo.gerarChecklistConformidade && !escopo.gerarParecerTecnico) {
        throw new https_1.HttpsError("invalid-argument", "Selecione ao menos uma saída de relatório para geração.");
    }
    return escopo;
}
async function downloadStorageFile(url) {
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
function extractFilenameFromUrl(url) {
    try {
        const decoded = decodeURIComponent(url);
        const segments = decoded.split("/");
        const last = segments[segments.length - 1]?.split("?")[0];
        return last || "documento.pdf";
    }
    catch {
        return "documento.pdf";
    }
}
function stripMarkdownFence(raw) {
    let cleaned = raw.trim();
    if (cleaned.startsWith("```json")) {
        cleaned = cleaned.slice(7);
    }
    else if (cleaned.startsWith("```")) {
        cleaned = cleaned.slice(3);
    }
    if (cleaned.endsWith("```")) {
        cleaned = cleaned.slice(0, -3);
    }
    return cleaned.trim();
}
function extractJsonCandidates(raw) {
    const candidates = new Set();
    const trimmed = raw.trim();
    if (trimmed)
        candidates.add(trimmed);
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
function mapParsedAIResponse(parsed) {
    const dadosExtraidos = parsed.dadosExtraidos && typeof parsed.dadosExtraidos === "object"
        ? parsed.dadosExtraidos
        : null;
    const conferenciaInputs = Array.isArray(parsed.conferenciaInputs)
        ? parsed.conferenciaInputs
        : [];
    return {
        checklist: Array.isArray(parsed.checklist) ? parsed.checklist : [],
        parecerTecnico: typeof parsed.parecerTecnico === "string"
            ? parsed.parecerTecnico
            : "Parecer não gerado.",
        dadosExtraidos,
        conferenciaInputs,
    };
}
function parseAIResponse(raw) {
    const candidates = extractJsonCandidates(raw);
    for (const candidate of candidates) {
        try {
            const parsed = JSON.parse(candidate);
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
                continue;
            }
            return mapParsedAIResponse(parsed);
        }
        catch {
            // tenta próximo candidato
        }
    }
    const preview = raw.trim().slice(0, 160).replace(/\s+/g, " ");
    console.error("Resposta da IA não é JSON válido. Prévia:", preview);
    throw new https_1.HttpsError("internal", "A IA retornou texto em vez de JSON estruturado. Tente novamente; se persistir, reduza a quantidade de PDFs ou desmarque documentos extras no escopo da análise.");
}
function parseArquivosMeta(value) {
    if (!Array.isArray(value))
        return [];
    return value
        .filter((item) => item && typeof item === "object")
        .map((item) => {
        const raw = item;
        return {
            url: String(raw.url ?? ""),
            nome: String(raw.nome ?? ""),
            tipoDocumento: raw.tipoDocumento ? String(raw.tipoDocumento) : "desconhecido",
        };
    })
        .filter((item) => item.url);
}
function buildDocumentoProjetoLabel(filename, arquivosMeta, url) {
    const meta = arquivosMeta.find((m) => m.url === url || m.nome === filename);
    const tipo = meta?.tipoDocumento ?? "desconhecido";
    const nome = meta?.nome ?? filename;
    return `[DOCUMENTO DO PROJETO: tipoDocumento=${tipo}; arquivo=${nome}]`;
}
function aplicarLimitesPdf(pdfBuffers) {
    const selected = (0, documentPriority_1.selectDocumentosPorPrioridade)(pdfBuffers.map((pdf) => ({
        ...pdf,
        sizeBytes: pdf.buffer.length,
    })), { maxCount: MAX_PDFS_PROJETO, maxBytesPerFile: MAX_PDF_SIZE_BYTES });
    return {
        incluidos: selected.incluidos.map(({ sizeBytes: _s, ...rest }) => rest),
        omitidos: selected.omitidos.map((o) => o.motivo),
    };
}
async function inferTipoRelatorio(pdfBuffers) {
    const parts = [];
    for (const pdf of pdfBuffers.slice(0, 2)) {
        parts.push((0, openaiService_1.buildFileInput)(pdf.filename, pdf.buffer));
    }
    parts.push((0, openaiService_1.buildTextInput)((0, prompts_1.buildInferTipoPrompt)()));
    const result = await (0, pipeline_1.withRetry)(() => (0, openaiService_1.analyze)(parts, {
        maxOutputTokens: 50,
        temperature: 0,
    }), {
        maxAttempts: OPENAI_RETRY_MAX_ATTEMPTS,
        baseDelayMs: OPENAI_RETRY_BASE_DELAY_MS,
        isRetryable: pipeline_1.isLikelyRateLimitError,
    });
    const inferred = result.content.trim().toLowerCase();
    if (isValidTipo(inferred))
        return inferred;
    if (inferred.includes("pit"))
        return "pit";
    if (inferred.includes("nao_per") || inferred.includes("não_per"))
        return "obra_nao_per";
    if (inferred.includes("per"))
        return "obra_per";
    return "pit";
}
exports.analisarSolicitacao = (0, https_1.onCall)({
    region: "southamerica-east1",
    timeoutSeconds: 60,
    memory: "256MiB",
}, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError("unauthenticated", "Autenticação obrigatória.");
    }
    await (0, platformMembros_1.assertPodeEscrever)(request);
    const solicitacaoId = String(request.data?.solicitacaoId ?? "").trim();
    if (!solicitacaoId) {
        throw new https_1.HttpsError("invalid-argument", "solicitacaoId é obrigatório.");
    }
    const promptCustomizadoRaw = request.data?.promptCustomizado;
    const promptCustomizado = typeof promptCustomizadoRaw === "string" && promptCustomizadoRaw.trim()
        ? promptCustomizadoRaw.trim()
        : undefined;
    const tiposProjetoPraCompararRaw = Array.isArray(request.data?.tiposProjetoPraComparar)
        ? request.data.tiposProjetoPraComparar
        : [];
    const tiposProjetoPraComparar = tiposProjetoPraCompararRaw
        .map((item) => String(item).trim().toLowerCase())
        .filter((item) => isValidTipo(item));
    const escopoAnalise = parseEscopoAnalise(request.data?.escopoAnalise);
    const docRef = db.collection(COLLECTION).doc(solicitacaoId);
    const snapshot = await docRef.get();
    if (!snapshot.exists) {
        throw new https_1.HttpsError("not-found", "Solicitação não encontrada.");
    }
    const data = snapshot.data();
    const retryBlockedUntil = data.retryBlockedUntil?.toMillis?.() ?? 0;
    if (retryBlockedUntil > Date.now()) {
        throw new https_1.HttpsError("failed-precondition", `Aguarde ${Math.ceil((retryBlockedUntil - Date.now()) / 1000)} segundos antes de tentar novamente.`);
    }
    const typeError = (0, jobGuards_1.validateAnalysisType)(typeof data.tipoAnaliseId === "string" ? data.tipoAnaliseId : "", escopoAnalise.incluirDocumentosProjeto && Array.isArray(data.arquivos) && data.arquivos.length > 0);
    if (typeError) {
        throw new https_1.HttpsError("failed-precondition", typeError.message);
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
        const job = jobSnap.exists ? jobSnap.data() : null;
        const heartbeatAt = job?.heartbeatAt?.toMillis?.() ?? job?.updatedAt?.toMillis?.()
            ?? data.heartbeatAt?.toMillis?.() ?? data.updatedAt?.toMillis?.() ?? 0;
        const deadlineAt = job?.deadlineAt?.toMillis?.() ?? data.deadlineAt?.toMillis?.() ?? 0;
        const statusForStale = job?.state ? String(job.state) : activeJobStatus;
        if (!(0, analysisPolicy_1.isJobStale)(statusForStale, heartbeatAt) && (!deadlineAt || deadlineAt > Date.now())) {
            return { jobId: activeJobId, solicitacaoId, reused: true };
        }
    }
    const titulo = typeof data.titulo === "string" ? data.titulo : "";
    let outcome;
    try {
        outcome = await (0, analiseQueueService_1.enqueueOrStartAnalise)({
            db,
            collection: COLLECTION,
            solicitacaoId,
            userId: request.auth.uid,
            titulo,
            promptCustomizado,
            tiposProjetoPraComparar,
            escopoAnalise,
            solicitacaoHasActiveJob: false,
            activeJobId: null,
        });
    }
    catch (error) {
        console.error("enqueueOrStartAnalise failed", { solicitacaoId, error });
        const message = error instanceof Error ? error.message : "Falha ao enfileirar ou iniciar a análise.";
        throw new https_1.HttpsError("internal", message);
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
});
exports.gerenciarFilaAnalise = (0, https_1.onCall)({
    region: "southamerica-east1",
    timeoutSeconds: 30,
    memory: "256MiB",
}, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError("unauthenticated", "Autenticação obrigatória.");
    }
    await (0, platformMembros_1.assertPodeEscrever)(request);
    const action = String(request.data?.action ?? "").trim();
    const userId = request.auth.uid;
    if (action === "remove") {
        const queueItemId = String(request.data?.queueItemId ?? "").trim();
        if (!queueItemId) {
            throw new https_1.HttpsError("invalid-argument", "queueItemId é obrigatório.");
        }
        await (0, analiseQueueService_1.removeFromQueue)(userId, queueItemId);
        return { ok: true };
    }
    if (action === "reorder") {
        const queueItemIds = Array.isArray(request.data?.queueItemIds)
            ? request.data.queueItemIds.map((item) => String(item).trim()).filter(Boolean)
            : [];
        if (queueItemIds.length === 0) {
            throw new https_1.HttpsError("invalid-argument", "queueItemIds é obrigatório.");
        }
        await (0, analiseQueueService_1.reorderQueue)(userId, queueItemIds);
        return { ok: true };
    }
    if (action === "repair") {
        const collection = COLLECTION;
        await (0, analiseQueueService_1.ensureQueueProgress)({ db, collection, userId });
        return { ok: true };
    }
    if (action === "releaseStale") {
        const solicitacaoId = String(request.data?.solicitacaoId ?? "").trim();
        if (!solicitacaoId) {
            throw new https_1.HttpsError("invalid-argument", "solicitacaoId é obrigatório.");
        }
        const solicitacaoRef = db.collection(COLLECTION).doc(solicitacaoId);
        const solicitacaoSnap = await solicitacaoRef.get();
        if (!solicitacaoSnap.exists) {
            throw new https_1.HttpsError("not-found", "Solicitação não encontrada.");
        }
        const sol = solicitacaoSnap.data();
        const jobId = String(request.data?.jobId ?? sol.activeAnaliseJobId ?? "").trim();
        if (!jobId)
            return { released: false };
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
                await solicitacaoRef.set({
                    activeAnaliseJobId: null,
                    analiseJobStatus: "stale",
                    analiseJobProgress: 0,
                    analiseErroCodigo: "job_missing",
                    analiseErroMensagem: "A execução anterior não foi encontrada e foi encerrada.",
                    updatedAt: firestore_1.FieldValue.serverTimestamp(),
                }, { merge: true });
                return { released: true };
            }
            return { released: false };
        }
        const job = jobSnap.data();
        const state = String(job.state ?? "");
        const heartbeatAt = job.heartbeatAt?.toMillis?.() ?? job.updatedAt?.toMillis?.() ?? 0;
        const deadlineAt = job.deadlineAt?.toMillis?.() ?? 0;
        const staleByPolicy = (0, analysisPolicy_1.isJobStale)(state, heartbeatAt) || (deadlineAt > 0 && deadlineAt <= Date.now());
        const force = request.data?.force === true;
        if (!staleByPolicy && !force)
            return { released: false };
        if (!activeStates.has(state) && !force)
            return { released: false };
        await (0, analysisJobFinalizers_1.finalizeAnalysisJob)({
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
    throw new https_1.HttpsError("invalid-argument", "action inválida. Use remove, reorder, repair ou releaseStale.");
});
exports.processAnaliseJob = (0, firestore_2.onDocumentCreated)({
    document: `${COLLECTION}/{solicitacaoId}/analiseJobs/{jobId}`,
    region: "southamerica-east1",
    timeoutSeconds: 540,
    memory: "1GiB",
    secrets: [openaiApiKey],
}, async (event) => {
    const apiKey = openaiApiKey.value()?.trim() || process.env.OPENAI_API_KEY?.trim() || "";
    if (!apiKey) {
        const failure = (0, jobGuards_1.getMissingApiKeyFailure)();
        console.error(failure.message);
        const solicitacaoId = String(event.params.solicitacaoId ?? "");
        const jobId = String(event.params.jobId ?? "");
        if (solicitacaoId && jobId) {
            const jobRef = db.collection(COLLECTION).doc(solicitacaoId).collection("analiseJobs").doc(jobId);
            const solicitacaoRef = db.collection(COLLECTION).doc(solicitacaoId);
            await (0, analysisJobFinalizers_1.finalizeAnalysisJob)({
                jobRef,
                solicitacaoRef,
                jobId,
                state: "failed",
                progress: 0,
                error: { code: failure.code, message: failure.message },
                failure: (0, analysisPolicy_1.classifyAnalysisError)(failure),
            });
        }
        return;
    }
    const solicitacaoId = String(event.params.solicitacaoId ?? "");
    const jobId = String(event.params.jobId ?? "");
    if (!solicitacaoId || !jobId)
        return;
    applyOpenAiRuntimeParams();
    await (0, analiseJobProcessor_1.runAnaliseJob)({
        solicitacaoId,
        jobId,
        apiKey,
        collection: COLLECTION,
    });
});
exports.watchdogAnaliseJobs = (0, scheduler_1.onSchedule)({ schedule: "every 1 minutes", region: "southamerica-east1", memory: "256MiB" }, async () => {
    const firestore = (0, firestore_1.getFirestore)();
    const activeStates = ["uploaded", "queued", "extracting", "analyzing", "generating_report", "retry_waiting", "continuation_waiting"];
    const pageSize = 50;
    let cursor;
    let hasMore = true;
    const now = Date.now();
    while (hasMore) {
        let query = firestore.collectionGroup("analiseJobs")
            .where("state", "in", activeStates)
            .orderBy("__name__")
            .limit(pageSize);
        if (cursor)
            query = query.startAfter(cursor);
        const snapshot = await query.get();
        hasMore = snapshot.size === pageSize;
        cursor = snapshot.docs.at(-1);
        for (const jobSnapshot of snapshot.docs) {
            const data = jobSnapshot.data();
            const jobRef = jobSnapshot.ref;
            const solicitacaoRef = jobRef.parent.parent;
            if (!solicitacaoRef)
                continue;
            const heartbeatAt = data.heartbeatAt?.toMillis?.() ?? data.updatedAt?.toMillis?.() ?? 0;
            const deadlineAt = data.deadlineAt?.toMillis?.() ?? 0;
            if (!(0, analysisPolicy_1.isJobStale)(String(data.state), heartbeatAt, now) && (!deadlineAt || deadlineAt > now))
                continue;
            const reason = deadlineAt && deadlineAt <= now ? "deadline_exceeded" : "heartbeat_timeout";
            await (0, analysisJobFinalizers_1.finalizeAnalysisJob)({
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
    let orphanCursor;
    let orphanHasMore = true;
    while (orphanHasMore) {
        let orphanQuery = firestore.collection(COLLECTION)
            .where("activeAnaliseJobId", "!=", null)
            .limit(pageSize);
        if (orphanCursor)
            orphanQuery = orphanQuery.startAfter(orphanCursor);
        const snapshot = await orphanQuery.get();
        orphanHasMore = snapshot.size === pageSize;
        orphanCursor = snapshot.docs.at(-1);
        for (const solicitationSnapshot of snapshot.docs) {
            const data = solicitationSnapshot.data();
            const activeJobId = typeof data.activeAnaliseJobId === "string" ? data.activeAnaliseJobId : "";
            if (!activeJobId || !activeStates.includes(String(data.analiseJobStatus)))
                continue;
            const jobRef = solicitationSnapshot.ref.collection("analiseJobs").doc(activeJobId);
            const jobSnapshot = await jobRef.get();
            if (jobSnapshot.exists && activeStates.includes(String(jobSnapshot.data()?.state)))
                continue;
            await firestore.runTransaction(async (transaction) => {
                const current = await transaction.get(solicitationSnapshot.ref);
                if (current.data()?.activeAnaliseJobId !== activeJobId)
                    return;
                transaction.update(solicitationSnapshot.ref, {
                    activeAnaliseJobId: null,
                    analiseJobStatus: "stale",
                    analiseJobProgress: 0,
                    analiseErroCodigo: "job_missing",
                    analiseErroMensagem: "A execução anterior não foi encontrada e foi encerrada.",
                    updatedAt: firestore_1.FieldValue.serverTimestamp(),
                });
            });
        }
    }
});
exports.continueAnaliseJob = (0, firestore_2.onDocumentUpdated)({
    document: `${COLLECTION}/{solicitacaoId}/analiseJobs/{jobId}`,
    region: "southamerica-east1",
    timeoutSeconds: 540,
    memory: "1GiB",
    secrets: [openaiApiKey],
}, async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!before || !after)
        return;
    if (before.continuation?.requested || !after.continuation?.requested)
        return;
    if (after.state !== "continuation_waiting" && after.state !== "queued")
        return;
    const now = Date.now();
    const deadlineAt = after.deadlineAt?.toMillis?.() ?? 0;
    const solicitacaoId = String(event.params.solicitacaoId ?? "");
    const jobId = String(event.params.jobId ?? "");
    if (!solicitacaoId || !jobId)
        return;
    const continuationRef = db.collection(COLLECTION).doc(solicitacaoId).collection("analiseJobs").doc(jobId);
    const solicitacaoRef = db.collection(COLLECTION).doc(solicitacaoId);
    const halt = (0, analysisPolicy_1.resolveContinuationHalt)({
        stale: (0, analysisPolicy_1.isJobStale)("continuation_waiting", after.heartbeatAt?.toMillis?.() ?? after.updatedAt?.toMillis?.() ?? now, now),
        deadlineExceeded: Boolean(deadlineAt && deadlineAt <= now),
        canContinue: (0, analysisPolicy_1.canContinueJob)({
            continuationCount: Number(after.continuationCount ?? 0),
            maxContinuations: Number(after.maxContinuations ?? analysisPolicy_1.JOB_LIMITS.maxContinuations),
            deadlineAtMs: deadlineAt || now,
            providerCallCount: Number(after.providerCallCount ?? 0),
            maxProviderCalls: Number(after.maxProviderCalls ?? analysisPolicy_1.JOB_LIMITS.maxProviderCalls),
            retryable: after.retryable !== false,
        }),
    });
    if (halt) {
        await (0, analysisJobFinalizers_1.finalizeAnalysisJob)({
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
        const continuation = data.continuation;
        const continuationCount = Number(data.continuationCount ?? 0);
        const maxContinuations = Number(data.maxContinuations ?? analysisPolicy_1.JOB_LIMITS.maxContinuations);
        const providerCallCount = Number(data.providerCallCount ?? 0);
        const maxProviderCalls = Number(data.maxProviderCalls ?? analysisPolicy_1.JOB_LIMITS.maxProviderCalls);
        const deadlineAtMs = data.deadlineAt?.toMillis?.() ?? 0;
        if (!current.exists ||
            solicitacao.activeAnaliseJobId !== jobId ||
            continuation?.claimId ||
            !(0, jobGuards_1.shouldClaimContinuation)(undefined, { requested: continuation?.requested, claimId: claimId }) ||
            !(0, analysisPolicy_1.canContinueJob)({ continuationCount, maxContinuations, deadlineAtMs, providerCallCount, maxProviderCalls, retryable: data.retryable !== false }))
            return;
        transaction.update(continuationRef, {
            state: "analyzing",
            phase: "continuation",
            "continuation.claimId": claimId,
            continuationCount: firestore_1.FieldValue.increment(1),
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
            heartbeatAt: firestore_1.FieldValue.serverTimestamp(),
        });
        claimed = true;
    });
    if (!claimed)
        return;
    const apiKey = openaiApiKey.value()?.trim() || process.env.OPENAI_API_KEY?.trim() || "";
    if (!apiKey) {
        const failure = (0, jobGuards_1.getMissingApiKeyFailure)();
        console.error(failure.message);
        await (0, analysisJobFinalizers_1.finalizeAnalysisJob)({
            jobRef: continuationRef,
            solicitacaoRef: db.collection(COLLECTION).doc(solicitacaoId),
            jobId,
            state: "failed",
            progress: 0,
            error: { code: failure.code, message: failure.message },
            failure: (0, analysisPolicy_1.classifyAnalysisError)(failure),
        });
        return;
    }
    applyOpenAiRuntimeParams();
    await (0, analiseJobProcessor_1.runAnaliseJob)({
        solicitacaoId,
        jobId,
        apiKey,
        collection: COLLECTION,
    });
});
function parseComplementos(value) {
    if (!Array.isArray(value))
        return [];
    return value
        .map((entry) => {
        if (!entry || typeof entry !== "object")
            return null;
        const raw = entry;
        const item = String(raw.item ?? "").trim().toUpperCase();
        const texto = String(raw.texto ?? "").trim();
        if (!item || !texto)
            return null;
        return { item, texto };
    })
        .filter((entry) => entry !== null);
}
function mapComplementosComDescricao(complementos, tipo) {
    const requisitos = (0, normasService_2.getRequisitosParaTipo)(tipo);
    const descricaoPorId = new Map(requisitos.map((req) => [req.id, req.descricao]));
    return complementos.map((c) => ({
        item: c.item,
        texto: c.texto,
        descricao: descricaoPorId.get(c.item) ?? c.item.replace(/_/g, " "),
    }));
}
exports.formatarRelatorioComplementos = (0, https_1.onCall)({
    region: "southamerica-east1",
    timeoutSeconds: 300,
    memory: "512MiB",
    secrets: [openaiApiKey],
}, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError("unauthenticated", "Autenticação obrigatória.");
    }
    await (0, platformMembros_1.assertPodeEscrever)(request);
    const solicitacaoId = String(request.data?.solicitacaoId ?? "").trim();
    if (!solicitacaoId) {
        throw new https_1.HttpsError("invalid-argument", "solicitacaoId é obrigatório.");
    }
    const complementos = parseComplementos(request.data?.complementosChecklist);
    if (complementos.length === 0) {
        throw new https_1.HttpsError("invalid-argument", "Informe ao menos um complemento com texto.");
    }
    const apiKey = openaiApiKey.value()?.trim() || process.env.OPENAI_API_KEY?.trim() || "";
    if (!apiKey) {
        throw new https_1.HttpsError("failed-precondition", "OPENAI_API_KEY não configurada.");
    }
    applyOpenAiRuntimeParams();
    (0, openaiService_1.initOpenAI)(apiKey);
    const docRef = db.collection(COLLECTION).doc(solicitacaoId);
    const snapshot = await docRef.get();
    if (!snapshot.exists) {
        throw new https_1.HttpsError("not-found", "Solicitação não encontrada.");
    }
    const data = snapshot.data();
    const checklistAnterior = typeof data.checklistConformidade === "string"
        ? data.checklistConformidade
        : "[]";
    const parecerAnterior = typeof data.parecerTecnico === "string" ? data.parecerTecnico : "";
    if (!checklistAnterior || checklistAnterior === "[]") {
        throw new https_1.HttpsError("failed-precondition", "A solicitação precisa de uma análise prévia antes de complementar.");
    }
    let tipoBase;
    if (isValidTipo(data.tipoRelatorio)) {
        tipoBase = data.tipoRelatorio;
    }
    else {
        tipoBase = "pit";
    }
    const tipoConfig = (0, normasService_1.getTipoProjetoConfig)(tipoBase);
    const requisitosFormatados = (0, normasService_1.listarRequisitosFormatados)(tipoBase);
    const tiposProjetoNome = tipoConfig?.nome ?? tipoBase;
    const dadosForm = {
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
    const complementosEnriquecidos = mapComplementosComDescricao(complementos, tipoBase);
    const systemPrompt = (0, prompts_1.buildComplementacaoSystemPrompt)();
    const complementacaoPrompt = (0, prompts_1.buildComplementacaoPrompt)(dadosForm, tiposProjetoNome, requisitosFormatados, checklistAnterior, parecerAnterior, complementosEnriquecidos);
    const parts = [
        (0, openaiService_1.buildTextInput)(systemPrompt),
        (0, openaiService_1.buildTextInput)(complementacaoPrompt),
    ];
    console.log(`Formatando relatório com ${complementos.length} complemento(s) para ${solicitacaoId}`);
    const result = await (0, pipeline_1.withRetry)(() => (0, openaiService_1.analyze)(parts, {
        maxOutputTokens: 12000,
        temperature: 0.1,
        jsonMode: true,
    }), {
        maxAttempts: OPENAI_RETRY_MAX_ATTEMPTS,
        baseDelayMs: OPENAI_RETRY_BASE_DELAY_MS,
        isRetryable: pipeline_1.isLikelyRateLimitError,
    });
    const { checklist, parecerTecnico } = parseAIResponse(result.content);
    const complementosSerializados = JSON.stringify(complementos);
    const evidenceVerification = (0, evidenceVerifier_1.verificarEvidencias)(checklist);
    const versoesRef = docRef.collection("analiseVersoes");
    const versaoAnterior = typeof data.analiseVersaoAtual === "number" ? data.analiseVersaoAtual : 0;
    if (data.relatorioIA || data.checklistConformidade || data.parecerTecnico) {
        const versaoArquivada = versaoAnterior > 0 ? versaoAnterior : 1;
        await versoesRef.doc(`v${versaoArquivada}`).set((0, firestoreSanitizer_1.sanitizeForFirestore)({
            solicitacaoId,
            versao: versaoArquivada,
            relatorioIA: data.relatorioIA ?? null,
            checklistConformidade: data.checklistConformidade ?? null,
            parecerTecnico: data.parecerTecnico ?? null,
            arquivadoEm: firestore_1.FieldValue.serverTimestamp(),
        }), { merge: true });
    }
    const versaoAtual = versaoAnterior > 0 ? versaoAnterior + 1 : 1;
    await versoesRef.doc(`v${versaoAtual}`).set((0, firestoreSanitizer_1.sanitizeForFirestore)({
        solicitacaoId,
        versao: versaoAtual,
        relatorioIA: result.content,
        checklistConformidade: JSON.stringify(checklist),
        parecerTecnico,
        evidenceVerification,
        createdAt: firestore_1.FieldValue.serverTimestamp(),
    }));
    await docRef.update((0, firestoreSanitizer_1.sanitizeForFirestore)({
        status: "em_analise",
        checklistConformidade: JSON.stringify(checklist),
        parecerTecnico,
        complementosChecklist: complementosSerializados,
        relatorioIA: result.content,
        analiseVersaoAtual: versaoAtual,
        evidenceVerification,
        analisadoPorIA: true,
        analisadoEm: firestore_1.FieldValue.serverTimestamp(),
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
    }));
    const updatedSnap = await docRef.get();
    const updatedData = updatedSnap.data();
    return {
        id: solicitacaoId,
        ...updatedData,
        arquivos: Array.isArray(updatedData.arquivos) ? updatedData.arquivos : [],
        createdAt: updatedData.createdAt?.toDate?.()?.toISOString() ?? null,
        updatedAt: updatedData.updatedAt?.toDate?.()?.toISOString() ?? null,
        analisadoEm: updatedData.analisadoEm?.toDate?.()?.toISOString() ?? null,
    };
});
/** Bucket em us-east1 — trigger na mesma região (não usar southamerica-east1). */
exports.reindexSolicitacaoDocumentos = (0, https_1.onCall)({
    region: "southamerica-east1",
    timeoutSeconds: 540,
    memory: "1GiB",
}, async (request) => {
    if (!request.auth) {
        throw new https_1.HttpsError("unauthenticated", "Autenticação obrigatória.");
    }
    await (0, platformMembros_1.assertPodeEscrever)(request);
    const solicitacaoId = request.data?.solicitacaoId;
    if (typeof solicitacaoId !== "string" || !solicitacaoId.trim()) {
        throw new https_1.HttpsError("invalid-argument", "Informe solicitacaoId.");
    }
    return (0, reindexSolicitacaoDocumentos_1.reindexSolicitacaoDocumentos)({ db, solicitacaoId: solicitacaoId.trim() });
});
exports.onSolicitacaoArquivosMetaUpdated = (0, firestore_2.onDocumentUpdated)({
    document: `${COLLECTION}/{solicitacaoId}`,
    region: "southamerica-east1",
    timeoutSeconds: 120,
    memory: "512MiB",
}, async (event) => {
    const before = event.data?.before.data();
    const after = event.data?.after.data();
    if (!after)
        return;
    const beforeMeta = JSON.stringify(before?.arquivosMeta ?? null);
    const afterMeta = JSON.stringify(after.arquivosMeta ?? null);
    if (beforeMeta === afterMeta)
        return;
    await (0, reindexSolicitacaoDocumentos_1.reindexSolicitacaoDocumentos)({ db, solicitacaoId: event.params.solicitacaoId });
});
exports.preprocessSolicitacaoDocument = (0, storage_2.onObjectFinalized)({
    bucket: "rerond-c747b.firebasestorage.app",
    region: "us-east1",
    timeoutSeconds: 300,
    memory: "1GiB",
}, async (event) => {
    const storagePath = event.data.name;
    const bucketName = event.data.bucket;
    if (!storagePath || !bucketName)
        return;
    const sizeBytes = Number(event.data.size ?? 0);
    await (0, solicitacaoDocumentPreprocess_1.preprocessSolicitacaoStorageObject)({ storagePath, bucketName, sizeBytes });
});
exports.adminPlatformMembro = (0, https_1.onCall)({
    region: "southamerica-east1",
    timeoutSeconds: 60,
    memory: "256MiB",
}, async (request) => (0, platformMembros_1.handleAdminPlatformMembro)(request));
exports.listSolicitacoesLeve = (0, https_1.onCall)({
    region: "southamerica-east1",
    timeoutSeconds: 60,
    memory: "256MiB",
}, async (request) => (0, solicitacoesLista_1.handleListSolicitacoesLeve)(request));
//# sourceMappingURL=index.js.map