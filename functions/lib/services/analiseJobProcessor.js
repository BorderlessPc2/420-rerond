"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isPecaGraficaTipoDocumento = isPecaGraficaTipoDocumento;
exports.buildDocumentoProjetoLabel = buildDocumentoProjetoLabel;
exports.runAnaliseJob = runAnaliseJob;
const firestore_1 = require("firebase-admin/firestore");
const fichaAnalise_1 = require("./fichaAnalise");
const storage_1 = require("firebase-admin/storage");
const documentIndexService_1 = require("./documentIndexService");
const mapPool_1 = require("./mapPool");
const pdfDownloadPlan_1 = require("./pdfDownloadPlan");
const prepManifest_1 = require("./prepManifest");
const analisePrepReuse_1 = require("./analisePrepReuse");
const openaiService_1 = require("./openaiService");
const normasService_1 = require("./normasService");
const prompts_1 = require("../config/prompts");
const concessionariaProfiles_1 = require("../config/concessionariaProfiles");
const exemplosAnalise_1 = require("../config/exemplosAnalise");
const perAmpliacoesCliente_1 = require("../config/perAmpliacoesCliente");
const evalAssertividadeCliente_1 = require("../config/evalAssertividadeCliente");
const embeddingService_1 = require("./embeddingService");
const consistencyAnalyzer_1 = require("./consistencyAnalyzer");
const pipeline_1 = require("./pipeline");
const documentPriority_1 = require("./pipeline/documentPriority");
const concessionariaPerfilService_1 = require("./concessionariaPerfilService");
const tipoAnaliseService_1 = require("./tipoAnaliseService");
const feedbackAprendizadoService_1 = require("./feedbackAprendizadoService");
const goldenCaseService_1 = require("./goldenCaseService");
const evidenceVerifier_1 = require("./pipeline/evidenceVerifier");
const firestoreSanitizer_1 = require("./firestoreSanitizer");
const contextBudget_1 = require("./contextSelection/contextBudget");
const analysisPolicy_1 = require("./analysisPolicy");
const jobGuards_1 = require("./jobGuards");
const analysisJobFinalizers_1 = require("./analysisJobFinalizers");
const providerCall_1 = require("./providerCall");
const analysisLimits_1 = require("../config/analysisLimits");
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
const VALID_TIPOS = ["pit", "obra_per", "obra_nao_per"];
/** Lazy: evita getStorage() no import (quebra análise do deploy antes do initializeApp). */
function getBucket() {
    return (0, storage_1.getStorage)().bucket();
}
function isValidTipo(value) {
    return typeof value === "string" && VALID_TIPOS.includes(value);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const SOLICITACAO_PROGRESS_MIRROR_MS = 2000;
async function updateJob(jobRef, solicitacaoRef, state, progress, stage, extra = {}, options = {}) {
    const payload = (0, firestoreSanitizer_1.sanitizeForFirestore)({
        state,
        progress,
        stage,
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
        heartbeatAt: firestore_1.FieldValue.serverTimestamp(),
        ...extra,
    });
    await Promise.all([
        jobRef.update(payload),
        jobRef.collection("progress").doc("live").set((0, firestoreSanitizer_1.sanitizeForFirestore)({
            state,
            progress,
            stage,
            loteAtual: options.loteAtual,
            loteTotal: options.loteTotal,
            heartbeatAt: firestore_1.FieldValue.serverTimestamp(),
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
        }), { merge: true }),
    ]);
    if (options.mirrorSolicitacao === false)
        return;
    await solicitacaoRef.update((0, firestoreSanitizer_1.sanitizeForFirestore)({
        analiseJobStatus: state,
        analiseJobProgress: progress,
        analiseJobStage: stage,
        heartbeatAt: firestore_1.FieldValue.serverTimestamp(),
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
    }));
}
async function downloadStorageFile(url) {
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
async function resolvePdfSizeBytes(url, known) {
    if (typeof known === "number" && known > 0)
        return known;
    const storagePath = (0, pdfDownloadPlan_1.storagePathFromArquivoUrl)(url);
    if (!storagePath)
        return undefined;
    try {
        const [metadata] = await getBucket().file(storagePath).getMetadata();
        const size = Number(metadata.size);
        return Number.isFinite(size) && size > 0 ? size : undefined;
    }
    catch {
        return undefined;
    }
}
function stageTimer() {
    const started = Date.now();
    return () => Date.now() - started;
}
async function savePrepSlices(params) {
    const bucket = getBucket();
    return (0, mapPool_1.mapPool)(params.slices, 3, async (slice, index) => {
        const storagePath = (0, prepManifest_1.prepSliceStoragePath)(params.collection, params.solicitacaoId, params.jobId, index);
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
function parseNormaCustomPrep(raw) {
    if (!Array.isArray(raw))
        return [];
    return raw
        .filter((item) => item && typeof item === "object")
        .map((item) => {
        const row = item;
        return {
            id: String(row.id ?? ""),
            url: String(row.url ?? ""),
            sizeBytes: Number(row.sizeBytes ?? 0),
            storagePath: String(row.storagePath ?? ""),
        };
    })
        .filter((item) => item.id && item.url && item.storagePath && item.sizeBytes > 0);
}
function normaCustomPrepPath(collection, solicitacaoId, jobId, normaId) {
    const safeId = normaId.replace(/[^a-zA-Z0-9_-]/g, "_") || "norma";
    return `${collection}/${solicitacaoId}/analiseJobs/${jobId}/prep/normas/${safeId}.pdf`;
}
async function loadPrepSlices(slices) {
    if (slices.length === 0)
        return null;
    try {
        const bucket = getBucket();
        return await (0, mapPool_1.mapPool)(slices, 3, async (slice) => {
            const [buffer] = await bucket.file(slice.storagePath).download();
            return { ...slice, buffer };
        });
    }
    catch (err) {
        console.warn("Falha ao reusar fatias de prep; o job vai fatiar de novo:", err);
        return null;
    }
}
function releaseSplitSourceBuffers(originals, workItems) {
    const splitSources = new Set(workItems
        .filter((item) => (item.partCount ?? 1) > 1)
        .map((item) => item.sourceFilename || item.filename));
    for (const pdf of originals) {
        if (splitSources.has(pdf.filename)) {
            pdf.buffer = Buffer.alloc(0);
        }
    }
}
function extractFilenameFromUrl(url) {
    try {
        const decoded = decodeURIComponent(url);
        const segments = decoded.split("/");
        return segments[segments.length - 1]?.split("?")[0] || "documento.pdf";
    }
    catch {
        return "documento.pdf";
    }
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
            volumeId: raw.volumeId ? String(raw.volumeId) : undefined,
            tamanhoBytes: (0, pdfDownloadPlan_1.metaSizeBytes)(raw),
        };
    })
        .filter((item) => item.url);
}
function extractRetrievalTerms(text, maxTerms = 60) {
    const seen = new Set();
    const terms = [];
    const normalized = text
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
    for (const term of normalized.split(/\W+/)) {
        if (term.length < 5)
            continue;
        if ([
            "para",
            "como",
            "deve",
            "devem",
            "analise",
            "projeto",
            "documento",
            "documentos",
        ].includes(term)) {
            continue;
        }
        if (seen.has(term))
            continue;
        seen.add(term);
        terms.push(term);
        if (terms.length >= maxTerms)
            break;
    }
    return terms;
}
function isPecaGraficaTipoDocumento(tipo) {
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
function buildDocumentoProjetoLabel(filename, arquivosMeta, url, sourceFilename) {
    const meta = arquivosMeta.find((m) => m.url === url ||
        m.nome === filename ||
        (sourceFilename && m.nome === sourceFilename));
    const tipo = meta?.tipoDocumento ?? "desconhecido";
    const nome = meta?.nome ?? sourceFilename ?? filename;
    if (isPecaGraficaTipoDocumento(tipo)) {
        return `[PEÇA GRÁFICA — analisar desenho, cotas, FXD, km, sentido e parâmetros visuais; se estiver ilegível, marque como NÃO FOI POSSÍVEL AVALIAR/INFORMACAO_AUSENTE citando o arquivo, sem dizer que o documento está ausente | tipoDocumento=${tipo}; arquivo=${nome}]`;
    }
    return `[DOCUMENTO DO PROJETO: tipoDocumento=${tipo}; arquivo=${nome}]`;
}
function previousRevisaoLabel(current) {
    const match = String(current || "").match(/R(\d+)/i);
    if (!match)
        return null;
    const idx = Number(match[1]);
    if (!Number.isFinite(idx) || idx <= 0)
        return null;
    return `R${String(idx - 1).padStart(2, "0")}`;
}
function formatPendenciasFromChecklist(checklistRaw) {
    if (typeof checklistRaw !== "string" || !checklistRaw.trim()) {
        return "(sem checklist na revisão anterior)";
    }
    try {
        const parsed = JSON.parse(checklistRaw);
        if (!Array.isArray(parsed))
            return checklistRaw.slice(0, 8000);
        const pendencias = parsed.filter((item) => {
            if (!item || typeof item !== "object")
                return false;
            const status = String(item.status || "").toUpperCase();
            return status === "NAO_CONFORME" || status === "INFORMACAO_AUSENTE";
        });
        if (pendencias.length === 0) {
            return "(nenhuma pendência NAO_CONFORME / INFORMACAO_AUSENTE na revisão anterior)";
        }
        return pendencias
            .map((item) => {
            const row = item;
            return [
                `- Item: ${String(row.item ?? "")}`,
                `  Status: ${String(row.status ?? "")}`,
                `  Situação: ${String(row.situacaoEncontrada ?? "")}`,
                `  Orientação: ${String(row.orientacao ?? "")}`,
            ].join("\n");
        })
            .join("\n");
    }
    catch {
        return String(checklistRaw).slice(0, 8000);
    }
}
function buildBlocoContextoAnaliseAnterior(params) {
    const parecer = (params.parecerTecnico || "").trim().slice(0, 12000);
    const pendencias = formatPendenciasFromChecklist(params.checklistConformidade || undefined);
    const checklistResumo = (params.checklistConformidade || "").trim().slice(0, 10000);
    const complementos = (params.complementosChecklist || "").trim().slice(0, 4000);
    const observacoes = (params.observacoesAnalista || "").trim().slice(0, 3000);
    const versaoLabel = typeof params.versao === "number" && params.versao > 0 ? `v${params.versao}` : "anterior";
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
function loadContextoVersaoAnteriorMesmaSolicitacao(solicitacaoId, data) {
    const temAnalise = (typeof data.parecerTecnico === "string" && data.parecerTecnico.trim()) ||
        (typeof data.checklistConformidade === "string" && data.checklistConformidade.trim()) ||
        (typeof data.relatorioIA === "string" && data.relatorioIA.trim()) ||
        (typeof data.analiseVersaoAtual === "number" && data.analiseVersaoAtual > 0);
    if (!temAnalise)
        return null;
    const versaoAtual = typeof data.analiseVersaoAtual === "number" && data.analiseVersaoAtual > 0
        ? data.analiseVersaoAtual
        : 1;
    return buildBlocoContextoAnaliseAnterior({
        tituloBloco: "CONTEXTO DA VERSÃO ANTERIOR DESTA MESMA SOLICITAÇÃO",
        origemLabel: `solicitação ${solicitacaoId} (reanálise na mesma ficha)`,
        titulo: data.titulo ? String(data.titulo) : null,
        versao: versaoAtual,
        checklistConformidade: typeof data.checklistConformidade === "string" ? data.checklistConformidade : null,
        parecerTecnico: typeof data.parecerTecnico === "string" ? data.parecerTecnico : null,
        complementosChecklist: typeof data.complementosChecklist === "string" ? data.complementosChecklist : null,
        observacoesAnalista: typeof data.descricao === "string"
            ? data.descricao
            : typeof data.observacoes === "string"
                ? data.observacoes
                : null,
    });
}
async function loadContextoRevisaoAnterior(currentSolicitacaoId, processoId, numeroRevisao) {
    if (!processoId)
        return null;
    const prevLabel = previousRevisaoLabel(numeroRevisao);
    if (!prevLabel)
        return null;
    const db = (0, firestore_1.getFirestore)();
    let snap;
    try {
        snap = await db
            .collection("solicitacoes")
            .where("processoId", "==", processoId)
            .where("numeroRevisao", "==", prevLabel)
            .limit(5)
            .get();
        if (snap.empty)
            return null;
    }
    catch (indexErr) {
        console.warn("Query de revisão anterior sem índice; usando leitura do processo:", indexErr instanceof Error ? indexErr.message : indexErr);
        snap = await db
            .collection("solicitacoes")
            .where("processoId", "==", processoId)
            .get();
    }
    const candidates = snap.docs
        .filter((doc) => doc.id !== currentSolicitacaoId)
        .map((doc) => {
        const data = doc.data();
        const createdAt = data.createdAt;
        return {
            id: doc.id,
            createdAtMs: createdAt?.toMillis?.() ?? 0,
            numeroRevisao: data.numeroRevisao ? String(data.numeroRevisao) : undefined,
            checklistConformidade: typeof data.checklistConformidade === "string"
                ? data.checklistConformidade
                : undefined,
            parecerTecnico: typeof data.parecerTecnico === "string" ? data.parecerTecnico : undefined,
            complementosChecklist: typeof data.complementosChecklist === "string"
                ? data.complementosChecklist
                : undefined,
            titulo: data.titulo ? String(data.titulo) : undefined,
            analiseVersaoAtual: typeof data.analiseVersaoAtual === "number" ? data.analiseVersaoAtual : undefined,
        };
    })
        .filter((item) => String(item.numeroRevisao || "").toUpperCase() === prevLabel);
    if (candidates.length === 0)
        return null;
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
function mergeContextosMemoria(contextoVersao, contextoRevisao) {
    const partes = [contextoVersao, contextoRevisao].filter((p) => Boolean(p && p.trim()));
    if (partes.length === 0)
        return null;
    return partes.join("\n\n═══════════════════════════════════════\n\n");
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
function stripMarkdownFence(raw) {
    let cleaned = raw.trim();
    if (cleaned.startsWith("```json"))
        cleaned = cleaned.slice(7);
    else if (cleaned.startsWith("```"))
        cleaned = cleaned.slice(3);
    if (cleaned.endsWith("```"))
        cleaned = cleaned.slice(0, -3);
    return cleaned.trim();
}
function parseAIResponse(raw) {
    const candidates = [raw.trim(), stripMarkdownFence(raw)];
    const firstBrace = raw.indexOf("{");
    const lastBrace = raw.lastIndexOf("}");
    if (firstBrace >= 0 && lastBrace > firstBrace) {
        candidates.push(raw.slice(firstBrace, lastBrace + 1).trim());
    }
    for (const candidate of candidates) {
        try {
            const parsed = JSON.parse(candidate);
            if (!parsed || typeof parsed !== "object")
                continue;
            return {
                checklist: Array.isArray(parsed.checklist) ? parsed.checklist : [],
                parecerTecnico: typeof parsed.parecerTecnico === "string" ? parsed.parecerTecnico : "Parecer não gerado.",
                dadosExtraidos: parsed.dadosExtraidos && typeof parsed.dadosExtraidos === "object"
                    ? parsed.dadosExtraidos
                    : null,
                conferenciaInputs: Array.isArray(parsed.conferenciaInputs)
                    ? parsed.conferenciaInputs.map((item) => {
                        const raw = item;
                        return {
                            ...raw,
                            evidencia: (0, consistencyAnalyzer_1.parseEvidencia)(raw.evidencia),
                        };
                    })
                    : [],
            };
        }
        catch {
            // próximo candidato
        }
    }
    throw new Error("A IA retornou texto em vez de JSON estruturado.");
}
async function inferTipoRelatorio(pdfBuffers, jobRef, solicitacaoRef) {
    const parts = [];
    for (const pdf of pdfBuffers.slice(0, 2)) {
        parts.push((0, openaiService_1.buildFileInput)(pdf.filename, pdf.buffer));
    }
    parts.push((0, openaiService_1.buildTextInput)((0, prompts_1.buildInferTipoPrompt)()));
    const result = await (0, pipeline_1.withRetry)(() => (0, providerCall_1.providerCall)({ jobRef, solicitacaoRef, parts, options: { maxOutputTokens: 50, temperature: 0 } }), {
        maxAttempts: ANALYSIS_RETRY_MAX_ATTEMPTS,
        baseDelayMs: ANALYSIS_RETRY_BASE_DELAY_MS,
        isRetryable: (error) => (0, analysisPolicy_1.classifyAnalysisError)(error).retryable,
    });
    const inferred = result.content.trim().toLowerCase();
    if (isValidTipo(inferred))
        return inferred;
    if (inferred.includes("pit"))
        return "pit";
    if (inferred.includes("nao_per"))
        return "obra_nao_per";
    if (inferred.includes("per"))
        return "obra_per";
    return "pit";
}
async function runAnaliseJob(params) {
    const db = (0, firestore_1.getFirestore)();
    const COLLECTION = params.collection?.trim() || "solicitacoes";
    const solicitacaoRef = db.collection(COLLECTION).doc(params.solicitacaoId);
    const jobRef = solicitacaoRef.collection("analiseJobs").doc(params.jobId);
    (0, openaiService_1.initOpenAI)(params.apiKey);
    const startedMs = Date.now();
    let lastStage = "prep";
    let totalBytes = 0;
    let filesIncluded = 0;
    let filesOmitted = 0;
    let normasPdfCount = 0;
    let downloadCount = 0;
    let downloadSkippedByLimit = 0;
    const stageMs = {};
    const normasCustomPdfIds = [];
    const normasCustomPdfFalhas = [];
    let jobStartedAtMs = startedMs;
    let continuationCount = 0;
    let previousStageMs;
    let previousDownloadCount = 0;
    try {
        const jobSnap = await jobRef.get();
        if (!jobSnap.exists) {
            throw new Error("Job de análise não encontrado.");
        }
        const jobData = jobSnap.data();
        const startedAtRaw = jobData.startedAt;
        jobStartedAtMs = startedAtRaw?.toMillis?.() ?? startedMs;
        continuationCount = Number(jobData.continuationCount ?? 0);
        previousStageMs =
            jobData.stageMsAccum && typeof jobData.stageMsAccum === "object"
                ? jobData.stageMsAccum
                : undefined;
        previousDownloadCount = Number(jobData.downloadCountAccum ?? 0);
        const continuation = jobData.continuation;
        if (!(0, jobGuards_1.canStartAnaliseJob)({
            state: typeof jobData.state === "string" ? jobData.state : undefined,
            phase: typeof jobData.phase === "string" ? jobData.phase : undefined,
            continuation,
        })) {
            console.log(`Job ${params.jobId} ignorado (state=${jobData.state})`);
            return;
        }
        if (!jobData.startedAt) {
            await jobRef.update((0, firestoreSanitizer_1.sanitizeForFirestore)({ startedAt: firestore_1.FieldValue.serverTimestamp() }));
        }
        await solicitacaoRef.update((0, firestoreSanitizer_1.sanitizeForFirestore)({
            status: "em_analise",
            activeAnaliseJobId: params.jobId,
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
        }));
        const snapshot = await solicitacaoRef.get();
        if (!snapshot.exists)
            throw new Error("Solicitação não encontrada.");
        const data = snapshot.data();
        const etapa = (0, fichaAnalise_1.parseEtapa)(data.analiseEtapa);
        if (etapa?.tipo === "compatibilizacao") {
            await (0, fichaAnalise_1.runCompatibilizacao)({
                jobRef,
                solicitacaoRef,
                jobId: params.jobId,
                data,
            });
            return;
        }
        const escopoAnalise = (jobData.escopoAnalise ?? {});
        const tiposProjetoPraComparar = Array.isArray(jobData.tiposProjetoPraComparar)
            ? jobData.tiposProjetoPraComparar.filter((item) => isValidTipo(item))
            : [];
        let promptCustomizado = typeof jobData.promptCustomizado === "string" ? jobData.promptCustomizado.trim() : "";
        if (etapa?.tipo === "volume") {
            const nomeVolume = etapa.volumeNome || etapa.volumeId || "volume";
            promptCustomizado = `${promptCustomizado}\n\nETAPA: analise somente ${nomeVolume}. Não exija documento de outro volume que esta solicitação ainda não enviou nesta etapa.`.trim();
        }
        const arquivos = Array.isArray(data.arquivos) ? data.arquivos : [];
        const arquivosMeta = parseArquivosMeta(data.arquivosMeta);
        const concessionariaId = data.concessionariaId ? String(data.concessionariaId) : null;
        const tipoAnaliseIdEarly = typeof data.tipoAnaliseId === "string" ? data.tipoAnaliseId.trim() : "";
        const tipoAnalisePromise = (0, tipoAnaliseService_1.getTipoAnaliseFromFirestore)(tipoAnaliseIdEarly || null);
        const perfilFirestore = await (0, concessionariaPerfilService_1.getConcessionariaPerfilFromFirestore)(concessionariaId);
        const promptProfileFromFirestore = perfilFirestore?.promptProfile &&
            ["eco101", "motiva", "arteris"].includes(perfilFirestore.promptProfile)
            ? perfilFirestore.promptProfile
            : null;
        const promptProfileRaw = promptProfileFromFirestore ?? (0, concessionariaProfiles_1.resolveConcessionariaPromptProfile)(concessionariaId);
        const promptProfile = promptProfileRaw === "custom" ? "default" : promptProfileRaw;
        const isProfile = (0, concessionariaProfiles_1.isProfileConcessionaria)(concessionariaId) || Boolean(perfilFirestore?.perfilCompleto);
        const existingManifest = (0, prepManifest_1.parsePrepManifest)(jobData.prepManifest);
        const pdfUrls = arquivos.filter((url) => url.toLowerCase().includes(".pdf"));
        const volumeId = etapa?.tipo === "volume" ? etapa.volumeId : null;
        const storedSizes = jobData.prepResolvedSizes && typeof jobData.prepResolvedSizes === "object"
            ? jobData.prepResolvedSizes
            : undefined;
        const roughCandidates = (0, analisePrepReuse_1.applyResolvedPrepSizes)(pdfUrls.map((url) => {
            const meta = arquivosMeta.find((m) => m.url === url);
            return {
                url,
                filename: meta?.nome || extractFilenameFromUrl(url),
                tipoDocumento: meta?.tipoDocumento,
                volumeId: meta?.volumeId,
                sizeBytes: (0, pdfDownloadPlan_1.metaSizeBytes)(meta),
            };
        }), storedSizes);
        const sizedPool = (0, pdfDownloadPlan_1.candidatesForSizeResolve)(roughCandidates, volumeId);
        const downloadTimer = stageTimer();
        if (continuationCount > 0) {
            await updateJob(jobRef, solicitacaoRef, "analyzing", typeof jobData.progress === "number" ? jobData.progress : 68, "continuation");
        }
        else {
            await updateJob(jobRef, solicitacaoRef, "extracting", 18, "tamanhos");
        }
        const sizedCandidates = (0, analisePrepReuse_1.prepSizesCoverPlan)(sizedPool, storedSizes)
            ? (0, analisePrepReuse_1.applyResolvedPrepSizes)(sizedPool, storedSizes)
            : await (0, mapPool_1.mapPool)(sizedPool, 6, async (item) => ({
                ...item,
                sizeBytes: await resolvePdfSizeBytes(item.url, item.sizeBytes),
            }));
        const downloadPlan = (0, pdfDownloadPlan_1.planPdfDownloads)(sizedCandidates, {
            volumeId,
            maxCount: MAX_PDFS_PROJETO,
            maxBytesPerFile: MAX_PDF_SIZE_BYTES,
        });
        downloadSkippedByLimit = downloadPlan.omittedByLimit.length;
        const fingerprint = (0, prepManifest_1.buildPrepFingerprint)({
            urls: (0, analisePrepReuse_1.fingerprintUrlsFromPlan)(downloadPlan.toDownload),
            etapaTipo: etapa?.tipo ?? null,
            etapaVolumeId: etapa?.volumeId ?? null,
            tipoRelatorio: typeof data.tipoRelatorio === "string" ? data.tipoRelatorio : null,
        });
        const reusedPrep = (0, prepManifest_1.prepManifestMatches)(existingManifest, fingerprint);
        const continuingWithPrep = continuationCount > 0 && reusedPrep;
        await updateJob(jobRef, solicitacaoRef, continuingWithPrep ? "analyzing" : "extracting", continuingWithPrep ? 68 : 28, continuingWithPrep ? "continuation" : "pdfs");
        void jobRef.set((0, firestoreSanitizer_1.sanitizeForFirestore)({ prepResolvedSizes: (0, analisePrepReuse_1.resolvedPrepSizeMap)(sizedCandidates) }), { merge: true }).catch(() => undefined);
        let pdfBuffers = [];
        let pdfBuffersLimited = [];
        let pdfsOmitidos = downloadPlan.omittedByLimit;
        let splitNotices = reusedPrep ? existingManifest.splitNotices : [];
        const savedSlices = (0, prepManifest_1.parsePrepSlices)(jobData.prepManifest);
        const splitSources = new Set(savedSlices.map((slice) => slice.sourceFilename || slice.filename));
        const cachedSlices = reusedPrep && savedSlices.length > 0
            ? await loadPrepSlices(savedSlices)
            : null;
        let skipSplit = false;
        let sliceRefsForManifest = reusedPrep ? savedSlices : [];
        const downloadItems = async (items) => {
            const pdfBuffersRaw = [];
            let baixados = 0;
            let lastMirrorMs = 0;
            let mirrorLock = Promise.resolve();
            await (0, mapPool_1.mapPool)(items, 3, async (item, index) => {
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
                void updateJob(jobRef, solicitacaoRef, continuingWithPrep ? "analyzing" : "extracting", continuingWithPrep
                    ? 68
                    : 28 + Math.round((baixados / Math.max(items.length, 1)) * 16), continuingWithPrep
                    ? "continuation"
                    : `pdf ${index + 1}/${items.length}: ${item.filename}`, {}, { mirrorSolicitacao: mirror }).catch(() => undefined);
                try {
                    const buffer = await downloadStorageFile(item.url);
                    pdfBuffersRaw.push({
                        filename: item.filename,
                        buffer,
                        url: item.url,
                        tipoDocumento: item.tipoDocumento,
                    });
                }
                catch (err) {
                    console.error(`Erro ao baixar PDF: ${item.url}`, err);
                }
                finally {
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
            const unsplitItems = downloadPlan.toDownload.filter((item) => !splitSources.has(item.filename));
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
            const seen = new Set();
            for (const slice of loadedSlices) {
                const key = slice.url || slice.sourceFilename;
                if (seen.has(key))
                    continue;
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
            downloadCount = (0, analisePrepReuse_1.countSourcePdfDownloads)(pdfBuffers);
            pdfsOmitidos = existingManifest.pdfsOmitidos;
            skipSplit = true;
            console.log(`Job ${params.jobId}: reusando ${cachedSlices.length} fatias de prep.`);
        }
        else if (reusedPrep) {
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
        }
        else {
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
                maxBytesPerPart: analysisLimits_1.PDF_PART_MAX_BYTES,
                maxTokensPerPart: analysisLimits_1.PDF_PART_MAX_TOKENS,
                overlapPages: 1,
                maxParts: 8,
            };
            pdfBuffers = await (0, pipeline_1.expandPdfsForContext)(pdfBuffersLimited, splitOpts);
            splitNotices = [];
            const bySource = new Map();
            for (const p of pdfBuffers) {
                const src = p.sourceFilename || p.filename;
                if ((p.partCount ?? 1) > 1) {
                    bySource.set(src, p.partCount ?? 1);
                }
            }
            for (const [src, count] of bySource) {
                splitNotices.push(`${src} (dividido em ${count} partes por tamanho/contexto — análise consolidada)`);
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
                await jobRef.update((0, firestoreSanitizer_1.sanitizeForFirestore)({
                    prepManifest: {
                        ...(existingManifest && reusedPrep ? existingManifest : {}),
                        fingerprint,
                        slices: sliceRefsForManifest,
                        pdfsOmitidos,
                        splitNotices,
                    },
                    updatedAt: firestore_1.FieldValue.serverTimestamp(),
                }));
            }
            catch (sliceErr) {
                console.warn("Não foi possível gravar fatias de prep; a continuação vai fatiar de novo:", sliceErr instanceof Error ? sliceErr.message : sliceErr);
            }
        }
        stageMs.split = splitTimer();
        const pdfsOmitidosComAviso = [...pdfsOmitidos, ...splitNotices];
        totalBytes = pdfBuffers.reduce((sum, pdf) => sum + pdf.buffer.length, 0);
        filesIncluded = pdfBuffersLimited.length;
        filesOmitted = pdfsOmitidos.length;
        lastStage = "chunk";
        let tipoBase;
        if (reusedPrep && isValidTipo(existingManifest?.tipoRelatorio)) {
            tipoBase = existingManifest.tipoRelatorio;
        }
        else if (isValidTipo(data.tipoRelatorio)) {
            tipoBase = data.tipoRelatorio;
        }
        else if (pdfBuffersLimited.length > 0) {
            await updateJob(jobRef, solicitacaoRef, continuingWithPrep ? "analyzing" : "extracting", 50, "tipo");
            tipoBase = await inferTipoRelatorio(pdfBuffersLimited, jobRef, solicitacaoRef);
        }
        else {
            tipoBase = perfilFirestore?.tipoProjetoPadrao ?? "pit";
        }
        const tiposAnalise = Array.from(new Set(tiposProjetoPraComparar.length > 0 ? tiposProjetoPraComparar : [tipoBase]));
        const tiposConfig = tiposAnalise.map((tipo) => {
            const config = (0, normasService_1.getTipoProjetoConfig)(tipo);
            if (!config)
                throw new Error(`Configuração não encontrada para tipo: ${tipo}`);
            return { tipo, config };
        });
        await updateJob(jobRef, solicitacaoRef, "analyzing", 55, "normas");
        const normasTimer = stageTimer();
        const tipoAnaliseId = tipoAnaliseIdEarly;
        const tipoAnaliseDescricao = typeof data.tipoAnaliseDescricao === "string"
            ? data.tipoAnaliseDescricao.trim()
            : "";
        const tipoAnaliseDoc = await tipoAnalisePromise;
        const normasMap = new Map();
        // Prioridade de normas: TipoAnalise → perfil concessionária → fallback por tipoRelatorio
        const normasDoTipo = tipoAnaliseDoc?.normasFontes?.filter(Boolean) ?? [];
        if (normasDoTipo.length > 0) {
            for (const norma of (0, normasService_1.carregarNormasPDFPorFonteIds)(normasDoTipo)) {
                normasMap.set(norma.fonte.id, norma);
            }
        }
        else if (perfilFirestore?.normasFontes?.length) {
            for (const norma of (0, normasService_1.carregarNormasPDFPorFonteIds)(perfilFirestore.normasFontes)) {
                normasMap.set(norma.fonte.id, norma);
            }
        }
        else {
            for (const tipo of tiposAnalise) {
                for (const norma of (0, normasService_1.carregarNormasPDFParaTipo)(tipo)) {
                    normasMap.set(norma.fonte.id, norma);
                }
            }
        }
        // Normas custom do perfil com PDF (Storage/URL) — anexar como arquivo, não só texto
        if (perfilFirestore?.normasCustom?.length) {
            const customPendentes = perfilFirestore.normasCustom.filter((norma) => {
                if (!perfilFirestore.normasFontes.includes(norma.id))
                    return false;
                if (!norma.arquivoUrl?.trim())
                    return false;
                if (normasMap.has(norma.id))
                    return false;
                return true;
            });
            const storedNormasCustom = parseNormaCustomPrep(jobData.prepNormasCustom);
            const customBaixadas = await (0, mapPool_1.mapPool)(customPendentes, 3, async (norma) => {
                const stored = storedNormasCustom.find((item) => item.id === norma.id);
                if (reusedPrep && stored && (0, analisePrepReuse_1.reuseNormaCustomPdf)(norma, storedNormasCustom)) {
                    try {
                        const currentSize = await resolvePdfSizeBytes(norma.arquivoUrl.trim(), undefined);
                        if ((0, analisePrepReuse_1.reuseNormaCustomPdf)(norma, storedNormasCustom, currentSize ?? stored.sizeBytes)) {
                            const [buffer] = await getBucket().file(stored.storagePath).download();
                            if (buffer?.length === stored.sizeBytes)
                                return { norma, buffer, failed: false };
                        }
                    }
                    catch (err) {
                        console.warn(`Falha ao reusar norma custom ${norma.id}; o PDF será lido de novo:`, err instanceof Error ? err.message : err);
                    }
                }
                try {
                    const buffer = await downloadStorageFile(norma.arquivoUrl.trim());
                    if (!buffer?.length)
                        return { norma, buffer: null, failed: false };
                    return { norma, buffer, failed: false };
                }
                catch (err) {
                    console.warn(`Falha ao baixar norma custom ${norma.id}:`, err instanceof Error ? err.message : err);
                    return { norma, buffer: null, failed: true };
                }
            });
            for (const item of customBaixadas) {
                if (item.failed || !item.buffer) {
                    if (item.failed)
                        normasCustomPdfFalhas.push(item.norma.id);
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
                    const refs = [];
                    for (const item of customBaixadas) {
                        if (!item.buffer?.length || !item.norma.arquivoUrl?.trim())
                            continue;
                        const storagePath = normaCustomPrepPath(COLLECTION, params.solicitacaoId, params.jobId, item.norma.id);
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
                        await jobRef.set((0, firestoreSanitizer_1.sanitizeForFirestore)({ prepNormasCustom: refs }), { merge: true });
                    }
                }
                catch (normaPrepErr) {
                    console.warn("Não foi possível gravar normas custom de prep:", normaPrepErr instanceof Error ? normaPrepErr.message : normaPrepErr);
                }
            }
        }
        const normasPDFs = Array.from(normasMap.values());
        normasPdfCount = normasPDFs.length;
        stageMs.normas = normasTimer();
        const dadosForm = {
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
        const requisitosDoTipo = (0, tipoAnaliseService_1.formatarRequisitosTipoAnalise)(tipoAnaliseDoc);
        const requisitosPerfil = (0, concessionariaPerfilService_1.getRequisitosFromPerfil)(perfilFirestore);
        const formatarRequisitosLegado = (tipo) => {
            if (requisitosPerfil.length > 0) {
                return requisitosPerfil
                    .map((r) => {
                    const cat = r.categoria ? ` [${r.categoria}]` : "";
                    return `- ${r.id}: ${r.descricao}${cat}`;
                })
                    .join("\n");
            }
            return (0, normasService_1.listarRequisitosFormatados)(tipo, concessionariaId);
        };
        // Prioridade de checklist: TipoAnalise → perfil → catálogo PIT/PER (legado)
        let requisitosFormatados;
        if (requisitosDoTipo) {
            requisitosFormatados = `### ${tipoAnaliseDoc.nome} (${tipoAnaliseDoc.id})\n${requisitosDoTipo}`;
        }
        else if (isProfile) {
            requisitosFormatados = formatarRequisitosLegado(tipoBase);
        }
        else {
            requisitosFormatados = tiposConfig
                .map(({ tipo, config }) => `### ${config.nome} (${tipo})\n${formatarRequisitosLegado(tipo)}`)
                .join("\n\n");
        }
        const usaObraPer = tipoBase === "obra_per" ||
            tiposAnalise.includes("obra_per") ||
            tiposConfig.some(({ tipo }) => tipo === "obra_per");
        if (usaObraPer) {
            const perReqs = perAmpliacoesCliente_1.REQ_OBRA_PER_CLIENTE.map((r) => {
                const cat = r.categoria ? ` [${r.categoria}]` : "";
                return `- ${r.id}: ${r.descricao}${cat}`;
            }).join("\n");
            requisitosFormatados += `\n\n### Ampliações PER — Via Araguaia (cliente)\n${perReqs}`;
        }
        const tiposProjetoNome = [
            tipoAnaliseDoc ? `Tipo de análise: ${tipoAnaliseDoc.nome}` : null,
            perfilFirestore?.nome ??
                (0, concessionariaProfiles_1.getProfileTipoProjetoNome)(promptProfile) ??
                tiposConfig.map(({ config }) => config.nome).join(", "),
        ]
            .filter(Boolean)
            .join(" · ");
        const systemPrompt = (0, concessionariaProfiles_1.buildProfileSystemPrompt)(promptProfile);
        const promptCustomizadoComPerfilBase = [
            promptCustomizado,
            (0, tipoAnaliseService_1.buildTipoAnalisePromptAddon)(tipoAnaliseDoc, tipoAnaliseDescricao || null),
            perfilFirestore?.perfilCompleto ? (0, concessionariaPerfilService_1.buildCustomAnalysisPromptAddon)(perfilFirestore) : "",
            usaObraPer ? perAmpliacoesCliente_1.ORIENTACAO_PER_ARAGUAIA : "",
        ]
            .filter(Boolean)
            .join("\n");
        const storedPrepContext = jobData.prepContext && typeof jobData.prepContext === "object"
            ? jobData.prepContext
            : null;
        const reusePrepContext = reusedPrep && storedPrepContext && storedPrepContext.fingerprint === fingerprint;
        let contextoMemoriaAnterior = null;
        if (reusePrepContext) {
            contextoMemoriaAnterior =
                typeof storedPrepContext.contextoMemoriaAnterior === "string"
                    ? storedPrepContext.contextoMemoriaAnterior
                    : null;
        }
        else {
            try {
                const contextoVersao = loadContextoVersaoAnteriorMesmaSolicitacao(params.solicitacaoId, data);
                let contextoRevisao = null;
                try {
                    contextoRevisao = await loadContextoRevisaoAnterior(params.solicitacaoId, data.processoId ? String(data.processoId) : null, data.numeroRevisao ? String(data.numeroRevisao) : null);
                }
                catch (ctxErr) {
                    console.warn("Falha ao carregar contexto da revisão anterior do processo:", ctxErr);
                }
                contextoMemoriaAnterior = mergeContextosMemoria(contextoVersao, contextoRevisao);
                if (contextoMemoriaAnterior) {
                    console.log(`Contexto de memória/reanálise carregado para solicitação ${params.solicitacaoId}` +
                        `${contextoVersao ? " [versão]" : ""}${contextoRevisao ? " [revisão]" : ""}`);
                }
            }
            catch (ctxErr) {
                console.warn("Falha ao carregar contexto de memória da análise anterior:", ctxErr);
            }
        }
        let feedbackBlock = "";
        let feedbackIdsInjetados = [];
        let goldenBlock = "";
        let goldenCaseIdsInjetados = [];
        let documentRagBlock = "";
        let documentRagChunkIds = [];
        let documentRagTelemetry = {
            chunks: 0,
            pdfsSelected: 0,
            pdfsSkipped: 0,
            totalSelectedBytes: 0,
            skippedReasons: {},
        };
        const ragQueryText = (0, embeddingService_1.buildAnaliseQueryText)({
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
            await updateJob(jobRef, solicitacaoRef, continuingWithPrep ? "analyzing" : "extracting", 58, "rag");
        }
        if (reusedPrep && existingManifest) {
            documentRagBlock = existingManifest.documentRagBlock;
            documentRagChunkIds = existingManifest.documentRagChunkIds;
            if (existingManifest.documentRagTelemetry) {
                documentRagTelemetry = existingManifest.documentRagTelemetry;
            }
            console.log(`Job ${params.jobId}: reusando RAG do manifesto de prep.`);
        }
        else if (escopoAnalise.incluirDocumentosProjeto && pdfBuffersLimited.length > 0) {
            try {
                const extractionPlan = (0, pipeline_1.planPdfTextExtraction)(pdfBuffersLimited, {
                    maxPdfs: DOCUMENT_RAG_MAX_PDFS,
                    maxBytesPerPdf: DOCUMENT_RAG_MAX_BYTES_PER_PDF,
                    maxTotalBytes: DOCUMENT_RAG_MAX_TOTAL_BYTES,
                });
                documentRagTelemetry = {
                    chunks: 0,
                    pdfsSelected: extractionPlan.selected.length,
                    pdfsSkipped: extractionPlan.skipped.length,
                    totalSelectedBytes: extractionPlan.totalSelectedBytes,
                    skippedReasons: extractionPlan.skipped.reduce((acc, item) => {
                        acc[item.reason] = (acc[item.reason] ?? 0) + 1;
                        return acc;
                    }, {}),
                };
                const indexed = await (0, documentIndexService_1.loadDocumentChunksFromIndex)(db, params.solicitacaoId, extractionPlan.selected
                    .filter((pdf) => Boolean(pdf.url))
                    .map((pdf) => ({ url: pdf.url, sizeBytes: pdf.buffer.length })), COLLECTION);
                const urlsNoIndice = new Set(extractionPlan.selected
                    .map((pdf) => pdf.url)
                    .filter((url) => Boolean(url) && !indexed.missUrls.some((miss) => miss.url === url)));
                const faltantes = extractionPlan.selected.filter((pdf) => !pdf.url || !urlsNoIndice.has(pdf.url));
                const extraidos = faltantes.length
                    ? await (0, pipeline_1.extractPdfTextChunks)(faltantes, {
                        maxChunksPerPdf: 5,
                        maxTextCharsPerPdf: 50_000,
                    })
                    : [];
                const chunks = [...indexed.chunks, ...extraidos];
                documentRagTelemetry.cacheHits = indexed.cacheHits;
                const selectedChunks = await (0, pipeline_1.selecionarChunksRelevantes)({
                    chunks,
                    query: ragQueryText || requisitosFormatados,
                    checklistTerms: extractRetrievalTerms(requisitosFormatados),
                    maxChunks: DOCUMENT_RAG_MAX_CHUNKS,
                    maxChunksPerDocument: 2,
                });
                documentRagBlock = (0, pipeline_1.buildDocumentRetrievalPromptBlock)(selectedChunks);
                documentRagChunkIds = selectedChunks.map((chunk) => chunk.id);
                documentRagTelemetry.chunks = documentRagChunkIds.length;
                if (documentRagChunkIds.length > 0) {
                    console.log(`RAG documental: ${documentRagChunkIds.length} chunks recuperados para ${params.solicitacaoId}`);
                }
            }
            catch (ragDocErr) {
                console.warn("RAG documental falhou; seguindo com PDFs anexados:", ragDocErr);
            }
        }
        stageMs.rag = ragTimer();
        releaseSplitSourceBuffers(pdfBuffersLimited, pdfBuffers);
        const manifestoPrep = {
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
            const mergedManifest = (0, prepManifest_1.mergePrepManifestSlices)(manifestoPrep, jobAfterPrep.data()?.prepManifest);
            manifestoPrep.slices = mergedManifest.slices.length > 0
                ? mergedManifest.slices
                : sliceRefsForManifest;
            await jobRef.update((0, firestoreSanitizer_1.sanitizeForFirestore)({
                prepManifest: manifestoPrep,
                updatedAt: firestore_1.FieldValue.serverTimestamp(),
            }));
        }
        catch (manifestErr) {
            console.warn("Falha ao gravar manifesto de prep:", manifestErr instanceof Error ? manifestErr.message : manifestErr);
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
        }
        else if (tipoAnaliseId) {
            const [feedbacksResult, goldensResult] = await Promise.allSettled([
                (0, feedbackAprendizadoService_1.listFeedbacksAprovadosParaAnalise)({
                    tipoAnaliseId,
                    organizacaoId: concessionariaId,
                    concessionariaId,
                    maxItems: 12,
                    queryText: ragQueryText,
                }),
                (0, goldenCaseService_1.listGoldenCasesAprovadosParaAnalise)({
                    tipoAnaliseId,
                    organizacaoId: concessionariaId,
                    concessionariaId,
                    maxItems: 5,
                    queryText: ragQueryText,
                }),
            ]);
            if (feedbacksResult.status === "fulfilled") {
                const feedbacks = feedbacksResult.value;
                feedbackBlock = (0, feedbackAprendizadoService_1.buildFeedbackAprendizadoPromptBlock)(feedbacks);
                feedbackIdsInjetados = feedbacks.map((item) => item.id);
                if (feedbackIdsInjetados.length > 0) {
                    console.log(`Feedbacks aprovados injetados (${feedbackIdsInjetados.length}) para tipo ${tipoAnaliseId}: ${feedbackIdsInjetados.join(", ")}`);
                }
            }
            else {
                console.warn("Falha ao carregar feedbacks de aprendizado:", feedbacksResult.reason);
            }
            if (goldensResult.status === "fulfilled") {
                const goldens = goldensResult.value;
                goldenBlock = (0, goldenCaseService_1.buildGoldenCasesPromptBlock)(goldens);
                goldenCaseIdsInjetados = goldens.map((item) => item.id);
                if (goldenCaseIdsInjetados.length > 0) {
                    console.log(`Golden cases injetados (${goldenCaseIdsInjetados.length}) para tipo ${tipoAnaliseId}: ${goldenCaseIdsInjetados.join(", ")}`);
                }
            }
            else {
                console.warn("Falha ao carregar golden cases:", goldensResult.reason);
            }
        }
        stageMs.context = contextTimer();
        void jobRef.set((0, firestoreSanitizer_1.sanitizeForFirestore)({
            prepContext: {
                fingerprint,
                feedbackBlock,
                goldenBlock,
                contextoMemoriaAnterior,
                feedbackIdsInjetados,
                goldenCaseIdsInjetados,
            },
        }), { merge: true }).catch(() => undefined);
        const contextBudget = (0, contextBudget_1.allocateContextBudget)({
            maxTokens: analysisLimits_1.BATCH_MAX_TOKENS,
            blocks: {
                system: systemPrompt.length / 4,
                requisitos: requisitosFormatados.length / 4,
                normas: normasPDFs.length * 500,
                memoria: (contextoMemoriaAnterior ?? "").length / 4,
                golden: goldenBlock.length / 4,
                feedback: feedbackBlock.length / 4,
                rag: documentRagBlock.length / 4,
                pdf: analysisLimits_1.BATCH_MAX_TOKENS,
            },
            outputReserve: (0, analysisLimits_1.maxOutputTokensPerBatch)(isProfile),
        });
        const limitContextBlock = (value, tokens) => value.length <= tokens * 4 ? value : `${value.slice(0, Math.max(0, tokens * 4 - 1))}…`;
        const budgetedMemory = limitContextBlock(contextoMemoriaAnterior ?? "", contextBudget.blocks.memoria);
        const budgetedGolden = limitContextBlock(goldenBlock, contextBudget.blocks.golden);
        const budgetedFeedback = limitContextBlock(feedbackBlock, contextBudget.blocks.feedback);
        const budgetedRag = limitContextBlock(documentRagBlock, contextBudget.blocks.rag);
        const analysisPrompt = (0, concessionariaProfiles_1.buildProfileAnalysisPrompt)({
            profile: promptProfile,
            dados: dadosForm,
            requisitosFormatados,
            tiposAnalise,
            tiposProjetoNome,
            escopo: escopoAnalise,
            promptCustomizado: [promptCustomizadoComPerfilBase, budgetedRag].filter(Boolean).join("\n\n") ||
                undefined,
            contextoRevisaoAnterior: budgetedMemory || undefined,
            feedbackAprendizado: budgetedFeedback || undefined,
            goldenCases: budgetedGolden || undefined,
            exemploSaidaEsperada: promptProfile === "eco101" ? (0, exemplosAnalise_1.buildEco101ExemploAnaliseBlock)() : undefined,
        });
        await updateJob(jobRef, solicitacaoRef, "analyzing", 68, "checklist");
        const sharedParts = [(0, openaiService_1.buildTextInput)(systemPrompt)];
        for (const norma of normasPDFs) {
            sharedParts.push((0, openaiService_1.buildFileInput)(norma.fonte.pdf, norma.buffer));
            sharedParts.push((0, openaiService_1.buildTextInput)(`[NORMA DE REFERÊNCIA: ${norma.fonte.titulo} — ${norma.fonte.orgao}]`));
        }
        if (pdfsOmitidos.length > 0) {
            sharedParts.push((0, openaiService_1.buildTextInput)(`[AVISO: PDFs omitidos por limite: ${pdfsOmitidos.join("; ")}]`));
        }
        if (splitNotices.length > 0) {
            sharedParts.push((0, openaiService_1.buildTextInput)(`[AVISO: documentos grandes fatiados para caber no contexto: ${splitNotices.join("; ")}. Trate partes do mesmo arquivo como um documento contínuo na consolidação.]`));
        }
        if (normasCustomPdfIds.length > 0) {
            sharedParts.push((0, openaiService_1.buildTextInput)(`[NORMAS CUSTOMIZADAS COM PDF ANEXADO NESTA CHAMADA: ${normasCustomPdfIds.join(", ")}]`));
        }
        if (normasCustomPdfFalhas.length > 0) {
            sharedParts.push((0, openaiService_1.buildTextInput)(`[AVISO: normas customizadas selecionadas, mas sem PDF anexado por falha de download: ${normasCustomPdfFalhas.join(", ")}. Use os metadados textuais do perfil e indique a limitação se precisar citar o conteúdo do PDF.]`));
        }
        const pdfItemsForPlan = pdfBuffers.map((pdf, index) => ({
            id: String(index),
            filename: pdf.filename,
            sizeBytes: pdf.buffer.length,
            tipoDocumento: pdf.tipoDocumento,
        }));
        const plannedBatches = escopoAnalise.incluirDocumentosProjeto && pdfBuffers.length > 0
            ? (0, pipeline_1.planDocumentBatches)(pdfItemsForPlan, {
                maxTokensPerBatch: analysisLimits_1.BATCH_MAX_TOKENS,
                maxBytesPerBatch: analysisLimits_1.BATCH_MAX_BYTES,
                maxItemsPerBatch: analysisLimits_1.BATCH_MAX_ITEMS,
            })
            : [{ batchIndex: 0, items: [], estimatedTokens: 0, totalBytes: 0 }];
        await jobRef.update((0, firestoreSanitizer_1.sanitizeForFirestore)({
            batchPlan: {
                count: plannedBatches.length,
                batches: plannedBatches.map((b) => ({
                    batchIndex: b.batchIndex,
                    filenames: b.items.map((it) => it.filename),
                    estimatedTokens: b.estimatedTokens,
                    totalBytes: b.totalBytes,
                })),
            },
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
        }));
        const savedBatchResults = Array.isArray(jobData.batchResults)
            ? jobData.batchResults
            : [];
        const batchResults = savedBatchResults
            .map((saved, index) => ({
            batchIndex: typeof saved.batchIndex === "number" ? saved.batchIndex : index,
            filenames: Array.isArray(saved.filenames)
                ? saved.filenames.map((name) => String(name))
                : [],
            tokensUsed: typeof saved.tokensUsed === "number" ? saved.tokensUsed : undefined,
            checklist: Array.isArray(saved.checklist) ? saved.checklist : [],
            parecerTecnico: typeof saved.parecerTecnico === "string" ? saved.parecerTecnico : "",
            dadosExtraidos: saved.dadosExtraidos && typeof saved.dadosExtraidos === "object"
                ? saved.dadosExtraidos
                : null,
            conferenciaInputs: Array.isArray(saved.conferenciaInputs)
                ? saved.conferenciaInputs
                : [],
            rawContent: typeof saved.rawContent === "string" ? saved.rawContent : "",
        }))
            .filter((saved) => saved.checklist.length > 0 || saved.parecerTecnico || saved.rawContent);
        const completedSourceBatches = new Set(batchResults
            .map((saved) => saved.batchIndex)
            .filter((index) => Number.isInteger(index) && index >= 0));
        const maxOut = (0, analysisLimits_1.maxOutputTokensPerBatch)(isProfile);
        const appendPdfParts = (parts, sourcePdfs) => {
            for (const pdf of sourcePdfs) {
                parts.push((0, openaiService_1.buildFileInput)(pdf.filename, pdf.buffer));
                parts.push((0, openaiService_1.buildTextInput)(buildDocumentoProjetoLabel(pdf.filename, arquivosMeta, pdf.url, pdf.sourceFilename)));
                const partLabel = (0, pipeline_1.buildPdfPartContextLabel)(pdf);
                if (partLabel)
                    parts.push((0, openaiService_1.buildTextInput)(partLabel));
            }
        };
        const runAnalyzeCall = async (parts) => (0, pipeline_1.withRetry)(() => (0, providerCall_1.providerCall)({
            jobRef,
            solicitacaoRef,
            parts,
            options: { maxOutputTokens: maxOut, temperature: 0.1, jsonMode: true },
        }), {
            maxAttempts: ANALYSIS_RETRY_MAX_ATTEMPTS,
            baseDelayMs: ANALYSIS_RETRY_BASE_DELAY_MS,
            isRetryable: (error) => (0, analysisPolicy_1.classifyAnalysisError)(error).retryable,
        });
        /**
         * Analisa um conjunto de PDFs. Se estourar contexto, fatia novamente e
         * reanalisa em subpassagens (sem derrubar o job).
         */
        const analyzePdfSetWithContextFallback = async (sourcePdfs, loteHint, depth = 0) => {
            const parts = [...sharedParts];
            if (escopoAnalise.incluirDocumentosProjeto) {
                appendPdfParts(parts, sourcePdfs);
            }
            if (loteHint)
                parts.push((0, openaiService_1.buildTextInput)(loteHint));
            parts.push((0, openaiService_1.buildTextInput)(analysisPrompt));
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
            }
            catch (err) {
                const shouldSplitForRateLimit = (0, pipeline_1.isLikelyRateLimitError)(err) &&
                    depth < RATE_LIMIT_FALLBACK_MAX_DEPTH &&
                    sourcePdfs.length > 0;
                if (shouldSplitForRateLimit) {
                    console.warn(`Rate limit/429 (depth=${depth}); aguardando e reduzindo lote de ${sourcePdfs.length} PDF(s).`, err instanceof Error ? err.message : err);
                    await sleep(RATE_LIMIT_COOLDOWN_MS * (depth + 1));
                    if (sourcePdfs.length === 1) {
                        const only = sourcePdfs[0];
                        const finer = await (0, pipeline_1.splitPdfByPages)(only.buffer, only.sourceFilename || only.filename, {
                            maxBytesPerPart: Math.max(2 * 1024 * 1024, Math.floor(only.buffer.length / 2)),
                            maxTokensPerPart: Math.max(25_000, Math.floor(analysisLimits_1.PDF_PART_MAX_TOKENS / 3)),
                            overlapPages: 1,
                            maxParts: 8,
                        });
                        if (finer.length <= 1)
                            throw err;
                        const results = [];
                        for (let s = 0; s < finer.length; s++) {
                            const slice = finer[s];
                            const item = {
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
                            const sub = await analyzePdfSetWithContextFallback([item], `[RECORTE ${s + 1}/${finer.length} apos limite/rate 429 - consolidar com os demais.]`, depth + 1);
                            results.push(...sub);
                            if (s < finer.length - 1)
                                await sleep(RATE_LIMIT_COOLDOWN_MS);
                        }
                        return results;
                    }
                    const mid = Math.ceil(sourcePdfs.length / 2);
                    const groups = [sourcePdfs.slice(0, mid), sourcePdfs.slice(mid)].filter((group) => group.length > 0);
                    const results = [];
                    for (let g = 0; g < groups.length; g++) {
                        const sub = await analyzePdfSetWithContextFallback(groups[g], `[SUBLOTE ${g + 1}/${groups.length} apos limite/rate 429 - consolidar com os demais.]`, depth + 1);
                        results.push(...sub);
                        if (g < groups.length - 1)
                            await sleep(RATE_LIMIT_COOLDOWN_MS);
                    }
                    return results;
                }
                if (!(0, pipeline_1.isLikelyContextWindowError)(err) || depth >= 2 || sourcePdfs.length === 0) {
                    throw err;
                }
                console.warn(`Contexto estourado (depth=${depth}); fatiando ${sourcePdfs.length} PDF(s) e reanalisando…`, err instanceof Error ? err.message : err);
                // 1 PDF no lote: fatia o arquivo. Vários: analisa um a um.
                if (sourcePdfs.length === 1) {
                    const only = sourcePdfs[0];
                    const finer = await (0, pipeline_1.splitPdfByPages)(only.buffer, only.sourceFilename || only.filename, {
                        maxBytesPerPart: Math.max(4 * 1024 * 1024, Math.floor(only.buffer.length / 2)),
                        maxTokensPerPart: Math.max(40_000, Math.floor(analysisLimits_1.PDF_PART_MAX_TOKENS / 2)),
                        overlapPages: 1,
                        maxParts: 4,
                    });
                    if (finer.length <= 1)
                        throw err;
                    const results = [];
                    for (let s = 0; s < finer.length; s++) {
                        const slice = finer[s];
                        const item = {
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
                        const sub = await analyzePdfSetWithContextFallback([item], `[RECORTE ${s + 1}/${finer.length} após overflow de contexto — consolidar com os demais.]`, depth + 1);
                        results.push(...sub);
                    }
                    return results;
                }
                const results = [];
                for (let p = 0; p < sourcePdfs.length; p++) {
                    const sub = await analyzePdfSetWithContextFallback([sourcePdfs[p]], `[SUBLOTE ${p + 1}/${sourcePdfs.length} após overflow — um arquivo por chamada.]`, depth + 1);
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
            const pdfsInBatch = batch.items.length > 0
                ? batch.items
                    .map((it) => pdfBuffers[Number(it.id)])
                    .filter(Boolean)
                : escopoAnalise.incluirDocumentosProjeto
                    ? []
                    : [];
            const sourcePdfs = escopoAnalise.incluirDocumentosProjeto
                ? pdfsInBatch.length > 0
                    ? pdfsInBatch
                    : pdfBuffers
                : [];
            const loteHint = plannedBatches.length > 1 || sourcePdfs.some((p) => (p.partCount ?? 1) > 1)
                ? `[LOTE ${i + 1}/${plannedBatches.length} — analisar estes PDFs/partes: ${sourcePdfs
                    .map((p) => p.filename)
                    .join(", ")}. Outros lotes/partes serão analisados em passagens separadas e consolidados depois. Não declare ausência só porque a informação pode estar em outro lote/parte.]`
                : "";
            const progress = Math.min(84, 68 + Math.round((i / plannedBatches.length) * 16));
            await updateJob(jobRef, solicitacaoRef, "analyzing", progress, "checklist", {}, plannedBatches.length > 1
                ? { loteAtual: i + 1, loteTotal: plannedBatches.length }
                : {});
            const parsedList = await analyzePdfSetWithContextFallback(sourcePdfs, loteHint, 0);
            for (const parsed of parsedList) {
                batchResults.push({
                    ...parsed,
                    batchIndex: i,
                });
            }
            completedSourceBatches.add(i);
            await jobRef.update((0, firestoreSanitizer_1.sanitizeForFirestore)({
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
                updatedAt: firestore_1.FieldValue.serverTimestamp(),
            }));
            const hasMoreBatches = i < plannedBatches.length - 1;
            if (hasMoreBatches && Date.now() - startedMs > analysisLimits_1.CONTINUATION_RUNTIME_BUDGET_MS) {
                await updateJob(jobRef, solicitacaoRef, "queued", progress, "continuation", {
                    continuation: {
                        requested: true,
                        reason: "runtime_budget",
                        completedBatches: Array.from(completedSourceBatches).sort((a, b) => a - b),
                        plannedBatches: plannedBatches.length,
                        lastBatchIndex: i,
                        requestedAt: firestore_1.FieldValue.serverTimestamp(),
                    },
                    stageMsAccum: (0, analisePrepReuse_1.mergeStageMs)(previousStageMs, stageMs),
                    downloadCountAccum: previousDownloadCount + downloadCount,
                });
                console.log(`Job ${params.jobId}: execucao pausada para continuacao apos lote ${i + 1}/${plannedBatches.length}.`);
                return;
            }
        }
        stageMs.analyze = analyzeTimer();
        await updateJob(jobRef, solicitacaoRef, "generating_report", 88, "parecer");
        lastStage = "consolidate";
        const consolidateTimer = stageTimer();
        const mergedChecklist = (0, pipeline_1.mergeChecklistItems)(batchResults.map((b) => b.checklist));
        const mergedDados = (0, pipeline_1.mergeDadosExtraidos)(batchResults.map((b) => b.dadosExtraidos));
        const mergedConferencia = (0, pipeline_1.mergeConferenciaInputs)(batchResults.map((b) => b.conferenciaInputs));
        let mergedParecer = (0, pipeline_1.consolidatePareceres)(batchResults.map((b) => ({ filenames: b.filenames, parecer: b.parecerTecnico })));
        let synthesizeTokens = 0;
        if (batchResults.length > 1 && escopoAnalise.gerarParecerTecnico) {
            try {
                const synthPrompt = (0, pipeline_1.buildSynthesizeParecerPrompt)(batchResults.map((b) => ({ filenames: b.filenames, parecer: b.parecerTecnico })), (0, pipeline_1.summarizeChecklistForSynthesis)(mergedChecklist));
                const synth = await (0, pipeline_1.withRetry)(() => (0, providerCall_1.providerCall)({
                    jobRef,
                    solicitacaoRef,
                    parts: [(0, openaiService_1.buildTextInput)(synthPrompt)],
                    options: { maxOutputTokens: maxOut, temperature: 0.1 },
                }), {
                    maxAttempts: 4,
                    baseDelayMs: ANALYSIS_RETRY_BASE_DELAY_MS,
                    isRetryable: (error) => (0, analysisPolicy_1.classifyAnalysisError)(error).retryable,
                });
                const synthesized = synth.content?.trim();
                if (synthesized && synthesized.length > 80) {
                    mergedParecer = synthesized;
                    synthesizeTokens = typeof synth.tokensUsed === "number" ? synth.tokensUsed : 0;
                }
            }
            catch (synthErr) {
                console.warn("Síntese de parecer multi-lote falhou; usando concatenação:", synthErr instanceof Error ? synthErr.message : synthErr);
            }
        }
        const checklistFinal = escopoAnalise.gerarChecklistConformidade ? mergedChecklist : [];
        const evidenceVerification = (0, evidenceVerifier_1.verificarEvidencias)(checklistFinal);
        const parecerFinal = escopoAnalise.gerarParecerTecnico ? mergedParecer : "";
        const conferenciaFinal = (0, consistencyAnalyzer_1.complementarConferenciaDeterministica)(mergedConferencia, {
            interessado: dadosForm.interessado,
            rodovia: dadosForm.rodovia,
            kilometragem: dadosForm.kilometragem,
            municipioEstado: dadosForm.municipioEstado,
            uf: dadosForm.uf,
            extensao: dadosForm.extensao,
            numeroArt: dadosForm.numeroArt,
            responsavelTecnico: dadosForm.responsavelTecnico,
            tipoIntervencaoDetalhado: dadosForm.tipoIntervencaoDetalhado,
        }, mergedDados);
        const resultContent = batchResults.length === 1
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
        const tokensUsedTotal = batchResults.reduce((sum, b) => sum + (typeof b.tokensUsed === "number" ? b.tokensUsed : 0), 0) + synthesizeTokens;
        const result = { content: resultContent, tokensUsed: tokensUsedTotal || undefined };
        // Snapshot da versão anterior (se existir) + grava versão atual antes de sobrescrever no doc pai
        const snapAntes = await solicitacaoRef.get();
        const dataAntes = snapAntes.data() || {};
        const evalCasoId = (0, evalAssertividadeCliente_1.resolveEvalCasoIdPorTipo)(tipoAnaliseId || dataAntes.tipoAnaliseId || null);
        let assertividadeScore = null;
        if (evalCasoId) {
            const textoScore = [
                parecerFinal || "",
                escopoAnalise.gerarChecklistConformidade ? JSON.stringify(checklistFinal) : "",
            ].join("\n");
            const scored = (0, evalAssertividadeCliente_1.scoreRelatorioContraEval)(evalCasoId, textoScore);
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
        const versaoAnterior = typeof dataAntes.analiseVersaoAtual === "number" ? dataAntes.analiseVersaoAtual : 0;
        const novaVersao = versaoAnterior + 1;
        const versoesRef = solicitacaoRef.collection("analiseVersoes");
        if (versaoAnterior > 0 ||
            dataAntes.parecerTecnico ||
            dataAntes.checklistConformidade ||
            dataAntes.relatorioIA) {
            // Preserva o estado anterior como versão N (se ainda não havia contador, vira v1)
            const versaoParaArquivar = versaoAnterior > 0 ? versaoAnterior : 1;
            await versoesRef.doc(`v${versaoParaArquivar}`).set((0, firestoreSanitizer_1.sanitizeForFirestore)({
                solicitacaoId: params.solicitacaoId,
                versao: versaoParaArquivar,
                jobId: dataAntes.activeAnaliseJobId ?? null,
                tipoAnaliseId: dataAntes.tipoAnaliseId ?? null,
                tipoRelatorio: dataAntes.tipoRelatorio ?? null,
                parecerTecnico: dataAntes.parecerTecnico ?? null,
                checklistConformidade: dataAntes.checklistConformidade ?? null,
                relatorioIA: dataAntes.relatorioIA ?? null,
                createdAt: firestore_1.FieldValue.serverTimestamp(),
                arquivadoEm: firestore_1.FieldValue.serverTimestamp(),
            }), { merge: true });
        }
        const versaoCorrente = versaoAnterior > 0 ? novaVersao : 1;
        await versoesRef.doc(`v${versaoCorrente}`).set((0, firestoreSanitizer_1.sanitizeForFirestore)({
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
            createdAt: firestore_1.FieldValue.serverTimestamp(),
            ...(assertividadeScore ? { assertividadeScore } : {}),
        }));
        lastStage = "consolidate";
        stageMs.consolidate = consolidateTimer();
        const telemetry = {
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
            stageMs: (0, analisePrepReuse_1.mergeStageMs)(previousStageMs, stageMs),
            documentRag: documentRagTelemetry,
            failedStage: null,
            errorCode: null,
        };
        await solicitacaoRef.update((0, firestoreSanitizer_1.sanitizeForFirestore)({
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
            analisadoEm: firestore_1.FieldValue.serverTimestamp(),
            analiseJobStatus: "completed",
            analiseJobProgress: 100,
            fichaAnalise: (0, fichaAnalise_1.aplicarResultadoNaFicha)({
                anterior: dataAntes.fichaAnalise,
                identificacao: (0, fichaAnalise_1.identificacaoDaSolicitacao)({ ...dataAntes, tipoAnaliseNomeUsado: tipoAnaliseDoc?.nome ?? dataAntes.tipoAnaliseNomeUsado }, mergedDados),
                apontamentos: (0, fichaAnalise_1.apontamentosDeItens)(checklistFinal),
                etapa: (0, fichaAnalise_1.parseEtapa)(dataAntes.analiseEtapa),
                tipoAnaliseId: typeof dataAntes.tipoAnaliseId === "string" ? dataAntes.tipoAnaliseId : null,
                volumesEsperados: (tipoAnaliseDoc?.volumes ?? [])
                    .map((volume) => volume.id)
                    .filter(Boolean),
            }),
            analiseEtapa: firestore_1.FieldValue.delete(),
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
                : { assertividadeScore: firestore_1.FieldValue.delete() }),
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
        }));
        await (0, analysisJobFinalizers_1.finalizeAnalysisJob)({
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
    }
    catch (error) {
        console.error(`Job ${params.jobId} falhou:`, error);
        const classified = (0, analysisPolicy_1.classifyAnalysisError)(error);
        const code = classified.code;
        const message = classified.message;
        const telemetry = {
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
            stageMs: (0, analisePrepReuse_1.mergeStageMs)(previousStageMs, stageMs),
            failedStage: lastStage,
            errorCode: code,
        };
        await (0, analysisJobFinalizers_1.finalizeAnalysisJob)({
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
//# sourceMappingURL=analiseJobProcessor.js.map