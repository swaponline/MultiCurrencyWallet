import native from 'redux/actions/ethLikeAction'
import tokens from 'redux/actions/erc20LikeAction'
import { getState } from 'redux/core'
import { cacheStorageGet } from 'helpers'
import metamask from 'helpers/metamask'
import reducers from 'redux/core/reducers'

jest.mock('web3', () => jest.fn(() => ({ eth: { Contract: jest.fn() } })))
jest.mock('ethereum-input-data-decoder', () => jest.fn())
jest.mock('human-standard-token-abi', () => [])
jest.mock('common/utils/mnemonic', () => ({}))
jest.mock('swap.app/util/typeforce', () => ({}))
jest.mock('helpers/constants/TOKEN_STANDARDS', () => ({}))
jest.mock('helpers/ethLikeHelper', () => ({}))
jest.mock('helpers/erc20Like', () => ({}))
jest.mock('helpers/externalConfig', () => ({
  api: {}, link: {}, web3: { provider: '' },
  evmNetworks: new Proxy({}, { get: () => ({}) }),
}))
jest.mock('helpers/metamask', () => ({
  isEnabled: () => true,
  isConnected: jest.fn(() => false),
  getAddress: () => 'external',
  getWeb3: () => null,
}))
jest.mock('helpers', () => ({ cacheStorageGet: jest.fn(() => 0) }))
jest.mock('redux/actions', () => ({}))
jest.mock('redux/core', () => ({ getState: jest.fn() }))
jest.mock('redux/core/reducers', () => ({
  user: { setBalance: jest.fn(), setTokenBalance: jest.fn() },
}))

beforeEach(() => {
  jest.clearAllMocks()
  ;(getState as jest.Mock).mockReturnValue({
    user: { ethData: {}, tokensData: { '{eth}usdt': { name: 'USDT' } } },
  })
})

test('opening QuickSwap without a wallet skips native and token balance lookups', async () => {
  expect(await native.ETH.getBalance()).toBeUndefined()
  expect(await tokens.erc20.getBalance('USDT')).toBeUndefined()
  expect(cacheStorageGet).not.toHaveBeenCalled()
  expect(reducers.user.setBalance).not.toHaveBeenCalled()
  expect(reducers.user.setTokenBalance).not.toHaveBeenCalled()
})

test('balances resume when an address appears and a cached zero remains valid', async () => {
  ;(getState as jest.Mock).mockReturnValue({ user: { ethData: { address: 'internal' } } })
  expect(await native.ETH.getBalance()).toBe(0)
  expect(cacheStorageGet).toHaveBeenCalledWith('currencyBalances', 'eth_internal')
  expect(reducers.user.setBalance).toHaveBeenCalledWith({ name: 'ethData', amount: 0 })
})

test('a connected wallet takes priority over an empty internal address', async () => {
  ;(metamask.isConnected as jest.Mock).mockReturnValueOnce(true)
  expect(await native.ETH.getBalance()).toBe(0)
  expect(cacheStorageGet).toHaveBeenCalledWith('currencyBalances', 'eth_external')
})
