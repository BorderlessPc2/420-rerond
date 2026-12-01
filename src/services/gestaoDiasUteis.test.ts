import { describe, expect, it } from 'vitest'
import { ehDiaUtil, somarDiasUteis } from './gestaoDiasUteis'

describe('gestaoDiasUteis', () => {
  it('ignora fim de semana ao somar', () => {
    expect(somarDiasUteis('2026-03-06', 1)).toBe('2026-03-09')
  })

  it('identifica feriado nacional fixo', () => {
    expect(ehDiaUtil('2026-12-25')).toBe(false)
    expect(ehDiaUtil('2026-03-09')).toBe(true)
  })
})