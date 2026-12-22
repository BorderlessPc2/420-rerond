"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseSolicitacaoStoragePath = parseSolicitacaoStoragePath;
exports.preprocessSolicitacaoStorageObject = preprocessSolicitacaoStorageObject;
const firestore_1 = require("firebase-admin/firestore");
const storage_1 = require("firebase-admin/storage");
const documentIndexService_1 = require("./documentIndexService");
const SOLICITACOES_COLLECTION = process.env.FIRESTORE_SOLICITACOES_COLLECTION?.trim() || "solicitacoes";
const SOLICITACOES_PREFIX = `${SOLICITACOES_COLLECTION}/`;
function parseSolicitacaoStoragePath(storagePath) {
    if (!storagePath.startsWith(SOLICITACOES_PREFIX))
        return null;
    const segments = storagePath.split("/").filter(Boolean);
    if (segments.length !== 3)
        return null;
    const solicitacaoId = segments[1];
    const filename = segments[2] ?? "";
    return {
        solicitacaoId,
        isPdf: filename.toLowerCase().endsWith(".pdf"),
    };
}
async function preprocessSolicitacaoStorageObject(params) {
    const parsed = parseSolicitacaoStoragePath(params.storagePath);
    if (!parsed?.isPdf)
        return { skipped: true };
    const db = (0, firestore_1.getFirestore)();
    const bucket = (0, storage_1.getStorage)().bucket(params.bucketName);
    const nome = params.storagePath.split("/").pop() ?? "documento.pdf";
    const solicitacaoRef = db.collection(SOLICITACOES_COLLECTION).doc(parsed.solicitacaoId);
    const solicitacaoSnap = await solicitacaoRef.get();
    const data = solicitacaoSnap.data() ?? {};
    const metas = Array.isArray(data.arquivosMeta) ? data.arquivosMeta : [];
    const fileUrlGuess = (0, documentIndexService_1.buildFirebaseDownloadUrl)(params.bucketName, params.storagePath);
    const meta = metas.find((item) => {
        const url = String(item.url ?? "");
        return url.includes(params.storagePath) || url.endsWith(nome);
    });
    const fileUrl = meta?.url ? String(meta.url) : fileUrlGuess;
    const tipoDocumento = meta?.tipoDocumento ? String(meta.tipoDocumento) : "desconhecido";
    const nomeMeta = meta?.nome ? String(meta.nome) : nome;
    const alreadyReady = await (0, documentIndexService_1.isDocumentIndexReady)({
        db,
        solicitacaoId: parsed.solicitacaoId,
        storagePath: params.storagePath,
        sizeBytes: params.sizeBytes,
    });
    if (alreadyReady) {
        await (0, documentIndexService_1.patchDocumentIndexMeta)({
            db,
            solicitacaoId: parsed.solicitacaoId,
            storagePath: params.storagePath,
            nome: nomeMeta,
            tipoDocumento,
        });
        return { skipped: true };
    }
    const [buffer] = await bucket.file(params.storagePath).download();
    try {
        const chunkCount = await (0, documentIndexService_1.indexPdfBuffer)({
            db,
            solicitacaoId: parsed.solicitacaoId,
            collectionName: SOLICITACOES_COLLECTION,
            storagePath: params.storagePath,
            fileUrl,
            nome: meta?.nome ? String(meta.nome) : nome,
            tipoDocumento,
            sizeBytes: params.sizeBytes,
            buffer,
        });
        console.log(`documentIndex: ${parsed.solicitacaoId}/${(0, documentIndexService_1.documentIndexDocId)(params.storagePath)} → ${chunkCount} chunks`);
        return { skipped: false, chunkCount };
    }
    catch (err) {
        console.warn(`documentIndex failed for ${params.storagePath}:`, err instanceof Error ? err.message : err);
        return { skipped: false, chunkCount: 0 };
    }
}
//# sourceMappingURL=solicitacaoDocumentPreprocess.js.map