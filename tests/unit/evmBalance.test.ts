import native from 'redux/actions/ethLikeAction'
import tokens from 'redux/actions/erc20LikeAction'
import { getState } from 'redux/core'
import { createCache } from 'common/helpers/cache'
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
  evmNetworks: new Proxy({}, { get: () => ({ chainId: '0x1', networkVersion: 1 }) }),
}))
jest.mock('helpers/metamask', () => ({
  isEnabled: () => true,
  isConnected: jest.fn(() => false),
  getAddress: jest.fn(() => 'external'),
  getChainId: jest.fn(() => 1),
  isAvailableNetworkByCurrency: jest.fn(() => true),
  getWeb3: () => null,
}))
jest.mock('helpers', () => ({}))
jest.mock('common/helpers/cache', () => {
  const store = { get: jest.fn(), set: jest.fn() }
  return { createCache: () => store }
})
jest.mock('redux/actions', () => ({}))
jest.mock('redux/core', () => ({ getState: jest.fn() }))
jest.mock('redux/core/reducers', () => ({
  user: {
    setBalance: jest.fn(), setTokenBalance: jest.fn(),
    setBalanceError: jest.fn(), setTokenBalanceError: jest.fn(),
  },
}))

const cache = createCache<number>()

beforeEach(() => {
  jest.clearAllMocks()
  ;(cache.get as jest.Mock).mockReturnValue(0)
  ;(metamask.isConnected as jest.Mock).mockReturnValue(false)
  ;(metamask.getAddress as jest.Mock).mockReturnValue('external')
  ;(metamask.getChainId as jest.Mock).mockReturnValue(1)
  ;(metamask.isAvailableNetworkByCurrency as jest.Mock).mockReturnValue(true)
  ;(getState as jest.Mock).mockReturnValue({
    user: { ethData: {}, tokensData: { '{eth}usdt': { name: 'USDT' } } },
  })
})

test('opening QuickSwap without a wallet skips native and token balance lookups', async () => {
  expect(await native.ETH.getBalance()).toBeUndefined()
  expect(await tokens.erc20.getBalance('USDT')).toBeUndefined()
  expect(cache.get).not.toHaveBeenCalled()
  expect(reducers.user.setBalance).not.toHaveBeenCalled()
  expect(reducers.user.setTokenBalance).not.toHaveBeenCalled()
})

test('balances resume when an address appears and a cached zero remains valid', async () => {
  ;(getState as jest.Mock).mockReturnValue({ user: { ethData: { address: 'internal' } } })
  expect(await native.ETH.getBalance()).toBe(0)
  expect(cache.get).toHaveBeenCalledWith(JSON.stringify([1, null, 'eth', 'internal']))
  expect(reducers.user.setBalance).toHaveBeenCalledWith({ name: 'ethData', amount: 0 })
})

test('a connected wallet takes priority over an empty internal address', async () => {
  ;(metamask.isConnected as jest.Mock).mockReturnValue(true)
  expect(await native.ETH.getBalance()).toBe(0)
  expect(cache.get).toHaveBeenCalledWith(JSON.stringify([1, 1, 'eth', 'external']))
})

afterEach(() => { jest.restoreAllMocks() })

function activeWallet() {
  const account = { address: 'owner' }
  const token = { name: 'usdt', address: 'owner', contractAddress: 'asset', decimals: 6 }
  ;(getState as jest.Mock).mockReturnValue({ user: { ethData: account, tokensData: { '{eth}usdt': token } } })
  ;(cache.get as jest.Mock).mockReturnValue(undefined)
  return { account, token }
}

function pendingBalance() {
  let resolve!: (amount: number) => void
  let reject!: (error: Error) => void
  const promise = new Promise<number>((ok, fail) => { resolve = ok; reject = fail })
  return { promise, resolve, reject }
}

test('a late native balance cannot replace the next account balance', async () => {
  const { account } = activeWallet()
  const first = pendingBalance()
  jest.spyOn(native.ETH, 'fetchBalance').mockReturnValueOnce(first.promise).mockResolvedValueOnce(7)
  const pending = native.ETH.getBalance()
  account.address = 'another'
  expect(await native.ETH.getBalance()).toBe(7)
  first.resolve(42)
  expect(await pending).toBeUndefined()
  expect(reducers.user.setBalance).toHaveBeenCalledTimes(1)
  expect(reducers.user.setBalance).toHaveBeenCalledWith({ name: 'ethData', amount: 7 })
})

test('a late error does not mark the new external account as failed', async () => {
  activeWallet()
  ;(metamask.isConnected as jest.Mock).mockReturnValue(true)
  const first = pendingBalance()
  jest.spyOn(native.ETH, 'fetchBalance').mockReturnValueOnce(first.promise)
  const pending = native.ETH.getBalance()
  ;(metamask.getAddress as jest.Mock).mockReturnValue('another')
  first.reject(new Error('offline'))
  expect(await pending).toBeUndefined()
  expect(reducers.user.setBalanceError).not.toHaveBeenCalled()
  expect(cache.set).not.toHaveBeenCalled()
})

