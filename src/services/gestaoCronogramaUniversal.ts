import { listPontos, listProtocolos, type Contrato, type Ponto, type Protocolo } from './gestaoContratos'
import { listarMarcosContrato, ROTULO_MARCO, type CronogramaMarco } from './gestaoCronogramaMarcos'
import { fimSemana, inicioSemana } from './gestaoCronograma'

export type TipoItemCronograma = 'protocolo' | 'ponto' | 'marco'

export const ROTULO_TIPO_CRONOGRAMA: Record<TipoItemCronograma, string> = {
  protocolo: 'Protocolo',
  ponto: 'Ponto',
  marco: 'Marco',
}

export type ItemCronogramaUniversal = {
  id: string
  contratoId: string
  contratoNome: string
  titulo: string
  detalhe: string
  data: string
  href: string
  tipo: TipoItemCronograma
}

export type SemanaUniversal = {
  inicio: string
  fim: string
  itens: ItemCronogramaUniversal[]
}

const ISO = /^\d{4}-\d{2}-\d{2}$/

function somarDias(iso: string, dias: number): string {
  const data = new Date(`${iso}T12:00:00`)
  data.setDate(data.getDate() + dias)
  const mes = String(data.getMonth() + 1).padStart(2, '0')
  const dia = String(data.getDate()).padStart(2, '0')
  return `${data.getFullYear()}-${mes}-${dia}`
}

function protocoloAberto(protocolo: Protocolo): boolean {
  return protocolo.status !== 'concluido' && protocolo.etapa !== 'concluido' && !protocolo.realizadoEm
}

export function montarCronogramaUniversal(
  contratos: Array<Pick<Contrato, 'id' | 'nome'>>,
  protocolos: Protocolo[],
  pontos: Ponto[],
  marcos: CronogramaMarco[],
  hoje: string,
  quantidadeSemanas = 4,
): { atrasados: ItemCronogramaUniversal[]; semanas: SemanaUniversal[] } {
  const nomes = new Map(contratos.map((contrato) => [contrato.id, contrato.nome]))
  const titulos = new Map(protocolos.map((protocolo) => [protocolo.id, protocolo.titulo]))
  const inicio = inicioSemana(hoje)
  const itens: ItemCronogramaUniversal[] = []

  for (const protocolo of protocolos) {
    if (!protocoloAberto(protocolo) || !protocolo.previsao || !ISO.test(protocolo.previsao)) continue
    const nome = nomes.get(protocolo.contratoId)
    if (!nome) continue
    itens.push({
      id: `protocolo-${protocolo.id}`,
      contratoId: protocolo.contratoId,
      contratoNome: nome,
      titulo: protocolo.titulo,
      detalhe: 'Previsto do protocolo',
      tipo: 'protocolo',
      data: protocolo.previsao,
      href: `/gestao-contratos/${protocolo.contratoId}/cronograma?semana=${inicioSemana(protocolo.previsao)}`,
    })
  }

  for (const ponto of pontos) {
    if (ponto.realizadoEm || !ponto.previsao || !ISO.test(ponto.previsao)) continue
    const nome = nomes.get(ponto.contratoId)
    if (!nome) continue
    itens.push({
      id: `ponto-${ponto.id}`,
      contratoId: ponto.contratoId,
      contratoNome: nome,
      titulo: ponto.codigo,
      detalhe: 'Previsto do ponto',
      tipo: 'ponto',
      data: ponto.previsao,
      href: `/gestao-contratos/${ponto.contratoId}/planejamento`,
    })
  }

  for (const marco of marcos) {
    if (!marco.data || !ISO.test(marco.data)) continue
    const nome = nomes.get(marco.contratoId)
    if (!nome) continue
    itens.push({
      id: `marco-${marco.id}`,
      contratoId: marco.contratoId,
      contratoNome: nome,
      titulo: marco.titulo?.trim() || ROTULO_MARCO[marco.tipo] || 'Marco',
      detalhe: titulos.get(marco.protocoloId) || 'Marco do cronograma',
      tipo: 'marco',
      data: marco.data,
      href: `/gestao-contratos/${marco.contratoId}/cronograma?semana=${inicioSemana(marco.data)}`,
    })
  }

  itens.sort((a, b) => a.data.localeCompare(b.data) || a.contratoNome.localeCompare(b.contratoNome, 'pt-BR') || a.titulo.localeCompare(b.titulo, 'pt-BR'))

  const semanas = Array.from({ length: quantidadeSemanas }, (_, indice) => {
    const semanaInicio = somarDias(inicio, indice * 7)
    const semanaFim = fimSemana(semanaInicio)
    return {
      inicio: semanaInicio,
      fim: semanaFim,
      itens: itens.filter((item) => item.data >= semanaInicio && item.data <= semanaFim),
    }
  })

  return {
    atrasados: itens.filter((item) => item.data < inicio),
    semanas,
  }
}

async function lerContrato(contrato: Contrato): Promise<{ protocolos: Protocolo[]; pontos: Ponto[]; marcos: CronogramaMarco[] }> {
  const [protocolos, pontos, marcos] = await Promise.all([
    listProtocolos(contrato.id),
    listPontos(contrato.id),
    listarMarcosContrato(contrato.id),
  ])
  return { protocolos, pontos, marcos }
}

/** Cada coleção é lida com `contratoId` igual a um contrato que o perfil pode abrir. */
export async function carregarItensCronogramaUniversal(contratos: Contrato[]): Promise<{
  protocolos: Protocolo[]
  pontos: Ponto[]
  marcos: CronogramaMarco[]
}> {
  const partes = await Promise.all(contratos.map((contrato) => lerContrato(contrato)))
  return {
    protocolos: partes.flatMap((parte) => parte.protocolos),
    pontos: partes.flatMap((parte) => parte.pontos),
    marcos: partes.flatMap((parte) => parte.marcos),
  }
}
