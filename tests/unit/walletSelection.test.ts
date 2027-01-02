import { getAccount, getChainId } from '@wagmi/core'
import { AddressType } from 'common/domain/address'
import { getState } from 'redux/core'
import { initialState } from 'redux/reducers/user'
import core from 'redux/actions/core'
import actions from 'redux/actions'
import metamask from 'helpers/metamask'
import config from 'helpers/externalConfig'

jest.mock('redux/core', () => ({ getState: jest.fn() }))
jest.mock('redux/actions', () => ({
  eth: { fetchBalance: jest.fn() },
  erc20: { fetchBalance: jest.fn() },
}))
jest.mock('redux/core/reducers', () => ({}))
jest.mock('swap.app', () => ({}))
jest.mock('swap.swap', () => ({}))
jest.mock('pages/Exchange/Orders/Pair', () => ({}))
jest.mock('helpers', () => ({ getCurrencyKey: currency => currency }))
jest.mock('helpers/constants/TOKEN_STANDARDS', () => ({ erc20: { currency: 'eth' } }))
jest.mock('helpers/metamask', () => ({ isEnabled: () => true, isConnected: jest.fn() }))
jest.mock('lib/appkit', () => ({ wagmiConfig: {} }))
jest.mock('@wagmi/core', () => ({ getAccount: jest.fn(), getChainId: jest.fn() }))
jest.mock('helpers/externalConfig', () => ({
  opts: { curEnabled: false, ui: {} },
  evmNetworks: { ETH: { networkVersion: 1 }, BNB: { networkVersion: 56 } },
}))

const addr = (symbol: string) => '0x' + symbol.repeat(40)
const internal = addr('a')
const connected = addr('b')
const token = (chain: string, address = internal) => ({
  name: 'usd', currency: 'USD', tokenKey: '{' + chain + '}usd', isToken: true,
  blockchain: chain, address, standard: chain === 'eth' ? 'erc20' : 'bep20',
  isMetamask: address === connected, isConnected: address === connected,
})

function setup(chainId?: number) {
  const account = chainId ? connected : undefined
  ;(getChainId as jest.Mock).mockReturnValue(chainId)
  ;(getAccount as jest.Mock).mockReturnValue({ address: account, isConnected: !!chainId })
  ;(metamask.isConnected as jest.Mock).mockReturnValue(!!chainId)
  const user = {
    ...initialState,
    btcData: { ...initialState.btcData, address: 'CaseSensitive' },
    ethData: { ...initialState.ethData, address: internal, balance: 3, privateKey: 'fixture' },
    bnbData: { ...initialState.bnbData, address: internal, balance: 7 },
    tokensData: { '{eth}usd': token('eth', account), '{bnb}usd': token('bnb', account) },
  }
  ;(getState as jest.Mock).mockReturnValue({ user })
  return user
}

beforeEach(() => {
  jest.clearAllMocks()
  config.opts = { curEnabled: false, ui: {} }
  config.isWidget = false
  setup()
})

afterEach(() => { delete window.widgetEvmLikeTokens })

test('currency-only lookup keeps the connected account first, explicit origins never substitute another wallet', () => {
  setup(1)
  expect(core.getWallet({ currency: 'eth' })).toMatchObject({ address: connected })
  expect(core.getWallet({ currency: 'eth', addressType: AddressType.Internal })).toMatchObject({ address: internal })
  expect(core.getWallet({ currency: 'ETH', addressType: AddressType.Metamask, connected: true })).toMatchObject({ address: connected })
  expect(core.getWallet({ currency: 'ETH', addressType: AddressType.Metamask, connected: false })).toBe(false)
  expect(core.getWallet({ currency: 'ETH', addressType: AddressType.Custom })).toBe(false)
  expect(core.getWallet({ currency: 'ETH', address: internal, addressType: AddressType.Metamask })).toBe(false)
})

test('an absent address cannot silently select the first account', () => {
  setup(1)
  expect(core.getWallet({ currency: 'ETH', address: addr('c') })).toBe(false)
  expect(core.getWallet({ currency: 'ETH', address: addr('A') })).toMatchObject({ address: internal })
  expect(core.getWallet({ currency: 'BTC', address: 'casesensitive' })).toBe(false)
  expect(core.getWallet({ currency: 'BTC', address: 'CaseSensitive' })).toMatchObject({ address: 'CaseSensitive' })
})

test('a disconnected session has no connected sender even when an internal wallet is ready', () => {
  expect(core.getWallet({ currency: 'eth', addressType: AddressType.Metamask })).toBe(false)
  expect(core.getWallet({ currency: '{eth}usd', connected: true })).toBe(false)
  expect(core.getWallet({ currency: 'eth' })).toMatchObject({ address: internal })
})

test('the connected native wallet is selected by network and uses the matching fee balance', () => {
  setup(56)
  expect(core.getWallet({ currency: 'BNB', address: connected })).toMatchObject({
    currency: 'BNB', isMetamask: true, isConnected: true, address: connected, balance: 7,
  })
  expect(core.getWallet({ currency: 'ETH', addressType: AddressType.Metamask })).toBe(false)
  expect(core.getWallet({ currency: '{eth}usd' })).toBe(false)
  expect(core.getWallet({ currency: '{bnb}usd' })).toMatchObject({ address: connected })
  expect(core.getWallets().filter(wallet => wallet.isMetamask).map(wallet => wallet.currency)).toEqual(['BNB', 'USD'])
})

