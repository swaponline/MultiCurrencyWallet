import isConfiguredToken from 'helpers/isConfiguredToken'
import getCurrencyKey from 'helpers/getCurrencyKey'

jest.mock('app-config', () => ({
  erc20: { usdt: {} },
  bep20: { busd: {} },
}))
jest.mock('helpers/constants/TOKEN_STANDARDS', () => ({
  eth: { standard: 'erc20', currency: 'eth' },
  bnb: { standard: 'bep20', currency: 'bnb' },
  polygon: { standard: 'erc20matic', currency: 'matic' },
}))
jest.mock('web3', () => {
  throw new Error('Token routing must not initialise Web3')
})

test('matches a configured token only on its own network', () => {
  expect(isConfiguredToken({ name: '{ETH}USDT' })).toBe(true)
  expect(isConfiguredToken({ name: '{bnb}BUSD' })).toBe(true)
  for (const name of ['BTC', 'USDT', '{BNB}USDT', '{MATIC}USDT', '{UNKNOWN}USDT']) {
    expect(isConfiguredToken({ name })).toBe(false)
  }
})

test('preserves transaction route keys and full token identifiers', () => {
  expect(getCurrencyKey('{ETH}USDT', false)).toBe('token')
  expect(getCurrencyKey('{ETH}USDT', true)).toBe('{eth}usdt')
  expect(getCurrencyKey('BTC (Multisig)', true)).toBe('btc')
  expect(getCurrencyKey('BTC (PIN-protected)', false)).toBe('btc')
  expect(getCurrencyKey('ETH', false)).toBe('eth')
})
