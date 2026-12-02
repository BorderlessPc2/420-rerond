import { describe, expect, it } from 'vitest'
import { isAnaliseJobStale } from './analiseJobStale'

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