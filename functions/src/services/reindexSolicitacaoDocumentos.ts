import type { Firestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { buildFirebaseDownloadUrl, indexPdfBuffer, storagePathFromFirebaseUrl } from "./documentIndexService";

const SOLICITACOES_COLLECTION = process.env.FIRESTORE_SOLICITACOES_COLLECTION?.trim() || "solicitacoes";

export async function reindexSolicitacaoDocumentos(params: {
  db: Firestore;
  solicitacaoId: string;
  collectionName?: string;
}) {
  const collection = params.collectionName?.trim() || SOLICITACOES_COLLECTION;
  const snap = await params.db.collection(collection).doc(params.solicitacaoId).get();
  if (!snap.exists) throw new Error("Solicitação não encontrada.");
  const data = snap.data() ?? {};
  const arquivos = Array.isArray(data.arquivos) ? (data.arquivos as string[]) : [];
  const metas = Array.isArray(data.arquivosMeta) ? data.arquivosMeta : [];
  const pdfUrls = arquivos.filter((url) => url.toLowerCase().includes(".pdf"));
  let indexed = 0;
  let failed = 0;
  const bucket = getStorage().bucket();
  for (const url of pdfUrls) {
    const meta = metas.find((m: { url?: string }) => m.url === url);
    const storagePath = storagePathFromFirebaseUrl(url);
    if (!storagePath) {
      failed += 1;
      continue;
    }
    try {
      const [buffer] = await bucket.file(storagePath).download();
      const nome = meta?.nome ? String(meta.nome) : storagePath.split("/").pop() || "documento.pdf";
      const fileUrl = meta?.url ? String(meta.url) : buildFirebaseDownloadUrl(bucket.name, storagePath);
      await indexPdfBuffer({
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
    } catch (err) {
      failed += 1;
      console.warn(`reindex failed ${params.solicitacaoId}/${storagePath}:`, err instanceof Error ? err.message : err);
    }
  }
  return { indexed, failed };
}