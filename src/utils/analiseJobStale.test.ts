import { describe, expect, it } from 'vitest'
import { AVISO_ANALISE_PARADA_MS, analiseParadaPorSilencio, isAnaliseJobStale } from './analiseJobStale'

describe('isAnaliseJobStale', () => {
  it('detecta analyzing sem heartbeat recente', () => {
    const old = new Date(Date.now() - 50 * 60_000)
    expect(
      isAnaliseJobStale({
        state: 'analyzing',
        heartbeatAt: old,
        updatedAt: old,
      }),
    ).toBe(true)
  })

  it('avisa depois de 45s sem avanço e cala antes disso', () => {
    const agora = 1_000_000
    expect(analiseParadaPorSilencio(agora - AVISO_ANALISE_PARADA_MS, agora)).toBe(true)
    expect(analiseParadaPorSilencio(agora - AVISO_ANALISE_PARADA_MS + 1, agora)).toBe(false)
  })

  it('não marca analyzing com heartbeat recente', () => {
    const recent = new Date(Date.now() - 5 * 60_000)
    expect(
      isAnaliseJobStale({
        state: 'analyzing',
        heartbeatAt: recent,
        updatedAt: recent,
      }),
    ).toBe(false)
  })
})