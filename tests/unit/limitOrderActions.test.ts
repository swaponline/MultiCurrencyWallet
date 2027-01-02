import oneinch from 'redux/actions/oneinch'
import { addOrder } from 'redux/reducers/oneinch'
import reducers from 'redux/core/reducers'
import { apiLooper } from 'helpers'

jest.mock('@1inch/limit-order-protocol', () => ({}))
jest.mock('common/utils', () => ({}))
jest.mock('helpers/erc20Like', () => ({}))
jest.mock('redux/actions', () => ({}))
jest.mock('redux/core', () => ({
  getState: () => ({ oneinch: { blockchains: { 1: {}, 56: {} } } }),
}))
jest.mock('redux/core/reducers', () => ({ oneinch: { addOrder: jest.fn() } }))
jest.mock('app-config', () => ({ evmNetworks: {} }))
jest.mock('helpers', () => ({
  apiLooper: { get: jest.fn() },
  externalConfig: {
    evmNetworks: { ETH: { networkVersion: 1 }, BNB: { networkVersion: 56 }, MATIC: { networkVersion: 137 } },
    limitOrder: { eth: 'spender', matic: 'unavailable' },
  },
  quickswap: { filterCurrencies: params => params, isWrongNetwork: () => false },
}))

test('the network ID and a configured protocol address are both required', () => {
  const currencies = ['ETH', 'BNB', 'MATIC', 'UNKNOWN'].map(blockchain => ({ blockchain }))
  expect(oneinch.filterCurrencies({ currencies }).currencies).toEqual([{ blockchain: 'ETH' }])
})

test('there may be no previous order or no new order yet', async () => {
  const read = apiLooper.get as jest.Mock
  const order = { signature: 'first' }
  read.mockResolvedValueOnce([]).mockResolvedValueOnce([order])
  await oneinch.fetchLatestLimitOrder({ chainId: 1, owner: 'owner' })
  expect(reducers.oneinch.addOrder).not.toHaveBeenCalled()
  await oneinch.fetchLatestLimitOrder({ chainId: 1, owner: 'owner' })
  expect(reducers.oneinch.addOrder).toHaveBeenCalledWith({ chainId: 1, order })
})

test('inserts a first order, keeps newest first and ignores duplicate refreshes', () => {
  const other = [{ signature: 'other' }]
  const state = { orders: { 56: other } }
  const first = addOrder(state, { chainId: 1, order: { signature: 'one' } })
  const next = addOrder(first, { chainId: 1, order: { signature: 'two' } })
  expect(next.orders[1]).toEqual([{ signature: 'two' }, { signature: 'one' }])
  expect(next.orders[56]).toBe(other)
  expect(addOrder(next, { chainId: 1, order: { signature: 'ONE' } })).toBe(next)
})
