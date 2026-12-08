"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.reindexSolicitacaoDocumentos = reindexSolicitacaoDocumentos;
const storage_1 = require("firebase-admin/storage");
const documentIndexService_1 = require("./documentIndexService");
const SOLICITACOES_COLLECTION = process.env.FIRESTORE_SOLICITACOES_COLLECTION?.trim() || "solicitacoes";
async function reindexSolicitacaoDocumentos(params) {
    const collection = params.collectionName?.trim() || SOLICITACOES_COLLECTION;
    const snap = await params.db.collection(collection).doc(params.solicitacaoId).get();
    if (!snap.exists)
        throw new Error("Solicitação não encontrada.");
    const data = snap.data() ?? {};
    const arquivos = Array.isArray(data.arquivos) ? data.arquivos : [];
    const metas = Array.isArray(data.arquivosMeta) ? data.arquivosMeta : [];
    const pdfUrls = arquivos.filter((url) => url.toLowerCase().includes(".pdf"));
    let indexed = 0;
    let failed = 0;
    const bucket = (0, storage_1.getStorage)().bucket();
    for (const url of pdfUrls) {
        const meta = metas.find((m) => m.url === url);
        const storagePath = (0, documentIndexService_1.storagePathFromFirebaseUrl)(url);
        if (!storagePath) {
            failed += 1;
            continue;
        }
        try {
            const [buffer] = await bucket.file(storagePath).download();
            const nome = meta?.nome ? String(meta.nome) : storagePath.split("/").pop() || "documento.pdf";
            const fileUrl = meta?.url ? String(meta.url) : (0, documentIndexService_1.buildFirebaseDownloadUrl)(bucket.name, storagePath);
            await (0, documentIndexService_1.indexPdfBuffer)({
                db: params.db,
                solicitacaoId: params.solicitacaoId,
                collectionName: collection,
                storagePath,
                fileUrl,
                nome,
                tipoDocumento: meta?.tipoDocumento ? String(meta.tipoDocumento) : "desconhecido",
                sizeBytes: meta?.sizeBytes ?? buffer.length,
                buffer,
            });
            indexed += 1;
        }
        catch (err) {
            failed += 1;
            console.warn(`reindex failed ${params.solicitacaoId}/${storagePath}:`, err instanceof Error ? err.message : err);
        }
    }
    return { indexed, failed };
}
//# sourceMappingURL=reindexSolicitacaoDocumentos.js.map