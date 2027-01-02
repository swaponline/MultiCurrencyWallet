import { createCache } from 'common/helpers/cache'

test('a cached zero expires at the deadline in seconds', () => {
  let now = 40
  const cache = createCache<number>(() => now)
  cache.set('one', 0, 30)
  now = 69
  expect(cache.get('one')).toBe(0)
  now = 70
  expect(cache.get('one')).toBeUndefined()
  now = 42
  expect(cache.get('one')).toBeUndefined()
})

test('keys and cache instances cannot clear each other', () => {
  const cache = createCache<number>()
  const labels = createCache<string>()
  cache.set('__proto__', 4, Infinity)
  cache.set('two', 2, Infinity)
  labels.set('two', 'test', Infinity)
  cache.remove('__proto__')
  expect(cache.get('__proto__')).toBeUndefined()
  expect(cache.get('two')).toBe(2)
  cache.clear()
  expect(cache.get('two')).toBeUndefined()
  expect(labels.get('two')).toBe('test')
})

test('an immediate expiry replaces a previous entry even if it had no time limit', () => {
  const cache = createCache<number>()
  cache.set('one', 9, Infinity)
  cache.set('one', 7, 0)
  expect(cache.get('one')).toBeUndefined()
})
