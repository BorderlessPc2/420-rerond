import { FieldValue, type Firestore, getFirestore, type Transaction } from "firebase-admin/firestore";
import { sanitizeForFirestore } from "./firestoreSanitizer";
import { JOB_LIMITS, isJobStale } from "./analysisPolicy";
import type { EscopoAnalisePrompt } from "../config/prompts";
import type { TipoRelatorio } from "./normasService";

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

export type AnaliseFilaItem = {
  id: string;
  solicitacaoId: string;
  titulo?: string | null;
  promptCustomizado?: string | null;
  tiposProjetoPraComparar?: string[];
  escopoAnalise?: EscopoAnalisePrompt;
  enqueuedAt?: unknown;
};

export type AnaliseFilaDoc = {
  running: {
    solicitacaoId: string;
    jobId: string;
    titulo?: string | null;
  } | null;
  items: AnaliseFilaItem[];
  updatedAt?: unknown;
};

export type CreateAnaliseJobResult =
  | { kind: "started"; jobId: string; solicitacaoId: string; reused?: boolean }
  | { kind: "queued"; solicitacaoId: string; queueItemId: string; position: number };

function filaRef(db: Firestore, userId: string) {
  return db.collection(FILA_COLLECTION).doc(userId);
}

export async function getFilaSnapshot(db: Firestore, userId: string) {
  const snap = await filaRef(db, userId).get();
  return snap.exists ? (snap.data() as AnaliseFilaDoc) : null;
}

async function isRunningJobHealthy(
  db: Firestore,
  collection: string,
  running: { solicitacaoId: string; jobId: string } | null | undefined,
): Promise<boolean> {
  if (!running?.solicitacaoId || !running.jobId) return false;
  const jobSnap = await db
    .collection(collection)
    .doc(running.solicitacaoId)
    .collection("analiseJobs")
    .doc(running.jobId)
    .get();
  if (!jobSnap.exists) return false;
  const job = jobSnap.data() ?? {};
  const state = String(job.state ?? "");
  if (!ACTIVE_JOB_STATES.has(state)) return false;
  const heartbeatAt = job.heartbeatAt?.toMillis?.() ?? job.updatedAt?.toMillis?.() ?? 0;
  const deadlineAt = job.deadlineAt?.toMillis?.() ?? 0;
  if (isJobStale(state, heartbeatAt)) return false;
  if (deadlineAt && deadlineAt <= Date.now()) return false;
  return true;
}

export function createJobInTransaction(
  transaction: Transaction,
  params: {
    db: Firestore;
    collection: string;
    solicitacaoId: string;
    jobId: string;
    userId: string;
    promptCustomizado?: string;
    tiposProjetoPraComparar: TipoRelatorio[];
    escopoAnalise: EscopoAnalisePrompt;
    titulo?: string | null;
  },
): void {
  const solicitacaoRef = params.db.collection(params.collection).doc(params.solicitacaoId);
  const jobRef = solicitacaoRef.collection("analiseJobs").doc(params.jobId);

  transaction.set(
    jobRef,
    sanitizeForFirestore({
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
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      heartbeatAt: FieldValue.serverTimestamp(),
      deadlineAt: new Date(Date.now() + JOB_LIMITS.absoluteDeadlineMs),
      attemptCount: 0,
      retryCount: 0,
      continuationCount: 0,
      providerCallCount: 0,
      manualRetryCount: 0,
      maxRetries: JOB_LIMITS.maxRetries,
      maxContinuations: JOB_LIMITS.maxContinuations,
      maxProviderCalls: JOB_LIMITS.maxProviderCalls,
      retryable: true,
      failureCategory: null,
    }),
  );

  transaction.update(
    solicitacaoRef,
    sanitizeForFirestore({
      activeAnaliseJobId: params.jobId,
      analiseJobStatus: "queued",
      analiseJobProgress: 12,
      updatedAt: FieldValue.serverTimestamp(),
    }),
  );

  transaction.set(
    filaRef(params.db, params.userId),
    sanitizeForFirestore({
      running: {
        solicitacaoId: params.solicitacaoId,
        jobId: params.jobId,
        titulo: params.titulo ?? null,
      },
      updatedAt: FieldValue.serverTimestamp(),
    }),
    { merge: true },
  );
}

