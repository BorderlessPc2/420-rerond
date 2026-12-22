"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.reindexSolicitacaoDocumentos = reindexSolicitacaoDocumentos;
const storage_1 = require("firebase-admin/storage");
const documentIndexService_1 = require("./documentIndexService");
const mapPool_1 = require("./mapPool");
const SOLICITACOES_COLLECTION = process.env.FIRESTORE_SOLICITACOES_COLLECTION?.trim() || "solicitacoes";
const REINDEX_CONCURRENCY = 2;
async function reindexSolicitacaoDocumentos(params) {
    const collection = params.collectionName?.trim() || SOLICITACOES_COLLECTION;
    const snap = await params.db.collection(collection).doc(params.solicitacaoId).get();
    if (!snap.exists)
        throw new Error("Solicitação não encontrada.");
    const data = snap.data() ?? {};
    const arquivos = Array.isArray(data.arquivos) ? data.arquivos : [];
    const metas = Array.isArray(data.arquivosMeta) ? data.arquivosMeta : [];
    const pdfUrls = arquivos.filter((url) => url.toLowerCase().includes(".pdf"));
    const bucket = (0, storage_1.getStorage)().bucket();
    const results = await (0, mapPool_1.mapPool)(pdfUrls, REINDEX_CONCURRENCY, async (url) => {
        const meta = metas.find((m) => m.url === url);
        const storagePath = (0, documentIndexService_1.storagePathFromFirebaseUrl)(url);
        if (!storagePath)
            return "failed";
        let metaSize = typeof meta?.tamanhoBytes === "number"
            ? meta.tamanhoBytes
            : typeof meta?.sizeBytes === "number"
                ? meta.sizeBytes
                : undefined;
        try {
            if (!(typeof metaSize === "number" && metaSize > 0)) {
                const [metadata] = await bucket.file(storagePath).getMetadata();
                const resolved = Number(metadata.size);
                if (Number.isFinite(resolved) && resolved > 0)
                    metaSize = resolved;
            }
            const alreadyReady = await (0, documentIndexService_1.isDocumentIndexReady)({
                db: params.db,
                solicitacaoId: params.solicitacaoId,
                storagePath,
                sizeBytes: metaSize,
                collectionName: collection,
            });
            if (alreadyReady) {
                await (0, documentIndexService_1.patchDocumentIndexMeta)({
                    db: params.db,
                    solicitacaoId: params.solicitacaoId,
                    storagePath,
                    nome: meta?.nome ? String(meta.nome) : storagePath.split("/").pop() || "documento.pdf",
                    tipoDocumento: meta?.tipoDocumento ? String(meta.tipoDocumento) : "desconhecido",
                    collectionName: collection,
                });
                return "skipped";
            }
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
                sizeBytes: metaSize ?? buffer.length,
                buffer,
            });
            return "indexed";
        }
        catch (err) {
            console.warn(`reindex failed ${params.solicitacaoId}/${storagePath}:`, err instanceof Error ? err.message : err);
            return "failed";
        }
    });
    return {
        indexed: results.filter((item) => item === "indexed").length,
        skipped: results.filter((item) => item === "skipped").length,
        failed: results.filter((item) => item === "failed").length,
    };
}
//# sourceMappingURL=reindexSolicitacaoDocumentos.js.map