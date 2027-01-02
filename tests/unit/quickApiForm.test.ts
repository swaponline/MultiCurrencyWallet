import { act, createElement } from 'react'
import { createRoot, Root } from 'react-dom/client'
import QuickSwap from 'pages/Exchange/QuickSwap'
import InputForm from 'pages/Exchange/QuickSwap/InputForm'
import ReviewSwapModal from 'pages/Exchange/QuickSwap/ReviewSwapModal'
import Button from 'components/controls/Button/Button'
import { apiLooper } from 'helpers'
import erc20Like from 'helpers/erc20Like'
import actions from 'redux/actions'

jest.mock('redaction', () => ({ connect: () => (component: unknown) => component }))
jest.mock('react-intl', () => ({ FormattedMessage: () => null }))
// The legacy decorator calls the constructor via .apply(), which fails for native classes in Jest.
jest.mock('react-css-modules', () => (Component, styles, options) => {
  const decorated = jest.requireActual('react-css-modules')(Component, styles, options)
  if (!Component.prototype?.render) return decorated
  return class extends Component { render = decorated.prototype.render }
})
jest.mock('pages/Exchange/QuickSwap/index.scss', () => ({ quickSwap: 'quickSwap', footer: 'footer', disabled: 'disabled' }))
jest.mock('@reown/appkit/react', () => ({ useAppKitAccount: () => ({ isConnected: false }) }))
jest.mock('common/coins/getCoinInfo', () => (coin: string) => ({ coin, blockchain: 'ETH' }))
jest.mock('helpers/locale', () => ({}))
jest.mock('helpers/externalConfig', () => ({}))
jest.mock('helpers/erc20Like', () => ({ erc20: { readAllowance: jest.fn() } }))
jest.mock('helpers', () => ({
  apiLooper: { get: jest.fn() },
  externalConfig: {
    entry: 'mainnet', opts: { fee: {} },
    evmNetworks: { ETH: { networkVersion: 1 } },
    swapContract: { zerox: '0x' + '4'.repeat(40) },
  },
  quickswap: { filterCurrencies: ({ currencies }) => ({ currencies, wrongNetwork: false }) },
  metamask: { getChainId: () => 1, isAvailableNetworkByCurrency: () => true },
  localStorage: { getItem: () => null }, constants: { localStorage: {}, notifications: {} },
  feedback: { zerox: { startedSwap: jest.fn() } },
  transactions: { getTxRouter: () => 'receipt', getLink: () => 'receipt' }, routing: { redirectTo: jest.fn() },
}))
jest.mock('redux/actions', () => ({
  core: { getWallet: jest.fn() },
  eth: { sendReadyTransaction: jest.fn() },
  erc20: { approve: jest.fn() },
  notifications: { show: jest.fn() },
}))
jest.mock('pages/Exchange/QuickSwap/constants', () => ({
  COIN_DECIMALS: 18, GWEI_DECIMALS: 9, MAX_PERCENT: 100,
  SWAP_API: { 1: { name: 'fixture', spender: 'zerox' } },
}))
jest.mock('pages/Exchange/QuickSwap/InputForm', () => jest.fn(() => null))
jest.mock('pages/Exchange/QuickSwap/ReviewSwapModal', () => jest.fn(() => null))
jest.mock('pages/Exchange/QuickSwap/TokenInstruction', () => () => null)
jest.mock('pages/Exchange/QuickSwap/UserInfo', () => () => null)
jest.mock('pages/Exchange/QuickSwap/Header', () => () => null)
jest.mock('pages/Exchange/QuickSwap/Feedback', () => () => null)
jest.mock('pages/Exchange/QuickSwap/Settings', () => () => null)
jest.mock('pages/Exchange/QuickSwap/SourceActions', () => () => null)
jest.mock('pages/Exchange/QuickSwap/UniV3Pools', () => () => null)
jest.mock('components/controls/Button/Button', () => jest.fn(() => null))

