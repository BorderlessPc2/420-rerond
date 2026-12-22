"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.documentIndexDocId = documentIndexDocId;
exports.buildFirebaseDownloadUrl = buildFirebaseDownloadUrl;
exports.storagePathFromFirebaseUrl = storagePathFromFirebaseUrl;
exports.loadDocumentChunksFromIndex = loadDocumentChunksFromIndex;
exports.isDocumentIndexReady = isDocumentIndexReady;
exports.patchDocumentIndexMeta = patchDocumentIndexMeta;
exports.indexPdfBuffer = indexPdfBuffer;
const node_crypto_1 = require("node:crypto");
const firestore_1 = require("firebase-admin/firestore");
const pdfTextExtractor_1 = require("./pipeline/pdfTextExtractor");
const firestoreSanitizer_1 = require("./firestoreSanitizer");
function documentIndexDocId(storagePath) {
    return (0, node_crypto_1.createHash)("sha256").update(storagePath).digest("hex").slice(0, 40);
}
function buildFirebaseDownloadUrl(bucket, storagePath) {
    return `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(storagePath)}?alt=media`;
}
function storagePathFromFirebaseUrl(url) {
    try {
        const decoded = decodeURIComponent(url);
        const match = decoded.match(/\/o\/(.+?)(\?|$)/);
        return match ? match[1].replace(/%2F/g, "/") : null;
    }
    catch {
        return null;
    }
}
const DEFAULT_COLLECTION = process.env.FIRESTORE_SOLICITACOES_COLLECTION?.trim() || "solicitacoes";
function indexCollection(db, solicitacaoId, collectionName = DEFAULT_COLLECTION) {
    return db.collection(collectionName).doc(solicitacaoId).collection("documentIndex");
}
async function bumpSolicitacaoIndexSummary(db, solicitacaoId, collectionName = DEFAULT_COLLECTION) {
    const indexRef = indexCollection(db, solicitacaoId, collectionName);
    const [readySnap, processingSnap] = await Promise.all([
        indexRef.where("status", "==", "ready").get(),
        indexRef.where("status", "==", "processing").get(),
    ]);
    await db.collection(collectionName).doc(solicitacaoId).set((0, firestoreSanitizer_1.sanitizeForFirestore)({
        documentIndexSummary: {
            readyCount: readySnap.size,
            processingCount: processingSnap.size,
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
        },
    }), { merge: true });
}
async function loadDocumentChunksFromIndex(db, solicitacaoId, items, collectionName = DEFAULT_COLLECTION) {
    const chunks = [];
    let cacheHits = 0;
    let cacheMisses = 0;
    const missUrls = [];
    const indexedItems = [];
    for (const item of items) {
        const storagePath = item.storagePath ?? storagePathFromFirebaseUrl(item.url);
        if (!storagePath) {
            cacheMisses += 1;
            missUrls.push(item);
            continue;
        }
        indexedItems.push({ item, storagePath });
    }
    const refs = indexedItems.map(({ storagePath }) => indexCollection(db, solicitacaoId, collectionName).doc(documentIndexDocId(storagePath)));
    const snaps = refs.length > 0 ? await db.getAll(...refs) : [];
    snaps.forEach((snap, index) => {
        const { item } = indexedItems[index];
        if (!snap.exists) {
            cacheMisses += 1;
            missUrls.push(item);
            return;
        }
        const data = snap.data();
        const sizeOk = !item.sizeBytes || !data.sizeBytes || data.sizeBytes === item.sizeBytes;
        if (data.status !== "ready" || !sizeOk || !Array.isArray(data.chunks)) {
            cacheMisses += 1;
            missUrls.push(item);
            return;
        }
        cacheHits += 1;
        chunks.push(...data.chunks);
    });
    return { chunks, cacheHits, cacheMisses, missUrls };
}
async function isDocumentIndexReady(params) {
    const collectionName = params.collectionName?.trim() || DEFAULT_COLLECTION;
    const snap = await indexCollection(params.db, params.solicitacaoId, collectionName)
        .doc(documentIndexDocId(params.storagePath))
        .get();
    if (!snap.exists)
        return false;
    const data = snap.data();
    if (!params.sizeBytes || !data.sizeBytes)
        return false;
    return data.status === "ready" && data.sizeBytes === params.sizeBytes;
}
async function patchDocumentIndexMeta(params) {
    const collectionName = params.collectionName?.trim() || DEFAULT_COLLECTION;
    const ref = indexCollection(params.db, params.solicitacaoId, collectionName)
        .doc(documentIndexDocId(params.storagePath));
    const snap = await ref.get();
    if (!snap.exists)
        return false;
    const data = snap.data();
    if (data.status !== "ready")
        return false;
    if (data.nome === params.nome && data.tipoDocumento === params.tipoDocumento)
        return true;
    await ref.set((0, firestoreSanitizer_1.sanitizeForFirestore)({
        nome: params.nome,
        tipoDocumento: params.tipoDocumento,
        updatedAt: firestore_1.FieldValue.serverTimestamp(),
    }), { merge: true });
    return true;
}
async function indexPdfBuffer(params) {
    const collectionName = params.collectionName?.trim() || DEFAULT_COLLECTION;
    const base = {
        fileUrl: params.fileUrl,
        storagePath: params.storagePath,
        nome: params.nome,
        tipoDocumento: params.tipoDocumento,
        sizeBytes: params.sizeBytes,
    };
    await indexCollection(params.db, params.solicitacaoId, collectionName).doc(documentIndexDocId(params.storagePath)).set((0, firestoreSanitizer_1.sanitizeForFirestore)({ ...base, status: "processing", chunkCount: 0, updatedAt: firestore_1.FieldValue.serverTimestamp() }), { merge: true });
    try {
        const chunks = await (0, pdfTextExtractor_1.extractPdfTextChunks)([{ filename: params.nome || params.storagePath.split("/").pop() || "documento.pdf", buffer: params.buffer, tipoDocumento: params.tipoDocumento }], { maxChunksPerPdf: 5, maxTextCharsPerPdf: 50_000 });
        await indexCollection(params.db, params.solicitacaoId, collectionName).doc(documentIndexDocId(params.storagePath)).set((0, firestoreSanitizer_1.sanitizeForFirestore)({
            ...base,
            status: "ready",
            chunkCount: chunks.length,
            chunks,
            processedAt: firestore_1.FieldValue.serverTimestamp(),
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
            errorMessage: null,
        }), { merge: true });
        await bumpSolicitacaoIndexSummary(params.db, params.solicitacaoId, collectionName);
        return chunks.length;
    }
    catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        await indexCollection(params.db, params.solicitacaoId, collectionName).doc(documentIndexDocId(params.storagePath)).set((0, firestoreSanitizer_1.sanitizeForFirestore)({
            ...base,
            status: "failed",
            chunkCount: 0,
            chunks: firestore_1.FieldValue.delete(),
            processedAt: firestore_1.FieldValue.serverTimestamp(),
            updatedAt: firestore_1.FieldValue.serverTimestamp(),
            errorMessage: message,
        }), { merge: true });
        throw err;
    }
}
//# sourceMappingURL=documentIndexService.js.map