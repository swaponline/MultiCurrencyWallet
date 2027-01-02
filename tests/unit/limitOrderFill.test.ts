import oneinch from 'redux/actions/oneinch'
import actions from 'redux/actions'
import { metamask, externalConfig } from 'helpers'
import erc20Like from 'helpers/erc20Like'
import { getState } from 'redux/core'

jest.mock('@1inch/limit-order-protocol', () => ({
  LimitOrderProtocolFacade: jest.fn(() => ({
    fillLimitOrder: (_order, _signature, maker, taker, threshold) => [maker, taker, threshold].join('/'),
  })),
  Web3ProviderConnector: jest.fn(),
  PrivateKeyProviderConnector: jest.fn(),
}))
jest.mock('common/utils', () => ({}))
jest.mock('helpers/erc20Like', () => ({
  erc20: { readAllowance: jest.fn() },
}))
jest.mock('redux/actions', () => ({
  core: { getWallet: jest.fn() },
  erc20: { approve: jest.fn() },
  eth: {
    send: jest.fn(),
    getCurrentWeb3: jest.fn(() => ({})),
    getPrivateKeyByAddress: jest.fn(() => 'unused'),
  },
}))
jest.mock('redux/core', () => ({ getState: jest.fn() }))
jest.mock('redux/core/reducers', () => ({}))
jest.mock('helpers', () => ({
  externalConfig: { evmNetworks: { ETH: { networkVersion: 1 } }, limitOrder: { eth: 'protocol' } },
  metamask: {
    isConnected: jest.fn(),
    getAddress: jest.fn(),
    getChainId: jest.fn(),
    getWeb3: jest.fn(() => null),
  },
  feedback: { actions: { failed: jest.fn() } },
}))

const owner = '0x' + '1'.repeat(40)
const contract = '0x' + '2'.repeat(40)
const wallet = {
  tokenKey: '{eth}unit', address: owner, balance: '3', decimals: 6, standard: 'erc20',
  contractAddress: contract, baseCurrency: 'ETH', isMetamask: false,
}
const order = {
  data: { takerAsset: contract, makerAsset: '0x' + '3'.repeat(40) }, signature: 'order',
  makerAmount: '4000000000000000000', takerAmount: '2000000', remainingMakerAmount: '3000000000000000000',
}
const params = {
  baseCurrency: 'eth', chainId: 1, name: wallet.tokenKey, standard: 'erc20', from: owner,
  order, takerDecimals: 6, amountToBeFilled: '1',
}
const receipt = { transactionHash: 'filled', status: true }
const read = erc20Like.erc20.readAllowance as jest.Mock
const send = actions.eth.send as jest.Mock
const approve = actions.erc20.approve as jest.Mock
const selected = actions.core.getWallet as jest.Mock
const connected = metamask.isConnected as jest.Mock
const state = getState as jest.Mock

beforeEach(() => {
  jest.clearAllMocks()
  externalConfig.limitOrder.eth = 'protocol'
  state.mockReturnValue({ user: { ethData: { address: owner } } })
  connected.mockReturnValue(false)
  ;(metamask.getAddress as jest.Mock).mockReturnValue(owner)
  ;(metamask.getChainId as jest.Mock).mockReturnValue(1)
  selected.mockReturnValue({ ...wallet })
  read.mockResolvedValue('1')
  approve.mockResolvedValue('approved')
  send.mockResolvedValue(receipt)
})

test('spend and minimum received use each token scale', async () => {
  await expect(oneinch.fillLimitOrder(params)).resolves.toBe(receipt)
  expect(read).toHaveBeenCalledWith({ owner, spender: 'protocol', contract, decimals: 6 })
  expect(approve).not.toHaveBeenCalled()
  expect(actions.eth.getPrivateKeyByAddress).not.toHaveBeenCalled()
  expect(send).toHaveBeenCalledWith(expect.objectContaining({
    from: owner, to: 'protocol', waitReceipt: true, data: '0/1000000/2000000000000000000',
  }))
})

