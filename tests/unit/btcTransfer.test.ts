import btc from 'redux/actions/btc'
import coin from 'common/utils/coin/btc'
import apiLooper from 'common/utils/apiLooper'
import { getState } from 'redux/core'
import * as bitcoin from 'bitcoinjs-lib'

jest.mock('common/utils/apiLooper', () => ({ get: jest.fn(), post: jest.fn() }))
jest.mock('common/coins/utxoApi', () => ({ getUtxoApi: () => ({ bitpay: [], blockcypher: [] }) }))
jest.mock('common/helpers/constants', () => ({}))
jest.mock('common/utils/mnemonic', () => ({}))
jest.mock('redux/core', () => ({ getState: jest.fn() }))
jest.mock('redux/core/reducers', () => ({}))
jest.mock('redux/actions', () => ({}))
jest.mock('swap.app/util/typeforce', () => ({}))
jest.mock('app-config', () => ({ opts: {} }))
jest.mock('helpers', () => ({ btc: { network: {} } }))
jest.mock('bitcoinjs-lib', () => ({
  ECPair: { fromWIF: jest.fn(() => ({})) },
  payments: { p2ms: jest.fn(() => ({ output: 'mock-script' })) },
  Psbt: jest.fn(() => ({
    addOutput: jest.fn(), addInput: jest.fn(), signAllInputs: jest.fn(), finalizeAllInputs: jest.fn(),
    extractTransaction: () => ({ toHex: () => '010203' }),
    toHex: () => '000102',
  })),
}))

const read = apiLooper.get as jest.Mock
const post = apiLooper.post as jest.Mock
const state = getState as jest.Mock
const input = { mintTxid: 'a'.repeat(64), mintIndex: 0, value: 160000, confirmations: 5 }
const request = { from: 'sender', to: 'recipient', amount: '0.001', feeValue: '0.00001' }
const txid = 'b'.repeat(64)
const account = { address: 'sender', privateKey: 'fixture' }

beforeEach(() => {
  jest.clearAllMocks()
  state.mockReturnValue({ user: { btcData: { ...account } } })
  read.mockImplementation(async (_api, path) => path.includes('unspent=true') ? [input] : { hex: '0100' })
  post.mockResolvedValue({ txid })
})

test('normal send keeps change and broadcasts only the serialized transaction', async () => {
  await expect(btc.send(request)).resolves.toBe(txid)
  const psbt = (bitcoin.Psbt as unknown as jest.Mock).mock.results[0].value
  expect(psbt.addOutput.mock.calls).toEqual([
    [{ address: 'recipient', value: 100000 }],
    [{ address: 'sender', value: 59000 }],
  ])
  expect(post).toHaveBeenCalledTimes(1)
  expect(post.mock.calls[0][2].body).toEqual({ rawTx: '010203' })
})

test('a different account cannot start the transfer', async () => {
  await expect(btc.send({ ...request, from: 'other' })).rejects.toBeDefined()
  expect(read).not.toHaveBeenCalled()
  expect(post).not.toHaveBeenCalled()
})

test.each(['0', '-1', 'NaN', '0.000000001', '9007199254740991'])(
  'invalid or fractional satoshi amounts are rejected before a lookup (%s)', async amount => {
    await expect(btc.send({ ...request, amount })).rejects.toBeDefined()
    expect(read).not.toHaveBeenCalled()
    expect(post).not.toHaveBeenCalled()
  }
)

test('failed and insufficient inputs stop before any transaction is built', async () => {
  read.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([{ ...input, value: 100000 }])
  await expect(btc.send(request)).rejects.toBeDefined()
  await expect(btc.send(request)).rejects.toBeDefined()
  expect(bitcoin.Psbt).not.toHaveBeenCalled()
  expect(post).not.toHaveBeenCalled()
})

test('a failed previous transaction read does not become a broadcast payload', async () => {
  read.mockResolvedValueOnce([input]).mockRejectedValueOnce(new Error('offline'))
  await expect(btc.send(request)).rejects.toBeDefined()
  expect(post).not.toHaveBeenCalled()
})

test('a rejected builder stops before broadcast', async () => {
  const builder = jest.spyOn(coin, 'prepareRawTx').mockRejectedValueOnce(new Error('offline'))
  try {
    await expect(btc.send(request)).rejects.toBeDefined()
    expect(post).not.toHaveBeenCalled()
  } finally {
    builder.mockRestore()
  }
})

test('a wallet change during the previous transaction lookup stops dispatch', async () => {
  read.mockResolvedValueOnce([input]).mockImplementationOnce(async () => {
    state.mockReturnValue({ user: { btcData: { address: 'other' } } })
    return { hex: '0100' }
  })
  await expect(btc.send(request)).rejects.toBeDefined()
  expect(post).not.toHaveBeenCalled()
})

