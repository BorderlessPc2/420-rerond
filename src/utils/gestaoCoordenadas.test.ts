import { describe, expect, it } from 'vitest'
import { decimalParaGms, formatarCoordenadasGms, resumoCoordenadasPonto } from './gestaoCoordenadas'

describe('gestaoCoordenadas', () => {
  it('converte decimal para GMS com hemisférios', () => {
    expect(decimalParaGms(-23.5281, 'lat')).toMatch(/23°.*S/)
    expect(decimalParaGms(-47.4384, 'lon')).toMatch(/47°.*O/)
  })

  it('monta resumo com decimal e graus', () => {
    const resumo = resumoCoordenadasPonto(-23.5281, -47.4384, 'confirmada')
    expect(resumo.pendente).toBe(false)
    expect(resumo.decimal).toContain('Lat')
    expect(resumo.decimal).toContain('Lon')
    expect(resumo.graus).toBe(formatarCoordenadasGms(-23.5281, -47.4384))
    expect(resumo.linhaUnica).toContain('confirmada')
  })

  it('sinaliza coordenadas pendentes', () => {
    expect(resumoCoordenadasPonto(undefined, -1).pendente).toBe(true)
  })
})