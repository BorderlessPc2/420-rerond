import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const XLSX = require('xlsx')

const path = process.argv[2] || 'c:/Users/Lorenzo/Downloads/Importacao_Pontos_Midialand_2026-11-24.xlsx'

const aliases = {
  titulo: 'titulo_protocolo', titulo_protocolo: 'titulo_protocolo', protocolo: 'titulo_protocolo',
  concessionaria: 'concessionaria', rodovia: 'rodovia', numero: 'numero_protocolo', numero_protocolo: 'numero_protocolo',
  codigo: 'codigo_ponto', codigo_ponto: 'codigo_ponto', ponto: 'codigo_ponto', estado: 'estado', km: 'km', quilometro: 'km',
  classificacao: 'classificacao', tipo: 'classificacao', latitude: 'latitude', longitude: 'longitude', precisao: 'precisao',
  x: 'x', y: 'y',
}
const normalizarCabecalho = (value) =>
  aliases[value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, '_')] ??
  value.toLowerCase().trim().replace(/\s+/g, '_')

const text = (value) => String(value ?? '').trim()
const number = (value) => {
  const parsed = Number(text(value).replace(',', '.'))
  return Number.isFinite(parsed) ? parsed : undefined
}

const validarInputPonto = (input) => {
  const errors = []
  if (!input.codigo.trim() || !input.estado.trim() || !input.km.trim()) errors.push('Informe código, estado e quilômetro.')
  if (
    (input.latitude === undefined) !== (input.longitude === undefined) ||
    (input.latitude !== undefined &&
      (!Number.isFinite(input.latitude) ||
        !Number.isFinite(input.longitude) ||
        input.latitude < -90 ||
        input.latitude > 90 ||
        input.longitude < -180 ||
        input.longitude > 180))
  ) {
    errors.push('Coordenadas inválidas.')
  }
  return errors
}

const wb = XLSX.readFile(path)
const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' }).map((row, index) => ({
  ...row,
  linha: index + 2,
}))

const headers = Object.keys(rows[0]).filter((h) => !h.startsWith('__EMPTY'))
const campos = new Set(headers.map((h) => normalizarCabecalho(h)))
console.log('Headers mapeados:', [...campos])
console.log('Tem latitude/longitude?', campos.has('latitude'), campos.has('longitude'))
console.log('Tem X/Y?', campos.has('x'), campos.has('y'))

let invalid = 0
const reasons = new Map()
for (const raw of rows) {
  const row = Object.fromEntries(Object.entries(raw).filter(([k]) => k !== 'linha').map(([k, v]) => [normalizarCabecalho(k), v]))
  const lat = number(row.latitude ?? row.x)
  const lng = number(row.longitude ?? row.y)
  const ponto = {
    codigo: text(row.codigo_ponto),
    estado: text(row.estado),
    km: text(row.km),
    latitude: lat,
    longitude: lng,
    precisao: text(row.precisao).toLowerCase() === 'aproximada' ? 'aproximada' : 'confirmada',
  }
  if (!ponto.codigo && !ponto.estado && !ponto.km) continue
  const errors = validarInputPonto(ponto)
  if (errors.length) {
    invalid += 1
    for (const e of errors) reasons.set(e, (reasons.get(e) ?? 0) + 1)
  }
}

console.log('Linhas com ponto:', rows.filter((r) => text(r.codigo_ponto)).length)
console.log('Linhas inválidas (lógica atual sem X/Y):', invalid)
console.log('Motivos:', Object.fromEntries(reasons))

// With X/Y fix simulation
let invalid2 = 0
for (const raw of rows) {
  const row = Object.fromEntries(Object.entries(raw).filter(([k]) => k !== 'linha').map(([k, v]) => [normalizarCabecalho(k), v]))
  const hasXY = text(row.x) && text(row.y)
  const lat = number(row.latitude)
  const lng = number(row.longitude)
  const ponto = {
    codigo: text(row.codigo_ponto),
    estado: text(row.estado),
    km: text(row.km),
    ...(lat !== undefined && lng !== undefined ? { latitude: lat, longitude: lng } : {}),
    ...(hasXY && lat === undefined ? { utmX: number(row.x), utmY: number(row.y) } : {}),
  }
  if (!ponto.codigo) continue
  const errors = []
  if (!ponto.codigo || !ponto.estado || !ponto.km) errors.push('campos obrigatórios')
  if (ponto.latitude !== undefined && validarInputPonto({ ...ponto, latitude: ponto.latitude, longitude: ponto.longitude }).length) {
    errors.push('lat/lon invalid')
  }
  if (errors.length) invalid2 += 1
}
console.log('Linhas inválidas (ignorar X/Y UTM):', invalid2)