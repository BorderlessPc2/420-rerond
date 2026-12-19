import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore'
import { db } from '../lib/firebase'
import type { Protocolo } from './gestaoContratos'
import { classificarImportanciaPorData, classificarPrazo, dataLocalIso, type ImportanciaGestao } from '../utils/gestaoPrioridades'

const DIAS_SEMANA_CURTO = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'] as const

function parseIso(iso: string): Date {
  return new Date(`${iso.slice(0, 10)}T12:00:00`)
}

function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Segunda-feira (ISO) da semana que contém `referencia` (default = hoje). */
export function inicioSemana(referencia = dataLocalIso()): string {
  const d = parseIso(referencia)
  const day = d.getDay()
  const diff = day === 0 ? -6 : 1 - day
  d.setDate(d.getDate() + diff)
  return isoDate(d)
}

export function fimSemana(semanaInicio: string): string {
  const d = parseIso(semanaInicio)
  d.setDate(d.getDate() + 6)
  return isoDate(d)
}

export function estaNaSemana(dataIso: string, semanaInicio: string, semanaFim = fimSemana(semanaInicio)): boolean {
  return dataIso >= semanaInicio && dataIso <= semanaFim
}

export type DiaSemana = { iso: string; rotulo: string; diaUtil: boolean }

export function diasDaSemana(semanaInicio: string): DiaSemana[] {
  const inicio = parseIso(semanaInicio)
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(inicio)
    d.setDate(inicio.getDate() + i)
    const iso = isoDate(d)
    const dow = d.getDay()
    return {
      iso,
      rotulo: `${DIAS_SEMANA_CURTO[dow === 0 ? 6 : dow - 1]} ${iso.slice(8, 10)}`,
      diaUtil: dow >= 1 && dow <= 5,
    }
  })
}

export function protocoloAtivo(p: Protocolo): boolean {
  return p.status !== 'concluido' && p.etapa !== 'concluido'
}

const ORDEM_PRIORIDADE: Record<string, number> = {
  atrasado: 0,
  proximo: 1,
  sem_prazo: 2,
  normal: 3,
}

export function compararOrdemDefault(a: Protocolo, b: Protocolo, hoje = dataLocalIso()): number {
  const pa = classificarPrazo(a.previsao, hoje).prioridade
  const pb = classificarPrazo(b.previsao, hoje).prioridade
  const da = ORDEM_PRIORIDADE[pa] ?? 9
  const db = ORDEM_PRIORIDADE[pb] ?? 9
  if (da !== db) return da - db
  const prevA = a.previsao || '9999-12-31'
  const prevB = b.previsao || '9999-12-31'
  if (prevA !== prevB) return prevA.localeCompare(prevB)
  return a.titulo.localeCompare(b.titulo)
}

export function protocoloConcluidoNaSemana(p: Protocolo, semanaInicio: string): boolean {
  if (!p.realizadoEm) return false
  return estaNaSemana(p.realizadoEm, semanaInicio, fimSemana(semanaInicio))
}

export function mesclarFilaSemana(
  protocolos: Protocolo[],
  protocoloIdsSalvos: string[] | undefined,
  hoje = dataLocalIso(),
  opcao: { incluirConcluidosNaSemana?: boolean; semanaInicio?: string } = {},
): string[] {
  const semana = opcao.semanaInicio ?? inicioSemana(hoje)
  const ativos = protocolos.filter(protocoloAtivo)
  const porId = new Map(ativos.map((p) => [p.id, p]))
  const vistos = new Set<string>()
  const ordem: string[] = []
  for (const id of protocoloIdsSalvos ?? []) {
    if (!porId.has(id) || vistos.has(id)) continue
    ordem.push(id)
    vistos.add(id)
  }
  const restantes = ativos.filter((p) => !vistos.has(p.id)).sort((a, b) => compararOrdemDefault(a, b, hoje))
  restantes.forEach((p) => ordem.push(p.id))
  if (opcao.incluirConcluidosNaSemana) {
    protocolos
      .filter((p) => !protocoloAtivo(p) && protocoloConcluidoNaSemana(p, semana))
      .sort((a, b) => (a.realizadoEm ?? '').localeCompare(b.realizadoEm ?? '') || a.titulo.localeCompare(b.titulo))
      .forEach((p) => {
        if (!vistos.has(p.id)) ordem.push(p.id)
      })
  }
  return ordem
}

export function ordenacaoSugeridaFila(protocolos: Protocolo[], hoje = dataLocalIso()): string[] {
  return [...protocolos].filter(protocoloAtivo).sort((a, b) => compararOrdemDefault(a, b, hoje)).map((p) => p.id)
}

export function sanitizarIdsFila(protocoloIds: string[], protocolos: Protocolo[]): string[] {
  const validos = new Set(protocolos.map((p) => p.id))
  return protocoloIds.filter((id) => validos.has(id))
}

export type CronogramaSemanaDoc = {
  semanaInicio: string
  protocoloIds: string[]
  atualizadoEm?: unknown
}

export async function carregarFilaSemana(contratoId: string, semanaInicio: string): Promise<CronogramaSemanaDoc | null> {
  const ref = doc(db, 'gestaoContratos', contratoId, 'cronogramaSemanas', semanaInicio)
  const snap = await getDoc(ref)
  if (!snap.exists()) return null
  const data = snap.data() as CronogramaSemanaDoc
  return { ...data, semanaInicio }
}

