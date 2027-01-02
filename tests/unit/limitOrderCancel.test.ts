import oneinch from 'redux/actions/oneinch'
import actions from 'redux/actions'
import { removeOrder } from 'redux/reducers/oneinch'
import reducers from 'redux/core/reducers'
import { metamask } from 'helpers'

jest.mock('@1inch/limit-order-protocol', () => ({
  LimitOrderProtocolFacade: jest.fn(() => ({ cancelLimitOrder: () => 'encoded-cancel' })),
  Web3ProviderConnector: jest.fn(),
  PrivateKeyProviderConnector: jest.fn(),
}))
jest.mock('common/utils', () => ({}))
jest.mock('helpers/erc20Like', () => ({}))
jest.mock('redux/actions', () => ({
  eth: {
    send: jest.fn(),
    getCurrentWeb3: jest.fn(() => ({})),
    getPrivateKeyByAddress: jest.fn(() => 'unused'),
  },
}))
jest.mock('redux/core', () => ({ getState: () => ({ user: { ethData: { address: 'owner' } } }) }))
jest.mock('redux/core/reducers', () => ({ oneinch: { removeOrder: jest.fn() } }))
jest.mock('app-config', () => ({ evmNetworks: {} }))
jest.mock('helpers', () => ({
  externalConfig: { evmNetworks: { ETH: { networkVersion: 1 } }, limitOrder: { eth: 'protocol' } },
  metamask: {
    isConnected: jest.fn(() => false),
    getAddress: jest.fn(() => 'owner'),
    getChainId: jest.fn(() => 1),
    getWeb3: jest.fn(() => null),
  },
  feedback: { actions: { failed: jest.fn() } },
}))

const order = { data: { salt: '101' }, signature: 'old', orderMaker: 'owner' }
const request = { chainId: 1, baseCurrency: 'eth', order }
const send = actions.eth.send as jest.Mock

beforeEach(() => {
  jest.clearAllMocks()
  send.mockResolvedValue({ transactionHash: 'confirmed', status: '0x1' })
})

test('confirmation removes the selected order even if a refresh prepended another one', () => {
  const otherChain = [order]
  const newest = { signature: 'new' }
  const state = { orders: { 1: [newest, order], 56: otherChain } }
  const next = removeOrder(state, { chainId: 1, signature: 'OLD' })
  expect(next.orders[1]).toEqual([newest])
  expect(next.orders[56]).toBe(otherChain)
  expect(state.orders[1]).toEqual([newest, order])
  expect(removeOrder(next, { chainId: 1, signature: 'old' })).toBe(next)
  expect(removeOrder(next, { chainId: 137, signature: 'old' })).toBe(next)
})

test('cancel is encoded without reading a private key and is sent from the maker', async () => {
  const result = await oneinch.cancelLimitOrder(request)
  expect(result).toEqual({ transactionHash: 'confirmed', status: '0x1' })
  expect(actions.eth.getPrivateKeyByAddress).not.toHaveBeenCalled()
  expect(send).toHaveBeenCalledWith({
    from: 'owner', to: 'protocol', amount: 0, waitReceipt: true, data: 'encoded-cancel',
  })
  expect(reducers.oneinch.removeOrder).toHaveBeenCalledWith({ chainId: 1, signature: 'old' })
})

test.each([undefined, false, {}, { status: true }, { status: '0x0', transactionHash: 'failed' }])(
  'unconfirmed cancellation keeps the order (%j)', async receipt => {
    send.mockResolvedValueOnce(receipt)
    await expect(oneinch.cancelLimitOrder(request)).resolves.toBe(false)
    expect(reducers.oneinch.removeOrder).not.toHaveBeenCalled()
  }
)

test('another account or network cannot cancel a stale selection', async () => {
  const cancel = oneinch.cancelLimitOrder
  await expect(cancel({ ...request, order: { ...order, orderMaker: 'other' } })).resolves.toBe(false)
  await expect(cancel({ ...request, chainId: 56 })).resolves.toBe(false)
  ;(metamask.isConnected as jest.Mock).mockReturnValueOnce(true)
  ;(metamask.getChainId as jest.Mock).mockReturnValueOnce(56)
  await expect(cancel(request)).resolves.toBe(false)
  expect(send).not.toHaveBeenCalled()
  expect(reducers.oneinch.removeOrder).not.toHaveBeenCalled()
})

test('incomplete orders and rejected requests leave the order list intact', async () => {
  await expect(oneinch.cancelLimitOrder({ ...request, order: { ...order, signature: '' } })).resolves.toBe(false)
  expect(send).not.toHaveBeenCalled()
  send.mockRejectedValueOnce(new Error('offline'))
  await expect(oneinch.cancelLimitOrder(request)).resolves.toBe(false)
  expect(reducers.oneinch.removeOrder).not.toHaveBeenCalled()
})
