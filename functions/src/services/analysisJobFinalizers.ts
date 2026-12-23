import { FieldValue, type DocumentReference, getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { sanitizeForFirestore } from "./firestoreSanitizer";
import type { ClassifiedAnalysisFailure } from "./analysisPolicy";
import { clearRunningAndPromote } from "./analiseQueueService";

async function deleteJobPrepObjects(jobRef: DocumentReference, collection: string) {
  const solicitacaoId = jobRef.parent.parent?.id;
  if (!solicitacaoId) return;
  const prefix = `${collection}/${solicitacaoId}/analiseJobs/${jobRef.id}/prep/`;
  try {
    const [files] = await getStorage().bucket().getFiles({ prefix });
    await Promise.all(files.map((file) => file.delete().catch(() => undefined)));
  } catch (err) {
    console.warn(
      `Falha ao limpar fatias de prep ${prefix}:`,
      err instanceof Error ? err.message : err,
    );
  }
}

const terminalState = (category?: string) => category === "insufficient_credits" || category === "billing_disabled" || category === "quota_exceeded" ? "blocked" : "failed";

export async function finalizeAnalysisJob(params: {
  jobRef: DocumentReference;
  solicitacaoRef: DocumentReference;
  jobId: string;
  state: "completed" | "failed" | "blocked" | "stale" | "cancelled";
  progress: number;
  error?: { code: string; message: string };
  failure?: ClassifiedAnalysisFailure;
  resultFields?: Record<string, unknown>;
  solicitacaoCollection?: string;
}) {
  const db = getFirestore();
  const jobPreview = await params.jobRef.get();
  const createdBy =
    typeof jobPreview.data()?.createdBy === "string" ? jobPreview.data()!.createdBy : null;
  const collection =
    params.solicitacaoCollection?.trim() ||
    process.env.FIRESTORE_SOLICITACOES_COLLECTION?.trim() ||
    "solicitacoes";

  await db.runTransaction(async (transaction) => {
    const [jobSnapshot, solicitacaoSnapshot] = await Promise.all([
      transaction.get(params.jobRef),
      transaction.get(params.solicitacaoRef),
    ]);
    if (!jobSnapshot.exists || !solicitacaoSnapshot.exists) return;
    const solicitacao = solicitacaoSnapshot.data() ?? {};
    if (solicitacao.activeAnaliseJobId !== params.jobId) return;
    const error = params.error ?? (params.failure ? { code: params.failure.code, message: params.failure.message } : undefined);
    const state = params.failure ? terminalState(params.failure.category) : params.state;
    const isBillingFailure = params.failure && ['insufficient_credits', 'billing_disabled', 'quota_exceeded'].includes(params.failure.category);
    const previousManualRetryCount = Number(jobSnapshot.data()?.manualRetryCount ?? solicitacao.manualRetryCount ?? 0);
    const retryBlockedUntil = isBillingFailure
      ? new Date(Date.now() + (previousManualRetryCount > 0 ? 60_000 : 30_000))
      : null;
    transaction.update(params.jobRef, sanitizeForFirestore({
      ...params.resultFields,
      state,
      progress: params.progress,
      error: error ?? null,
      failureCategory: params.failure?.category ?? null,
      retryable: params.failure?.retryable ?? false,
      retryBlockedUntil,
      manualRetryCount: isBillingFailure ? FieldValue.increment(1) : undefined,
      completedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      heartbeatAt: FieldValue.serverTimestamp(),
    }));
    transaction.update(params.solicitacaoRef, sanitizeForFirestore({
      ...params.resultFields,
      activeAnaliseJobId: null,
      analiseJobStatus: state,
      analiseJobProgress: params.progress,
      analiseJobStage: state,
      analiseErroCodigo: error?.code ?? null,
      analiseErroMensagem: error?.message ?? null,
      analiseRetryBlockedUntil: retryBlockedUntil,
      retryBlockedUntil,
      manualRetryCount: isBillingFailure ? FieldValue.increment(1) : undefined,
      updatedAt: FieldValue.serverTimestamp(),
    }));
  });

  const queueUserId =
    createdBy
    ?? (typeof jobPreview.data()?.createdBy === "string" ? jobPreview.data()!.createdBy : null);

  const terminalLiveState = params.failure ? terminalState(params.failure.category) : params.state;
  await params.jobRef.collection("progress").doc("live").set(
    sanitizeForFirestore({
      state: terminalLiveState,
      progress: params.progress,
      stage: terminalLiveState,
      heartbeatAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    }),
    { merge: true },
  ).catch(() => undefined);

  await deleteJobPrepObjects(params.jobRef, collection);

  if (queueUserId) {
    await clearRunningAndPromote({
      db,
      collection,
      userId: queueUserId,
      solicitacaoId: params.solicitacaoRef.id,
      jobId: params.jobId,
    });
  }
}