test('a multisig input failure rejects before returning a partial transaction', async () => {
  read.mockRejectedValueOnce(new Error('offline'))
  await expect(coin.prepareRawTx({
    ...request, method: 'send_multisig', fundValue: 100000, skipValue: 59000,
    unspents: [{ txid: input.mintTxid, vout: 0 }], privateKey: 'fixture', publicKeys: [],
  })).rejects.toBeDefined()
  expect(post).not.toHaveBeenCalled()
})

test('the fallback sends the identical bytes once and accepts its nested ID', async () => {
  post.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ tx: { hash: txid } })
  await expect(btc.send(request)).resolves.toBe(txid)
  expect(post).toHaveBeenCalledTimes(2)
  expect(post.mock.calls[0][2].body.rawTx).toBe(post.mock.calls[1][2].body.tx)
})

test('an explicit provider stop prevents the fallback', async () => {
  post.mockRejectedValueOnce(new Error('stop'))
  await expect(coin.broadcastTx({ txRaw: '0100', onBroadcastError: () => true })).rejects.toThrow('stop')
  expect(post).toHaveBeenCalledTimes(1)
})

test('a failed fallback rejects even when the error observer returns false', async () => {
  post.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('offline'))
  await expect(coin.broadcastTx({ txRaw: '0100', onBroadcastError: () => false })).rejects.toThrow('offline')
})

test('the atomic swap conflict signal reaches the caller unchanged', async () => {
  post.mockResolvedValueOnce({}).mockImplementationOnce((_api, _url, options) => new Promise((resolve, reject) => {
    const retry = options.reportErrors({ res: { res: { statusMessage: 'Conflict' } } }, resolve, reject)
    if (retry) resolve({ tx: { hash: txid } })
  }))
  await expect(btc.broadcastTx('0100')).rejects.toBe('Conflict')
})

test('malformed bytes cannot be submitted and an invalid ID is not a successful receipt', async () => {
  await expect(btc.broadcastTx('xyz')).rejects.toThrow('Invalid prepared')
  expect(post).not.toHaveBeenCalled()
  post.mockResolvedValueOnce({ txid: 'unknown' })
  await expect(btc.broadcastTx('0100')).rejects.toThrow('transaction ID')
  expect(post).toHaveBeenCalledTimes(1)
})

test('transaction links accept both raw identifiers and transaction objects', () => {
  expect(btc.getTx(txid)).toBe(txid)
  expect(btc.getTx({ getId: () => txid })).toBe(txid)
})

test('string amounts from two inputs add as satoshis, and include the service fee', async () => {
  read.mockResolvedValueOnce([{ ...input, value: '80000' }, { ...input, value: '70000', mintIndex: 1 }])
  await expect(btc.send({
    ...request, serviceFee: { address: 'service', fee: 1, min: 0 },
  })).resolves.toBe(txid)
  const psbt = (bitcoin.Psbt as unknown as jest.Mock).mock.results[0].value
  expect(psbt.addOutput.mock.calls).toEqual([
    [{ address: 'recipient', value: 100000 }],
    [{ address: 'sender', value: 48000 }],
    [{ address: 'service', value: 1000 }],
  ])
  expect(psbt.addInput).toHaveBeenCalledTimes(2)
})

test.each(['send_multisig', 'send_2fa'])('%s keeps its partial transaction for the second signer', async method => {
  await expect(coin.prepareRawTx({
    ...request, method, fundValue: 100000, skipValue: 59000,
    unspents: [{ txid: input.mintTxid, vout: 0 }], privateKey: 'fixture', publicKeys: [],
  })).resolves.toBe('000102')
  const psbt = (bitcoin.Psbt as unknown as jest.Mock).mock.results[0].value
  expect(psbt.addInput).toHaveBeenCalledWith(expect.objectContaining({ redeemScript: 'mock-script' }))
  expect(psbt.finalizeAllInputs).not.toHaveBeenCalled()
  expect(post).not.toHaveBeenCalled()
})

test('malformed provider values stop before signing or broadcasting', async () => {
  read.mockResolvedValueOnce([{ ...input, value: '10.5' }])
  await expect(btc.send(request)).rejects.toThrow('Failed to fetch BTC inputs')
  read.mockResolvedValueOnce([input]).mockResolvedValueOnce({ hex: 'bad' })
  await expect(btc.send(request)).rejects.toThrow('Invalid previous transaction data')
  expect(post).not.toHaveBeenCalled()
})