const address = (c: string) => '0x' + c.repeat(40)
const currencies = ['a', 'b'].map(value => ({ value, blockchain: 'ETH' }))
const price = { sellAmount: '2000000', buyAmount: '3000000', gas: '200000', gasPrice: '2000000000' }
const quote = { ...price, to: address('4'), data: '0x12ab', value: '0', chainId: 1 }
const get = apiLooper.get as jest.Mock
const allowance = erc20Like.erc20.readAllowance as jest.Mock
const send = actions.eth.sendReadyTransaction as jest.Mock
const approve = actions.erc20.approve as jest.Mock
const lastProps = (component: unknown) => (component as jest.Mock).mock.calls.slice(-1)[0]?.[0]
const input = () => lastProps(InputForm)
const button = () => lastProps(Button)
const review = () => lastProps(ReviewSwapModal)
const env = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
const previous = env.IS_REACT_ACT_ENVIRONMENT
const previousKey = window.zeroxApiKey
let root: Root
let owner: string

beforeEach(() => {
  jest.clearAllMocks()
  env.IS_REACT_ACT_ENVIRONMENT = true
  window.zeroxApiKey = 'fixture'
  owner = address('f')
  ;(actions.core.getWallet as jest.Mock).mockImplementation(({ currency }) => currency === 'ETH'
    ? { currency, address: owner, balance: '1' }
    : {
      currency, address: owner, balance: '10', decimals: 6, isToken: true,
      standard: 'erc20', baseCurrency: 'ETH', tokenKey: '{eth}' + currency, contractAddress: address(currency),
    })
  get.mockReset().mockResolvedValue(price)
  send.mockReset().mockResolvedValue('receipt')
  approve.mockReset().mockResolvedValue('receipt')
  allowance.mockReset().mockResolvedValue('4')
  root = createRoot(document.createElement('div'))
  act(() => {
    root.render(createElement(QuickSwap, {
      match: { path: '/quick', params: {} }, allCurrencies: currencies, availableBlockchains: { 1: true },
    }))
  })
})

afterEach(() => {
  act(() => { root.unmount() })
  env.IS_REACT_ACT_ENVIRONMENT = previous
  window.zeroxApiKey = previousKey
})

async function requestPrice() {
  act(() => { input().setSpendedAmount('2') })
  await act(async () => { await input().onInputDataChange() })
  expect(input().parentState.receivedAmount).toBe('3')
  expect(button().disabled).toBe(false)
}

async function openReview() {
  await requestPrice()
  get.mockResolvedValueOnce(quote)
  await act(async () => { await button().onClick() })
  expect(input().parentState.reviewOpen).toBe(true)
  expect(review().data.to).toBe(quote.to)
}

test('a late price cannot replace the amount in the current form', async () => {
  let finish!: (data: unknown) => void
  get.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  act(() => { input().setSpendedAmount('1') })
  let pending!: Promise<void>
  await act(async () => { pending = input().onInputDataChange() })
  await requestPrice()
  await act(async () => { finish({ ...price, sellAmount: '1000000', buyAmount: '9000000' }); await pending })
  expect(input().parentState.receivedAmount).toBe('3')
  expect(input().parentState.isPending).toBe(false)
})

test('an allowance change stops the final quote until the user approves', async () => {
  await requestPrice()
  allowance.mockResolvedValueOnce('0')
  await act(async () => { await button().onClick() })
  expect(get).toHaveBeenCalledTimes(1)
  expect(input().parentState.needApproveA).toBe(true)
  expect(review()).toBeUndefined()
  expect(send).not.toHaveBeenCalled()
})

test('a mismatched quote never opens the review dialog', async () => {
  await requestPrice()
  get.mockResolvedValueOnce({ ...quote, chainId: 56 })
  await act(async () => { await button().onClick() })
  expect(review()).toBeUndefined()
  expect(input().parentState.error.message).toMatch(/network/)
  expect(button().disabled).toBe(true)
})

test('switching accounts before clicking confirm invalidates the displayed quote', async () => {
  await openReview()
  owner = address('d')
  await act(async () => { await review().onSwap() })
  expect(send).not.toHaveBeenCalled()
  expect(input().parentState.reviewOpen).toBe(false)
})

test('editing the amount invalidates even a retained confirmation handler', async () => {
  await openReview()
  const submit = review().onSwap
  act(() => { input().setSpendedAmount('5') })
  await act(async () => { await submit() })
  expect(send).not.toHaveBeenCalled()
  expect(input().parentState.swapData).toBeUndefined()
})

