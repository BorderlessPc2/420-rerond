export type VolumeAnalise = {
  id: string;
  nome: string;
  ordem: number;
};

export const VOLUMES_PADRAO: Record<string, VolumeAnalise[]> = {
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

export function idsVolumesDoTipo(
  tipoAnaliseId: string | null | undefined,
  volumes?: Array<{ id?: unknown }> | null,
): string[] {
  const doTipo = Array.isArray(volumes)
    ? volumes.map((item) => String(item?.id ?? "").trim()).filter(Boolean)
    : [];
  if (doTipo.length > 0) return doTipo;
  if (!tipoAnaliseId) return [];
  return (VOLUMES_PADRAO[tipoAnaliseId] ?? []).map((item) => item.id);
}
