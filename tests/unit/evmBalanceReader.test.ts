import { cachedBalance, nativeBalanceKey, readEvmBalance, tokenBalanceKey } from 'helpers/evmBalance'

test('two views share the same request but each rechecks the selected account', async () => {
  const key = nativeBalanceKey('ETH', 'Shared')
  const fetch = jest.fn(async () => 0)
  const onBalance = jest.fn()
  const onError = jest.fn()
  const read = { key, fetch, onBalance, onError, isCurrent: () => true }
  const results = await Promise.all([readEvmBalance({ ...read, isCurrent: () => false }), readEvmBalance(read)])
  expect(results).toEqual([undefined, 0])
  expect(onBalance).toHaveBeenCalledTimes(1)
  expect(cachedBalance(nativeBalanceKey('eth', 'shared'))).toBe(0)
  expect(await readEvmBalance(read)).toBe(0)
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(onError).not.toHaveBeenCalled()
})

test('a timed-out provider cannot overwrite a successful retry', async () => {
  jest.useFakeTimers()
  try {
    let finish!: (amount: number) => void
    const late = new Promise<number>(resolve => { finish = resolve })
    const key = nativeBalanceKey('ETH', 'Timeout')
    const onBalance = jest.fn()
    const onError = jest.fn()
    const read = { key, fetch: () => late, isCurrent: () => true, onBalance, onError }
    const first = readEvmBalance(read)
    jest.advanceTimersByTime(30_000)
    expect(await first).toBeUndefined()
    expect(onError).toHaveBeenCalledTimes(1)
    expect(await readEvmBalance({ ...read, fetch: async () => 7 })).toBe(7)
    finish(99)
    await late
    expect(cachedBalance(key)).toBe(7)
    expect(onBalance).toHaveBeenCalledTimes(1)
    expect(jest.getTimerCount()).toBe(0)
    jest.advanceTimersByTime(30_000)
    expect(cachedBalance(key)).toBeUndefined()
  } finally {
    jest.useRealTimers()
  }
})

test('tokens with the same symbol use separate contracts, chains and decimal scales', () => {
  const key = tokenBalanceKey('{eth}USD', 'Wallet', 'Contract', 6)
  expect(key).toBe(tokenBalanceKey('{eth}usd', 'wallet', 'contract', 6))
  expect(key).not.toBe(tokenBalanceKey('{eth}usd', 'wallet', 'other', 6))
  expect(key).not.toBe(tokenBalanceKey('{bnb}usd', 'wallet', 'contract', 6))
  expect(key).not.toBe(tokenBalanceKey('{eth}usd', 'wallet', 'contract', 18))
})