export async function enqueueOrStartAnalise(params: {
  db: Firestore;
  collection: string;
  solicitacaoId: string;
  userId: string;
  titulo?: string | null;
  promptCustomizado?: string;
  tiposProjetoPraComparar: TipoRelatorio[];
  escopoAnalise: EscopoAnalisePrompt;
  solicitacaoHasActiveJob: boolean;
  activeJobId: string | null;
}): Promise<CreateAnaliseJobResult> {
  const filaSnap = await filaRef(params.db, params.userId).get();
  const filaData = filaSnap.exists ? (filaSnap.data() as AnaliseFilaDoc) : null;
  const items = [...(filaData?.items ?? [])];

  if (params.solicitacaoHasActiveJob && params.activeJobId) {
    return {
      kind: "started",
      jobId: params.activeJobId,
      solicitacaoId: params.solicitacaoId,
      reused: true,
    };
  }

  const runningHealthy = await isRunningJobHealthy(params.db, params.collection, filaData?.running);

  if (!runningHealthy && filaData?.running) {
    await filaRef(params.db, params.userId).set(
      { running: null, updatedAt: FieldValue.serverTimestamp() },
      { merge: true },
    );
  }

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
        const stale = isJobStale(currentStatus, heartbeatAt) || Boolean(deadlineAt && deadlineAt <= Date.now());
        if (!stale) return false;
        transaction.update(currentJobRef, sanitizeForFirestore({
          state: "stale",
          progress: 0,
          stage: "stale",
          error: {
            code: "job_stale",
            message: "A análise anterior foi interrompida por falta de atualização dentro do prazo.",
          },
          failureCategory: deadlineAt && deadlineAt <= Date.now() ? "unknown" : "connection_error",
          retryable: false,
          completedAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        }));
      }

      const filaTxn = await transaction.get(filaRef(params.db, params.userId));
      const filaTxnData = filaTxn.data() as AnaliseFilaDoc | undefined;
      const stillRunning =
        filaTxnData?.running?.jobId &&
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
      return enqueueOrStartAnalise({ ...params, solicitacaoHasActiveJob: false, activeJobId: null });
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
    await filaRef(params.db, params.userId).set(
      sanitizeForFirestore({ items, updatedAt: FieldValue.serverTimestamp() }),
      { merge: true },
    );
    return {
      kind: "queued",
      solicitacaoId: params.solicitacaoId,
      queueItemId: items[duplicate].id,
      position: duplicate + 1,
    };
  }

  const queueItemId = params.db.collection(FILA_COLLECTION).doc().id;
  const newItem: AnaliseFilaItem = {
    id: queueItemId,
    solicitacaoId: params.solicitacaoId,
    titulo: params.titulo ?? null,
    promptCustomizado: params.promptCustomizado ?? null,
    tiposProjetoPraComparar: params.tiposProjetoPraComparar,
    escopoAnalise: params.escopoAnalise,
    enqueuedAt: FieldValue.serverTimestamp(),
  };

  items.push(newItem);

  await filaRef(params.db, params.userId).set(
    sanitizeForFirestore({
      items,
      updatedAt: FieldValue.serverTimestamp(),
    }),
    { merge: true },
  );

  return {
    kind: "queued",
    solicitacaoId: params.solicitacaoId,
    queueItemId,
    position: items.length,
  };
}

export async function promoteNextInQueue(params: {
  db: Firestore;
  collection: string;
  userId: string;
}): Promise<void> {
  const ref = filaRef(params.db, params.userId);

  await params.db.runTransaction(async (transaction) => {
    const filaSnap = await transaction.get(ref);
    if (!filaSnap.exists) return;
    const data = filaSnap.data() as AnaliseFilaDoc;
    const items = [...(data.items ?? [])];
    const next = items.shift();
    if (!next) {
      transaction.set(
        ref,
        sanitizeForFirestore({
          running: null,
          items,
          updatedAt: FieldValue.serverTimestamp(),
        }),
        { merge: true },
      );
      return;
    }

    const jobRef = params.db.collection(params.collection).doc(next.solicitacaoId).collection("analiseJobs").doc();
    createJobInTransaction(transaction, {
      db: params.db,
      collection: params.collection,
      solicitacaoId: next.solicitacaoId,
      jobId: jobRef.id,
      userId: params.userId,
      promptCustomizado: next.promptCustomizado ?? undefined,
      tiposProjetoPraComparar: (next.tiposProjetoPraComparar ?? []) as TipoRelatorio[],
      escopoAnalise: next.escopoAnalise ?? {
        incluirDadosFormulario: true,
        incluirDocumentosProjeto: true,
        gerarChecklistConformidade: true,
        gerarParecerTecnico: true,
      },
      titulo: next.titulo,
    });
    transaction.set(
      ref,
      sanitizeForFirestore({
        items,
        updatedAt: FieldValue.serverTimestamp(),
      }),
      { merge: true },
    );
  });
}

export async function clearRunningAndPromote(params: {
  db: Firestore;
  collection: string;
  userId: string | null | undefined;
  solicitacaoId: string;
  jobId: string;
}): Promise<void> {
  if (!params.userId) return;
  const ref = filaRef(params.db, params.userId);
  const filaSnap = await ref.get();
  if (!filaSnap.exists) return;
  const data = filaSnap.data() as AnaliseFilaDoc;
  if (data.running?.jobId !== params.jobId || data.running?.solicitacaoId !== params.solicitacaoId) {
    return;
  }
  await ref.set({ running: null, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  await promoteNextInQueue({ db: params.db, collection: params.collection, userId: params.userId });
}

export async function removeFromQueue(userId: string, queueItemId: string): Promise<void> {
  const db = getFirestore();
  const ref = filaRef(db, userId);
  await db.runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    if (!snap.exists) return;
    const data = snap.data() as AnaliseFilaDoc;
    const items = (data.items ?? []).filter((item) => item.id !== queueItemId);
    transaction.update(ref, sanitizeForFirestore({ items, updatedAt: FieldValue.serverTimestamp() }));
  });
}

export async function reorderQueue(userId: string, queueItemIds: string[]): Promise<void> {
  const db = getFirestore();
  const ref = filaRef(db, userId);
  await db.runTransaction(async (transaction) => {
    const snap = await transaction.get(ref);
    if (!snap.exists) return;
    const data = snap.data() as AnaliseFilaDoc;
    const byId = new Map((data.items ?? []).map((item) => [item.id, item]));
    const reordered = queueItemIds.map((id) => byId.get(id)).filter(Boolean) as AnaliseFilaItem[];
    if (reordered.length !== byId.size) {
      throw new Error("Lista de reordenação inválida.");
    }
    transaction.update(ref, sanitizeForFirestore({ items: reordered, updatedAt: FieldValue.serverTimestamp() }));
  });
}