import MarketmakerSettings from 'pages/Marketmaker/MarketmakerSettings'
import actions from 'redux/actions'
import metamask from 'helpers/metamask'
import SwapApp from 'swap.app'
import { AddressType } from 'domain/address'

jest.mock('react-css-modules', () => () => Component => Component)
jest.mock('react-intl', () => ({ FormattedMessage: 'message', injectIntl: Component => Component }))
jest.mock('redux/actions', () => ({
  core: { getWallet: jest.fn(), readWalletBalance: jest.fn(), fetchWalletBalance: jest.fn() },
}))
jest.mock('swap.app', () => ({ onInit: jest.fn(), shared: jest.fn() }))
jest.mock('swap.swap', () => ({}))
jest.mock('helpers', () => ({
  constants: { privateKeyNames: { twentywords: 'saved' }, localStorage: { isWalletCreate: 'wallet' } },
  feedback: { marketmaking: { enteredSettings: jest.fn() } }, links: {},
}))
jest.mock('helpers/metamask', () => ({ isConnected: jest.fn() }))
jest.mock('helpers/externalConfig', () => ({}))
jest.mock('pages/Marketmaker/SwapRow', () => 'row')
jest.mock('pages/Marketmaker/FAQ', () => 'faq')
jest.mock('components/controls', () => ({ Button: 'button' }))
jest.mock('components/controls/Toggle/Toggle', () => 'toggle')
jest.mock('components/loaders/InlineLoader/InlineLoader', () => 'loader')
jest.mock('components/ui/Tooltip/Tooltip', () => 'tooltip')
jest.mock('components/ui/Address/Address', () => 'address')

const props = (token = '{eth}usd', utxoCoin = 'btc') => ({ match: { params: { token, utxoCoin } } })
const select = actions.core.getWallet as jest.Mock
const balance = actions.core.readWalletBalance as jest.Mock
const connected = metamask.isConnected as jest.Mock
const owner = '0x' + '1'.repeat(40)
const wallets = {
  btc: { currency: 'BTC', address: 'btc-fixture' },
  next: { currency: 'NEXT', address: 'next-fixture' },
  eth: { currency: 'ETH', address: owner },
  '{eth}usd': { currency: 'USD', tokenKey: '{eth}usd', address: owner, blockchain: 'eth', isToken: true },
  '{eth}eur': { currency: 'EUR', tokenKey: '{eth}eur', address: owner, blockchain: 'eth', isToken: true },
}

function page() {
  const view = new (MarketmakerSettings as any)(props())
  view._mounted = true
  view.setState = jest.fn((patch, callback) => {
    Object.assign(view.state, typeof patch === 'function' ? patch(view.state) : patch)
    callback?.()
  })
  return view
}

beforeEach(() => {
  jest.useFakeTimers()
  jest.clearAllMocks()
  localStorage.setItem('saved', '-')
  connected.mockReturnValue(false)
  select.mockImplementation(({ currency }) => wallets[currency] || false)
  balance.mockImplementation(async ({ currency }) => currency === 'USD' ? 8 : 1)
})

afterEach(() => {
  localStorage.removeItem('saved')
  jest.useRealTimers()
})

test('loads the internal coin, network fee and token as one snapshot', async () => {
  const view = page()
  await view.fetchWalletsWithBalances()
  expect(select.mock.calls.map(([input]) => input.addressType)).toEqual(
    expect.arrayContaining([AddressType.Internal, AddressType.Internal, AddressType.Internal])
  )
  expect(select.mock.calls.every(([input]) => input.addressType === AddressType.Internal)).toBe(true)
  expect(view.state).toMatchObject({
    utxoBalance: 1, ethBalance: 1, tokenBalance: 8, isBalanceFetching: false,
    utxoWallet: wallets.btc, tokenWallet: wallets['{eth}usd'], evmCoinWallet: wallets.eth,
  })
})

