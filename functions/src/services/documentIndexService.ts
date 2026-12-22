import { createHash } from "node:crypto";
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { extractPdfTextChunks } from "./pipeline/pdfTextExtractor";
import { sanitizeForFirestore } from "./firestoreSanitizer";
import type { DocumentChunk } from "./pipeline/documentRetrieval";

export function documentIndexDocId(storagePath: string) {
  return createHash("sha256").update(storagePath).digest("hex").slice(0, 40);
}

export function buildFirebaseDownloadUrl(bucket: string, storagePath: string) {
  return `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(storagePath)}?alt=media`;
}

export function storagePathFromFirebaseUrl(url: string) {
  try {
    const decoded = decodeURIComponent(url);
    const match = decoded.match(/\/o\/(.+?)(\?|$)/);
    return match ? match[1].replace(/%2F/g, "/") : null;
  } catch {
    return null;
  }
}

const DEFAULT_COLLECTION = process.env.FIRESTORE_SOLICITACOES_COLLECTION?.trim() || "solicitacoes";

function indexCollection(db: Firestore, solicitacaoId: string, collectionName = DEFAULT_COLLECTION) {
  return db.collection(collectionName).doc(solicitacaoId).collection("documentIndex");
}

async function bumpSolicitacaoIndexSummary(db: Firestore, solicitacaoId: string, collectionName = DEFAULT_COLLECTION) {
  const indexRef = indexCollection(db, solicitacaoId, collectionName);
  const [readySnap, processingSnap] = await Promise.all([
    indexRef.where("status", "==", "ready").get(),
    indexRef.where("status", "==", "processing").get(),
  ]);
  await db.collection(collectionName).doc(solicitacaoId).set(
    sanitizeForFirestore({
      documentIndexSummary: {
        readyCount: readySnap.size,
        processingCount: processingSnap.size,
        updatedAt: FieldValue.serverTimestamp(),
      },
    }),
    { merge: true },
  );
}

export async function loadDocumentChunksFromIndex(
  db: Firestore,
  solicitacaoId: string,
  items: { url: string; storagePath?: string; sizeBytes?: number }[],
  collectionName = DEFAULT_COLLECTION,
) {
  const chunks: DocumentChunk[] = [];
  let cacheHits = 0;
  let cacheMisses = 0;
  const missUrls: typeof items = [];
  const indexedItems: Array<{ item: (typeof items)[number]; storagePath: string }> = [];

  for (const item of items) {
    const storagePath = item.storagePath ?? storagePathFromFirebaseUrl(item.url);
    if (!storagePath) {
      cacheMisses += 1;
      missUrls.push(item);
      continue;
    }
    indexedItems.push({ item, storagePath });
  }

  const refs = indexedItems.map(({ storagePath }) =>
    indexCollection(db, solicitacaoId, collectionName).doc(documentIndexDocId(storagePath)),
  );
  const snaps = refs.length > 0 ? await db.getAll(...refs) : [];

  snaps.forEach((snap, index) => {
    const { item } = indexedItems[index];
    if (!snap.exists) {
      cacheMisses += 1;
      missUrls.push(item);
      return;
    }
    const data = snap.data() as { status?: string; sizeBytes?: number; chunks?: DocumentChunk[] };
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

export async function isDocumentIndexReady(params: {
  db: Firestore;
  solicitacaoId: string;
  storagePath: string;
  sizeBytes?: number;
  collectionName?: string;
}): Promise<boolean> {
  const collectionName = params.collectionName?.trim() || DEFAULT_COLLECTION;
  const snap = await indexCollection(params.db, params.solicitacaoId, collectionName)
    .doc(documentIndexDocId(params.storagePath))
    .get();
  if (!snap.exists) return false;
  const data = snap.data() as { status?: string; sizeBytes?: number };
  if (!params.sizeBytes || !data.sizeBytes) return false;
  return data.status === "ready" && data.sizeBytes === params.sizeBytes;
}

export async function patchDocumentIndexMeta(params: {
  db: Firestore;
  solicitacaoId: string;
  storagePath: string;
  nome: string;
  tipoDocumento: string;
  collectionName?: string;
}): Promise<boolean> {
  const collectionName = params.collectionName?.trim() || DEFAULT_COLLECTION;
  const ref = indexCollection(params.db, params.solicitacaoId, collectionName)
    .doc(documentIndexDocId(params.storagePath));
  const snap = await ref.get();
  if (!snap.exists) return false;
  const data = snap.data() as { status?: string; nome?: string; tipoDocumento?: string };
  if (data.status !== "ready") return false;
  if (data.nome === params.nome && data.tipoDocumento === params.tipoDocumento) return true;
  await ref.set(
    sanitizeForFirestore({
      nome: params.nome,
      tipoDocumento: params.tipoDocumento,
      updatedAt: FieldValue.serverTimestamp(),
    }),
    { merge: true },
  );
  return true;
}

export async function indexPdfBuffer(params: {
  db: Firestore;
  solicitacaoId: string;
  collectionName?: string;
  storagePath: string;
  fileUrl: string;
  nome: string;
  tipoDocumento: string;
  sizeBytes: number;
  buffer: Buffer;
}) {
  const collectionName = params.collectionName?.trim() || DEFAULT_COLLECTION;
  const base = {
    fileUrl: params.fileUrl,
    storagePath: params.storagePath,
    nome: params.nome,
    tipoDocumento: params.tipoDocumento,
    sizeBytes: params.sizeBytes,
  };
  await indexCollection(params.db, params.solicitacaoId, collectionName).doc(documentIndexDocId(params.storagePath)).set(
    sanitizeForFirestore({ ...base, status: "processing", chunkCount: 0, updatedAt: FieldValue.serverTimestamp() }),
    { merge: true },
  );
  try {
    const chunks = await extractPdfTextChunks(
      [{ filename: params.nome || params.storagePath.split("/").pop() || "documento.pdf", buffer: params.buffer, tipoDocumento: params.tipoDocumento }],
      { maxChunksPerPdf: 5, maxTextCharsPerPdf: 50_000 },
    );
    await indexCollection(params.db, params.solicitacaoId, collectionName).doc(documentIndexDocId(params.storagePath)).set(
      sanitizeForFirestore({
        ...base,
        status: "ready",
        chunkCount: chunks.length,
        chunks,
        processedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        errorMessage: null,
      }),
      { merge: true },
    );
    await bumpSolicitacaoIndexSummary(params.db, params.solicitacaoId, collectionName);
    return chunks.length;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await indexCollection(params.db, params.solicitacaoId, collectionName).doc(documentIndexDocId(params.storagePath)).set(
      sanitizeForFirestore({
        ...base,
        status: "failed",
        chunkCount: 0,
        chunks: FieldValue.delete(),
        processedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        errorMessage: message,
      }),
      { merge: true },
    );
    throw err;
  }
}