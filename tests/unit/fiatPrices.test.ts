import http from 'superagent'
import user from 'redux/actions/user'
import reducers from 'redux/core/reducers'
import config from 'helpers/externalConfig'
import { links } from 'helpers'

jest.mock('superagent', () => ({ get: jest.fn() }))
jest.mock('helpers', () => ({ links: { currencyCourses: '' } }))
jest.mock('helpers/externalConfig', () => ({
  opts: { activeFiat: 'USD' }, L2_EVM_KEYS: ['arbeth'], erc20: {}, bep20: {},
}))
jest.mock('helpers/constants/TOKEN_STANDARDS', () => ({
  erc20: { standard: 'erc20', currency: 'eth' },
  bep20: { standard: 'bep20', currency: 'bnb' },
}))
jest.mock('helpers/user', () => ({}))
jest.mock('common/utils/mnemonic', () => ({}))
jest.mock('redux/actions', () => ({}))
jest.mock('redux/core', () => ({
  getState: () => ({ user: {
    btcData: {}, ethData: {}, xdaiData: {}, arbethData: {}, phiData: {},
    tokensData: { '{eth}test': {}, '{bnb}test': {} },
  } }),
}))
jest.mock('redux/core/reducers', () => ({
  user: { setIsFetching: jest.fn(), setInfoAboutCurrency: jest.fn(), setInfoAboutToken: jest.fn() },
}))

const fetching = reducers.user.setIsFetching as jest.Mock
const setPrice = reducers.user.setInfoAboutCurrency as jest.Mock
const setToken = reducers.user.setInfoAboutToken as jest.Mock
const get = http.get as jest.Mock
const requests: { query: jest.Mock, timeout: jest.Mock, end: jest.Mock }[] = []
let sequence = 0

