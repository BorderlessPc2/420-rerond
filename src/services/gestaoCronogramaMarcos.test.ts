import { describe, expect, it } from 'vitest'
import type { Protocolo } from './gestaoContratos'
import type { MovimentoComId } from './gestaoAlertaConcessionaria'
import { sugerirMarcosPendentes } from './gestaoCronogramaMarcos'

const protocolo: Protocolo = {
  id: 'p1',
  contratoId: 'c',
  titulo: 'Teste',
  concessionaria: 'Eco',
  rodovia: 'BR-101',
  etapa: 'elaboracao',
  status: 'em_andamento',
}

describe('gestaoCronogramaMarcos', () => {
  it('sugere entrega_elaboracao quando não confirmado', () => {
    const movimentos: MovimentoComId[] = [{ id: 'm1', em: '2026-11-20', etapa: 'elaboracao' }]
    const sugestoes = sugerirMarcosPendentes(protocolo, [], movimentos, '2026-12-01')
    expect(sugestoes.some((s) => s.tipo === 'entrega_elaboracao')).toBe(true)
  })

  it('não sugere tipo já confirmado', () => {
    const movimentos: MovimentoComId[] = []
    const sugestoes = sugerirMarcosPendentes(
      protocolo,
      [
        {
          id: 'x',
          contratoId: 'c',
          protocoloId: 'p1',
          tipo: 'entrega_elaboracao',
          data: '2026-12-05',
          origem: 'confirmado',
        },
      ],
      movimentos,
      '2026-12-01',
    )
    expect(sugestoes.find((s) => s.tipo === 'entrega_elaboracao')).toBeUndefined()
  })
})