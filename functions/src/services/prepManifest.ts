import { createHash } from "node:crypto";

export type PrepFingerprintInput = {
  urls: Array<{ url: string; sizeBytes?: number }>;
  etapaTipo?: string | null;
  etapaVolumeId?: string | null;
  tipoRelatorio?: string | null;
};

export type PrepSliceRef = {
  filename: string;
  sourceFilename: string;
  partIndex: number;
  partCount: number;
  pageStart: number;
  pageEnd: number;
  sizeBytes: number;
  url?: string;
  tipoDocumento?: string;
  storagePath: string;
};

export type PrepManifest = {
  fingerprint: string;
  tipoRelatorio: string;
  normaIds: string[];
  pdfsOmitidos: string[];
  splitNotices: string[];
  documentRagBlock: string;
  documentRagChunkIds: string[];
  documentRagTelemetry?: {
    chunks: number;
    pdfsSelected: number;
    pdfsSkipped: number;
    totalSelectedBytes: number;
    skippedReasons: Record<string, number>;
    cacheHits?: number;
  };
  slices: PrepSliceRef[];
};

export function buildPrepFingerprint(input: PrepFingerprintInput): string {
  const urls = [...input.urls]
    .map((item) => `${item.url}#${item.sizeBytes ?? 0}`)
    .sort();
  const payload = JSON.stringify({
    urls,
    etapaTipo: input.etapaTipo ?? "",
    etapaVolumeId: input.etapaVolumeId ?? "",
    tipoRelatorio: input.tipoRelatorio ?? "",
  });
  return createHash("sha256").update(payload).digest("hex");
}

export function parsePrepSlices(raw: unknown): PrepSliceRef[] {
  if (!raw || typeof raw !== "object") return [];
  const data = raw as Record<string, unknown>;
  if (!Array.isArray(data.slices)) return [];
  return data.slices
    .filter((item) => item && typeof item === "object")
    .map((item) => {
      const slice = item as Record<string, unknown>;
      return {
        filename: String(slice.filename ?? ""),
        sourceFilename: String(slice.sourceFilename ?? slice.filename ?? ""),
        partIndex: Number(slice.partIndex ?? 0),
        partCount: Number(slice.partCount ?? 1),
        pageStart: Number(slice.pageStart ?? 1),
        pageEnd: Number(slice.pageEnd ?? 1),
        sizeBytes: Number(slice.sizeBytes ?? 0),
        url: slice.url ? String(slice.url) : undefined,
        tipoDocumento: slice.tipoDocumento ? String(slice.tipoDocumento) : undefined,
        storagePath: String(slice.storagePath ?? ""),
      };
    })
    .filter((slice) => slice.filename && slice.storagePath);
}

export function parsePrepManifest(raw: unknown): PrepManifest | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  if (typeof data.fingerprint !== "string" || !data.fingerprint) return null;
  if (typeof data.tipoRelatorio !== "string" || !data.tipoRelatorio) return null;
  return {
    fingerprint: data.fingerprint,
    tipoRelatorio: data.tipoRelatorio,
    normaIds: Array.isArray(data.normaIds) ? data.normaIds.map(String) : [],
    pdfsOmitidos: Array.isArray(data.pdfsOmitidos) ? data.pdfsOmitidos.map(String) : [],
    splitNotices: Array.isArray(data.splitNotices) ? data.splitNotices.map(String) : [],
    documentRagBlock: typeof data.documentRagBlock === "string" ? data.documentRagBlock : "",
    documentRagChunkIds: Array.isArray(data.documentRagChunkIds)
      ? data.documentRagChunkIds.map(String)
      : [],
    documentRagTelemetry:
      data.documentRagTelemetry && typeof data.documentRagTelemetry === "object"
        ? (data.documentRagTelemetry as PrepManifest["documentRagTelemetry"])
        : undefined,
    slices: parsePrepSlices(raw),
  };
}

export function mergePrepManifestSlices(manifest: PrepManifest, partialRaw: unknown): PrepManifest {
  if (manifest.slices.length > 0) return manifest;
  return { ...manifest, slices: parsePrepSlices(partialRaw) };
}

export function prepManifestMatches(manifest: PrepManifest | null, fingerprint: string): boolean {
  return Boolean(manifest && manifest.fingerprint === fingerprint);
}

export function prepSliceStoragePath(
  collection: string,
  solicitacaoId: string,
  jobId: string,
  index: number,
): string {
  return `${collection}/${solicitacaoId}/analiseJobs/${jobId}/prep/${index}.pdf`;
}
