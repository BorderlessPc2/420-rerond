import { afterEach, describe, expect, it, vi } from 'vitest'
import { createThrottleLatest } from './throttleLatest'

describe('createThrottleLatest', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('aplica na hora na primeira chamada e agrupa as seguintes', () => {
    vi.useFakeTimers()
    const apply = vi.fn()
    const throttle = createThrottleLatest<number>(1000, apply)

    throttle.push(1)
    expect(apply).toHaveBeenCalledWith(1)

    throttle.push(2)
    throttle.push(3)
    expect(apply).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(1000)
    expect(apply).toHaveBeenLastCalledWith(3)
    expect(apply).toHaveBeenCalledTimes(2)
  })

  it('flush ignora a espera', () => {
    vi.useFakeTimers()
    const apply = vi.fn()
    const throttle = createThrottleLatest<number>(1000, apply)
    throttle.push(1)
    throttle.push(2)
    throttle.flush()
    expect(apply).toHaveBeenLastCalledWith(2)
  })
})
