import native from 'redux/actions/ethLikeAction'
import tokens from 'redux/actions/erc20LikeAction'
import actions from 'redux/actions'
import { getState } from 'redux/core'
import metamask from 'helpers/metamask'
import reducers from 'redux/core/reducers'

jest.mock('web3', () => jest.fn(() => ({})))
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
  isConnected: jest.fn(), getAddress: jest.fn(), getWeb3: jest.fn(), isAvailableNetworkByCurrency: jest.fn(),
}))
jest.mock('helpers', () => ({}))
jest.mock('redux/actions', () => ({ core: { getWallet: jest.fn() } }))
jest.mock('redux/core', () => ({ getState: jest.fn() }))
jest.mock('redux/core/reducers', () => ({ transactions: { addTransactionToQueue: jest.fn() } }))

const owner = '0x' + 'a'.repeat(40)
const destination = '0x' + 'b'.repeat(40)
const token = { address: owner, standard: 'erc20', decimals: 6, tokenKey: '{eth}usd', contractAddress: destination }
const transferInput = { name: 'usd', from: owner, to: destination, amount: '1.000001' }
const send = jest.fn()
const sendSigned = jest.fn()
const sign = jest.fn()
const estimate = jest.fn()
const transfer = jest.fn()
const select = actions.core.getWallet as jest.Mock
const connected = metamask.isConnected as jest.Mock
const preferredNetwork = metamask.isAvailableNetworkByCurrency as jest.Mock

function receipt() {
  const result = {
    on(event, handler) {
      if (event === 'transactionHash') handler('mock-hash')
      return result
    },
  }
  return result
}

beforeEach(() => {
  jest.clearAllMocks()
  connected.mockReturnValue(false)
  preferredNetwork.mockReturnValue(true)
  select.mockReturnValue({ address: owner })
  send.mockImplementation(receipt)
  sendSigned.mockImplementation(receipt)
  sign.mockResolvedValue({ rawTransaction: 'mock-signed' })
  estimate.mockResolvedValue(100000)
  transfer.mockReturnValue({ estimateGas: estimate, send })
  ;(metamask.getAddress as jest.Mock).mockReturnValue(owner)
  ;(getState as jest.Mock).mockReturnValue({ user: { ethData: { address: owner, privateKey: 'fixture-only' } } })
  ;(metamask.getWeb3 as jest.Mock).mockReturnValue({
    eth: { sendTransaction: send, sendSignedTransaction: sendSigned, accounts: { signTransaction: sign } },
    utils: { toChecksumAddress: value => value },
  })
  jest.spyOn(tokens.erc20, 'returnTokenInfo').mockReturnValue({ ...token, name: 'usd', tokenContract: { methods: { transfer } } })
  jest.spyOn(tokens.erc20, 'fetchFees').mockResolvedValue({ gasPrice: '1' } as any)
})

afterEach(() => { jest.restoreAllMocks() })

test('a missing sender never triggers a fallback to local signing', async () => {
  select.mockReturnValue(false)
  await expect(native.ETH.sendReadyTransaction({ data: { from: owner } })).rejects.toThrow('Sender')
  expect(sign).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
  expect(sendSigned).not.toHaveBeenCalled()
})

test('the requested account and network must still match at dispatch', async () => {
  await expect(native.ETH.sendReadyTransaction({ data: { from: destination } })).rejects.toThrow('Sender')
  await expect(native.ETH.sendReadyTransaction({ data: { from: owner, chainId: 56 } })).rejects.toThrow('network')
  connected.mockReturnValue(true)
  select.mockReturnValue({ address: owner, isMetamask: true })
  preferredNetwork.mockReturnValue(false)
  await expect(native.ETH.sendReadyTransaction({ data: { from: owner } })).rejects.toThrow('network')
  expect(sign).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})

test('a connected account uses its provider and a local account uses only its own signer', async () => {
  const data = { from: owner, chainId: 1 }
  connected.mockReturnValue(true)
  select.mockReturnValue({ address: owner, isMetamask: true })
  await expect(native.ETH.sendReadyTransaction({ data })).resolves.toBe('mock-hash')
  expect(sign).not.toHaveBeenCalled()
  expect(send).toHaveBeenCalledWith(data)
  connected.mockReturnValue(false)
  select.mockReturnValue({ address: owner })
  await expect(native.ETH.sendReadyTransaction({ data })).resolves.toBe('mock-hash')
  expect(sign).toHaveBeenCalledTimes(1)
  expect(sendSigned).toHaveBeenCalledWith('mock-signed')
  expect(reducers.transactions.addTransactionToQueue).toHaveBeenCalledTimes(2)
})

test('changing accounts during native fee estimation prevents dispatch', async () => {
  jest.spyOn(native.ETH, 'isContract').mockImplementation(async () => {
    ;(getState as jest.Mock).mockReturnValue({ user: { ethData: { address: destination } } })
    return false
  })
  await expect(native.ETH.send({
    from: owner, to: destination, amountInWei: true, amount: '1', gasPrice: '1', gasLimit: 21000,
  })).rejects.toThrow('Sender')
  expect(sign).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})

test('a token transfer uses the exact contract, scale, owner and chain-qualified token', async () => {
  select.mockReturnValue(token)
  await expect(tokens.erc20.send(transferInput)).resolves.toEqual({ transactionHash: 'mock-hash' })
  expect(select).toHaveBeenCalledWith({ address: owner, currency: token.tokenKey, connected: false })
  expect(transfer).toHaveBeenCalledWith(destination, '0xf4241')
  expect(send).toHaveBeenCalledWith({ from: owner, gas: '0x19a28', gasPrice: '1' })
  expect(send).toHaveBeenCalledTimes(1)
})

test.each([false, { ...token, address: destination }, { ...token, contractAddress: owner }, { ...token, decimals: 18 }])(
  'a missing or changed token after gas estimation stops dispatch (%#)', async wallet => {
    select.mockReturnValue(token)
    estimate.mockImplementationOnce(async () => { select.mockReturnValue(wallet); return 100000 })
    await expect(tokens.erc20.send(transferInput)).rejects.toThrow('sender')
    expect(send).not.toHaveBeenCalled()
  }
)

test('an estimate failure rejects the transfer without starting a pending send', async () => {
  select.mockReturnValue(token)
  estimate.mockRejectedValueOnce(new Error('estimate failed'))
  await expect(tokens.erc20.send(transferInput)).rejects.toThrow('estimate failed')
  expect(send).not.toHaveBeenCalled()
})

test('a fractional base unit is never sent to the token contract', async () => {
  await expect(tokens.erc20.send({ ...transferInput, amount: '0.0000001' })).rejects.toThrow('amount')
  expect(transfer).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})
