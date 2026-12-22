import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import {
  buildFirebaseDownloadUrl,
  documentIndexDocId,
  indexPdfBuffer,
  isDocumentIndexReady,
  patchDocumentIndexMeta,
} from "./documentIndexService";

const SOLICITACOES_COLLECTION =
  process.env.FIRESTORE_SOLICITACOES_COLLECTION?.trim() || "solicitacoes";
const SOLICITACOES_PREFIX = `${SOLICITACOES_COLLECTION}/`;

export function parseSolicitacaoStoragePath(storagePath: string) {
  if (!storagePath.startsWith(SOLICITACOES_PREFIX)) return null;
  const segments = storagePath.split("/").filter(Boolean);
  if (segments.length !== 3) return null;
  const solicitacaoId = segments[1];
  const filename = segments[2] ?? "";
  return {
    solicitacaoId,
    isPdf: filename.toLowerCase().endsWith(".pdf"),
  };
}

export async function preprocessSolicitacaoStorageObject(params: {
  storagePath: string;
  bucketName: string;
  sizeBytes: number;
}) {
  const parsed = parseSolicitacaoStoragePath(params.storagePath);
  if (!parsed?.isPdf) return { skipped: true as const };

  const db = getFirestore();
  const bucket = getStorage().bucket(params.bucketName);
  const nome = params.storagePath.split("/").pop() ?? "documento.pdf";
  const solicitacaoRef = db.collection(SOLICITACOES_COLLECTION).doc(parsed.solicitacaoId);
  const solicitacaoSnap = await solicitacaoRef.get();
  const data = solicitacaoSnap.data() ?? {};
  const metas = Array.isArray(data.arquivosMeta) ? data.arquivosMeta : [];
  const fileUrlGuess = buildFirebaseDownloadUrl(params.bucketName, params.storagePath);
  const meta = metas.find((item: { url?: string }) => {
    const url = String(item.url ?? "");
    return url.includes(params.storagePath) || url.endsWith(nome);
  });
  const fileUrl = meta?.url ? String(meta.url) : fileUrlGuess;
  const tipoDocumento = meta?.tipoDocumento ? String(meta.tipoDocumento) : "desconhecido";
  const nomeMeta = meta?.nome ? String(meta.nome) : nome;

  const alreadyReady = await isDocumentIndexReady({
    db,
    solicitacaoId: parsed.solicitacaoId,
    storagePath: params.storagePath,
    sizeBytes: params.sizeBytes,
  });
  if (alreadyReady) {
    await patchDocumentIndexMeta({
      db,
      solicitacaoId: parsed.solicitacaoId,
      storagePath: params.storagePath,
      nome: nomeMeta,
      tipoDocumento,
    });
    return { skipped: true as const };
  }

  const [buffer] = await bucket.file(params.storagePath).download();

  try {
    const chunkCount = await indexPdfBuffer({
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
    console.log(
      `documentIndex: ${parsed.solicitacaoId}/${documentIndexDocId(params.storagePath)} → ${chunkCount} chunks`,
    );
    return { skipped: false as const, chunkCount };
  } catch (err) {
    console.warn(
      `documentIndex failed for ${params.storagePath}:`,
      err instanceof Error ? err.message : err,
    );
    return { skipped: false as const, chunkCount: 0 };
  }
}