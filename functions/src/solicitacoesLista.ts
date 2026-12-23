import { getFirestore, type Query } from "firebase-admin/firestore";
import { HttpsError, type CallableRequest } from "firebase-functions/v2/https";
import { assertPodeLerListaSolicitacoes } from "./platformMembros";

const COLLECTION = "solicitacoes";

const CAMPOS_LISTA = [
  "titulo",
  "tipoObra",
  "localizacao",
  "descricao",
  "status",
  "createdAt",
  "updatedAt",
  "analisadoPorIA",
  "analisadoEm",
  "nomeConcessionaria",
  "concessionariaId",
  "tipoAnaliseId",
  "tipoAnaliseNomeUsado",
  "tipoAnaliseDescricao",
  "tipoRelatorio",
  "analiseVersaoAtual",
  "analiseJobStatus",
  "analiseJobProgress",
  "analiseJobStage",
  "activeAnaliseJobId",
  "analiseErroMensagem",
  "analiseRetryBlockedUntil",
  "processoId",
  "numeroRevisao",
  "interessado",
  "faseProjeto",
  "kilometragem",
  "rodovia",
] as const;

const CAMPOS_METRICAS = [
  ...CAMPOS_LISTA,
  "analiseErroCodigo",
  "analiseTelemetry",
  "assertividadeScore",
  "evidenceVerification",
  "documentRagChunkIds",
  "goldenCaseIdsInjetados",
  "feedbackIdsInjetados",
  "complementosChecklist",
] as const;

const CAMPOS_JOB_ATIVO = [
  "titulo",
  "nomeConcessionaria",
  "concessionariaId",
  "analiseJobStatus",
  "analiseJobProgress",
  "analiseJobStage",
  "activeAnaliseJobId",
  "analiseRetryBlockedUntil",
  "status",
  "analisadoPorIA",
  "analiseVersaoAtual",
  "createdBy",
] as const;

function serializarTimestamp(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === "string") return value;
  const maybe = value as { toDate?: () => Date };
  if (typeof maybe.toDate === "function") return maybe.toDate().toISOString();
  return null;
}

function mapDoc(id: string, data: FirebaseFirestore.DocumentData) {
  return {
    id,
    ...data,
    createdAt: serializarTimestamp(data.createdAt),
    updatedAt: serializarTimestamp(data.updatedAt),
    analisadoEm: serializarTimestamp(data.analisadoEm),
    analiseRetryBlockedUntil: serializarTimestamp(data.analiseRetryBlockedUntil),
  };
}

export async function handleListSolicitacoesLeve(
  request: CallableRequest<{
    action?: string;
    pageSize?: number;
    cursorId?: string | null;
    includeMetricasFields?: boolean;
    solicitacaoId?: string;
    versao?: number;
  }>,
) {
  const action = String(request.data?.action ?? "lista").trim();
  await assertPodeLerListaSolicitacoes(request, ["metricas_ia"]);
  const db = getFirestore();

  if (action === "jobsAtivos") {
    const uid = request.auth?.uid;
    if (!uid) {
      throw new HttpsError("unauthenticated", "Autenticação obrigatória.");
    }
    const snap = await db
      .collection(COLLECTION)
      .where("createdBy", "==", uid)
      .where("activeAnaliseJobId", "!=", null)
      .select(...CAMPOS_JOB_ATIVO)
      .limit(20)
      .get();
    return {
      items: snap.docs.map((doc) => mapDoc(doc.id, doc.data())),
    };
  }

  if (action === "versoesMeta") {
    const solicitacaoId = String(request.data?.solicitacaoId ?? "").trim();
    if (!solicitacaoId) {
      throw new HttpsError("invalid-argument", "Informe a solicitação.");
    }
    const snap = await db
      .collection(COLLECTION)
      .doc(solicitacaoId)
      .collection("analiseVersoes")
      .orderBy("versao", "desc")
      .select("versao", "createdAt", "jobId")
      .get();
    return {
      items: snap.docs.map((doc) => {
        const data = doc.data();
        return {
          id: doc.id,
          versao: typeof data.versao === "number" ? data.versao : Number(data.versao) || 0,
          createdAt: serializarTimestamp(data.createdAt),
          jobId: data.jobId != null ? String(data.jobId) : null,
        };
      }),
    };
  }

  if (action === "lista") {
    const pageSize = Math.min(50, Math.max(1, Number(request.data?.pageSize) || 30));
    const campos = request.data?.includeMetricasFields ? CAMPOS_METRICAS : CAMPOS_LISTA;
    let q: Query = db.collection(COLLECTION).orderBy("createdAt", "desc").select(...campos);

    const cursorId = String(request.data?.cursorId ?? "").trim();
    if (cursorId) {
      const cursorSnap = await db.collection(COLLECTION).doc(cursorId).get();
      if (cursorSnap.exists) {
        q = q.startAfter(cursorSnap);
      }
    }

    const snap = await q.limit(pageSize + 1).get();
    const hasMore = snap.docs.length > pageSize;
    const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    return {
      items: pageDocs.map((doc) => mapDoc(doc.id, doc.data())),
      cursorId: pageDocs.length ? pageDocs[pageDocs.length - 1].id : null,
      hasMore,
    };
  }

  throw new HttpsError("invalid-argument", "Ação inválida.");
}