beforeEach(() => {
  jest.clearAllMocks()
  requests.length = 0
  links.currencyCourses = '/fixture/rates/' + sequence++
  config.opts.activeFiat = 'USD'
  config.erc20 = {}
  config.bep20 = {}
  get.mockImplementation(() => {
    const req = { query: jest.fn(), timeout: jest.fn(), abort: jest.fn(), end: jest.fn() }
    req.end.mockImplementation(() => { requests.push(req) })
    return req
  })
  jest.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => { jest.restoreAllMocks() })

function reply(body: unknown, index = 0) {
  requests[index].end.mock.calls[0][0](null, { statusCode: 200, body })
}

function quote(symbol: string, price: number, fiat = 'USD') {
  return { symbol, quote: { [fiat]: { price } } }
}

test('reuses the same rates but isolates invoices, wallet token lists and fiat currencies', async () => {
  const invoice = user.getInfoAboutCurrency(['BTC'])
  reply({ data: [quote('BTC', 50000)] })
  await invoice
  await user.getInfoAboutCurrency(['BTC'])
  expect(requests).toHaveLength(1)
  const wallet = user.getInfoAboutCurrency(['BTC', 'XDAI', 'ARBETH'])
  expect(requests).toHaveLength(2)
  expect(requests[1].query).toHaveBeenCalledWith({ fiat: 'USD', tokens: 'BTC,DAI,ARBETH' })
  reply({ data: [quote('BTC', 50000), quote('DAI', 1), quote('ETH', 2000)] }, 1)
  await wallet
  expect(setPrice).toHaveBeenCalledWith(expect.objectContaining({ name: 'btcMultisigPinData' }))
  expect(setPrice).toHaveBeenCalledWith(expect.objectContaining({
    name: 'xdaiData', infoAboutCurrency: expect.objectContaining({ price_fiat: 1 }),
  }))
  expect(setPrice).toHaveBeenCalledWith(expect.objectContaining({
    name: 'arbethData', infoAboutCurrency: expect.objectContaining({ price_btc: 0.04 }),
  }))
  config.opts.activeFiat = 'EUR'
  const eur = user.getInfoAboutCurrency(['BTC'])
  expect(requests).toHaveLength(3)
  reply({ data: [quote('BTC', 45000, 'EUR')] }, 2)
  await eur
  expect(setPrice).toHaveBeenLastCalledWith(expect.objectContaining({
    infoAboutCurrency: expect.objectContaining({ price_fiat: 45000 }),
  }))
})

test('keeps the loading indicator while another price request is outstanding', async () => {
  const first = user.getInfoAboutCurrency(['BTC'])
  const second = user.getInfoAboutCurrency(['ETH'])
  reply({ data: [quote('ETH', 42)] }, 1)
  await second
  await Promise.resolve()
  expect(fetching).toHaveBeenLastCalledWith({ isFetching: true })
  reply({ data: [quote('BTC', 12345)] })
  await first
  expect(fetching.mock.calls).toEqual([[{ isFetching: true }], [{ isFetching: false }]])
})

test('an invalid payload is rejected before caching and can be retried', async () => {
  const first = user.getInfoAboutCurrency(['BTC'])
  reply({ message: 'not ready' })
  await expect(first).rejects.toThrow()
  const retry = user.getInfoAboutCurrency(['BTC'])
  if (requests.length === 2) reply({ data: [quote('BTC', 10)] }, 1)
  await expect(retry).resolves.toBe(true)
  expect(requests).toHaveLength(2)
})

test('a late quote cannot replace the selected fiat currency', async () => {
  const pending = user.getInfoAboutCurrency(['BTC'])
  config.opts.activeFiat = 'EUR'
  reply({ data: [quote('BTC', 100)] })
  await expect(pending).rejects.toThrow()
  expect(setPrice).not.toHaveBeenCalled()
  expect(fetching).toHaveBeenLastCalledWith({ isFetching: false })
})

test('a provider outage settles a display refresh without touching balances or price data', async () => {
  const pending = user.refreshFiatPrices(['BTC'])
  expect(requests[0].timeout).toHaveBeenCalledWith(expect.objectContaining({
    response: expect.any(Number), deadline: expect.any(Number),
  }))
  requests[0].end.mock.calls[0][0](new Error('offline'))
  await expect(pending).resolves.toBe(false)
  expect(setPrice).not.toHaveBeenCalled()
  expect(setToken).not.toHaveBeenCalled()
  expect(fetching).toHaveBeenLastCalledWith({ isFetching: false })
})

test('a malformed price is never stored, and a missing BTC reference cannot produce infinity', async () => {
  const pending = user.getInfoAboutCurrency(['BTC', 'ETH'])
  reply({ data: [quote('BTC', 0), quote('ETH', 2000)] })
  await pending
  expect(setPrice).toHaveBeenCalledTimes(1)
  expect(setPrice.mock.calls[0][0].name).toBe('ethData')
  expect(setPrice.mock.calls[0][0].infoAboutCurrency.price_btc).toBeUndefined()
})

test('uses a custom token rate only on its configured network', async () => {
  config.erc20 = { test: { customExchangeRate: 7 } }
  const pending = user.getInfoAboutCurrency(['{ETH}TEST', '{BNB}TEST'])
  reply({ data: [quote('TEST', 2), quote('BTC', 100)] })
  await pending
  expect(setToken.mock.calls.map(([row]) => [row.baseCurrency, row.infoAboutCurrency.price_fiat]))
    .toEqual([['eth', 7], ['bnb', 2]])
})

test('cached quotes expire and the next successful refresh replaces them', async () => {
  const clock = jest.spyOn(Date, 'now').mockReturnValue(1000)
  const first = user.refreshFiatPrices(['ETH'])
  reply({ data: [quote('ETH', 100)] })
  await expect(first).resolves.toBe(true)
  clock.mockReturnValue(1000 + 60 * 60 * 1000 + 1)
  const fresh = user.refreshFiatPrices(['ETH'])
  expect(requests).toHaveLength(2)
  reply({ data: [quote('ETH', 101)] }, 1)
  await expect(fresh).resolves.toBe(true)
  expect(setPrice.mock.calls[1][0].infoAboutCurrency.price_fiat).toBe(101)
})

test('setup failures release the indicator and the next display request can succeed', async () => {
  get.mockImplementationOnce(() => { throw new Error('unavailable') })
  await expect(user.refreshFiatPrices(['ETH'])).resolves.toBe(false)
  expect(fetching).toHaveBeenLastCalledWith({ isFetching: false })
  const retry = user.refreshFiatPrices(['ETH'])
  reply({ data: [quote('ETH', 50)] })
  await expect(retry).resolves.toBe(true)
  expect(setPrice).toHaveBeenCalledTimes(1)
})

test('the supplemental PHI response is read in the current fiat, including on a cache hit', async () => {
  const first = user.getInfoAboutCurrency(['phi'])
  reply({ data: [quote('BTC', 100), quote('PHI_V1', 1)] })
  await first
  expect(setPrice.mock.calls[0][0].infoAboutCurrency.price_fiat).toBe(19486972)
  reply({ quotes: { USD: { price: 2 }, EUR: { price: 3 } } }, 1)
  await Promise.resolve()
  expect(setPrice.mock.calls[2][0].infoAboutCurrency.price_fiat).toBe(2)
  config.opts.activeFiat = 'EUR'
  const second = user.getInfoAboutCurrency(['phi'])
  reply({ data: [quote('BTC', 80, 'EUR')] }, 2)
  await second
  expect(requests).toHaveLength(3)
  expect(setPrice).toHaveBeenLastCalledWith({
    name: 'phiData', infoAboutCurrency: expect.objectContaining({ price_fiat: 3, price_btc: 3 / 80 }),
  })
})

test.each(['customExchangeRate', 'customFiatPrice'])('%s applies when the provider lists no token', async field => {
  config.erc20 = { test: { [field]: 7 } }
  const pending = user.getInfoAboutCurrency(['{ETH}TEST'])
  reply({ data: [] })
  await expect(pending).resolves.toBe(true)
  expect(setToken).toHaveBeenCalledWith({
    baseCurrency: 'eth', name: 'test', infoAboutCurrency: expect.objectContaining({ price_fiat: 7 }),
  })
})

test('empty market data is not cached for the next wallet load', async () => {
  const empty = user.refreshFiatPrices(['BTC'])
  reply({ data: [] })
  await expect(empty).resolves.toBe(false)
  const retry = user.refreshFiatPrices(['BTC'])
  expect(requests).toHaveLength(2)
  reply({ data: [quote('BTC', 12345)] }, 1)
  await expect(retry).resolves.toBe(true)
})
