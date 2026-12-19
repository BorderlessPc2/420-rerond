import type { Protocolo } from '../services/gestaoContratos'

export type ImportanciaGestao = 'critica' | 'alta' | 'media' | 'baixa'

/** Data civil do relógio local (não UTC de toISOString). */
export function dataLocalIso(referencia = new Date()): string {
  return `${referencia.getFullYear()}-${String(referencia.getMonth() + 1).padStart(2, '0')}-${String(referencia.getDate()).padStart(2, '0')}`
}

export const ROTULO_IMPORTANCIA: Record<ImportanciaGestao, string> = {
  critica: 'Crítica',
  alta: 'Alta',
  media: 'Média',
  baixa: 'Baixa',
}

export const ORDEM_IMPORTANCIA: Record<ImportanciaGestao, number> = {
  critica: 0,
  alta: 1,
  media: 2,
  baixa: 3,
}

export function classificarPrazo(previsao?: string, hoje = dataLocalIso()) {
  if (!previsao) return { rotulo: 'Sem previsão', prioridade: 'sem_prazo' as const }
  const diferenca = Math.round((Date.parse(`${previsao}T12:00:00Z`) - Date.parse(`${hoje}T12:00:00Z`)) / 86_400_000)
  if (diferenca < 0) return { rotulo: `${-diferenca} ${diferenca === -1 ? 'dia' : 'dias'} em atraso`, prioridade: 'atrasado' as const }
  if (diferenca === 0) return { rotulo: 'Entrega hoje', prioridade: 'proximo' as const }
  if (diferenca <= 7) return { rotulo: `Em ${diferenca} ${diferenca === 1 ? 'dia' : 'dias'}`, prioridade: 'proximo' as const }
  return { rotulo: `${previsao.slice(8, 10)}/${previsao.slice(5, 7)}/${previsao.slice(0, 4)}`, prioridade: 'normal' as const }
}

/** Crítica = vencido; alta = hoje; média = até 7 dias; baixa = depois. Urgente sobe para alta se ainda não venceu. */
export function classificarImportanciaPorData(
  data: string | undefined,
  hoje = dataLocalIso(),
  opcao: { urgente?: boolean } = {},
): ImportanciaGestao {
  if (!data) return 'baixa'
  const diferenca = Math.round((Date.parse(`${data}T12:00:00Z`) - Date.parse(`${hoje}T12:00:00Z`)) / 86_400_000)
  if (diferenca < 0) return 'critica'
  if (diferenca === 0) return 'alta'
  if (opcao.urgente) return 'alta'
  if (diferenca <= 7) return 'media'
  return 'baixa'
}

export function situacaoOperacional({ protocolos, atrasados, paralisados }: { protocolos: number; atrasados: number; paralisados: number }) {
  if (atrasados) return { titulo: 'Há prazos vencidos', descricao: `${atrasados} protocolo${atrasados === 1 ? '' : 's'} com prazo vencido pede${atrasados === 1 ? '' : 'm'} ação.` }
  if (paralisados) return { titulo: 'Há protocolos paralisados', descricao: `${paralisados} protocolo${paralisados === 1 ? '' : 's'} paralisado${paralisados === 1 ? '' : 's'} pede${paralisados === 1 ? '' : 'm'} acompanhamento.` }
  if (protocolos) return { titulo: 'Nenhum prazo vencido', descricao: 'Confira as pendências e entregas próximas deste recorte.' }
  return { titulo: 'Pronto para começar', descricao: 'Ainda não há protocolos neste recorte.' }
}

export function resumirPrioridades(protocolos: Protocolo[], hoje = dataLocalIso()) {
  const ativos = protocolos.filter((item) => item.status !== 'concluido' && item.etapa !== 'concluido')
  return {
    emCorrecao: ativos.filter((item) => item.status === 'em_correcao').length,
    aguardandoTerceiros: ativos.filter((item) => item.status === 'aguardando_terceiros').length,
    vencidos: ativos.filter((item) => classificarPrazo(item.previsao, hoje).prioridade === 'atrasado').length,
    proximos: ativos.filter((item) => classificarPrazo(item.previsao, hoje).prioridade === 'proximo').length,
  }
}
