import type { Ponto, Situacao } from './gestaoContratos'
import {
  ETAPAS_TODAS,
  ehReinicio,
  listarDestinosEtapa,
  proximoAvancoPreferido,
  transicaoPermitida,
  type Etapa,
} from './gestaoFluxoGrafo'
import { isFormatoStatusCustom, isStatusPadrao } from './gestaoStatusCatalogo'
import type { StatusPersonalizado } from './gestaoStatusCatalogo'

export { ETAPAS_ORDEM, ETAPAS_TODAS, type Etapa } from './gestaoFluxoGrafo'

const OPERACIONAL: readonly Situacao[] = ['em_andamento', 'em_analise', 'em_correcao', 'aguardando_terceiros', 'paralisado']
const OPERACIONAL_APROVACAO: readonly Situacao[] = [...OPERACIONAL, 'aprovado_concessionaria']

function montarCombinacoes(): Record<Etapa, readonly Situacao[]> {
  const map = {} as Record<Etapa, readonly Situacao[]>
  for (const etapa of ETAPAS_TODAS) {
    if (etapa === 'planejamento') map[etapa] = ['nao_iniciado', 'em_andamento', 'paralisado']
    else if (etapa === 'concluido') map[etapa] = ['concluido']
    else if (etapa === 'aprovacao_fase_1' || etapa === 'fase_2_aprovada') map[etapa] = OPERACIONAL_APROVACAO
    else map[etapa] = OPERACIONAL
  }
  return map
}

/** Combinações etapa × situação permitidas ao registrar movimentação. */
export const COMBINACOES_ETAPA_STATUS: Readonly<Record<Etapa, readonly Situacao[]>> = montarCombinacoes()

export type IntencaoTransicao = 'correcao' | 'paralisacao' | 'avancar_etapa' | 'concluir' | 'retomar_andamento'

export type DescricaoTransicao = {
  valido: boolean
  erro: string | null
  de: { etapa: Etapa; status: Situacao | string }
  para: { etapa: Etapa; status: Situacao | string }
  requerObservacao: boolean
  pontosSemResultado: number
  reinicio: boolean
}

export type SituacaoAlcancavel = {
  situacao: Situacao | string
  disponivel: boolean
  motivo: string | null
}

export type OpcoesValidarTransicao = {
  /** Correção de histórico: não exige aresta do grafo, só combinação etapa × situação. */
  corrigindoHistorico?: boolean
}

export function validarCombinacaoEtapaStatus(
  etapa: Etapa,
  status: Situacao | string,
  _personalizados: StatusPersonalizado[] = [],
): string | null {
  if (isFormatoStatusCustom(status)) {
    if (etapa === 'concluido') return 'Status personalizado não é permitido na etapa concluída.'
    return null
  }
  if (etapa === 'concluido' && status !== 'concluido') return 'Etapa concluída exige situação concluída.'
  if (status === 'concluido' && etapa !== 'concluido') return 'Situação concluída exige etapa concluída.'
  if (status === 'nao_iniciado' && etapa !== 'planejamento') return 'Situação não iniciada só combina com etapa planejamento.'
  if (!isStatusPadrao(status)) return 'Situação inválida.'
  const permitidos = COMBINACOES_ETAPA_STATUS[etapa]
  if (!permitidos) return `Etapa "${etapa}" desconhecida.`
  if (!permitidos.includes(status as Situacao)) return `Situação "${status}" não é permitida na etapa "${etapa}".`
  return null
}

/** Regra mínima de conclusão: protocolo com pontos só conclui quando todos têm resultado operacional. */
export function validarConclusaoProtocolo(pontosVinculados: Pick<Ponto, 'resultado'>[]): string | null {
  if (!pontosVinculados.length) return null
  const pendentes = pontosVinculados.filter((item) => !item.resultado).length
  if (pendentes) return `Conclusão bloqueada: ${pendentes} ponto(s) sem resultado operacional.`
  return null
}

export function validarTransicao(
  etapaAtual: Etapa,
  statusAtual: Situacao | string,
  etapaNova: Etapa,
  statusNovo: Situacao | string,
  observacao: string,
  pontosVinculados: Pick<Ponto, 'resultado'>[] = [],
  personalizados: StatusPersonalizado[] = [],
  opcoes: OpcoesValidarTransicao = {},
): string | null {
  if (['em_correcao', 'paralisado'].includes(statusNovo) && !observacao.trim()) {
    return 'Informe observação para correção ou paralisação.'
  }
  if (!opcoes.corrigindoHistorico) {
    if (etapaAtual === 'concluido' && (etapaNova !== etapaAtual || statusNovo !== 'concluido')) {
      return 'Protocolo concluído não pode retroceder.'
    }
    if (statusAtual === 'concluido' && statusNovo !== 'concluido') {
      return 'Protocolo concluído não pode retroceder.'
    }
  }
  if (!opcoes.corrigindoHistorico && etapaNova !== etapaAtual && !transicaoPermitida(etapaAtual, etapaNova)) {
    return 'Transição não permitida para esta etapa.'
  }
  const combinacao = validarCombinacaoEtapaStatus(etapaNova, statusNovo, personalizados)
  if (combinacao) return combinacao
  if (etapaNova === 'concluido' && statusNovo === 'concluido') {
    return validarConclusaoProtocolo(pontosVinculados)
  }
  return null
}

