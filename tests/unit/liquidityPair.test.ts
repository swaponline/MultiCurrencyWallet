import { createPairLookup } from 'pages/Exchange/QuickSwap/liquidityPair'
import { ZERO_ADDRESS } from 'common/helpers/constants/ADDRESSES'

const address = (digit: string) => '0x' + digit.repeat(40)
const query = {
  chainId: 1, factoryAddress: address('1'), baseCurrency: 'ETH',
  tokenA: address('a'), tokenB: address('b'),
}
const first = { address: address('2'), fee: 500 }
const second = { address: address('3'), fee: 3000 }

function setup() {
  const pair = jest.fn(async (): Promise<unknown> => first.address)
  const pools = jest.fn(async (): Promise<unknown> => [first, second])
  return { pair, pools, lookup: createPairLookup({ pair, pools }) }
}

test('cache entries are specific to the chain, factory and both token addresses', async () => {
  const { pair, lookup } = setup()
  expect((await lookup(query)).currentLiquidityPair).toBe(first.address)
  await lookup({ ...query, tokenA: address('A') })
  expect(pair).toHaveBeenCalledTimes(1)
  await lookup({ ...query, chainId: 56 })
  await lookup({ ...query, factoryAddress: address('4') })
  await lookup({ ...query, tokenA: address('5') })
  await lookup({ ...query, tokenB: address('6') })
  expect(pair).toHaveBeenCalledTimes(5)
})

test('the absence of a pair expires after 15 seconds, a failed read is never cached', async () => {
  jest.useFakeTimers()
  try {
    const { lookup, pair } = setup()
    pair.mockResolvedValueOnce(false).mockResolvedValueOnce(ZERO_ADDRESS)
    await expect(lookup(query)).rejects.toThrow('Pair lookup failed')
    expect((await lookup(query)).currentLiquidityPair).toBeNull()
    jest.advanceTimersByTime(14_000)
    expect((await lookup(query)).currentLiquidityPair).toBeNull()
    jest.advanceTimersByTime(1_000)
    expect((await lookup(query)).currentLiquidityPair).toBe(first.address)
    expect(pair).toHaveBeenCalledTimes(3)
  } finally {
    jest.useRealTimers()
  }
})

test('V3 uses the requested fee when available and otherwise selects the first live pool', async () => {
  const { lookup, pools, pair } = setup()
  expect((await lookup(query, 3000)).currentLiquidityPair).toBe(second.address)
  expect((await lookup(query, 10000)).uniV3ActivePoolFee).toBe(first.fee)
  pools.mockResolvedValueOnce([{ address: ZERO_ADDRESS, fee: 500 }, second])
  expect((await lookup(query, 500)).uniV3ActivePoolFee).toBe(second.fee)
  expect(pair).not.toHaveBeenCalled()
  expect((await lookup(query)).uniV3PoolsByFee).toEqual([])
})

test('a missing pool clears the previous selection and invalid RPC data fails explicitly', async () => {
  const { lookup, pools } = setup()
  pools.mockResolvedValueOnce([]).mockResolvedValueOnce(false).mockResolvedValueOnce([{ fee: 500 }])
  expect(await lookup(query, 500)).toEqual({
    currentLiquidityPair: null, uniV3ActivePoolFee: 0, uniV3PoolsByFee: [],
  })
  await expect(lookup(query, 500)).rejects.toThrow('Invalid pool list')
  await expect(lookup(query, 500)).rejects.toThrow('Invalid pool response')
})

test('a late response from a cancelled request cannot replace a newer cache entry', async () => {
  const { pair, lookup } = setup()
  let finish!: (address: string) => void
  pair.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  const old = lookup(query, undefined, () => false)
  expect((await lookup(query)).currentLiquidityPair).toBe(first.address)
  finish(second.address)
  await old
  expect((await lookup(query)).currentLiquidityPair).toBe(first.address)
  expect(pair).toHaveBeenCalledTimes(2)
})
