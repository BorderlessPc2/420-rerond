/** Máscara e conversão entre ISO (AAAA-MM-DD) e entrada brasileira (DD/MM/AAAA). */

export function apenasDigitosData(valor: string): string {
  return valor.replace(/\D/g, '').slice(0, 8)
}

export function formatarDigitosDataBr(digitos: string): string {
  if (digitos.length <= 2) return digitos
  if (digitos.length <= 4) return `${digitos.slice(0, 2)}/${digitos.slice(2)}`
  return `${digitos.slice(0, 2)}/${digitos.slice(2, 4)}/${digitos.slice(4)}`
}

export function mascaraEntradaDataBr(valor: string): string {
  return formatarDigitosDataBr(apenasDigitosData(valor))
}

const ISO_DIA = /^(\d{4})-(\d{2})-(\d{2})$/

export function isoParaDataBr(iso?: string | null): string {
  if (!iso?.trim()) return ''
  const match = ISO_DIA.exec(iso.trim())
  if (match) return `${match[3]}/${match[2]}/${match[1]}`
  const masked = mascaraEntradaDataBr(iso)
  return dataBrParaIso(masked) ? masked : ''
}

export function dataBrParaIso(valor: string): string | null {
  const digitos = apenasDigitosData(valor)
  if (digitos.length !== 8) return null
  const d = Number(digitos.slice(0, 2))
  const m = Number(digitos.slice(2, 4))
  const y = Number(digitos.slice(4, 8))
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1000) return null
  const iso = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  const data = new Date(`${iso}T12:00:00`)
  if (Number.isNaN(data.getTime())) return null
  if (data.getFullYear() !== y || data.getMonth() + 1 !== m || data.getDate() !== d) return null
  return iso
}

export function dataBrCompleta(valor: string): boolean {
  return dataBrParaIso(valor) !== null
}