test('the chain supplied separately or as a token key disambiguates equal symbols', () => {
  expect(core.getWallet({ currency: '{ETH}USD' })).toMatchObject({ tokenKey: '{eth}usd' })
  expect(core.getWallet({ currency: 'USD', blockchain: 'BnB' })).toMatchObject({ tokenKey: '{bnb}usd' })
  expect(core.getWallet({ currency: '{eth}usd', blockchain: 'bnb' })).toBe(false)
  expect(core.getWallet({ currency: '{missing}usd' })).toBe(false)
})

test('disabled and unknown networks cannot contribute a connected account', () => {
  setup(56)
  config.opts.curEnabled = { eth: true }
  expect(core.getWallets().some(wallet => wallet.isMetamask)).toBe(false)
  setup(999)
  expect(core.getWallets().some(wallet => wallet.isMetamask)).toBe(false)
})

test('external-only mode and the internal-only filter are both respected', () => {
  config.opts.ui.disableInternalWallet = true
  expect(core.getWallets({ withInternal: true })).toEqual([])
  setup(1)
  expect(core.getWallet({ currency: 'ETH', addressType: AddressType.Internal })).toBe(false)
  expect(core.getWallets({ withInternal: true, withoutExternal: true })).toEqual([])
})

test('an address change hides tokens for the previous owner until the store catches up', () => {
  const user = setup(1)
  user.tokensData['{eth}usd'] = token('eth', addr('f'))
  expect(core.getWallet({ currency: '{eth}usd' })).toBe(false)
})

test('an uninitialized wallet is still available for the empty exchange form', () => {
  ;(getState as jest.Mock).mockReturnValue({ user: initialState })
  expect(core.getWallet({ currency: 'ETH' })).toMatchObject({ currency: 'ETH', balance: 0 })
  expect(core.getWallet({ currency: 'ETH', address: connected })).toBe(false)
})

test('listing wallets omits signing material without changing the source records', () => {
  const user = setup(1)
  for (const data of core.getWallets({ withInternal: true })) {
    expect(data).not.toHaveProperty('privateKey')
    expect(data).not.toHaveProperty('account')
    expect(data).not.toHaveProperty('keyPair')
  }
  expect(user.ethData.privateKey).toBe('fixture')
})

test('widget sorting does not modify the configuration on successive reads', () => {
  const tokens = [{ standard: 'erc20', name: 'USD' }, { standard: 'erc20', name: 'other' }]
  window.widgetEvmLikeTokens = tokens
  config.isWidget = true
  const first = core.getWallets()
  expect(tokens[0].name).toBe('USD')
  expect(first[0].tokenKey).toBe('{eth}usd')
  expect(core.getWallets()).toEqual(first)
})

test('nested multisig records are exposed individually without leaking the original account objects', () => {
  const user = setup()
  const main = user.btcMultisigUserData
  const nested = {
    currency: 'BTC (Multisig)', address: 'secondary', publicKey: 'fixture-public', balance: 2,
    account: {}, keyPair: {}, privateKey: 'fixture', sign: jest.fn(), signTransaction: jest.fn(),
    unknownSigningField: 'fixture',
  }
  Object.assign(main, { address: 'primary', wallets: [nested] })
  const wallets = core.getWallets().filter(wallet => wallet.currency === 'BTC (Multisig)')
  expect(wallets.map(wallet => wallet.address)).toEqual(['primary', 'secondary'])
  expect(wallets[0]).not.toHaveProperty('wallets')
  expect(wallets[1]).toEqual({
    currency: 'BTC (Multisig)', address: 'secondary', publicKey: 'fixture-public', balance: 2,
  })
  expect(core.getWallet({ currency: 'BTC (Multisig)', address: 'secondary' })).toEqual(wallets[1])
})

test('the internal-only view excludes connected tokens without dropping the internal account', () => {
  setup(1)
  const wallets = core.getWallets({ withoutExternal: true })
  expect(wallets.some(wallet => wallet.isMetamask)).toBe(false)
  expect(wallets.find(wallet => wallet.currency === 'ETH')?.address).toBe(internal)
})

test('balance reads route native and token requests without using the wrong provider', async () => {
  const eth = actions.eth.fetchBalance as jest.Mock
  const usd = actions.erc20.fetchBalance as jest.Mock
  eth.mockResolvedValueOnce('0')
  usd.mockResolvedValueOnce('1.125')
  await expect(core.readWalletBalance({ currency: 'ETH', address: internal })).resolves.toBe(0)
  await expect(core.readWalletBalance({ ...token('eth'), contractAddress: addr('e'), decimals: 6 })).resolves.toBe(1.125)
  expect(eth).toHaveBeenCalledWith(internal)
  expect(usd).toHaveBeenCalledWith(internal, addr('e'), 6)
})

test.each([undefined, null, NaN, Infinity, -1, 'offline'])('a provider returning %s is unavailable, not an empty wallet', async result => {
  const eth = actions.eth.fetchBalance as jest.Mock
  const wallet = { currency: 'ETH', address: internal }
  eth.mockResolvedValueOnce(result).mockResolvedValueOnce(result)
  await expect(core.readWalletBalance(wallet)).rejects.toThrow('Invalid balance')
  await expect(core.fetchWalletBalance(wallet)).resolves.toBe(0)
})

test('balance lookup fails before it can request data for a missing address or unknown currency', async () => {
  await expect(core.readWalletBalance({ currency: 'ETH' })).rejects.toThrow('Missing wallet')
  await expect(core.readWalletBalance({ currency: 'missing', address: internal })).rejects.toThrow('Missing balance provider')
  expect(actions.eth.fetchBalance).not.toHaveBeenCalled()
})
