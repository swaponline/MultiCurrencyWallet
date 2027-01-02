import { createQuoteLoader } from 'pages/Exchange/atomicQuote'

const sell = { coin: 'BTC', isUTXO: true, fee: 0.01 }
const buy = { coin: 'ETH', isUTXO: false, fee: 0.02 }
const fees = { sell, buy, have: sell, get: buy, byCoins: { BTC: sell, ETH: buy } }
const pair = { sellCurrency: 'btc', buyCurrency: 'eth' }

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

function setup() {
  const read = {
    fees: jest.fn(async () => fees),
    balance: jest.fn(async (currency: string): Promise<number> => currency === 'BTC' ? 2 : 0),
    rate: jest.fn(async () => 10),
  }
  return { read, loader: createQuoteLoader(read), ready: jest.fn(), error: jest.fn() }
}

test('reads each asset once, including separate fee coins, and clears a previous positive balance', async () => {
  const { read, loader, ready, error } = setup()
  await loader.load(pair, ready, error)
  expect(read.balance).toHaveBeenCalledTimes(2)
  expect(ready).toHaveBeenCalledWith({
    balances: { BTC: 2, ETH: 0 },
    pairFees: { ...fees, sellExRate: 10, buyExRate: 10 },
    haveBalance: true,
  })
  read.balance.mockResolvedValue(0)
  await loader.load({ ...pair, buyCurrency: '{eth}usdt' }, ready, error)
  expect(ready).toHaveBeenLastCalledWith(expect.objectContaining({
    balances: { BTC: 0, ETH: 0, '{ETH}USDT': 0 }, haveBalance: false,
  }))
  expect(error).not.toHaveBeenCalled()
})

test('an old pair cannot start reading balances once a new pair is selected', async () => {
  const { read, loader, ready, error } = setup()
  const first = deferred<typeof fees>()
  read.fees.mockReturnValueOnce(first.promise)
  const pending = loader.load(pair, ready, error)
  await loader.load({ ...pair, buyCurrency: '{eth}usdt' }, ready, error)
  first.resolve(fees)
  await pending
  expect(ready).toHaveBeenCalledTimes(1)
  expect(read.balance).toHaveBeenCalledTimes(3)
  expect(error).not.toHaveBeenCalled()
})

test('a late balance from the previous account cannot overwrite the current one', async () => {
  const { read, loader, ready, error } = setup()
  const old = deferred<number>()
  read.balance.mockReturnValueOnce(old.promise)
  const pending = loader.load(pair, ready, error)
  await Promise.resolve()
  await loader.load(pair, ready, error)
  old.resolve(100)
  await pending
  expect(ready).toHaveBeenCalledTimes(1)
  expect(ready.mock.calls[0][0].balances.BTC).toBe(2)
})

test('cancellation discards pending errors after leaving the exchange', async () => {
  const { read, loader, ready, error } = setup()
  read.fees.mockRejectedValueOnce(new Error('offline'))
  const pending = loader.load(pair, ready, error)
  loader.cancel()
  await pending
  expect(ready).not.toHaveBeenCalled()
  expect(error).not.toHaveBeenCalled()
})

test('a failed or invalid response leaves no usable partial quote', async () => {
  const { read, loader, ready, error } = setup()
  read.fees.mockRejectedValueOnce(new Error('offline'))
  await loader.load(pair, ready, error)
  read.balance.mockResolvedValueOnce(NaN)
  await loader.load(pair, ready, error)
  expect(ready).not.toHaveBeenCalled()
  expect(error).toHaveBeenCalledTimes(2)
})

test('a timeout permits a retry and ignores the eventual late response', async () => {
  jest.useFakeTimers()
  try {
    const { read, loader, ready, error } = setup()
    const first = deferred<typeof fees>()
    read.fees.mockReturnValueOnce(first.promise)
    const pending = loader.load(pair, ready, error)
    jest.advanceTimersByTime(30_000)
    expect(error).toHaveBeenCalledTimes(1)
    await loader.load(pair, ready, error)
    first.resolve(fees)
    await pending
    expect(ready).toHaveBeenCalledTimes(1)
    expect(jest.getTimerCount()).toBe(0)
  } finally {
    jest.useRealTimers()
  }
})
