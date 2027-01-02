import { act, createElement, ComponentProps } from 'react'
import { createRoot, Root } from 'react-dom/client'
import Footer from 'pages/Exchange/QuickSwap/Footer'
import { Actions, ComponentState } from 'pages/Exchange/QuickSwap/types'
import Button from 'components/controls/Button/Button'
import actions from 'redux/actions'

jest.mock('react-intl', () => ({ FormattedMessage: () => null }))
jest.mock('pages/Exchange/QuickSwap/index.scss', () => ({ footer: 'footer' }))
jest.mock('redux/actions', () => ({
  erc20: { approve: jest.fn() },
  notifications: { show: jest.fn() },
  uniswap: {
    nativeCoinWrapper: jest.fn(), swapCallback: jest.fn(), swapCallbackV3: jest.fn(), addLiquidityCallback: jest.fn(),
  },
}))
jest.mock('helpers', () => ({
  feedback: { liquiditySource: { startedSwap: jest.fn(), addLiquidity: jest.fn() } },
  constants: { notifications: {} },
  transactions: { getLink: () => 'receipt' },
}))
jest.mock('pages/Exchange/QuickSwap/constants', () => ({
  COIN_DECIMALS: 18, SEC_PER_MINUTE: 60, LIQUIDITY_SOURCE_DATA: { 1: { name: 'fixture', router: 'router' } },
}))
jest.mock('pages/Exchange/QuickSwap/ReviewSwapModal', () => () => null)
jest.mock('components/controls/Button/Button', () => jest.fn(() => null))

const env = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
const previous = env.IS_REACT_ACT_ENVIRONMENT
const current = jest.fn()
const reportError = jest.fn()
const button = () => (Button as jest.Mock).mock.calls.slice(-1)[0][0]
const source = actions.uniswap
let root: Root

beforeEach(() => {
  jest.clearAllMocks()
  current.mockReturnValue(true)
  env.IS_REACT_ACT_ENVIRONMENT = true
  root = createRoot(document.createElement('div'))
})

afterEach(() => {
  act(() => { root.unmount() })
  env.IS_REACT_ACT_ENVIRONMENT = previous
})

function show(overrides: Partial<ComponentProps<typeof Footer>>, state: Partial<ComponentState> = {}) {
  const parentState = {
    fromWallet: { standard: 'erc20', tokenKey: '{eth}a', baseCurrency: 'ETH', address: 'owner' },
    toWallet: { standard: 'erc20', tokenKey: '{eth}b', baseCurrency: 'ETH', address: 'owner' },
    network: { networkVersion: 1 }, spendedAmount: '2', receivedAmount: '3', sourceChecked: true,
    spendedCurrency: { name: 'A' }, receivedCurrency: { name: 'B' },
    ...state,
  } as ComponentState
  const props = {
    isSourceMode: true, sourceAction: Actions.Swap, baseChainWallet: { currency: 'ETH' },
    isCurrentSelection: current, isApiRequestBlocking: () => false, setPending: jest.fn(),
    approvalTarget: 'router', reportError, onInputDataChange: jest.fn(), parentState, ...overrides,
  } as ComponentProps<typeof Footer>
  act(() => { root.render(createElement(Footer, props)) })
  return parentState
}

test.each([
  ['V2', {}, source.swapCallback],
  ['V3', { useUniSwapV3: true, hasUniSwapV3: true }, source.swapCallbackV3],
  ['wrapping', { isWrapUnwrap: true }, source.nativeCoinWrapper],
  ['liquidity', { sourceAction: Actions.AddLiquidity }, source.addLiquidityCallback],
] as const)('%s requires a current wallet and dispatches once per click pair', async (_, mode, send) => {
  const snapshot = show(mode)
  const submit = button().onClick
  current.mockReturnValue(false)
  await act(async () => { await submit() })
  expect(current).toHaveBeenCalledWith(snapshot, 'router')
  expect(send).not.toHaveBeenCalled()
  current.mockReturnValue(true)
  await act(async () => { await Promise.all([submit(), submit()]) })
  expect(send).toHaveBeenCalledTimes(1)
  expect(reportError).not.toHaveBeenCalled()
})

test('the second liquidity approval is for the received amount and its own token', async () => {
  show({ sourceAction: Actions.AddLiquidity }, { needApproveB: true })
  await act(async () => { await button().onClick() })
  expect(actions.erc20.approve).toHaveBeenCalledWith({ from: 'owner', name: '{eth}b', amount: '3', to: 'router' })
  expect(source.addLiquidityCallback).not.toHaveBeenCalled()
})

test('missing approval targets and either insufficient balance prevent submission', async () => {
  show({ approvalTarget: undefined }, { needApproveA: true })
  await act(async () => { await button().onClick() })
  expect(reportError).toHaveBeenCalledWith(new Error('Missing approval target'))
  expect(actions.erc20.approve).not.toHaveBeenCalled()
  show({ sourceAction: Actions.AddLiquidity, insufficientBalanceA: true })
  expect(button().disabled).toBe(true)
  show({ sourceAction: Actions.AddLiquidity, insufficientBalanceB: true })
  expect(button().disabled).toBe(true)
})

test('neither a retained amount nor an old approval can enable a freshly edited liquidity pair', () => {
  const mode = { sourceAction: Actions.AddLiquidity }
  show(mode, { sourceChecked: false })
  expect(button().disabled).toBe(true)
  show(mode, { sourceChecked: false, needApproveB: true })
  expect(button().disabled).toBe(true)
  show(mode)
  expect(button().disabled).toBe(false)
})
