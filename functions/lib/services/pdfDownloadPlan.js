"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.storagePathFromArquivoUrl = storagePathFromArquivoUrl;
exports.metaSizeBytes = metaSizeBytes;
exports.planPdfDownloads = planPdfDownloads;
const documentPriority_1 = require("./pipeline/documentPriority");
const documentIndexService_1 = require("./documentIndexService");
function storagePathFromArquivoUrl(url) {
    const fromHttp = (0, documentIndexService_1.storagePathFromFirebaseUrl)(url);
    if (fromHttp)
        return fromHttp;
    if (url.startsWith("gs://")) {
        const withoutPrefix = url.replace(/^gs:\/\/[^/]+\//, "");
        return withoutPrefix || null;
    }
    return null;
}
function metaSizeBytes(meta) {
    const raw = meta?.tamanhoBytes ?? meta?.sizeBytes;
    const n = typeof raw === "number" ? raw : Number(raw);
    return Number.isFinite(n) && n > 0 ? n : undefined;
}
/**
 * Recorta volume e aplica teto de quantidade/tamanho ANTES do download.
 * Sem tamanho conhecido, o arquivo segue para download (o caller reaplica o teto depois).
 */
function planPdfDownloads(candidates, options) {
    const skippedOtherVolume = [];
    const inVolume = [];
    for (const item of candidates) {
        if (options.volumeId && item.volumeId !== options.volumeId) {
            skippedOtherVolume.push(item);
            continue;
        }
        inVolume.push(item);
    }
    const withKnownSize = inVolume.filter((item) => typeof item.sizeBytes === "number" && item.sizeBytes > 0);
    const unknownSize = inVolume.filter((item) => !(typeof item.sizeBytes === "number" && item.sizeBytes > 0));
    const selected = (0, documentPriority_1.selectDocumentosPorPrioridade)(withKnownSize.map((item) => ({ ...item, sizeBytes: item.sizeBytes })), { maxCount: options.maxCount, maxBytesPerFile: options.maxBytesPerFile });
    const remainingSlots = Math.max(0, options.maxCount - selected.incluidos.length);
    const unknownKept = unknownSize.slice(0, remainingSlots);
    const unknownOmitted = unknownSize.slice(remainingSlots).map((item) => `${item.filename} (limite de ${options.maxCount} PDFs; prioridade menor que os incluídos)`);
    return {
        toDownload: [...selected.incluidos, ...unknownKept],
        skippedOtherVolume,
        omittedByLimit: [...selected.omitidos.map((o) => o.motivo), ...unknownOmitted],
    };
}
//# sourceMappingURL=pdfDownloadPlan.js.map