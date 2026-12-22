import { selectDocumentosPorPrioridade } from "./pipeline/documentPriority";
import { storagePathFromFirebaseUrl } from "./documentIndexService";

export type PdfDownloadCandidate = {
  url: string;
  filename: string;
  tipoDocumento?: string;
  volumeId?: string;
  sizeBytes?: number;
};

export type PdfDownloadPlan = {
  toDownload: PdfDownloadCandidate[];
  skippedOtherVolume: PdfDownloadCandidate[];
  omittedByLimit: string[];
};

export function storagePathFromArquivoUrl(url: string): string | null {
  const fromHttp = storagePathFromFirebaseUrl(url);
  if (fromHttp) return fromHttp;
  if (url.startsWith("gs://")) {
    const withoutPrefix = url.replace(/^gs:\/\/[^/]+\//, "");
    return withoutPrefix || null;
  }
  return null;
}

export function metaSizeBytes(meta: {
  tamanhoBytes?: unknown;
  sizeBytes?: unknown;
} | null | undefined): number | undefined {
  const raw = meta?.tamanhoBytes ?? meta?.sizeBytes;
  const n = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/**
 * Recorta volume e aplica teto de quantidade/tamanho ANTES do download.
 * Sem tamanho conhecido, o arquivo segue para download (o caller reaplica o teto depois).
 */
export function candidatesForSizeResolve(
  candidates: PdfDownloadCandidate[],
  volumeId?: string | null,
): PdfDownloadCandidate[] {
  if (!volumeId) return candidates;
  return candidates.filter((item) => !item.volumeId || item.volumeId === volumeId);
}

export function planPdfDownloads(
  candidates: PdfDownloadCandidate[],
  options: {
    volumeId?: string | null;
    maxCount: number;
    maxBytesPerFile: number;
  },
): PdfDownloadPlan {
  const skippedOtherVolume: PdfDownloadCandidate[] = [];
  const inVolume: PdfDownloadCandidate[] = [];

  for (const item of candidates) {
    if (options.volumeId && item.volumeId && item.volumeId !== options.volumeId) {
      skippedOtherVolume.push(item);
      continue;
    }
    inVolume.push(item);
  }

  const selected = selectDocumentosPorPrioridade(inVolume, {
    maxCount: options.maxCount,
    maxBytesPerFile: options.maxBytesPerFile,
  });

  return {
    toDownload: selected.incluidos,
    skippedOtherVolume,
    omittedByLimit: selected.omitidos.map((o) => o.motivo),
  };
}
