"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.VOLUMES_PADRAO = void 0;
exports.idsVolumesDoTipo = idsVolumesDoTipo;
exports.VOLUMES_PADRAO = {
    "pac-viabilidade": [
        { id: "vol-1", nome: "Volume I", ordem: 1 },
        { id: "vol-2", nome: "Volume II", ordem: 2 },
    ],
    "pac-executivo": [
        { id: "vol-1", nome: "Volume I — estudos e memoriais", ordem: 1 },
        { id: "vol-2", nome: "Volume II — disciplinas", ordem: 2 },
        { id: "vol-3", nome: "Volume III — administrativos", ordem: 3 },
    ],
    poc: [
        { id: "vol-1", nome: "Volume I — relatório", ordem: 1 },
        { id: "vol-2", nome: "Volume II — projetos", ordem: 2 },
        { id: "vol-3", nome: "Volume III — complementares", ordem: 3 },
    ],
};
function idsVolumesDoTipo(tipoAnaliseId, volumes) {
    const doTipo = Array.isArray(volumes)
        ? volumes.map((item) => String(item?.id ?? "").trim()).filter(Boolean)
        : [];
    if (doTipo.length > 0)
        return doTipo;
    if (!tipoAnaliseId)
        return [];
    return (exports.VOLUMES_PADRAO[tipoAnaliseId] ?? []).map((item) => item.id);
}
//# sourceMappingURL=volumesAnalise.js.map