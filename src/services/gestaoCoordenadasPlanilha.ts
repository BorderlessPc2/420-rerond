/** Conversão UTM (WGS84) para lat/lon e leitura de colunas X/Y da planilha. */

const WGS84_A = 6378137
const WGS84_F = 1 / 298.257223563
const UTM_K0 = 0.9996
const UTM_FALSE_NORTHING_S = 10_000_000

/** Zona UTM SIRGAS/WGS84 usual por UF (importação rodoviária). */
const UF_ZONA_UTM: Record<string, number> = {
  AC: 19, AM: 19, AP: 22, PA: 22, RO: 20, RR: 20, TO: 22,
  AL: 24, BA: 24, CE: 24, MA: 23, PB: 24, PE: 24, PI: 23, RN: 24, SE: 24,
  DF: 22, GO: 22, MS: 21, MT: 21,
  ES: 24, MG: 23, RJ: 23, SP: 23,
  PR: 22, RS: 22, SC: 22,
}

export type CoordenadasPlanilha = {
  latitude?: number
  longitude?: number
  precisao?: 'confirmada' | 'aproximada'
}

const radParaGraus = (rad: number) => (rad * 180) / Math.PI

/** Inverso UTM → geográficas (hemisfério sul quando `south` true). */
export function utmParaWgs84(easting: number, northing: number, zona: number, sul = true): { latitude: number; longitude: number } {
  const e = Math.sqrt(WGS84_F * (2 - WGS84_F))
  const e1sq = (e * e) / (1 - e * e)
  const x = easting - 500_000
  let y = northing
  if (sul) y -= UTM_FALSE_NORTHING_S

  const M = y / UTM_K0
  const mu =
    M /
    (WGS84_A *
      (1 - WGS84_F / 4 - (3 * WGS84_F * WGS84_F) / 64 - (5 * WGS84_F ** 3) / 256))

  const e1 = (1 - Math.sqrt(1 - WGS84_F)) / (1 + Math.sqrt(1 - WGS84_F))
  const J1 = (3 * e1) / 2 - (27 * e1 ** 3) / 32
  const J2 = (21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32
  const J3 = (151 * e1 ** 3) / 96
  const J4 = (1097 * e1 ** 4) / 512
  const fp = mu + J1 * Math.sin(2 * mu) + J2 * Math.sin(4 * mu) + J3 * Math.sin(6 * mu) + J4 * Math.sin(8 * mu)

  const C1 = e1sq * Math.cos(fp) ** 2
  const T1 = Math.tan(fp) ** 2
  const R1 = (WGS84_A * (1 - WGS84_F)) / (1 - WGS84_F * Math.sin(fp) ** 2) ** 1.5
  const N1 = WGS84_A / Math.sqrt(1 - WGS84_F * Math.sin(fp) ** 2)
  const D = x / (N1 * UTM_K0)

  const lat =
    fp -
    ((N1 * Math.tan(fp)) / R1) *
      (D * D / 2 -
        ((5 + 3 * T1 + 10 * C1 - 4 * C1 ** 2 - 9 * e1sq) * D ** 4) / 24 +
        ((61 + 90 * T1 + 298 * C1 + 45 * T1 ** 2 - 252 * e1sq - 3 * C1 ** 2) * D ** 6) / 720)

  const lon =
    (D -
      ((1 + 2 * T1 + C1) * D ** 3) / 6 +
      ((5 - 2 * C1 + 28 * T1 - 3 * C1 ** 2 + 8 * e1sq + 24 * T1 ** 2) * D ** 5) / 120) /
    Math.cos(fp)

  const longitude = radParaGraus(lon) + zona * 6 - 183
  const latitude = radParaGraus(lat)
  return { latitude, longitude }
}

const coordenadaGeograficaValida = (lat?: number, lon?: number) =>
  lat !== undefined &&
  lon !== undefined &&
  Number.isFinite(lat) &&
  Number.isFinite(lon) &&
  lat >= -90 &&
  lat <= 90 &&
  lon >= -180 &&
  lon <= 180

const pareceUtm = (easting?: number, northing?: number) =>
  easting !== undefined &&
  northing !== undefined &&
  Number.isFinite(easting) &&
  Number.isFinite(northing) &&
  easting >= 100_000 &&
  easting <= 900_000 &&
  northing >= 1_000_000 &&
  northing <= 11_000_000

export const zonaUtmPorUf = (uf: string) => {
  const zona = UF_ZONA_UTM[uf.trim().toUpperCase()]
  return zona ?? 22
}

export const normalizarPrecisaoPlanilha = (value: unknown): 'confirmada' | 'aproximada' | undefined => {
  const raw = String(value ?? '').trim().toLowerCase()
  if (!raw) return undefined
  if (raw === 'aproximada' || raw === 'aproximado') return 'aproximada'
  if (raw === 'confirmada' || raw === 'confirmado') return 'confirmada'
  return 'confirmada'
}

export const resolverCoordenadasDaLinha = (
  row: Record<string, unknown>,
  opts?: { uf?: string },
): CoordenadasPlanilha => {
  const parseNum = (value: unknown) => {
    const raw = String(value ?? '').trim()
    if (!raw) return undefined
    const parsed = Number(raw.replace(',', '.'))
    return Number.isFinite(parsed) ? parsed : undefined
  }

  const temColunasGeograficas = Boolean(String(row.latitude ?? '').trim() || String(row.longitude ?? '').trim())
  if (temColunasGeograficas) {
    const latitude = parseNum(row.latitude)
    const longitude = parseNum(row.longitude)
    const precisao = normalizarPrecisaoPlanilha(row.precisao)
    return { latitude, longitude, ...(precisao ? { precisao } : {}) }
  }

  const easting = parseNum(row.utm_x ?? row.x)
  const northing = parseNum(row.utm_y ?? row.y)
  if (!pareceUtm(easting, northing)) return {}

  const zona = zonaUtmPorUf(opts?.uf ?? String(row.estado ?? ''))
  const { latitude, longitude } = utmParaWgs84(easting!, northing!, zona, true)
  if (!coordenadaGeograficaValida(latitude, longitude)) return {}

  const precisao = normalizarPrecisaoPlanilha(row.precisao)
  return { latitude, longitude, ...(precisao ? { precisao } : {}) }
}