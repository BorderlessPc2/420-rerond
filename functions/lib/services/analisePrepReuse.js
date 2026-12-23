"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.fingerprintUrlsFromPlan = fingerprintUrlsFromPlan;
exports.mergeStageMs = mergeStageMs;
exports.countSourcePdfDownloads = countSourcePdfDownloads;
exports.applyResolvedPrepSizes = applyResolvedPrepSizes;
exports.resolvedPrepSizeMap = resolvedPrepSizeMap;
exports.prepSizesCoverPlan = prepSizesCoverPlan;
exports.reuseNormaCustomPdf = reuseNormaCustomPdf;
function fingerprintUrlsFromPlan(items) {
    return items.map((item) => ({ url: item.url, sizeBytes: item.sizeBytes }));
}
function mergeStageMs(previous, current) {
    const keys = [
        "download",
        "split",
        "normas",
        "rag",
        "analyze",
        "consolidate",
        "context",
    ];
    const out = { ...(previous ?? {}) };
    for (const key of keys) {
        const add = current[key];
        if (typeof add !== "number")
            continue;
        out[key] = (typeof out[key] === "number" ? out[key] : 0) + add;
    }
    return out;
}
function countSourcePdfDownloads(items) {
    const seen = new Set();
    for (const item of items) {
        const key = item.sourceFilename || item.filename;
        if (key)
            seen.add(key);
    }
    return seen.size;
}
function applyResolvedPrepSizes(items, stored) {
    if (!stored)
        return items;
    return items.map((item) => {
        if (typeof item.sizeBytes === "number" && item.sizeBytes > 0)
            return item;
        const known = stored[item.url];
        return typeof known === "number" && known > 0 ? { ...item, sizeBytes: known } : item;
    });
}
function resolvedPrepSizeMap(items) {
    const out = {};
    for (const item of items) {
        if (typeof item.sizeBytes === "number" && item.sizeBytes > 0) {
            out[item.url] = item.sizeBytes;
        }
    }
    return out;
}
function prepSizesCoverPlan(items, stored) {
    if (!stored || items.length === 0)
        return false;
    return items.every((item) => {
        if (typeof item.sizeBytes === "number" && item.sizeBytes > 0)
            return true;
        const known = stored[item.url];
        return typeof known === "number" && known > 0;
    });
}
function reuseNormaCustomPdf(norma, stored, currentSizeBytes) {
    const url = norma.arquivoUrl?.trim();
    if (!url || !stored?.length)
        return false;
    const match = stored.find((item) => item.id === norma.id);
    if (!match)
        return false;
    if (match.url !== url)
        return false;
    if (typeof currentSizeBytes === "number" && currentSizeBytes > 0 && match.sizeBytes !== currentSizeBytes) {
        return false;
    }
    return match.sizeBytes > 0;
}
//# sourceMappingURL=analisePrepReuse.js.map