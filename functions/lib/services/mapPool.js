"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mapPool = mapPool;
/** Executa `fn` com no máximo `concurrency` tarefas ao mesmo tempo, preservando a ordem. */
async function mapPool(items, concurrency, fn) {
    if (items.length === 0)
        return [];
    const limit = Math.max(1, Math.min(concurrency, items.length));
    const out = new Array(items.length);
    let cursor = 0;
    const worker = async () => {
        while (cursor < items.length) {
            const index = cursor;
            cursor += 1;
            out[index] = await fn(items[index], index);
        }
    };
    await Promise.all(Array.from({ length: limit }, () => worker()));
    return out;
}
//# sourceMappingURL=mapPool.js.map