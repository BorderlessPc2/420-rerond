/** Guarda o último valor e aplica no máximo a cada `ms`. Flush imediato via `flush()`. */
export function createThrottleLatest<T>(ms: number, apply: (value: T) => void) {
  let pending: T | undefined
  let timer: ReturnType<typeof setTimeout> | null = null
  let lastApplied = 0

  const run = (value: T) => {
    pending = undefined
    lastApplied = Date.now()
    apply(value)
  }

  return {
    push(value: T) {
      pending = value
      const elapsed = Date.now() - lastApplied
      if (elapsed >= ms) {
        if (timer) {
          clearTimeout(timer)
          timer = null
        }
        run(value)
        return
      }
      if (timer) return
      timer = setTimeout(() => {
        timer = null
        if (pending !== undefined) run(pending)
      }, ms - elapsed)
    },
    flush(value?: T) {
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      const next = value !== undefined ? value : pending
      if (next !== undefined) run(next)
    },
    cancel() {
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      pending = undefined
    },
  }
}
