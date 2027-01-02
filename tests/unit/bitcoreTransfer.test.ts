import bitcoin from 'bitcore-lib'
import * as btc from 'bitcoinjs-lib'
import ghost from 'redux/actions/ghost'
import next from 'redux/actions/next'
import { getState } from 'redux/core'
import { apiLooper } from 'helpers'
import nextUtils from 'common/utils/coin/next'

const ghostLib = require('ghost-bitcore-lib')

jest.mock('common/utils/mnemonic', () => ({}))
jest.mock('common/utils/coin/next', () => ({ fetchUnspents: jest.fn(), broadcastTx: jest.fn() }))
jest.mock('redux/core', () => ({ getState: jest.fn() }))
jest.mock('redux/core/reducers', () => ({}))
jest.mock('redux/actions', () => ({}))
jest.mock('swap.app/util/typeforce', () => ({}))
jest.mock('app-config', () => ({ opts: {}, api: {} }))
jest.mock('helpers', () => ({
  ghost: { network: { pubKeyHash: 0x26, scriptHash: 0x61, wif: 0xa6 } },
  next: { network: { pubKeyHash: 0x4b, scriptHash: 0x05, wif: 0x80 } },
  apiLooper: { get: jest.fn(), post: jest.fn() },
}))
jest.mock('ghost-bitcore-lib', () => ({ ...jest.requireActual('ghost-bitcore-lib'), PrivateKey: jest.fn() }))
jest.mock('bitcore-lib', () => {
  const lib = jest.requireActual('bitcore-lib')
  return {
    ...lib,
    PrivateKey: jest.fn(),
    Networks: { ...lib.Networks, add: jest.fn(), remove: jest.fn() },
  }
})

const owner = Buffer.alloc(20, 1)
const recipient = Buffer.alloc(20, 2)
const txid = 'a'.repeat(64)
const state = getState as jest.Mock

