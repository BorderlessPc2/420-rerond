/** Formatação de coordenadas para gestão: graus decimais (lat/lon) e GMS (graus, minutos, segundos). */

const formatarDecimal = (valor: number, casas = 4) =>
  `${valor.toFixed(casas).replace('.', ',')}°`

const hemisferio = (valor: number, eixo: 'lat' | 'lon') => {
  if (eixo === 'lat') return valor >= 0 ? 'N' : 'S'
  return valor >= 0 ? 'L' : 'O'
}

export function decimalParaGms(valor: number, eixo: 'lat' | 'lon'): string {
  const absoluto = Math.abs(valor)
  const graus = Math.floor(absoluto)
  const minutosFloat = (absoluto - graus) * 60
  const minutos = Math.floor(minutosFloat)
  const segundos = (minutosFloat - minutos) * 60
  const segTexto = segundos.toFixed(1).replace('.', ',')
  return `${graus}°${String(minutos).padStart(2, '0')}′${segTexto}″${hemisferio(valor, eixo)}`
}

export function formatarCoordenadasGms(latitude: number, longitude: number): string {
  return `${decimalParaGms(latitude, 'lat')} ${decimalParaGms(longitude, 'lon')}`
}

export function formatarCoordenadasDecimais(latitude: number, longitude: number, casas = 4): string {
  return `Lat ${formatarDecimal(latitude, casas)} · Lon ${formatarDecimal(longitude, casas)}`
}

export type ResumoCoordenadasPonto = {
  pendente: boolean
  decimal: string
  graus: string
  precisao?: string
  linhaUnica: string
}

export function resumoCoordenadasPonto(
  latitude?: number,
  longitude?: number,
  precisao?: string,
): ResumoCoordenadasPonto {
  const ok = Number.isFinite(latitude) && Number.isFinite(longitude)
  if (!ok) {
    return {
      pendente: true,
      decimal: '',
      graus: '',
      linhaUnica: 'Coordenadas pendentes',
    }
  }
  const lat = latitude as number
  const lon = longitude as number
  const decimal = formatarCoordenadasDecimais(lat, lon)
  const graus = formatarCoordenadasGms(lat, lon)
  const precisaoTexto = precisao === 'confirmada' ? 'confirmada' : precisao === 'aproximada' ? 'aproximada' : 'precisão não informada'
  return {
    pendente: false,
    decimal,
    graus,
    precisao: precisaoTexto,
    linhaUnica: `${decimal} · ${graus} (${precisaoTexto})`,
  }
}