export async function salvarFilaSemana(
  contratoId: string,
  semanaInicio: string,
  protocoloIds: string[],
  protocolos?: Protocolo[],
): Promise<void> {
  const ids = protocolos ? sanitizarIdsFila(protocoloIds, protocolos) : protocoloIds
  const ref = doc(db, 'gestaoContratos', contratoId, 'cronogramaSemanas', semanaInicio)
  await setDoc(
    ref,
    {
      semanaInicio,
      protocoloIds: ids,
      atualizadoEm: serverTimestamp(),
    },
    { merge: true },
  )
}

export function inicioSemanaAnterior(semanaInicio: string): string {
  const d = parseIso(semanaInicio)
  d.setDate(d.getDate() - 7)
  return isoDate(d)
}

export type EventoDiaCronograma =
  | { tipo: 'previsao'; protocolo: Protocolo }
  | { tipo: 'marco'; protocoloId: string; protocoloTitulo: string; titulo: string; marcoId: string; marcoTipo: string }

export function agendaSemanaPorDia(
  protocolos: Protocolo[],
  filaIds: string[],
  semanaInicio: string,
  marcos: Array<{ id: string; protocoloId: string; data: string; titulo?: string; tipo: string; origem: string }>,
): Record<string, EventoDiaCronograma[]> {
  const fim = fimSemana(semanaInicio)
  const porId = new Map(protocolos.map((p) => [p.id, p]))
  const bucket: Record<string, EventoDiaCronograma[]> = {}
  diasDaSemana(semanaInicio).forEach((d) => {
    bucket[d.iso] = []
  })

  const filaSet = new Set(filaIds)
  filaIds.forEach((id) => {
    const p = porId.get(id)
    if (!p?.previsao || !estaNaSemana(p.previsao, semanaInicio, fim)) return
    bucket[p.previsao]?.push({ tipo: 'previsao', protocolo: p })
  })

  marcos
    .filter((m) => m.origem === 'confirmado' || m.origem === 'manual')
    .filter((m) => estaNaSemana(m.data, semanaInicio, fim))
    .filter((m) => filaSet.has(m.protocoloId))
    .forEach((m) => {
      const p = porId.get(m.protocoloId)
      if (!p) return
      bucket[m.data]?.push({
        tipo: 'marco',
        protocoloId: m.protocoloId,
        protocoloTitulo: p.titulo,
        titulo: m.titulo?.trim() || m.tipo,
        marcoId: m.id,
        marcoTipo: m.tipo,
      })
    })

  Object.keys(bucket).forEach((iso) => {
    bucket[iso].sort((a, b) => {
      const ta = a.tipo === 'previsao' ? a.protocolo.titulo : a.protocoloTitulo
      const tb = b.tipo === 'previsao' ? b.protocolo.titulo : b.protocoloTitulo
      return ta.localeCompare(tb)
    })
  })
  return bucket
}

export function moverNaFila(ids: string[], id: string, dir: 'up' | 'down'): string[] {
  const index = ids.indexOf(id)
  if (index < 0) return ids
  const alvo = dir === 'up' ? index - 1 : index + 1
  if (alvo < 0 || alvo >= ids.length) return ids
  const next = [...ids]
  ;[next[index], next[alvo]] = [next[alvo], next[index]]
  return next
}

export function importanciaDoEvento(ev: EventoDiaCronograma, iso: string, hoje: string): ImportanciaGestao {
  if (ev.tipo === 'previsao') return classificarImportanciaPorData(ev.protocolo.previsao, hoje)
  return classificarImportanciaPorData(iso, hoje, { urgente: ev.marcoTipo === 'cobrar_concessionaria' })
}

export function protocoloCombinaImportancia(
  protocolo: Protocolo,
  marcos: Array<{ protocoloId: string; tipo: string; data: string }>,
  filtro: 'todas' | ImportanciaGestao,
  hoje: string,
): boolean {
  if (filtro === 'todas') return true
  if (classificarImportanciaPorData(protocolo.previsao, hoje) === filtro) return true
  return marcos.some(
    (marco) =>
      marco.protocoloId === protocolo.id
      && classificarImportanciaPorData(marco.data, hoje, { urgente: marco.tipo === 'cobrar_concessionaria' }) === filtro,
  )
}

export function resumoSemana(
  protocolos: Protocolo[],
  semanaInicio: string,
  filaIds: string[],
  hoje = dataLocalIso(),
): {
  naFila: number
  entregasSemana: number
  atrasados: number
} {
  const fim = fimSemana(semanaInicio)
  const map = new Map(protocolos.map((p) => [p.id, p]))
  const naFila = filaIds.filter((id) => map.has(id)).length
  let entregasSemana = 0
  let atrasados = 0
  filaIds.forEach((id) => {
    const p = map.get(id)
    if (!p) return
    if (p.previsao && estaNaSemana(p.previsao, semanaInicio, fim)) entregasSemana += 1
    if (classificarPrazo(p.previsao, hoje).prioridade === 'atrasado') atrasados += 1
  })
  return { naFila, entregasSemana, atrasados }
}

export function protocolosPorDia(
  protocolos: Protocolo[],
  filaIds: string[],
  semanaInicio: string,
): Record<string, Protocolo[]> {
  const fim = fimSemana(semanaInicio)
  const porId = new Map(protocolos.map((p) => [p.id, p]))
  const bucket: Record<string, Protocolo[]> = {}
  diasDaSemana(semanaInicio).forEach((d) => {
    bucket[d.iso] = []
  })
  filaIds.forEach((id) => {
    const p = porId.get(id)
    if (!p?.previsao || !estaNaSemana(p.previsao, semanaInicio, fim)) return
    bucket[p.previsao]?.push(p)
  })
  return bucket
}