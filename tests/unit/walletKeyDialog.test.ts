import Row from 'pages/Wallet/Row/Row'
import KeyDialog from 'components/modals/PrivateKeysModal/PrivateKeysModal'
import actions from 'redux/actions'
import config from 'helpers/externalConfig'

jest.mock('redaction', () => ({ connect: select => View => Object.assign(View, { select }) }))
jest.mock('react-css-modules', () => () => View => View)
jest.mock('react-router-dom', () => ({ withRouter: View => View }))
jest.mock('react-intl', () => ({ defineMessages: messages => messages, injectIntl: View => View }))
jest.mock('helpers', () => ({ constants: { modals: { PrivateKeysModal: 'key' } } }))
jest.mock('helpers/externalConfig', () => ({ opts: {} }))
jest.mock('helpers/isConfiguredToken', () => () => false)
jest.mock('helpers/locale', () => ({}))
jest.mock('redux/actions', () => ({ modals: { open: jest.fn() } }))
jest.mock('components/ui/Copy/Copy', () => () => null)
jest.mock('components/modal/Modal/Modal', () => () => null)
jest.mock('components/controls', () => ({}))
jest.mock('components/Coin/Coin', () => () => null)
jest.mock('components/loaders/InlineLoader/InlineLoader', () => () => null)
jest.mock('components/ui/DropdownMenu/DropdownMenu', () => () => null)
jest.mock('components/ui/Tooltip/Tooltip', () => () => null)
jest.mock('pages/Wallet/PartOfAddress', () => () => null)
jest.mock('pages/Wallet/Endpoints', () => ({}))

const local = { currency: 'ETH', address: 'test-wallet', privateKey: 'fixture-only' }
const token = { currency: 'USD', address: local.address, tokenKey: '{eth}usd', baseCurrency: 'eth', isMetamask: false }
const user = {
  ethData: local,
  btcData: { currency: 'BTC', address: 'bitcoin', privateKey: 'btc-fixture' },
  btcMultisigUserData: {
    wallets: [{ currency: 'BTC (Multisig)', address: 'multisig', privateKey: 'multisig-fixture' }],
  },
  tokensData: { [token.tokenKey]: token },
}

const selected = (data, state = user) => (KeyDialog as any).select({ user: state }, { data }).walletKey
const row = itemData => new (Row as any)({ currency: { currency: itemData.currency }, itemData })

beforeEach(() => {
  jest.clearAllMocks()
  config.opts = { ui: {} }
})

test('the list row passes identity to the dialog without carrying the key in props or the action', () => {
  expect((Row as any).select({ user })).not.toHaveProperty('ethDataHelper')
  row(local).copyPrivateKey()
  expect(actions.modals.open).toHaveBeenCalledWith('key', { address: local.address, currency: local.currency })
  expect(selected((actions.modals.open as jest.Mock).mock.calls[0][1])).toBe('fixture-only')
})

test('the dialog resolves the matching local asset, its tokens and secondary multisig records', () => {
  expect(selected(token)).toBe('fixture-only')
  expect(selected({ address: 'bitcoin', currency: 'BTC' })).toBe('btc-fixture')
  expect(selected({ address: 'multisig', currency: 'BTC (Multisig)' })).toBe('multisig-fixture')
  expect(selected({ address: 'bitcoin', currency: 'BTC (Multisig)' })).toBeUndefined()
})

test('connected rows and stale or missing accounts cannot display a local key', () => {
  row({ ...local, isMetamask: true }).copyPrivateKey()
  expect(actions.modals.open).not.toHaveBeenCalled()
  expect(selected({ ...token, address: 'other' })).toBeUndefined()
  expect(selected({ ...local, address: 'other' })).toBeUndefined()
  expect(selected({ ...token, tokenKey: '{eth}unknown' })).toBeUndefined()
  expect(selected(token, { ...user, tokensData: { [token.tokenKey]: { ...token, isMetamask: true } } })).toBeUndefined()
  expect(selected(null)).toBeUndefined()
})

test('disabled key display and external-only mode are enforced again inside the dialog', () => {
  config.opts.hideShowPrivateKey = true
  row(local).copyPrivateKey()
  expect(actions.modals.open).not.toHaveBeenCalled()
  expect(selected(local)).toBeUndefined()
  config.opts = { ui: { disableInternalWallet: true } }
  expect(selected(local)).toBeUndefined()
})
