import native from 'redux/actions/ethLikeAction'
import tokens from 'redux/actions/erc20LikeAction'
import actions from 'redux/actions'
import { getState } from 'redux/core'
import metamask from 'helpers/metamask'
import erc20Like from 'helpers/erc20Like'
import reducers from 'redux/core/reducers'

jest.mock('web3', () => jest.fn(() => ({})))
jest.mock('ethereum-input-data-decoder', () => jest.fn())
jest.mock('human-standard-token-abi', () => [])
jest.mock('common/utils/mnemonic', () => ({}))
jest.mock('swap.app/util/typeforce', () => ({}))
jest.mock('helpers/constants/TOKEN_STANDARDS', () => ({}))
jest.mock('helpers/ethLikeHelper', () => ({}))
jest.mock('helpers/erc20Like', () => ({ erc20: { readAllowance: jest.fn(), checkAllowance: jest.fn() } }))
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
const approve = jest.fn()
const approveSend = jest.fn()
const allowance = erc20Like.erc20.readAllowance as jest.Mock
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
  approve.mockReturnValue({ send: approveSend })
  approveSend.mockImplementation(() => Object.assign(Promise.resolve({ transactionHash: 'approval', status: true }), {
    on() { return this },
  }))
  allowance.mockResolvedValue('0')
  ;(metamask.getAddress as jest.Mock).mockReturnValue(owner)
  ;(getState as jest.Mock).mockReturnValue({ user: { ethData: { address: owner, privateKey: 'fixture-only' } } })
  ;(metamask.getWeb3 as jest.Mock).mockReturnValue({
    eth: { sendTransaction: send, sendSignedTransaction: sendSigned, accounts: { signTransaction: sign } },
    utils: { toChecksumAddress: value => value },
  })
  jest.spyOn(tokens.erc20, 'returnTokenInfo').mockReturnValue({ ...token, name: 'usd', tokenContract: { methods: { transfer, approve } } })
  jest.spyOn(tokens.erc20, 'reportError').mockImplementation(() => {})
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

test('switching wallet type at the same address during a native transfer cancels dispatch', async () => {
  jest.spyOn(native.ETH, 'isContract').mockImplementation(async () => {
    connected.mockReturnValue(true)
    select.mockReturnValue({ address: owner, isMetamask: true })
    return false
  })
  await expect(native.ETH.send({
    from: owner, to: destination, amountInWei: true, amount: '1', gasPrice: '1', gasLimit: 21000,
  })).rejects.toThrow('Sender')
  expect(sign).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})

test.each(['prepared', 'native'])('a change while signing aborts the %s broadcast', async mode => {
  sign.mockImplementationOnce(async () => {
    select.mockReturnValue(false)
    return { rawTransaction: 'stale' }
  })
  jest.spyOn(native.ETH, 'isContract').mockResolvedValue(false)
  const data = { from: owner, to: destination }
  const pending = mode === 'prepared' ? native.ETH.sendReadyTransaction({ data }) :
    native.ETH.send({ ...data, amountInWei: true, amount: '1', gasPrice: '1', gasLimit: 21000 })
  await expect(pending).rejects.toThrow('Sender')
  expect(sendSigned).not.toHaveBeenCalled()
})

test('a missing signer or absent signed transaction never reaches the provider', async () => {
  const request = { data: { from: owner } }
  sign.mockResolvedValueOnce({})
  await expect(native.ETH.sendReadyTransaction(request)).rejects.toThrow(/signed/i)
  ;(getState as jest.Mock).mockReturnValue({ user: { ethData: { address: owner } } })
  await expect(native.ETH.sendReadyTransaction(request)).rejects.toThrow(/signer/i)
  expect(sign).toHaveBeenCalledTimes(1)
  expect(sendSigned).not.toHaveBeenCalled()
})

test('a stale connected account cannot transfer from its former token wallet', async () => {
  connected.mockReturnValue(true)
  select.mockReturnValue({ ...token, isMetamask: true, isConnected: true })
  estimate.mockImplementationOnce(async () => {
    ;(metamask.getAddress as jest.Mock).mockReturnValue(destination)
    return 100000
  })
  await expect(tokens.erc20.send(transferInput)).rejects.toThrow('sender')
  expect(send).not.toHaveBeenCalled()
})

test('approval binds the exact spender and owner, including a zero revocation', async () => {
  select.mockReturnValue(token)
  await expect(tokens.erc20.approve(transferInput)).resolves.toBe('approval')
  expect(approve).toHaveBeenCalledWith(destination, '0xf4241')
  expect(approveSend).toHaveBeenCalledWith({ from: owner, gasPrice: '1' })
  await expect(tokens.erc20.approve({ ...transferInput, amount: '0' })).resolves.toBe('approval')
  expect(approve).toHaveBeenLastCalledWith(destination, '0x0')
})

test('a changed account after fetching fees cannot approve on the new wallet', async () => {
  select.mockReturnValue(token)
  ;(tokens.erc20.fetchFees as jest.Mock).mockImplementationOnce(async () => {
    select.mockReturnValue({ ...token, address: destination })
    return { gasPrice: '1' }
  })
  await expect(tokens.erc20.approve(transferInput)).rejects.toThrow('sender')
  expect(approveSend).not.toHaveBeenCalled()
})

