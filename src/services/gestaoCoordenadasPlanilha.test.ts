import { describe, expect, it } from 'vitest'
import { resolverCoordenadasDaLinha, utmParaWgs84 } from './gestaoCoordenadasPlanilha'

describe('coordenadas da planilha', () => {
  it('converte X/Y UTM (PR, zona 22S) para WGS84', () => {
    const coords = resolverCoordenadasDaLinha({ x: 452651, y: 7194926, estado: 'PR', precisao: 'Confirmada' })
    expect(coords.latitude).toBeLessThan(-24)
    expect(coords.latitude).toBeGreaterThan(-27)
    expect(coords.longitude).toBeLessThan(-48)
    expect(coords.longitude).toBeGreaterThan(-53)
    expect(coords.precisao).toBe('confirmada')
  })

  it('prioriza latitude/longitude geográficas válidas', () => {
    const coords = resolverCoordenadasDaLinha({ latitude: -25.5, longitude: -48.5, x: 452651, y: 7194926 })
    expect(coords).toMatchObject({ latitude: -25.5, longitude: -48.5 })
  })

  it('não trata X/Y como graus quando fora do padrão UTM', () => {
    expect(resolverCoordenadasDaLinha({ x: -25.5, y: -48.5 })).toEqual({})
  })

  it('utmParaWgs84 retorna coordenadas no sul do Brasil', () => {
    const { latitude, longitude } = utmParaWgs84(452651, 7194926, 22, true)
    expect(latitude).toBeLessThan(0)
    expect(longitude).toBeLessThan(0)
  })
})