"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildPrepFingerprint = buildPrepFingerprint;
exports.parsePrepSlices = parsePrepSlices;
exports.parsePrepManifest = parsePrepManifest;
exports.mergePrepManifestSlices = mergePrepManifestSlices;
exports.prepManifestMatches = prepManifestMatches;
exports.prepSliceStoragePath = prepSliceStoragePath;
const node_crypto_1 = require("node:crypto");
function buildPrepFingerprint(input) {
    const urls = [...input.urls]
        .map((item) => `${item.url}#${item.sizeBytes ?? 0}`)
        .sort();
    const payload = JSON.stringify({
        urls,
        etapaTipo: input.etapaTipo ?? "",
        etapaVolumeId: input.etapaVolumeId ?? "",
        tipoRelatorio: input.tipoRelatorio ?? "",
    });
    return (0, node_crypto_1.createHash)("sha256").update(payload).digest("hex");
}
function parsePrepSlices(raw) {
    if (!raw || typeof raw !== "object")
        return [];
    const data = raw;
    if (!Array.isArray(data.slices))
        return [];
    return data.slices
        .filter((item) => item && typeof item === "object")
        .map((item) => {
        const slice = item;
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
function parsePrepManifest(raw) {
    if (!raw || typeof raw !== "object")
        return null;
    const data = raw;
    if (typeof data.fingerprint !== "string" || !data.fingerprint)
        return null;
    if (typeof data.tipoRelatorio !== "string" || !data.tipoRelatorio)
        return null;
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
        documentRagTelemetry: data.documentRagTelemetry && typeof data.documentRagTelemetry === "object"
            ? data.documentRagTelemetry
            : undefined,
        slices: parsePrepSlices(raw),
    };
}
function mergePrepManifestSlices(manifest, partialRaw) {
    if (manifest.slices.length > 0)
        return manifest;
    return { ...manifest, slices: parsePrepSlices(partialRaw) };
}
function prepManifestMatches(manifest, fingerprint) {
    return Boolean(manifest && manifest.fingerprint === fingerprint);
}
function prepSliceStoragePath(collection, solicitacaoId, jobId, index) {
    return `${collection}/${solicitacaoId}/analiseJobs/${jobId}/prep/${index}.pdf`;
}
//# sourceMappingURL=prepManifest.js.map