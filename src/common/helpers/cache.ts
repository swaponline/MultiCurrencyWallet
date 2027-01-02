import getUnixTimeStamp from '../utils/getUnixTimeStamp'

type Entry<T> = { value: T, expires: number }

// Durations are in seconds. A miss is distinct from a cached zero.
export function createCache<T>(now = getUnixTimeStamp) {
  const entries = new Map<string, Entry<T>>()

  function get(key: string) {
    const entry = entries.get(key)
    if (!entry) return
    if (entry.expires > now()) return entry.value
    entries.delete(key)
  }

  function set(key: string, value: T, seconds: number) {
    if (seconds > 0) entries.set(key, { value, expires: now() + seconds })
    else entries.delete(key)
  }

  return {
    get,
    set,
    remove: (key: string) => entries.delete(key),
    clear: () => entries.clear(),
  }
}
