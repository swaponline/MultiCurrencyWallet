import { getPairFees } from 'helpers/getPairFees'
import helpers from 'helpers'
import erc20Like from 'helpers/erc20Like'

jest.mock('helpers', () => ({
  btc: { estimateFeeValue: jest.fn() },
  eth: { estimateFeeValue: jest.fn() },
  bnb: { estimateFeeValue: jest.fn() },
}))
jest.mock('helpers/erc20Like', () => ({ erc20: { estimateFeeValue: jest.fn() } }))

const btc = jest.mocked(helpers.btc.estimateFeeValue)
const eth = jest.mocked(helpers.eth.estimateFeeValue)
const token = jest.mocked(erc20Like.erc20.estimateFeeValue)
const pair = { sellCurrency: 'btc', buyCurrency: 'ETH' }
const refresh = { ...pair, updateCacheValue: true }

beforeEach(() => {
  jest.resetAllMocks()
  btc.mockResolvedValue('0.00015')
  eth.mockResolvedValue(0.002)
  token.mockResolvedValue(0.003)
})

test('sell uses deposit, buy uses withdrawal and amounts are numeric', async () => {
  const fees = await getPairFees(refresh)
  expect(btc).toHaveBeenCalledWith({ method: 'swap', swapUTXOMethod: 'deposit', swapABMethod: 'deposit' })
  expect(eth).toHaveBeenCalledWith({ method: 'swap', swapUTXOMethod: 'deposit', swapABMethod: 'withdraw' })
  expect(fees.sell).toEqual({ coin: 'BTC', fee: 0.00015, isUTXO: true })
  expect(fees.have).toBe(fees.byCoins.BTC)
  expect(fees.get).toBe(fees.byCoins.ETH)

  await getPairFees({ sellCurrency: 'eth', buyCurrency: 'btc', updateCacheValue: true })
  expect(btc).toHaveBeenLastCalledWith({ method: 'swap', swapUTXOMethod: 'withdraw', swapABMethod: 'deposit' })
  expect(eth).toHaveBeenLastCalledWith({ method: 'swap', swapUTXOMethod: 'deposit', swapABMethod: 'deposit' })
})

test('qualified tokens pay fees on their chain, bare token symbols use their standard', async () => {
  const qualified = await getPairFees({ ...refresh, buyCurrency: '{eth}usdt' })
  expect(qualified.buy).toEqual({ coin: 'ETH', fee: 0.002, isUTXO: false })
  expect(token).not.toHaveBeenCalled()
  const bare = await getPairFees({ ...refresh, buyCurrency: 'usdt' })
  expect(token).toHaveBeenCalledWith({ method: 'swap', speed: 'fast', swapABMethod: 'withdraw' })
  expect(bare.buy).toEqual({ coin: 'ETH', fee: 0.003, isUTXO: false })
})

test('unknown currencies, missing providers and failed estimates reject and can be retried', async () => {
  await expect(getPairFees({ ...refresh, buyCurrency: 'unknown' })).rejects.toThrow('Unknown swap currency')
  await expect(getPairFees({ ...refresh, buyCurrency: 'ghost' })).rejects.toThrow('No swap fee estimator')
  btc.mockRejectedValueOnce(new Error('offline'))
  await expect(getPairFees(refresh)).rejects.toThrow('offline')
  expect((await getPairFees(pair)).sell.fee).toBe(0.00015)
})

test.each([0, -1, Infinity, NaN, 'no fee'])('rejects invalid fee %p', async value => {
  btc.mockResolvedValueOnce(value)
  await expect(getPairFees(refresh)).rejects.toThrow('Invalid swap fee')
})

test('an older failure cannot evict a newer result for the same coin and side', async () => {
  let fail: (error: Error) => void
  btc.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject }))
  const first = getPairFees(refresh)
  const next = await getPairFees(refresh)
  fail!(new Error('stale'))
  await expect(first).rejects.toThrow('stale')
  expect(await getPairFees(pair)).toEqual(next)
  expect(btc).toHaveBeenCalledTimes(2)
  expect(eth).toHaveBeenCalledTimes(2)
})