test('a short allowance requires a confirmed approval for the original owner', async () => {
  read.mockResolvedValueOnce('0.999999')
  await expect(oneinch.fillLimitOrder(params)).resolves.toBe(receipt)
  expect(approve).toHaveBeenCalledWith({ from: owner, to: 'protocol', name: wallet.tokenKey, amount: '1' })
  expect(send).toHaveBeenCalledTimes(1)
})

test('a failed allowance read never means zero allowance', async () => {
  read.mockRejectedValueOnce(new Error('offline'))
  await expect(oneinch.fillLimitOrder(params)).resolves.toBe(false)
  expect(approve).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})

test.each(['account', 'chain', 'wallet', 'spender', 'provider'])('a changed %s stops after the allowance read', async change => {
  read.mockImplementationOnce(async () => {
    if (change === 'account') state.mockReturnValue({ user: { ethData: { address: 'other' } } })
    if (change === 'chain') {
      connected.mockReturnValue(true)
      ;(metamask.getChainId as jest.Mock).mockReturnValue(56)
    }
    if (change === 'wallet') selected.mockReturnValue({ ...wallet, contractAddress: 'other' })
    if (change === 'spender') externalConfig.limitOrder.eth = 'other'
    if (change === 'provider') connected.mockReturnValue(true)
    return '0'
  })
  await expect(oneinch.fillLimitOrder(params)).resolves.toBe(false)
  expect(approve).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})

test('an unconfirmed approval or a changed account after approval cannot trigger a fill', async () => {
  read.mockResolvedValue('0')
  approve.mockResolvedValueOnce(false).mockImplementationOnce(async () => {
    state.mockReturnValue({ user: { ethData: { address: 'other' } } })
    return 'approved'
  })
  await expect(oneinch.fillLimitOrder(params)).resolves.toBe(false)
  await expect(oneinch.fillLimitOrder(params)).resolves.toBe(false)
  expect(send).not.toHaveBeenCalled()
})

test('a reverted fill is not a successful receipt', async () => {
  send.mockResolvedValueOnce({ status: false, transactionHash: 'reverted' })
  await expect(oneinch.fillLimitOrder(params)).resolves.toBe(false)
})

test.each(['0', '-1', '1.500001', '0.0000001', 'NaN'])('invalid or unfillable amount %s stops before RPC', async amount => {
  await expect(oneinch.fillLimitOrder({ ...params, amountToBeFilled: amount })).resolves.toBe(false)
  expect(read).not.toHaveBeenCalled()
  expect(approve).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})

test('a connected wallet on the chosen network can fill from its own balance', async () => {
  connected.mockReturnValue(true)
  selected.mockReturnValue({ ...wallet, isMetamask: true })
  await expect(oneinch.fillLimitOrder(params)).resolves.toBe(receipt)
  expect(selected).toHaveBeenCalledWith({ currency: wallet.tokenKey, address: owner, connected: true })
  expect(send).toHaveBeenCalledTimes(1)
})

test('balance changes during approval and a missing confirmation both stop dispatch', async () => {
  read.mockResolvedValue('0')
  approve.mockResolvedValueOnce('  ').mockImplementationOnce(async () => {
    selected.mockReturnValue({ ...wallet, balance: '0.5' })
    return 'approved'
  })
  await expect(oneinch.fillLimitOrder(params)).resolves.toBe(false)
  await expect(oneinch.fillLimitOrder(params)).resolves.toBe(false)
  expect(send).not.toHaveBeenCalled()
})

test('an order for another contract or scale cannot start an approval', async () => {
  const other = { ...order, data: { ...order.data, takerAsset: 'other' } }
  await expect(oneinch.fillLimitOrder({ ...params, order: other })).resolves.toBe(false)
  await expect(oneinch.fillLimitOrder({ ...params, takerDecimals: 0 })).resolves.toBe(false)
  expect(read).not.toHaveBeenCalled()
  expect(approve).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})
