"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.handleListSolicitacoesLeve = handleListSolicitacoesLeve;
const firestore_1 = require("firebase-admin/firestore");
const https_1 = require("firebase-functions/v2/https");
const platformMembros_1 = require("./platformMembros");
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
];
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
];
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
];
function serializarTimestamp(value) {
    if (!value)
        return null;
    if (typeof value === "string")
        return value;
    const maybe = value;
    if (typeof maybe.toDate === "function")
        return maybe.toDate().toISOString();
    return null;
}
function mapDoc(id, data) {
    return {
        id,
        ...data,
        createdAt: serializarTimestamp(data.createdAt),
        updatedAt: serializarTimestamp(data.updatedAt),
        analisadoEm: serializarTimestamp(data.analisadoEm),
        analiseRetryBlockedUntil: serializarTimestamp(data.analiseRetryBlockedUntil),
    };
}
async function handleListSolicitacoesLeve(request) {
    const action = String(request.data?.action ?? "lista").trim();
    await (0, platformMembros_1.assertPodeLerListaSolicitacoes)(request, ["metricas_ia"]);
    const db = (0, firestore_1.getFirestore)();
    if (action === "jobsAtivos") {
        const uid = request.auth?.uid;
        if (!uid) {
            throw new https_1.HttpsError("unauthenticated", "Autenticação obrigatória.");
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
            throw new https_1.HttpsError("invalid-argument", "Informe a solicitação.");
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
        let q = db.collection(COLLECTION).orderBy("createdAt", "desc").select(...campos);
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
    throw new https_1.HttpsError("invalid-argument", "Ação inválida.");
}
//# sourceMappingURL=solicitacoesLista.js.map