import type { AnaliseStageMs } from "./pipeline/types";

export function fingerprintUrlsFromPlan(
  items: Array<{ url: string; sizeBytes?: number }>,
): Array<{ url: string; sizeBytes?: number }> {
  return items.map((item) => ({ url: item.url, sizeBytes: item.sizeBytes }));
}

export function mergeStageMs(previous: AnaliseStageMs | undefined, current: AnaliseStageMs): AnaliseStageMs {
  const keys: Array<keyof AnaliseStageMs> = [
    "download",
    "split",
    "normas",
    "rag",
    "analyze",
    "consolidate",
    "context",
  ];
  const out: AnaliseStageMs = { ...(previous ?? {}) };
  for (const key of keys) {
    const add = current[key];
    if (typeof add !== "number") continue;
    out[key] = (typeof out[key] === "number" ? (out[key] as number) : 0) + add;
  }
  return out;
}

export function countSourcePdfDownloads(
  items: Array<{ sourceFilename?: string; filename?: string }>,
): number {
  const seen = new Set<string>();
  for (const item of items) {
    const key = item.sourceFilename || item.filename;
    if (key) seen.add(key);
  }
  return seen.size;
}

export function applyResolvedPrepSizes<T extends { url: string; sizeBytes?: number }>(
  items: T[],
  stored: Record<string, number> | undefined,
): T[] {
  if (!stored) return items;
  return items.map((item) => {
    if (typeof item.sizeBytes === "number" && item.sizeBytes > 0) return item;
    const known = stored[item.url];
    return typeof known === "number" && known > 0 ? { ...item, sizeBytes: known } : item;
  });
}

export function resolvedPrepSizeMap(
  items: Array<{ url: string; sizeBytes?: number }>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const item of items) {
    if (typeof item.sizeBytes === "number" && item.sizeBytes > 0) {
      out[item.url] = item.sizeBytes;
    }
  }
  return out;
}

export function prepSizesCoverPlan(
  items: Array<{ url: string; sizeBytes?: number }>,
  stored: Record<string, number> | undefined,
): boolean {
  if (!stored || items.length === 0) return false;
  return items.every((item) => {
    if (typeof item.sizeBytes === "number" && item.sizeBytes > 0) return true;
    const known = stored[item.url];
    return typeof known === "number" && known > 0;
  });
}

export type NormaCustomPrepRef = {
  id: string;
  url: string;
  sizeBytes: number;
  storagePath: string;
};

export function reuseNormaCustomPdf(
  norma: { id: string; arquivoUrl?: string | null },
  stored: NormaCustomPrepRef[] | undefined,
  currentSizeBytes?: number,
): boolean {
  const url = norma.arquivoUrl?.trim();
  if (!url || !stored?.length) return false;
  const match = stored.find((item) => item.id === norma.id);
  if (!match) return false;
  if (match.url !== url) return false;
  if (typeof currentSizeBytes === "number" && currentSizeBytes > 0 && match.sizeBytes !== currentSizeBytes) {
    return false;
  }
  return match.sizeBytes > 0;
}
