/** Grafo de etapas alinhado ao fluxograma Baseinfra / PITs (spec 2026-12-01). */

export const ETAPAS_TODAS = [
  'planejamento',
  'elaboracao',
  'analise_tecnica',
  'correcao_interna',
  'protocolo_concessionaria',
  'aguardando_concessionaria',
  'analise_devolutiva',
  'fase_1_correcao',
  'fase_1',
  'aprovacao_fase_1',
  'ordem_prioridade',
  'reorganizacao_cronograma',
  'fase_2_envio',
  'fase_2',
  'fase_2_correcao',
  'fase_2_aprovada',
  'antt_encaminhamento',
  'homologacao',
  'cpeu',
  'execucao',
  'fiscalizacao',
  'as_built',
  'concluido',
] as const

export type Etapa = (typeof ETAPAS_TODAS)[number]

/** Linha principal do stepper (ramos aparecem só quando ativos). */
export const ETAPAS_STEPPER_LINHA: Etapa[] = [
  'planejamento',
  'elaboracao',
  'analise_tecnica',
  'protocolo_concessionaria',
  'aguardando_concessionaria',
  'analise_devolutiva',
  'fase_1',
  'aprovacao_fase_1',
  'fase_2_envio',
  'fase_2',
  'fase_2_aprovada',
  'antt_encaminhamento',
  'homologacao',
  'cpeu',
  'execucao',
  'fiscalizacao',
  'concluido',
]

/** Compatível com código que ainda importa ETAPAS_ORDEM. */
export const ETAPAS_ORDEM: Etapa[] = [...ETAPAS_TODAS]

export const ETAPAS_RAMO: Etapa[] = [
  'correcao_interna',
  'fase_1_correcao',
  'ordem_prioridade',
  'reorganizacao_cronograma',
  'fase_2_correcao',
  'as_built',
]

const chave = (de: Etapa, para: Etapa) => `${de}->${para}`

/** Destinos por etapa. A primeira opção costuma ser o avanço preferido do fluxo. */
export const GRAFO_DESTINOS: Readonly<Record<Etapa, readonly Etapa[]>> = {
  planejamento: ['elaboracao'],
  elaboracao: ['analise_tecnica'],
  analise_tecnica: ['protocolo_concessionaria', 'correcao_interna'],
  correcao_interna: ['protocolo_concessionaria'],
  protocolo_concessionaria: ['aguardando_concessionaria'],
  aguardando_concessionaria: ['analise_devolutiva'],
  analise_devolutiva: ['aprovacao_fase_1', 'ordem_prioridade'],
  fase_1_correcao: ['aguardando_concessionaria', 'elaboracao'],
  fase_1: ['analise_devolutiva', 'aprovacao_fase_1', 'fase_1_correcao'],
  aprovacao_fase_1: ['fase_2_envio'],
  ordem_prioridade: ['reorganizacao_cronograma'],
  reorganizacao_cronograma: ['elaboracao'],
  fase_2_envio: ['fase_2'],
  fase_2: ['fase_2_aprovada', 'fase_2_correcao'],
  fase_2_correcao: ['fase_2', 'elaboracao'],
  fase_2_aprovada: ['homologacao', 'antt_encaminhamento'],
  antt_encaminhamento: ['homologacao'],
  homologacao: ['cpeu'],
  cpeu: ['execucao'],
  execucao: ['fiscalizacao'],
  fiscalizacao: ['concluido', 'as_built'],
  as_built: ['concluido'],
  concluido: [],
}

export const TRANSICOES_REINICIO = new Set<string>([
  chave('fase_1_correcao', 'elaboracao'),
  chave('fase_2_correcao', 'elaboracao'),
  chave('reorganizacao_cronograma', 'elaboracao'),
])

export type PrazoEtapaRef = { min: number; max: number }

export const PRAZO_ETAPA_REF: Partial<Record<Etapa, PrazoEtapaRef>> = {
  elaboracao: { min: 2, max: 3 },
  analise_tecnica: { min: 2, max: 3 },
  correcao_interna: { min: 1, max: 2 },
  protocolo_concessionaria: { min: 1, max: 2 },
  aguardando_concessionaria: { min: 20, max: 30 },
  analise_devolutiva: { min: 2, max: 3 },
  fase_1: { min: 20, max: 30 },
  ordem_prioridade: { min: 1, max: 1 },
  reorganizacao_cronograma: { min: 1, max: 1 },
}

export const ehEtapaValida = (valor: string): valor is Etapa => (ETAPAS_TODAS as readonly string[]).includes(valor)

export function transicaoPermitida(etapaAtual: Etapa, etapaNova: Etapa): boolean {
  if (etapaNova === etapaAtual) return true
  if (etapaAtual === 'concluido') return false
  return (GRAFO_DESTINOS[etapaAtual] ?? []).includes(etapaNova)
}

export function ehReinicio(etapaAtual: Etapa, etapaNova: Etapa): boolean {
  return TRANSICOES_REINICIO.has(chave(etapaAtual, etapaNova))
}

export function listarDestinosEtapa(etapaAtual: Etapa): Etapa[] {
  if (etapaAtual === 'concluido') return ['concluido']
  const destinos = GRAFO_DESTINOS[etapaAtual] ?? []
  return [etapaAtual, ...destinos]
}

export function proximoAvancoPreferido(etapaAtual: Etapa): Etapa | null {
  if (etapaAtual === 'concluido') return null
  const destinos = GRAFO_DESTINOS[etapaAtual] ?? []
  return destinos[0] ?? null
}

const INDICE_RAMO_STEPPER: Partial<Record<Etapa, number>> = {
  correcao_interna: ETAPAS_STEPPER_LINHA.indexOf('analise_tecnica'),
  fase_1_correcao: ETAPAS_STEPPER_LINHA.indexOf('fase_1'),
  ordem_prioridade: ETAPAS_STEPPER_LINHA.indexOf('analise_devolutiva'),
  reorganizacao_cronograma: ETAPAS_STEPPER_LINHA.indexOf('analise_devolutiva'),
  fase_2_correcao: ETAPAS_STEPPER_LINHA.indexOf('fase_2'),
  as_built: ETAPAS_STEPPER_LINHA.indexOf('fiscalizacao'),
}

export function indiceStepper(etapa: Etapa): number {
  const direto = ETAPAS_STEPPER_LINHA.indexOf(etapa)
  if (direto >= 0) return direto
  const ramo = INDICE_RAMO_STEPPER[etapa]
  if (ramo !== undefined) return ramo
  return 0
}

export function progressoEtapaFluxo(etapa: Etapa) {
  const indice = indiceStepper(etapa)
  const total = ETAPAS_STEPPER_LINHA.length
  return {
    indice,
    total,
    percentual: Math.round((indice / Math.max(total - 1, 1)) * 100),
    etapaLinha: ETAPAS_STEPPER_LINHA,
  }
}