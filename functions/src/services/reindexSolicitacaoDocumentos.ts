import type { Firestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import {
  buildFirebaseDownloadUrl,
  indexPdfBuffer,
  isDocumentIndexReady,
  patchDocumentIndexMeta,
  storagePathFromFirebaseUrl,
} from "./documentIndexService";
import { mapPool } from "./mapPool";

const SOLICITACOES_COLLECTION = process.env.FIRESTORE_SOLICITACOES_COLLECTION?.trim() || "solicitacoes";
const REINDEX_CONCURRENCY = 2;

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
  const bucket = getStorage().bucket();

  const results = await mapPool(pdfUrls, REINDEX_CONCURRENCY, async (url) => {
    const meta = metas.find((m: { url?: string }) => m.url === url);
    const storagePath = storagePathFromFirebaseUrl(url);
    if (!storagePath) return "failed" as const;
    let metaSize =
      typeof meta?.tamanhoBytes === "number"
        ? meta.tamanhoBytes
        : typeof meta?.sizeBytes === "number"
          ? meta.sizeBytes
          : undefined;
    try {
      if (!(typeof metaSize === "number" && metaSize > 0)) {
        const [metadata] = await bucket.file(storagePath).getMetadata();
        const resolved = Number(metadata.size);
        if (Number.isFinite(resolved) && resolved > 0) metaSize = resolved;
      }
      const alreadyReady = await isDocumentIndexReady({
        db: params.db,
        solicitacaoId: params.solicitacaoId,
        storagePath,
        sizeBytes: metaSize,
        collectionName: collection,
      });
      if (alreadyReady) {
        await patchDocumentIndexMeta({
          db: params.db,
          solicitacaoId: params.solicitacaoId,
          storagePath,
          nome: meta?.nome ? String(meta.nome) : storagePath.split("/").pop() || "documento.pdf",
          tipoDocumento: meta?.tipoDocumento ? String(meta.tipoDocumento) : "desconhecido",
          collectionName: collection,
        });
        return "skipped" as const;
      }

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
        sizeBytes: metaSize ?? buffer.length,
        buffer,
      });
      return "indexed" as const;
    } catch (err) {
      console.warn(`reindex failed ${params.solicitacaoId}/${storagePath}:`, err instanceof Error ? err.message : err);
      return "failed" as const;
    }
  });

  return {
    indexed: results.filter((item) => item === "indexed").length,
    skipped: results.filter((item) => item === "skipped").length,
    failed: results.filter((item) => item === "failed").length,
  };
}
