"use strict";
/**
 * Limites do pipeline de análise (gpt-4.1, janela ~1M).
 * Ajustável via env nas Cloud Functions sem alterar código.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.CONTINUATION_RUNTIME_BUDGET_MS = exports.PDF_PART_MAX_TOKENS = exports.PDF_PART_MAX_BYTES = exports.BATCH_MAX_ITEMS = exports.BATCH_MAX_BYTES = exports.BATCH_MAX_TOKENS = void 0;
exports.maxOutputTokensPerBatch = maxOutputTokensPerBatch;
function positiveIntEnv(name, fallback) {
    const raw = process.env[name]?.trim();
    if (!raw)
        return fallback;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}
/** Tokens estimados de PDFs do projeto por lote (normas + prompt vão na mesma request). */
exports.BATCH_MAX_TOKENS = positiveIntEnv("ANALYSIS_BATCH_MAX_TOKENS", 280_000);
/**
 * Bytes de PDFs do projeto por lote. Folga para normas/perfil no teto ~50MB/request.
 */
exports.BATCH_MAX_BYTES = positiveIntEnv("ANALYSIS_BATCH_MAX_BYTES", 22 * 1024 * 1024);
exports.BATCH_MAX_ITEMS = positiveIntEnv("ANALYSIS_BATCH_MAX_ITEMS", 6);
exports.PDF_PART_MAX_BYTES = positiveIntEnv("ANALYSIS_PDF_PART_MAX_BYTES", 12 * 1024 * 1024);
exports.PDF_PART_MAX_TOKENS = positiveIntEnv("ANALYSIS_PDF_PART_MAX_TOKENS", 120_000);
/** Saída JSON por lote (perfil concessionária vs padrão). */
function maxOutputTokensPerBatch(isProfile) {
    const fallback = isProfile ? 20_000 : 16_000;
    const env = positiveIntEnv("ANALYSIS_MAX_OUTPUT_TOKENS", fallback);
    return isProfile ? Math.max(env, 16_000) : env;
}
/** Pausa a function antes do teto de 9 min e continua em nova invocação. */
exports.CONTINUATION_RUNTIME_BUDGET_MS = positiveIntEnv("ANALYSIS_CONTINUATION_BUDGET_MS", 8 * 60 * 1000);
//# sourceMappingURL=analysisLimits.js.map