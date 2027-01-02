// Only the newest read may publish a result. The underlying provider may ignore cancellation.
export function createLatestRead(timeoutMs = 30_000) {
  let stop: (() => void) | undefined

  function cancel() {
    if (!stop) return false
    stop()
    stop = undefined
    return true
  }

  async function run<T>(
    load: (current: () => boolean) => Promise<T>,
    publish: (result: T) => void,
    fail: (error: Error) => void,
  ) {
    cancel()
    const cancelled = Symbol('cancelled')
    let timer: ReturnType<typeof setTimeout> | undefined
    const interrupt = new Promise<typeof cancelled>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Request timed out')), timeoutMs)
      stop = () => {
        clearTimeout(timer)
        resolve(cancelled)
      }
    })
    const active = stop
    const current = () => active === stop
    let result: T | typeof cancelled
    try {
      result = await Promise.race([interrupt, load(current)])
      if (!current() || result === cancelled) return
    } catch (error) {
      if (current()) fail(error instanceof Error ? error : new Error(String(error)))
      return
    } finally {
      clearTimeout(timer)
      if (current()) stop = undefined
    }

    publish(result)
  }

  return { run, cancel }
}
