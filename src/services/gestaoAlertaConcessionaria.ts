import type { Etapa } from './gestaoFluxoGrafo'
import { somarDiasUteis, diasUteisEntre } from './gestaoDiasUteis'

export type MovimentoComId = {
  id: string
  em: string
  etapa: Etapa
  createdAt?: unknown
}

/** Data em que o protocolo entrou na etapa de espera (última movimentação que mudou para ela). */
export function dataEntradaEtapa(
  movimentos: MovimentoComId[],
  etapaAlvo: Etapa,
): string | null {
  const ordenados = [...movimentos].sort((a, b) => a.em.localeCompare(b.em))
  let entrada: string | null = null
  for (const m of ordenados) {
    if (m.etapa === etapaAlvo) entrada = m.em
  }
  return entrada
}

const ETAPAS_ESPERA_CONCESSIONARIA: Etapa[] = ['aguardando_concessionaria', 'fase_1']

export function deveCobrarConcessionaria(
  protocolo: { etapa: Etapa },
  movimentos: MovimentoComId[],
  hoje = new Date().toISOString().slice(0, 10),
): boolean {
  if (!ETAPAS_ESPERA_CONCESSIONARIA.includes(protocolo.etapa)) return false
  const entrada = dataEntradaEtapa(movimentos, protocolo.etapa)
  if (!entrada) return false
  const limite = somarDiasUteis(entrada, 30)
  return hoje >= limite
}

export function diasUteisNaEtapaEspera(
  movimentos: MovimentoComId[],
  hoje = new Date().toISOString().slice(0, 10),
): number | null {
  const entrada = dataEntradaEtapa(movimentos, 'aguardando_concessionaria')
  if (!entrada) return null
  return diasUteisEntre(entrada, hoje)
}