import { describe, expect, it } from 'vitest'
import { filtrarItensCronograma, montarAvisosDashboard, montarCronogramaUniversal } from './gestaoCronogramaUniversal'
import type { Ponto, Protocolo } from './gestaoContratos'
import type { CronogramaMarco } from './gestaoCronogramaMarcos'

const contratos = [
  { id: 'a', nome: 'Contrato A' },
  { id: 'b', nome: 'Contrato B' },
]

const protocolo = (parcial: Partial<Protocolo> & Pick<Protocolo, 'id' | 'contratoId' | 'titulo'>): Protocolo => ({
  concessionaria: 'ECO',
  rodovia: 'BR-101',
  etapa: 'elaboracao',
  status: 'em_andamento',
  ...parcial,
})

describe('montarCronogramaUniversal', () => {
  it('separa atraso e as quatro semanas a partir de segunda', () => {
    const protocolos = [
      protocolo({ id: 'p1', contratoId: 'a', titulo: 'Atraso', previsao: '2026-12-01' }),
      protocolo({ id: 'p2', contratoId: 'b', titulo: 'Desta semana', previsao: '2026-12-16' }),
      protocolo({ id: 'p3', contratoId: 'a', titulo: 'Encerrado', previsao: '2026-12-16', status: 'concluido' }),
      protocolo({ id: 'p4', contratoId: 'b', titulo: 'Sem data' }),
    ]
    const pontos: Ponto[] = [{
      id: 'pt1',
      contratoId: 'a',
      protocoloId: 'p1',
      codigo: 'KM 12',
      estado: 'ES',
      concessionaria: 'ECO',
      rodovia: 'BR-101',
      km: '12',
      tipo: 'regularizacao',
      previsao: '2026-12-23',
    }]
    const marcos: CronogramaMarco[] = [{
      id: 'm1',
      contratoId: 'b',
      protocoloId: 'p2',
      tipo: 'cobrar_concessionaria',
      data: '2026-12-18',
      origem: 'confirmado',
    }]

    const panorama = montarCronogramaUniversal(contratos, protocolos, pontos, marcos, '2026-12-14')

    expect(panorama.atrasados.map((item) => item.titulo)).toEqual(['Atraso'])
    expect(panorama.semanas).toHaveLength(4)
    expect(panorama.semanas[0].inicio).toBe('2026-12-14')
    expect(panorama.semanas[0].itens.map((item) => item.titulo).sort()).toEqual(['Cobrar devolutiva', 'Desta semana'])
    expect(panorama.semanas[1].itens.map((item) => item.titulo)).toEqual(['KM 12'])
    expect(panorama.semanas[0].itens.every((item) => item.href.includes('/gestao-contratos/'))).toBe(true)
    expect(panorama.atrasados[0].tipo).toBe('protocolo')
    expect(panorama.atrasados[0].importancia).toBe('critica')
    expect(panorama.semanas[0].itens.find((item) => item.titulo === 'Desta semana')?.importancia).toBe('media')
    expect(panorama.semanas[0].itens.find((item) => item.titulo === 'Cobrar devolutiva')?.importancia).toBe('alta')
    expect(panorama.semanas[1].itens[0].tipo).toBe('ponto')
  })

  it('trata vencidos no meio da semana como atraso e monta avisos por importância', () => {
    const protocolos = [
      protocolo({ id: 'p1', contratoId: 'a', titulo: 'Segunda vencida', previsao: '2026-12-14' }),
      protocolo({ id: 'p2', contratoId: 'b', titulo: 'Hoje', previsao: '2026-12-16' }),
      protocolo({ id: 'p3', contratoId: 'a', titulo: 'Depois', previsao: '2026-12-23' }),
    ]
    const panorama = montarCronogramaUniversal(contratos, protocolos, [], [], '2026-12-16')
    expect(panorama.atrasados.map((item) => item.titulo)).toEqual(['Segunda vencida'])
    expect(panorama.semanas[0].itens.map((item) => item.titulo)).toEqual(['Hoje'])
    const avisos = montarAvisosDashboard([...panorama.atrasados, ...panorama.semanas.flatMap((semana) => semana.itens)])
    expect(avisos.map((item) => item.titulo)).toEqual(['Segunda vencida', 'Hoje'])
  })

  it('filtra por tipo, contrato, importância e busca', () => {
    const panorama = montarCronogramaUniversal(
      contratos,
      [protocolo({ id: 'p2', contratoId: 'b', titulo: 'Desta semana', previsao: '2026-12-16' })],
      [],
      [{
        id: 'm1',
        contratoId: 'b',
        protocoloId: 'p2',
        tipo: 'cobrar_concessionaria',
        data: '2026-12-18',
        origem: 'confirmado',
      }],
      '2026-12-14',
    )
    const itens = panorama.semanas[0].itens
    expect(filtrarItensCronograma(itens, { tipo: 'marco' }).map((item) => item.titulo)).toEqual(['Cobrar devolutiva'])
    expect(filtrarItensCronograma(itens, { importancia: 'alta' }).map((item) => item.titulo)).toEqual(['Cobrar devolutiva'])
    expect(filtrarItensCronograma(itens, { busca: 'previsto' }).map((item) => item.titulo)).toEqual(['Desta semana'])
    expect(filtrarItensCronograma(itens, { contratoId: 'a' })).toEqual([])
  })
})