export function listarEtapasPermitidas(etapaAtual: Etapa): Etapa[] {
  return listarDestinosEtapa(etapaAtual)
}

export function listarSituacoesAlcancaveis(
  etapaAtual: Etapa,
  statusAtual: Situacao | string,
  etapaAlvo: Etapa,
  observacao: string,
  pontosVinculados: Pick<Ponto, 'resultado'>[] = [],
  personalizados: StatusPersonalizado[] = [],
  opcoes: OpcoesValidarTransicao = {},
): SituacaoAlcancavel[] {
  const padrao = COMBINACOES_ETAPA_STATUS[etapaAlvo].map((situacao) => ({
    situacao,
    disponivel: !validarTransicao(etapaAtual, statusAtual, etapaAlvo, situacao, observacao, pontosVinculados, personalizados, opcoes),
    motivo: validarTransicao(etapaAtual, statusAtual, etapaAlvo, situacao, observacao, pontosVinculados, personalizados, opcoes),
  }))
  if (etapaAlvo === 'concluido') return padrao
  const customs = personalizados.map((item) => ({
    situacao: item.id,
    disponivel: !validarTransicao(etapaAtual, statusAtual, etapaAlvo, item.id, observacao, pontosVinculados, personalizados, opcoes),
    motivo: validarTransicao(etapaAtual, statusAtual, etapaAlvo, item.id, observacao, pontosVinculados, personalizados, opcoes),
  }))
  const merged = [...padrao, ...customs]
  if (
    isFormatoStatusCustom(statusAtual) &&
    !merged.some((item) => item.situacao === statusAtual)
  ) {
    const motivo = validarTransicao(etapaAtual, statusAtual, etapaAlvo, statusAtual, observacao, pontosVinculados, personalizados, opcoes)
    merged.push({
      situacao: statusAtual,
      disponivel: !motivo,
      motivo,
    })
  }
  return merged
}

export function motivoTransicaoIndisponivel(
  etapaAtual: Etapa,
  statusAtual: Situacao | string,
  etapaNova: Etapa,
  statusNovo: Situacao | string,
  observacao: string,
  pontosVinculados: Pick<Ponto, 'resultado'>[] = [],
  personalizados: StatusPersonalizado[] = [],
  opcoes: OpcoesValidarTransicao = {},
): string | null {
  return validarTransicao(etapaAtual, statusAtual, etapaNova, statusNovo, observacao, pontosVinculados, personalizados, opcoes)
}

export function descreverTransicao(
  etapaAtual: Etapa,
  statusAtual: Situacao | string,
  etapaNova: Etapa,
  statusNovo: Situacao | string,
  observacao: string,
  pontosVinculados: Pick<Ponto, 'resultado'>[] = [],
  personalizados: StatusPersonalizado[] = [],
  opcoes: OpcoesValidarTransicao = {},
): DescricaoTransicao {
  const erro = validarTransicao(etapaAtual, statusAtual, etapaNova, statusNovo, observacao, pontosVinculados, personalizados, opcoes)
  return {
    valido: !erro,
    erro,
    de: { etapa: etapaAtual, status: statusAtual },
    para: { etapa: etapaNova, status: statusNovo },
    requerObservacao: ['em_correcao', 'paralisado'].includes(statusNovo),
    pontosSemResultado: pontosVinculados.filter((item) => !item.resultado).length,
    reinicio: etapaNova !== etapaAtual && ehReinicio(etapaAtual, etapaNova),
  }
}

export function aplicarIntencaoTransicao(
  intencao: IntencaoTransicao,
  etapaAtual: Etapa,
  statusAtual: Situacao | string,
): { etapa: Etapa; status: Situacao | string } {
  switch (intencao) {
    case 'correcao':
      return { etapa: etapaAtual, status: 'em_correcao' }
    case 'paralisacao':
      return { etapa: etapaAtual, status: 'paralisado' }
    case 'concluir':
      return { etapa: 'concluido', status: 'concluido' }
    case 'retomar_andamento':
      return { etapa: etapaAtual, status: 'em_andamento' }
    case 'avancar_etapa': {
      const proxima = proximoAvancoPreferido(etapaAtual)
      if (!proxima) return { etapa: etapaAtual, status: statusAtual }
      const opcoes = COMBINACOES_ETAPA_STATUS[proxima]
      const preferida = opcoes.find((item) => item === 'em_andamento') ?? opcoes.find((item) => item !== 'concluido') ?? opcoes[0]
      return { etapa: proxima, status: preferida }
    }
    default:
      return { etapa: etapaAtual, status: statusAtual }
  }
}