test.each([NaN, -1, Infinity, undefined])('invalid native response %s is not a cached balance', async amount => {
  activeWallet()
  jest.spyOn(native.ETH, 'fetchBalance').mockResolvedValueOnce(amount as number)
  expect(await native.ETH.getBalance()).toBeUndefined()
  expect(reducers.user.setBalanceError).toHaveBeenCalledWith({ name: 'ethData' })
  expect(reducers.user.setBalance).not.toHaveBeenCalled()
  expect(cache.set).not.toHaveBeenCalled()
})

test('changing a custom token contract isolates balances even if the ticker stays the same', async () => {
  const { token } = activeWallet()
  const old = pendingBalance()
  jest.spyOn(tokens.erc20, 'fetchBalance').mockReturnValueOnce(old.promise).mockResolvedValueOnce(0)
  const pending = tokens.erc20.getBalance('USDT')
  token.contractAddress = 'replacement'
  expect(await tokens.erc20.getBalance('USDT')).toBe(0)
  old.resolve(100)
  expect(await pending).toBeUndefined()
  const keys = (cache.get as jest.Mock).mock.calls.map(([key]) => key)
  expect(new Set(keys).size).toBe(2)
  expect(reducers.user.setTokenBalance).toHaveBeenCalledTimes(1)
  expect(reducers.user.setTokenBalance).toHaveBeenCalledWith({ name: 'usdt', baseCurrency: 'eth', amount: 0 })
})

test('a token lookup for another address can return the balance without changing my wallet', async () => {
  activeWallet()
  jest.spyOn(tokens.erc20, 'fetchBalance').mockResolvedValueOnce(3)
  expect(await tokens.erc20.getBalance('USDT', 'other')).toBe(3)
  expect(reducers.user.setTokenBalance).not.toHaveBeenCalled()
})

test('a token response on the previous chain is discarded', async () => {
  activeWallet()
  ;(metamask.isConnected as jest.Mock).mockReturnValue(true)
  const first = pendingBalance()
  jest.spyOn(tokens.erc20, 'fetchBalance').mockReturnValueOnce(first.promise)
  const pending = tokens.erc20.getBalance('USDT')
  ;(metamask.isAvailableNetworkByCurrency as jest.Mock).mockReturnValue(false)
  first.resolve(1)
  expect(await pending).toBeUndefined()
  expect(reducers.user.setTokenBalance).not.toHaveBeenCalled()
  expect(cache.set).not.toHaveBeenCalled()
})

test('a connection can change chain while keeping the same native address', async () => {
  activeWallet()
  ;(metamask.isConnected as jest.Mock).mockReturnValue(true)
  ;(metamask.getChainId as jest.Mock).mockReturnValueOnce(1).mockReturnValueOnce(56)
  jest.spyOn(native.ETH, 'fetchBalance').mockResolvedValueOnce(5)
  expect(await native.ETH.getBalance()).toBeUndefined()
  expect(reducers.user.setBalance).not.toHaveBeenCalled()
  expect(cache.set).not.toHaveBeenCalled()
})

test('removed or unconfigured tokens do not start an RPC call', async () => {
  activeWallet()
  const fetch = jest.spyOn(tokens.erc20, 'fetchBalance')
  expect(await tokens.erc20.getBalance('UNKNOWN')).toBeUndefined()
  expect(fetch).not.toHaveBeenCalled()
  expect(cache.get).not.toHaveBeenCalled()
})

test('a failed token request remains retryable and a valid zero is stored for 30 seconds', async () => {
  activeWallet()
  jest.spyOn(tokens.erc20, 'fetchBalance').mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(0)
  expect(await tokens.erc20.getBalance('USDT')).toBeUndefined()
  expect(reducers.user.setTokenBalanceError).toHaveBeenCalledWith({ name: 'usdt', baseCurrency: 'eth' })
  expect(cache.set).not.toHaveBeenCalled()
  expect(await tokens.erc20.getBalance('USDT')).toBe(0)
  expect(cache.set).toHaveBeenCalledWith(expect.any(String), 0, 30)
})

test('overlapping reads for the same native address use different requests after a chain switch', async () => {
  activeWallet()
  ;(metamask.isConnected as jest.Mock).mockReturnValue(true)
  ;(metamask.getChainId as jest.Mock).mockReturnValue(1)
  const old = pendingBalance()
  const fetch = jest.spyOn(native.ETH, 'fetchBalance').mockReturnValueOnce(old.promise).mockResolvedValueOnce(12)
  const before = native.ETH.getBalance()
  ;(metamask.getChainId as jest.Mock).mockReturnValue(56)
  const after = native.ETH.getBalance()
  old.resolve(8)
  expect(await after).toBe(12)
  expect(await before).toBeUndefined()
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(reducers.user.setBalance).toHaveBeenCalledTimes(1)
  expect(reducers.user.setBalance).toHaveBeenCalledWith({ name: 'ethData', amount: 12 })
})
