import { createLatestRead } from 'common/helpers/latestRead'

test('a later selection wins even when the previous provider replies last', async () => {
  const reads = createLatestRead()
  const done = jest.fn()
  const fail = jest.fn()
  let finish!: (value: string) => void
  const deferred = new Promise<string>(resolve => { finish = resolve })
  const pending = reads.run(() => deferred, done, fail)
  await reads.run(async () => 'current', done, fail)
  await pending
  finish('stale')
  await deferred
  expect(done.mock.calls).toEqual([['current']])
  expect(fail).not.toHaveBeenCalled()
})

test('leaving the page in the same tick suppresses both results and errors', async () => {
  const reads = createLatestRead()
  const publish = jest.fn()
  const fail = jest.fn()
  const result = reads.run(async () => 1, publish, fail)
  await Promise.resolve()
  reads.cancel()
  const error = reads.run(async () => { throw new Error('offline') }, publish, fail)
  reads.cancel()
  await Promise.all([result, error])
  expect(publish).not.toHaveBeenCalled()
  expect(fail).not.toHaveBeenCalled()
})

test('a timeout frees the caller, stops later work and permits a retry', async () => {
  jest.useFakeTimers()
  try {
    const reads = createLatestRead(1000)
    const publish = jest.fn()
    const fail = jest.fn()
    let current!: () => boolean
    const pending = reads.run(check => {
      current = check
      return new Promise(() => {})
    }, publish, fail)
    expect(current()).toBe(true)
    jest.advanceTimersByTime(1000)
    await pending
    expect(current()).toBe(false)
    expect(fail).toHaveBeenCalledWith(new Error('Request timed out'))
    await reads.run(async () => 4, publish, fail)
    expect(publish.mock.calls).toEqual([[4]])
    expect(jest.getTimerCount()).toBe(0)
  } finally {
    jest.useRealTimers()
  }
})