test('a double click dispatches only the reviewed transaction once', async () => {
  await openReview()
  const submit = review().onSwap
  await act(async () => { await Promise.all([submit(), submit()]) })
  expect(send).toHaveBeenCalledTimes(1)
  expect(send).toHaveBeenCalledWith({ data: {
    from: owner, to: quote.to, data: quote.data, value: '0', chainId: 1, gas: quote.gas, gasPrice: quote.gasPrice,
  } })
  expect(input().parentState.reviewOpen).toBe(false)
  expect(input().parentState.isPending).toBe(false)
})

test('a higher final fee than the available native balance stops confirmation', async () => {
  await requestPrice()
  get.mockResolvedValueOnce({ ...quote, gasPrice: '6000000000000' })
  await act(async () => { await button().onClick() })
  expect(review()).toBeUndefined()
  expect(button().disabled).toBe(true)
  expect(input().parentState.swapFee).toBe('1.2')
  expect(send).not.toHaveBeenCalled()
})

test.each(['a', 'b', 'ETH'])('losing the %s wallet after review stops confirmation', async missing => {
  await openReview()
  const lookup = actions.core.getWallet as jest.Mock
  const getWallet = lookup.getMockImplementation()!
  lookup.mockImplementation(query => query.currency === missing ? false : getWallet(query))
  await act(async () => { await review().onSwap() })
  expect(send).not.toHaveBeenCalled()
  expect(input().parentState.reviewOpen).toBe(false)
})

test('removing the wallet clears the pending approval and does not request another quote', async () => {
  allowance.mockResolvedValue('0')
  await requestPrice()
  expect(input().parentState.needApproveA).toBe(true)
  ;(actions.core.getWallet as jest.Mock).mockReturnValue(false)
  act(() => { input().updateWallets() })
  expect(input().parentState.needApproveA).toBe(false)
  expect(input().parentState.receivedAmount).toBe('')
  expect(button().disabled).toBe(true)
  expect(get).toHaveBeenCalledTimes(1)
})

test('changing accounts invalidates the displayed approval before the button can dispatch', async () => {
  allowance.mockResolvedValue('0')
  await requestPrice()
  expect(input().parentState.needApproveA).toBe(true)
  owner = address('d')
  await act(async () => { await button().onClick() })
  expect(approve).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})

test('the allowance check and one approval use the same spender, including on double click', async () => {
  allowance.mockResolvedValueOnce('0')
  await requestPrice()
  const submit = button().onClick
  await act(async () => { await Promise.all([submit(), submit()]) })
  expect(approve).toHaveBeenCalledTimes(1)
  expect(approve).toHaveBeenCalledWith({ from: owner, name: '{eth}a', amount: '2', to: allowance.mock.calls[0][0].spender })
  expect(input().parentState.needApproveA).toBe(false)
  expect(send).not.toHaveBeenCalled()
})

test('editing the amount invalidates an approval handler kept from the prior render', async () => {
  allowance.mockResolvedValueOnce('0')
  await requestPrice()
  const submit = button().onClick
  act(() => { input().setSpendedAmount('5') })
  await act(async () => { await submit() })
  expect(approve).not.toHaveBeenCalled()
})

test('switching wallet type at the same address invalidates a reviewed transaction', async () => {
  await openReview()
  const lookup = actions.core.getWallet as jest.Mock
  const getWallet = lookup.getMockImplementation()!
  lookup.mockImplementation(query => ({ ...getWallet(query), isMetamask: true }))
  await act(async () => { await review().onSwap() })
  expect(send).not.toHaveBeenCalled()
  expect(input().parentState.reviewOpen).toBe(false)
})

test('a provider rejection releases the approval button for a fresh attempt', async () => {
  allowance.mockResolvedValueOnce('0')
  await requestPrice()
  approve.mockRejectedValueOnce(new Error('rejected'))
  await act(async () => { await button().onClick() })
  expect(input().parentState.isPending).toBe(false)
  expect(input().parentState.error.message).toBe('rejected')
  allowance.mockResolvedValueOnce('0')
  await act(async () => { await input().onInputDataChange() })
  await act(async () => { await button().onClick() })
  expect(approve).toHaveBeenCalledTimes(2)
  expect(send).not.toHaveBeenCalled()
})