describe.each([
  ['GHOST', ghost, ghostLib, 'ghostData', 0x26, 0x61, jest.mocked(apiLooper.get), jest.mocked(apiLooper.post), 'txid'],
  ['NEXT', next, bitcoin, 'nextData', 0x4b, 0x05, jest.mocked(nextUtils.fetchUnspents), jest.mocked(nextUtils.broadcastTx), 'raw'],
])('%s transfer', (name, action, lib, wallet, version, scriptVersion, read, post, field) => {
  const from = btc.address.toBase58Check(owner, version)
  const to = btc.address.toBase58Check(recipient, version)
  const payment = { from, to, amount: '0.001' }
  const input = {
    address: from, txid: 'f'.repeat(64), outputIndex: 1, satoshis: 400000,
    script: btc.payments.p2pkh({ hash: owner }).output!.toString('hex'),
  }
  const sign = jest.spyOn(lib.Transaction.prototype, 'sign').mockReturnThis()
  const serialize = jest.spyOn(lib.Transaction.prototype, 'serialize')
  const active = address => state.mockReturnValue({ user: { [wallet]: { address, privateKey: 'fixture' } } })

  beforeEach(() => {
    jest.clearAllMocks()
    active(from)
    lib.PrivateKey.mockImplementation(() => ({ toAddress: () => new lib.Address(owner) }))
    serialize.mockReturnValue('010203')
    read.mockResolvedValue([{ ...input }])
    post.mockResolvedValue({ [field]: txid })
  })

  test('transaction links accept an object with a getId method', () => {
    expect(action.getTx({ getId: () => txid })).toBe(txid)
    expect(action.getTx(txid)).toBe(txid)
  })

  test.each(['0.000000005', '0', '-0.01', 'Infinity'])('rejects invalid amount %s before loading inputs', async amount => {
    await expect(action.send({ ...payment, amount })).rejects.toThrow()
    expect(read).not.toHaveBeenCalled()
    expect(post).not.toHaveBeenCalled()
  })

  test('uses the original public key hashes for the recipient and change', async () => {
    await expect(action.send(payment)).resolves.toBe(txid)
    const [paymentOut, change] = serialize.mock.instances[0].outputs
    expect(paymentOut.satoshis).toBe(100000)
    expect(paymentOut.script.toBuffer()).toEqual(btc.payments.p2pkh({ hash: recipient }).output)
    expect(change.script.toBuffer()).toEqual(btc.payments.p2pkh({ hash: owner }).output)
    expect(sign).toHaveBeenCalledTimes(1)
    expect(post).toHaveBeenCalledTimes(1)
    if (name === 'NEXT') {
      expect(post).toHaveBeenCalledWith(expect.objectContaining({ txRaw: '010203' }))
      expect(bitcoin.Networks.add).not.toHaveBeenCalled()
      expect(bitcoin.Networks.remove).not.toHaveBeenCalled()
    } else {
      expect(post).toHaveBeenCalledWith('ghostscan', '/tx/send', { body: { rawtx: '010203' } })
    }
  })

  test('the explorer input formats retain their outpoint and amount', async () => {
    read.mockResolvedValueOnce([name === 'NEXT'
      ? { ...input, satoshis: '400000' }
      : { txid: input.txid, vout: 1, scriptPubKey: input.script, amount: '0.004' },
    ])
    await action.send(payment)
    const [utxo] = serialize.mock.instances[0].inputs
    expect(utxo.prevTxId.toString('hex')).toBe(input.txid)
    expect(utxo.outputIndex).toBe(1)
    expect(utxo.output.satoshis).toBe(400000)
  })

  test('script hash recipients keep their output type', async () => {
    await action.send({ ...payment, to: btc.address.toBase58Check(recipient, scriptVersion) })
    const [output] = serialize.mock.instances[0].outputs
    expect(output.script.toBuffer()).toEqual(btc.payments.p2sh({ hash: recipient }).output)
  })

  test('rejects another network before signing', async () => {
    await expect(action.send({ ...payment, to: btc.address.toBase58Check(recipient, 0) })).rejects.toThrow()
    expect(sign).not.toHaveBeenCalled()
    expect(post).not.toHaveBeenCalled()
  })

  test('a different account cannot request inputs or sign', async () => {
    active(to)
    await expect(action.send(payment)).rejects.toThrow(/sender/)
    expect(read).not.toHaveBeenCalled()
    expect(sign).not.toHaveBeenCalled()
  })

  test('a switch while loading inputs stops the transfer', async () => {
    read.mockImplementationOnce(async () => { active(to); return [input] })
    await expect(action.send(payment)).rejects.toThrow(/sender/)
    expect(sign).not.toHaveBeenCalled()
    expect(post).not.toHaveBeenCalled()
  })

  test('an unavailable provider or empty wallet cannot reach signing', async () => {
    read.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce([])
    await expect(action.send(payment)).rejects.toThrow('offline')
    await expect(action.send(payment)).rejects.toThrow()
    expect(sign).not.toHaveBeenCalled()
    expect(post).not.toHaveBeenCalled()
  })

  test('invalid input metadata cannot reach signing', async () => {
    for (const change of [
      { script: '00' }, { address: to }, { satoshis: 0 }, { satoshis: 400000.5 },
      { txid: 'bad' }, { outputIndex: -1 }, { satoshis: 99999 }, { satoshis: '2e6' },
    ]) {
      read.mockResolvedValueOnce([{ ...input, ...change }])
      await expect(action.send(payment)).rejects.toThrow()
    }
    read.mockResolvedValueOnce([input, { ...input, txid: input.txid.toUpperCase() }])
    await expect(action.send(payment)).rejects.toThrow(/Duplicate/)
    expect(sign).not.toHaveBeenCalled()
    expect(post).not.toHaveBeenCalled()
  })

  test('the original sender must still be active before dispatch', async () => {
    serialize.mockImplementationOnce(() => { active(to); return '010203' })
    await expect(action.send(payment)).rejects.toThrow(/sender/)
    expect(post).not.toHaveBeenCalled()
  })

  test('a key for a different sender cannot redirect the change', async () => {
    lib.PrivateKey.mockImplementationOnce(() => ({ toAddress: () => new lib.Address(recipient) }))
    await expect(action.send(payment)).rejects.toThrow(/sender/)
    expect(sign).not.toHaveBeenCalled()
    expect(post).not.toHaveBeenCalled()
  })

  test('a failed serializer or invalid bytes cannot reach broadcast', async () => {
    serialize.mockImplementationOnce(() => { throw new Error('incomplete') }).mockReturnValueOnce('abc')
    await expect(action.send(payment)).rejects.toThrow('incomplete')
    await expect(action.send(payment)).rejects.toThrow()
    expect(post).not.toHaveBeenCalled()
  })

  test('invalid receipts and provider rejection propagate without retry', async () => {
    post.mockResolvedValueOnce({ [field]: 'ok' }).mockRejectedValueOnce(new Error('offline'))
    await expect(action.send(payment)).rejects.toThrow(/transaction ID/)
    await expect(action.send(payment)).rejects.toThrow('offline')
    expect(post).toHaveBeenCalledTimes(2)
  })
})
