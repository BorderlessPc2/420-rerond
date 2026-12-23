"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getFilaSnapshot = getFilaSnapshot;
exports.ensureQueueProgress = ensureQueueProgress;
exports.createJobInTransaction = createJobInTransaction;
exports.enqueueOrStartAnalise = enqueueOrStartAnalise;
exports.promoteNextInQueue = promoteNextInQueue;
exports.clearRunningAndPromote = clearRunningAndPromote;
exports.removeFromQueue = removeFromQueue;
exports.reorderQueue = reorderQueue;
const firestore_1 = require("firebase-admin/firestore");
const firestoreSanitizer_1 = require("./firestoreSanitizer");
const analysisPolicy_1 = require("./analysisPolicy");
const FILA_COLLECTION = "analiseFila";
const ACTIVE_JOB_STATES = new Set([
    "uploaded",
    "queued",
    "extracting",
    "analyzing",
    "generating_report",
    "retry_waiting",
    "continuation_waiting",
]);
function filaRef(db, userId) {
    return db.collection(FILA_COLLECTION).doc(userId);
}
async function getFilaSnapshot(db, userId) {
    const snap = await filaRef(db, userId).get();
    return snap.exists ? snap.data() : null;
}
async function isRunningJobHealthy(db, collection, running) {
    if (!running?.solicitacaoId || !running.jobId)
        return false;
    const jobSnap = await db
        .collection(collection)
        .doc(running.solicitacaoId)
        .collection("analiseJobs")
        .doc(running.jobId)
        .get();
    if (!jobSnap.exists)
        return false;
    const job = jobSnap.data() ?? {};
    const state = String(job.state ?? "");
    if (!ACTIVE_JOB_STATES.has(state))
        return false;
    const heartbeatAt = job.heartbeatAt?.toMillis?.() ?? job.updatedAt?.toMillis?.() ?? 0;
    const deadlineAt = job.deadlineAt?.toMillis?.() ?? 0;
    if ((0, analysisPolicy_1.isJobStale)(state, heartbeatAt))
        return false;
    if (deadlineAt && deadlineAt <= Date.now())
        return false;
    return true;
}
function defaultEscopoFromQueue(raw) {
    const row = raw && typeof raw === "object" ? raw : {};
    return {
        incluirDadosFormulario: row.incluirDadosFormulario !== false,
        incluirDocumentosProjeto: row.incluirDocumentosProjeto !== false,
        gerarChecklistConformidade: row.gerarChecklistConformidade !== false,
        gerarParecerTecnico: row.gerarParecerTecnico !== false,
    };
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function isRetryableTransactionError(error) {
    const code = typeof error === "object" && error !== null && "code" in error
        ? Number(error.code)
        : NaN;
    const message = error instanceof Error ? error.message.toLowerCase() : "";
    return code === 10 || code === 14 || code === 4 || message.includes("transaction") || message.includes("aborted");
}
/** Avança a fila quando não há job saudável em `running` mas existem itens aguardando. */
async function ensureQueueProgress(params) {
    try {
        const ref = filaRef(params.db, params.userId);
        const snap = await ref.get();
        if (!snap.exists)
            return false;
        const data = snap.data();
        const items = data.items ?? [];
        if (items.length === 0)
            return false;
        const runningHealthy = await isRunningJobHealthy(params.db, params.collection, data.running);
        if (runningHealthy)
            return false;
        if (data.running) {
            await ref.set({ running: null, updatedAt: firestore_1.FieldValue.serverTimestamp() }, { merge: true });
        }
        await promoteNextInQueue(params);
        return true;
    }
    catch (error) {
        console.error("ensureQueueProgress failed", { userId: params.userId, error });
        if (params.silent)
            return false;
        throw error;
    }
}
function createJobInTransaction(transaction, params) {
    const solicitacaoRef = params.db.collection(params.collection).doc(params.solicitacaoId);
    const jobRef = solicitacaoRef.collection("analiseJobs").doc(params.jobId);
    transaction.set(jobRef, (0, firestoreSanitizer_1.sanitizeForFirestore)({
        id: params.jobId,
        solicitacaoId: params.solicitacaoId,
        state: "queued",
        progress: 12,
        stage: "prep",
        promptCustomizado: params.promptCustomizado ?? null,
        tiposProjetoPraComparar: params.tiposProjetoPraComparar,
        escopoAnalise: params.escopoAnalise,
        createdBy: params.userId,
        phase: "initial",
        createdAt: firestore_1.FieldValue.serverTimestamp(),
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
        heartbeatAt: firestore_1.FieldValue.serverTimestamp(),
        deadlineAt: new Date(Date.now() + analysisPolicy_1.JOB_LIMITS.absoluteDeadlineMs),
        attemptCount: 0,
        retryCount: 0,
        continuationCount: 0,
        providerCallCount: 0,
        manualRetryCount: 0,
        maxRetries: analysisPolicy_1.JOB_LIMITS.maxRetries,
        maxContinuations: analysisPolicy_1.JOB_LIMITS.maxContinuations,
        maxProviderCalls: analysisPolicy_1.JOB_LIMITS.maxProviderCalls,
        retryable: true,
        failureCategory: null,
    }));
    transaction.update(solicitacaoRef, (0, firestoreSanitizer_1.sanitizeForFirestore)({
        activeAnaliseJobId: params.jobId,
        analiseJobStatus: "queued",
        analiseJobProgress: 12,
        analiseJobStage: "prep",
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
    }));
    transaction.set(filaRef(params.db, params.userId), (0, firestoreSanitizer_1.sanitizeForFirestore)({
        running: {
            solicitacaoId: params.solicitacaoId,
            jobId: params.jobId,
            titulo: params.titulo ?? null,
        },
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
    }), { merge: true });
}
async function enqueueOrStartAnalise(params) {
    if (params.solicitacaoHasActiveJob && params.activeJobId) {
        return {
            kind: "started",
            jobId: params.activeJobId,
            solicitacaoId: params.solicitacaoId,
            reused: true,
        };
    }
    await ensureQueueProgress({
        db: params.db,
        collection: params.collection,
        userId: params.userId,
        silent: true,
    });
    const filaSnap = await filaRef(params.db, params.userId).get();
    const filaData = filaSnap.exists ? filaSnap.data() : null;
    const items = [...(filaData?.items ?? [])];
    const runningHealthy = await isRunningJobHealthy(params.db, params.collection, filaData?.running);
    const userBusy = runningHealthy;
    if (!userBusy) {
        const jobRef = params.db.collection(params.collection).doc(params.solicitacaoId).collection("analiseJobs").doc();
        const jobId = jobRef.id;
        const created = await params.db.runTransaction(async (transaction) => {
            const solicitacaoSnap = await transaction.get(params.db.collection(params.collection).doc(params.solicitacaoId));
            const current = solicitacaoSnap.data() ?? {};
            const currentJobId = current.activeAnaliseJobId ? String(current.activeAnaliseJobId) : null;
            const currentStatus = current.analiseJobStatus ? String(current.analiseJobStatus) : null;
            if (currentJobId && currentStatus && ACTIVE_JOB_STATES.has(currentStatus)) {
                const currentJobRef = params.db
                    .collection(params.collection)
                    .doc(params.solicitacaoId)
                    .collection("analiseJobs")
                    .doc(currentJobId);
                const currentJobSnapshot = await transaction.get(currentJobRef);
                const currentJob = currentJobSnapshot.data() ?? {};
                const heartbeatAt = currentJob.heartbeatAt?.toMillis?.() ?? currentJob.updatedAt?.toMillis?.() ?? 0;
                const deadlineAt = currentJob.deadlineAt?.toMillis?.() ?? 0;
                const stale = (0, analysisPolicy_1.isJobStale)(currentStatus, heartbeatAt) || Boolean(deadlineAt && deadlineAt <= Date.now());
                if (!stale)
                    return false;
                transaction.update(currentJobRef, (0, firestoreSanitizer_1.sanitizeForFirestore)({
                    state: "stale",
                    progress: 0,
                    stage: "stale",
                    error: {
                        code: "job_stale",
                        message: "A análise anterior foi interrompida por falta de atualização dentro do prazo.",
                    },
                    failureCategory: deadlineAt && deadlineAt <= Date.now() ? "unknown" : "connection_error",
                    retryable: false,
                    completedAt: firestore_1.FieldValue.serverTimestamp(),
                    updatedAt: firestore_1.FieldValue.serverTimestamp(),
                }));
            }
            const filaTxn = await transaction.get(filaRef(params.db, params.userId));
            const filaTxnData = filaTxn.data();
            const stillRunning = filaTxnData?.running?.jobId &&
                filaTxnData.running.solicitacaoId &&
                filaTxnData.running.solicitacaoId !== params.solicitacaoId;
            if (stillRunning) {
                return false;
            }
            createJobInTransaction(transaction, {
                db: params.db,
                collection: params.collection,
                solicitacaoId: params.solicitacaoId,
                jobId,
                userId: params.userId,
                promptCustomizado: params.promptCustomizado,
                tiposProjetoPraComparar: params.tiposProjetoPraComparar,
                escopoAnalise: params.escopoAnalise,
                titulo: params.titulo,
            });
            return true;
        });
        if (!created) {
            const retryCount = params.__enqueueRetry ?? 0;
            if (retryCount >= 3) {
                throw new Error("Não foi possível iniciar a análise agora. Tente novamente em instantes.");
            }
            return enqueueOrStartAnalise({
                ...params,
                solicitacaoHasActiveJob: false,
                activeJobId: null,
                __enqueueRetry: retryCount + 1,
            });
        }
        return { kind: "started", jobId, solicitacaoId: params.solicitacaoId };
    }
    const duplicate = items.findIndex((item) => item.solicitacaoId === params.solicitacaoId);
    if (duplicate >= 0) {
        items[duplicate] = {
            ...items[duplicate],
            promptCustomizado: params.promptCustomizado ?? null,
            tiposProjetoPraComparar: params.tiposProjetoPraComparar,
            escopoAnalise: params.escopoAnalise,
            titulo: params.titulo ?? items[duplicate].titulo,
        };
        await filaRef(params.db, params.userId).set((0, firestoreSanitizer_1.sanitizeForFirestore)({ items, updatedAt: firestore_1.FieldValue.serverTimestamp() }), { merge: true });
        return {
            kind: "queued",
            solicitacaoId: params.solicitacaoId,
            queueItemId: items[duplicate].id,
            position: duplicate + 1,
        };
    }
    const queueItemId = params.db.collection(FILA_COLLECTION).doc().id;
    const newItem = {
        id: queueItemId,
        solicitacaoId: params.solicitacaoId,
        titulo: params.titulo ?? null,
        promptCustomizado: params.promptCustomizado ?? null,
        tiposProjetoPraComparar: params.tiposProjetoPraComparar,
        escopoAnalise: params.escopoAnalise,
        enqueuedAt: firestore_1.Timestamp.now(),
    };
    items.push(newItem);
    await filaRef(params.db, params.userId).set((0, firestoreSanitizer_1.sanitizeForFirestore)({
        items,
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
    }), { merge: true });
    return {
        kind: "queued",
        solicitacaoId: params.solicitacaoId,
        queueItemId,
        position: items.length,
    };
}
async function promoteNextInQueue(params, attempt = 0) {
    const ref = filaRef(params.db, params.userId);
    const maxAttempts = 6;
    try {
        let skippedInvalid = false;
        await params.db.runTransaction(async (transaction) => {
            const filaSnap = await transaction.get(ref);
            if (!filaSnap.exists)
                return;
            const data = filaSnap.data();
            const items = [...(data.items ?? [])];
            const next = items.shift();
            if (!next) {
                transaction.set(ref, (0, firestoreSanitizer_1.sanitizeForFirestore)({
                    running: null,
                    items,
                    updatedAt: firestore_1.FieldValue.serverTimestamp(),
                }), { merge: true });
                return;
            }
            const solicitacaoRef = params.db.collection(params.collection).doc(next.solicitacaoId);
            const solicitacaoSnap = await transaction.get(solicitacaoRef);
            if (!solicitacaoSnap.exists) {
                skippedInvalid = true;
                transaction.set(ref, (0, firestoreSanitizer_1.sanitizeForFirestore)({
                    items,
                    updatedAt: firestore_1.FieldValue.serverTimestamp(),
                }), { merge: true });
                return;
            }
            const jobRef = solicitacaoRef.collection("analiseJobs").doc();
            const tipos = Array.isArray(next.tiposProjetoPraComparar)
                ? next.tiposProjetoPraComparar.filter((t) => typeof t === "string")
                : [];
            createJobInTransaction(transaction, {
                db: params.db,
                collection: params.collection,
                solicitacaoId: next.solicitacaoId,
                jobId: jobRef.id,
                userId: params.userId,
                promptCustomizado: next.promptCustomizado ?? undefined,
                tiposProjetoPraComparar: tipos,
                escopoAnalise: defaultEscopoFromQueue(next.escopoAnalise),
                titulo: next.titulo,
            });
            transaction.set(ref, (0, firestoreSanitizer_1.sanitizeForFirestore)({
                items,
                updatedAt: firestore_1.FieldValue.serverTimestamp(),
            }), { merge: true });
        });
        if (skippedInvalid) {
            const after = await ref.get();
            const remaining = after.data()?.items ?? [];
            if (remaining.length > 0) {
                await promoteNextInQueue(params, attempt);
            }
            return;
        }
    }
    catch (error) {
        if (isRetryableTransactionError(error) && attempt < maxAttempts) {
            await sleep(80 + attempt * 120);
            await promoteNextInQueue(params, attempt + 1);
            return;
        }
        throw error;
    }
}
async function clearRunningAndPromote(params) {
    if (!params.userId)
        return;
    const ref = filaRef(params.db, params.userId);
    const filaSnap = await ref.get();
    if (!filaSnap.exists)
        return;
    const data = filaSnap.data();
    const matches = data.running?.jobId === params.jobId &&
        data.running?.solicitacaoId === params.solicitacaoId;
    if (matches) {
        await ref.set({ running: null, updatedAt: firestore_1.FieldValue.serverTimestamp() }, { merge: true });
        await promoteNextInQueue({ db: params.db, collection: params.collection, userId: params.userId });
        return;
    }
    const runningHealthy = await isRunningJobHealthy(params.db, params.collection, data.running);
    if (!runningHealthy) {
        await ensureQueueProgress({
            db: params.db,
            collection: params.collection,
            userId: params.userId,
        });
        return;
    }
    if (!data.running && (data.items?.length ?? 0) > 0) {
        await promoteNextInQueue({ db: params.db, collection: params.collection, userId: params.userId });
    }
}
async function removeFromQueue(userId, queueItemId) {
    const db = (0, firestore_1.getFirestore)();
    const ref = filaRef(db, userId);
    await db.runTransaction(async (transaction) => {
        const snap = await transaction.get(ref);
        if (!snap.exists)
            return;
        const data = snap.data();
        const items = (data.items ?? []).filter((item) => item.id !== queueItemId);
        transaction.update(ref, (0, firestoreSanitizer_1.sanitizeForFirestore)({ items, updatedAt: firestore_1.FieldValue.serverTimestamp() }));
    });
}
async function reorderQueue(userId, queueItemIds) {
    const db = (0, firestore_1.getFirestore)();
    const ref = filaRef(db, userId);
    await db.runTransaction(async (transaction) => {
        const snap = await transaction.get(ref);
        if (!snap.exists)
            return;
        const data = snap.data();
        const byId = new Map((data.items ?? []).map((item) => [item.id, item]));
        const reordered = queueItemIds.map((id) => byId.get(id)).filter(Boolean);
        if (reordered.length !== byId.size) {
            throw new Error("Lista de reordenação inválida.");
        }
        transaction.update(ref, (0, firestoreSanitizer_1.sanitizeForFirestore)({ items: reordered, updatedAt: firestore_1.FieldValue.serverTimestamp() }));
    });
}
//# sourceMappingURL=analiseQueueService.js.map