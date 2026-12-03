import { describe, expect, it } from 'vitest'
import type { Protocolo } from './gestaoContratos'
import {
  agendaSemanaPorDia,
  diasDaSemana,
  estaNaSemana,
  fimSemana,
  inicioSemana,
  inicioSemanaAnterior,
  mesclarFilaSemana,
  moverNaFila,
  protocoloConcluidoNaSemana,
  protocolosPorDia,
  sanitizarIdsFila,
} from './gestaoCronograma'

const proto = (partial: Partial<Protocolo> & Pick<Protocolo, 'id' | 'titulo'>): Protocolo => ({
  contratoId: 'c',
  concessionaria: 'Eco',
  rodovia: 'BR-101',
  etapa: 'elaboracao',
  status: 'em_andamento',
  ...partial,
})

describe('gestaoCronograma', () => {
  it('inicioSemana retorna segunda-feira', () => {
    const dow = (iso: string) => new Date(`${iso}T12:00:00`).getDay()
    expect(dow(inicioSemana('2026-12-03'))).toBe(1)
    expect(dow(inicioSemana('2026-11-29'))).toBe(1)
    expect(inicioSemana('2026-11-30')).toBe('2026-11-30')
  })

  it('fimSemana fecha domingo', () => {
    expect(fimSemana('2026-12-01')).toBe('2026-12-07')
  })

  it('diasDaSemana lista 7 dias com seg–sex como úteis', () => {
    const dias = diasDaSemana('2026-12-01')
    expect(dias).toHaveLength(7)
    expect(dias[0].iso).toBe('2026-12-01')
    expect(dias[0].diaUtil).toBe(true)
    expect(dias[5].diaUtil).toBe(false)
  })

  it('mesclarFilaSemana preserva ordem salva e acrescenta novos', () => {
    const protocolos = [
      proto({ id: 'a', titulo: 'A', previsao: '2026-12-10' }),
      proto({ id: 'b', titulo: 'B', previsao: '2020-01-01' }),
      proto({ id: 'c', titulo: 'C' }),
    ]
    expect(mesclarFilaSemana(protocolos, ['c', 'a'], '2026-12-01')).toEqual(['c', 'a', 'b'])
  })

  it('moverNaFila troca posição', () => {
    expect(moverNaFila(['a', 'b', 'c'], 'b', 'up')).toEqual(['b', 'a', 'c'])
    expect(moverNaFila(['a', 'b', 'c'], 'b', 'down')).toEqual(['a', 'c', 'b'])
  })

  it('inicioSemanaAnterior recua sete dias', () => {
    expect(inicioSemanaAnterior('2026-12-01')).toBe('2026-11-24')
  })

  it('mesclarFilaSemana inclui concluídos na semana quando pedido', () => {
    const protocolos = [
      proto({ id: 'a', titulo: 'A' }),
      proto({ id: 'b', titulo: 'B', status: 'concluido', etapa: 'concluido', realizadoEm: '2026-12-03' }),
    ]
    const ids = mesclarFilaSemana(protocolos, [], '2026-12-01', { incluirConcluidosNaSemana: true, semanaInicio: '2026-12-01' })
    expect(ids).toEqual(['a', 'b'])
    expect(protocoloConcluidoNaSemana(protocolos[1], '2026-12-01')).toBe(true)
  })

  it('sanitizarIdsFila remove ids inexistentes', () => {
    const protocolos = [proto({ id: 'a', titulo: 'A' })]
    expect(sanitizarIdsFila(['a', 'fantasma'], protocolos)).toEqual(['a'])
  })

  it('agendaSemanaPorDia mistura previsto e marco', () => {
    const protocolos = [proto({ id: 'a', titulo: 'A', previsao: '2026-12-03' })]
    const agenda = agendaSemanaPorDia(
      protocolos,
      ['a'],
      '2026-12-01',
      [{ id: 'm1', protocoloId: 'a', data: '2026-12-04', tipo: 'outro', titulo: 'Protocolar', origem: 'confirmado' }],
    )
    expect(agenda['2026-12-03']).toHaveLength(1)
    expect(agenda['2026-12-04']).toHaveLength(1)
    expect(agenda['2026-12-04'][0].tipo).toBe('marco')
  })

  it('protocolosPorDia agrupa por previsao na semana', () => {
    const protocolos = [
      proto({ id: 'a', titulo: 'A', previsao: '2026-12-03' }),
      proto({ id: 'b', titulo: 'B', previsao: '2026-12-15' }),
    ]
    const porDia = protocolosPorDia(protocolos, ['a', 'b'], '2026-12-01')
    expect(porDia['2026-12-03']).toHaveLength(1)
    expect(porDia['2026-12-03'][0].id).toBe('a')
    expect(estaNaSemana('2026-12-03', '2026-12-01', fimSemana('2026-12-01'))).toBe(true)
  })
})