test('a stale token definition cannot authorize a different contract during an allowance check', async () => {
  select.mockReturnValue(token)
  allowance.mockImplementationOnce(async () => {
    select.mockReturnValue({ ...token, contractAddress: owner })
    return '0'
  })
  await expect(tokens.erc20.setAllowance({
    name: 'usd', to: destination, targetAllowance: '1',
  })).rejects.toThrow('sender')
  expect(approveSend).not.toHaveBeenCalled()
})

test('the requested owner and wallet type must match before approval', async () => {
  select.mockReturnValue(token)
  await expect(tokens.erc20.approve({ ...transferInput, from: destination })).rejects.toThrow('sender')
  select.mockReturnValue({ ...token, isMetamask: true })
  await expect(tokens.erc20.approve(transferInput)).rejects.toThrow('sender')
  expect(approveSend).not.toHaveBeenCalled()
})

test.each([
  { status: false, transactionHash: 'reverted' }, {}, { status: '0x0', transactionHash: 'failed' },
  { transactionHash: 'unconfirmed' }, { transactionHash: 'unknown', status: '0x02' },
])(
  'approval requires a non-failed receipt with a transaction hash (%#)', async result => {
    select.mockReturnValue(token)
    approveSend.mockResolvedValueOnce(result)
    await expect(tokens.erc20.approve(transferInput)).rejects.toThrow('confirmed')
  }
)

test('a provider rejection reaches the approval caller', async () => {
  select.mockReturnValue(token)
  approveSend.mockRejectedValueOnce(new Error('declined'))
  await expect(tokens.erc20.approve(transferInput)).rejects.toThrow('declined')
})

test('the allowance query uses the actual spender and does not lose precision', async () => {
  const request = { name: 'usd', to: owner, targetAllowance: '1000000000000.000001' }
  select.mockReturnValue(token)
  allowance.mockResolvedValueOnce('1000000000000')
  await expect(tokens.erc20.setAllowance(request)).resolves.toBe('approval')
  expect(allowance).toHaveBeenCalledWith({ owner, spender: owner, contract: destination, decimals: 6 })
  expect(approve).toHaveBeenCalledWith(owner, '0xde0b6b3a7640001')
  allowance.mockResolvedValueOnce(request.targetAllowance)
  await expect(tokens.erc20.setAllowance(request)).resolves.toBeUndefined()
  expect(approveSend).toHaveBeenCalledTimes(1)
})

test('an allowance provider failure is not treated as an approval request', async () => {
  select.mockReturnValue(token)
  allowance.mockRejectedValueOnce(new Error('offline'))
  await expect(tokens.erc20.setAllowance({ name: 'usd', to: owner, targetAllowance: '2' })).rejects.toThrow('offline')
  expect(approveSend).not.toHaveBeenCalled()
})

test.each([0, 'bad', -1, 0.1])('invalid gas estimate %s does not send tokens', async gas => {
  select.mockReturnValue(token)
  estimate.mockResolvedValueOnce(gas)
  await expect(tokens.erc20.send(transferInput)).rejects.toThrow('gas estimate')
  expect(send).not.toHaveBeenCalled()
})

function mined(status: unknown) {
  const result = {
    on(event, handler) {
      if (event === 'transactionHash') handler('mock-hash')
      if (event === 'receipt') handler({ status, transactionHash: 'mock-hash' })
      return result
    },
  }
  return result
}

test.each([true, 1, '1', '0x1', '0x01'])('waitReceipt resolves only after confirmed status %s', async status => {
  sendSigned.mockImplementationOnce(() => mined(status))
  const request = { data: { from: owner }, waitReceipt: true }
  await expect(native.ETH.sendReadyTransaction(request)).resolves.toEqual({ transactionHash: 'mock-hash', status })
})

test.each([false, 0, '0x00', undefined])('invalid status %s rejects a pending receipt', async status => {
  sendSigned.mockImplementationOnce(() => mined(status))
  const request = { data: { from: owner }, waitReceipt: true }
  await expect(native.ETH.sendReadyTransaction(request)).rejects.toThrow('confirmed')
})

test('a failed token receipt cannot start a second payment for a fee', async () => {
  select.mockReturnValue(token)
  const target = tokens.erc20 as any
  const original = target.adminFeeObj
  const adminTransfer = jest.spyOn(target, 'sendAdminTransaction').mockResolvedValue(undefined)
  try {
    target.adminFeeObj = { fee: '1', min: '0' }
    send.mockImplementationOnce(() => mined(false))
    await tokens.erc20.send(transferInput)
    expect(adminTransfer).not.toHaveBeenCalled()
    send.mockImplementationOnce(() => mined(true))
    await tokens.erc20.send(transferInput)
    expect(adminTransfer).toHaveBeenCalledTimes(1)
  } finally {
    target.adminFeeObj = original
  }
})
