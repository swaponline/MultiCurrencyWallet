import { getAccount, getChainId } from '@wagmi/core'
import { getState } from 'redux/core'
import { initialState } from 'redux/reducers/user'
import core from 'redux/actions/core'
import metamask from 'helpers/metamask'
import config from 'helpers/externalConfig'

jest.mock('redux/core', () => ({ getState: jest.fn() }))
jest.mock('redux/actions', () => ({}))
jest.mock('redux/core/reducers', () => ({}))
jest.mock('swap.app', () => ({}))
jest.mock('swap.swap', () => ({}))
jest.mock('pages/Exchange/Orders/Pair', () => ({}))
jest.mock('helpers', () => ({}))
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

test('listing wallets omits signing material without changing the source records', () => {
  const user = setup(1)
  for (const data of core.getWallets({ withInternal: true })) {
    expect(data).not.toHaveProperty('privateKey')
    expect(data).not.toHaveProperty('account')
    expect(data).not.toHaveProperty('keyPair')
  }
  expect(user.ethData.privateKey).toBe('fixture')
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
})
