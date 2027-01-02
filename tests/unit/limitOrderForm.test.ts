import { act, createElement } from 'react'
import { createRoot, Root } from 'react-dom/client'
import LimitOrder from 'components/modals/LimitOrder'
import ModalForm from 'components/modals/LimitOrder/ModalForm'
import erc20Like from 'helpers/erc20Like'
import actions from 'redux/actions'

jest.mock('redaction', () => ({ connect: () => (component: unknown) => component }))
jest.mock('react-intl', () => ({ FormattedMessage: () => null }))
jest.mock('components/modals/LimitOrder/ModalForm', () => jest.fn(() => null))
jest.mock('helpers/erc20Like', () => ({ erc20: { readAllowance: jest.fn() } }))
jest.mock('helpers', () => ({
  externalConfig: {
    evmNetworks: { ETH: { networkVersion: 1 } },
    limitOrder: { eth: '0x' + 'c'.repeat(40) },
  },
  metamask: { isConnected: () => false },
  constants: { notifications: {} },
  transactions: { getLink: () => 'receipt' },
  feedback: { oneinch: { failed: jest.fn() } },
}))
jest.mock('redux/actions', () => ({
  core: { getWallet: jest.fn() },
  erc20: { approve: jest.fn() },
  oneinch: {
    filterCurrencies: ({ currencies }) => ({ currencies, wrongNetwork: false }),
    createLimitOrder: jest.fn(),
    fetchLatestLimitOrder: jest.fn(),
  },
  notifications: { show: jest.fn() },
  modals: { close: jest.fn() },
}))

const owner = '0x' + '1'.repeat(40)
const currencies = ['a', 'b'].map(value => ({ value, blockchain: 'ETH' }))
const read = erc20Like.erc20.readAllowance as jest.Mock
const create = actions.oneinch.createLimitOrder as jest.Mock
const approve = actions.erc20.approve as jest.Mock
const form = () => (ModalForm as jest.Mock).mock.calls.slice(-1)[0][0]
let root: Root
const env = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
const previous = env.IS_REACT_ACT_ENVIRONMENT

function mount(account = owner) {
  ;(actions.core.getWallet as jest.Mock).mockImplementation(({ currency }) => ({
    address: account, contractAddress: '0x' + currency.repeat(40), tokenKey: '{eth}' + currency,
    baseCurrency: 'ETH', standard: 'erc20', decimals: 18, balance: '10',
  }))
  act(() => {
    root.render(createElement(LimitOrder, { name: 'order', allCurrencies: currencies, tokensWallets: {} }))
  })
}

beforeEach(() => {
  jest.useFakeTimers()
  jest.clearAllMocks()
  env.IS_REACT_ACT_ENVIRONMENT = true
  read.mockReset().mockResolvedValue('10')
  create.mockReset().mockResolvedValue({ success: true })
  approve.mockReset().mockResolvedValue('receipt')
  root = createRoot(document.createElement('div'))
  mount()
  act(() => {
    form().stateReference.makerAmount.set('2')
    form().stateReference.takerAmount.set('3')
  })
})

afterEach(() => {
  act(() => { root.unmount() })
  jest.useRealTimers()
  env.IS_REACT_ACT_ENVIRONMENT = previous
})

async function advance() {
  await act(async () => { jest.advanceTimersByTime(300) })
}

test('rechecks the allowance before creation and prevents duplicate orders', async () => {
  expect(form().blockCreation).toBe(true)
  await advance()
  expect(form().blockCreation).toBe(false)
  const click = form().createOrder
  await act(async () => { await Promise.all([click(), click()]) })
  expect(read).toHaveBeenCalledTimes(2)
  expect(create).toHaveBeenCalledTimes(1)
  expect(create).toHaveBeenCalledWith(expect.objectContaining({ makerAmount: '2', takerAmount: '3', makerAddress: owner }))
  expect(approve).not.toHaveBeenCalled()
  expect(actions.modals.close).toHaveBeenCalledWith('order')
})

test('a decreased allowance requires a new user action instead of creating or approving silently', async () => {
  await advance()
  read.mockResolvedValue('0')
  await act(async () => { await form().createOrder() })
  expect(form().needMakerApprove).toBe(true)
  expect(create).not.toHaveBeenCalled()
  expect(approve).not.toHaveBeenCalled()
  read.mockResolvedValueOnce('0').mockResolvedValueOnce('2')
  await act(async () => { await form().approve() })
  expect(approve).toHaveBeenCalledTimes(1)
  expect(approve).toHaveBeenCalledWith({ from: owner, name: '{eth}a', to: '0x' + 'c'.repeat(40), amount: '2' })
  expect(form().blockCreation).toBe(false)
  expect(create).not.toHaveBeenCalled()
})

test('a failed allowance lookup can be retried without prompting for an approval', async () => {
  read.mockRejectedValueOnce(new Error('offline'))
  await advance()
  expect(form().blockCreation).toBe(true)
  expect(form().needMakerApprove).toBe(false)
  await act(async () => { await form().retry() })
  expect(form().blockCreation).toBe(false)
  expect(approve).not.toHaveBeenCalled()
})

test('a late response does not approve an order from another account', async () => {
  let finish!: (value: string) => void
  read.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  await advance()
  mount('0x' + '2'.repeat(40))
  read.mockResolvedValueOnce('0')
  await advance()
  await act(async () => { finish('100') })
  expect(form().blockCreation).toBe(true)
  expect(form().needMakerApprove).toBe(true)
  expect(create).not.toHaveBeenCalled()
})

test('an edit while a submission is being checked cancels the old request', async () => {
  await advance()
  let finish!: (value: string) => void
  read.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  let pending!: Promise<void>
  act(() => { pending = form().createOrder() })
  act(() => { form().stateReference.makerAmount.set('6') })
  await act(async () => { finish('10'); await pending })
  expect(create).not.toHaveBeenCalled()
  expect(approve).not.toHaveBeenCalled()
})

test('a rejected order can be retried without manufacturing a new allowance', async () => {
  create.mockResolvedValueOnce({ success: false })
  await advance()
  await act(async () => { await form().createOrder() })
  expect(actions.modals.close).not.toHaveBeenCalled()
  expect(approve).not.toHaveBeenCalled()
  await act(async () => { await form().createOrder() })
  expect(create).toHaveBeenCalledTimes(2)
  expect(actions.modals.close).toHaveBeenCalledTimes(1)
  await act(async () => { await form().createOrder() })
  expect(create).toHaveBeenCalledTimes(2)
})

test.each(['a', 'b'])('a missing or incomplete %s token disables the order and approval actions', async missing => {
  await advance()
  const previous = form().createOrder
  const lookup = actions.core.getWallet as jest.Mock
  const getWallet = lookup.getMockImplementation()!
  for (const wallet of [false, { address: owner }]) {
    lookup.mockImplementation(query => query.currency === missing ? wallet : getWallet(query))
    act(() => {
      root.render(createElement(LimitOrder, { name: 'order', allCurrencies: currencies, tokensWallets: {} }))
    })
    await advance()
    expect(form().enoughSwapCurrencies).toBe(false)
    expect(form().blockCreation).toBe(true)
    expect(form().blockApprove).toBe(true)
    await act(async () => { await previous() })
  }
  expect(approve).not.toHaveBeenCalled()
  expect(create).not.toHaveBeenCalled()
})
