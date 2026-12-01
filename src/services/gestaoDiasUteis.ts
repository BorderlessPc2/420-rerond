/** Dias úteis (BR): seg–sex, exceto feriados nacionais fixos e móveis básicos. */

const FERIADOS_FIXOS: Array<[number, number]> = [
  [1, 1],
  [4, 21],
  [5, 1],
  [9, 7],
  [10, 12],
  [11, 2],
  [11, 15],
  [11, 20],
  [12, 25],
]

function pascoa(ano: number): Date {
  const a = ano % 19
  const b = Math.floor(ano / 100)
  const c = ano % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const mes = Math.floor((h + l - 7 * m + 114) / 31)
  const dia = ((h + l - 7 * m + 114) % 31) + 1
  return new Date(ano, mes - 1, dia)
}

function feriadosNacionais(ano: number): Set<string> {
  const set = new Set<string>()
  FERIADOS_FIXOS.forEach(([mes, dia]) => {
    set.add(`${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`)
  })
  const p = pascoa(ano)
  const sexta = new Date(p)
  sexta.setDate(p.getDate() - 2)
  const carnaval = new Date(p)
  carnaval.setDate(p.getDate() - 47)
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  set.add(fmt(sexta))
  set.add(fmt(carnaval))
  return set
}

const cacheFeriados = new Map<number, Set<string>>()

function feriados(ano: number) {
  let set = cacheFeriados.get(ano)
  if (!set) {
    set = feriadosNacionais(ano)
    cacheFeriados.set(ano, set)
  }
  return set
}

function parseIso(iso: string): Date {
  return new Date(`${iso.slice(0, 10)}T12:00:00`)
}

function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function ehDiaUtil(iso: string): boolean {
  const d = parseIso(iso)
  const day = d.getDay()
  if (day === 0 || day === 6) return false
  return !feriados(d.getFullYear()).has(iso.slice(0, 10))
}

export function somarDiasUteis(inicioIso: string, dias: number): string {
  let d = parseIso(inicioIso)
  let restante = Math.max(0, dias)
  while (restante > 0) {
    d.setDate(d.getDate() + 1)
    const iso = isoDate(d)
    if (ehDiaUtil(iso)) restante -= 1
  }
  return isoDate(d)
}

export function diasUteisEntre(inicioIso: string, fimIso: string): number {
  if (fimIso < inicioIso) return 0
  let d = parseIso(inicioIso)
  const fim = parseIso(fimIso)
  let total = 0
  const limite = 5000
  let guard = 0
  while (d <= fim && guard < limite) {
    const iso = isoDate(d)
    if (ehDiaUtil(iso)) total += 1
    d.setDate(d.getDate() + 1)
    guard += 1
  }
  return total
}