test.each(['missing', 'external', 'wrong account', 'wrong chain'])('%s wallet ends loading without polling or provider calls', async problem => {
  const view = page()
  if (problem === 'external') connected.mockReturnValue(true)
  if (problem === 'missing') select.mockReturnValue(false)
  if (problem === 'wrong account') {
    select.mockImplementation(({ currency }) => currency === 'eth' ? { ...wallets.eth, address: 'other' } : wallets[currency])
  }
  if (problem === 'wrong chain') {
    select.mockImplementation(({ currency }) => currency === 'eth' ? { ...wallets.eth, currency: 'BNB' } : wallets[currency])
  }
  await view.fetchWalletsWithBalances()
  expect(balance).not.toHaveBeenCalled()
  expect(view.state).toMatchObject({ isBalanceFetching: false, tokenWallet: null, tokenBalance: 0 })
  expect(jest.getTimerCount()).toBe(0)
  expect(() => view.render()).not.toThrow()
})

test('one route change replaces both assets and ignores a late balance from the previous route', async () => {
  const view = page()
  let release
  balance.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
  const first = view.fetchWalletsWithBalances()
  const previous = view.props
  view.props = props('{eth}eur', 'next')
  view.componentDidUpdate(previous)
  await jest.advanceTimersByTimeAsync(1)
  release(100)
  await first
  expect(balance).toHaveBeenCalledTimes(6)
  expect(view.state).toMatchObject({ tokenWallet: wallets['{eth}eur'], utxoWallet: wallets.next, tokenBalance: 1, utxoBalance: 1 })
})

test('an error or timeout clears all three balances and permits a manual retry', async () => {
  const view = page()
  await view.fetchWalletsWithBalances()
  balance.mockRejectedValueOnce(new Error('offline'))
  await view.fetchWalletsWithBalances()
  expect(view.state).toMatchObject({ tokenBalance: 0, ethBalance: 0, utxoBalance: 0, isBalanceFetching: false })
  balance.mockImplementationOnce(() => new Promise(() => {}))
  const pending = view.fetchWalletsWithBalances()
  await jest.advanceTimersByTimeAsync(30001)
  await pending
  expect(view.state).toMatchObject({ isBalanceFetching: false, tokenWallet: null })
  await view.fetchWalletsWithBalances()
  expect(view.state.tokenBalance).toBe(8)
})

test('a different account cannot use the balances displayed before the switch', async () => {
  const view = page()
  await view.fetchWalletsWithBalances()
  view.createMakerMakerOrder = jest.fn()
  view.cleanupMarketMakerOrder = jest.fn()
  select.mockReturnValue(false)
  view.handleToggleMarketmaker()
  await jest.advanceTimersByTimeAsync(1)
  expect(view.createMakerMakerOrder).not.toHaveBeenCalled()
  expect(view.cleanupMarketMakerOrder).not.toHaveBeenCalled()
  expect(view.state.isMarketEnabled).toBe(false)
})

test('leaving during initialization releases the callback without touching a missing app', async () => {
  const release = jest.fn()
  ;(SwapApp.onInit as jest.Mock).mockReturnValue(release)
  const view = page()
  await view.componentDidMount()
  await view.componentWillUnmount()
  expect(release).toHaveBeenCalledTimes(1)
  expect(SwapApp.shared).not.toHaveBeenCalled()
})

test('leaving during a provider request cancels publication and the timeout', async () => {
  const view = page()
  balance.mockImplementationOnce(() => new Promise(() => {}))
  const pending = view.fetchWalletsWithBalances()
  await view.componentWillUnmount()
  view.setState.mockClear()
  await pending
  expect(view.setState).not.toHaveBeenCalled()
  expect(jest.getTimerCount()).toBe(0)
})

test('corrupt local history does not prevent display or cleanup of live swap events', async () => {
  const view = page()
  const app = { services: {}, on: jest.fn(), off: jest.fn(), getAttachedSwaps: () => [] }
  ;(SwapApp.onInit as jest.Mock).mockImplementation(callback => { callback(app); return jest.fn() })
  localStorage.setItem('swapId', 'invalid-json')
  try {
    view.componentDidMount()
    const oldIds = view.state.swapsIds
    const swap = { id: 'existing', flow: { state: { step: 1 } } }
    const emit = app.on.mock.calls[0][1]
    emit({ swap })
    emit({ swap })
    expect(oldIds).toEqual([])
    expect(view.state.swapsIds).toEqual(['existing'])
    view.componentWillUnmount()
    expect(app.off.mock.calls).toEqual(app.on.mock.calls)
    emit({ swap: { ...swap, id: 'late' } })
    expect(view.state.swapsIds).toEqual(['existing'])
    expect(jest.getTimerCount()).toBe(0)
  } finally {
    localStorage.removeItem('swapId')
  }
})
