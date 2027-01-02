import { getBtcMultisigSize, getByteCount } from 'common/domain/utxoSize'
import { createUtxoFees } from 'common/domain/utxoFees'

function setup(hasAdminFee = false) {
  const sources = {
    sizes: { send: 226, swap: 400 },
    rates: { slow: 5000, normal: 15000, fast: 30000 },
    hasAdminFee,
    address: jest.fn(() => 'default'),
    unspents: jest.fn(async () => [{}]),
    remoteRates: jest.fn(async (): Promise<unknown> => undefined),
  }
  return { ...createUtxoFees(sources), ...sources }
}

test.each([
  ['P2PKH', 226],
  ['P2WPKH', 147],
  ['MULTISIG-P2SH:2-2', 341],
  ['MULTISIG-P2SH-P2WSH:2-2', 210],
  ['MULTISIG-P2SH-P2WSH:2-3', 218],
] as const)('counts the weight of %s with two outputs', (type, bytes) => {
  expect(getByteCount({ [type]: 1 }, { P2PKH: 2 })).toBe(bytes)
})

test('accounts for variable length counts and rejects malformed inputs', () => {
  const bytes = (n: number) => getByteCount({ P2PKH: n }, { P2PKH: 1 })
  expect(bytes(252) - bytes(251)).toBe(148)
  expect(bytes(253) - bytes(252)).toBe(150)
  expect(bytes(65536) - bytes(65535)).toBe(150)
  expect(() => bytes(-1)).toThrow(RangeError)
  expect(() => bytes(0.5)).toThrow(RangeError)
  expect(() => getByteCount({ 'MULTISIG-P2SH': 1 }, {})).toThrow('invalid input')
  expect(() => getByteCount({}, { unknown: 1 })).toThrow('invalid output')
})

test('BTC counts change and duplicate output types for both multisig methods', () => {
  const outputs = { recipient: 'P2SH', admin: 'P2SH' }
  expect(getBtcMultisigSize({ ...outputs, method: 'send_multisig', txIn: 4 }))
    .toBe(getByteCount({ 'MULTISIG-P2SH:2-2': 1 }, { P2SH: 3 }))
  expect(getBtcMultisigSize({ method: 'send_2fa', txIn: 4, recipient: 'P2WPKH' }))
    .toBe(getByteCount({ 'MULTISIG-P2SH:2-3': 4 }, { P2SH: 1, P2WPKH: 1 }))
  expect(() => getBtcMultisigSize({ method: 'send_2fa', ...outputs })).toThrow('Missing input count')
})

test('fixed size and supplied unspent outputs avoid external requests', async () => {
  const fee = setup()
  expect(await fee.calculateTxSize({ method: 'swap', fixed: true })).toBe(400)
  expect(await fee.calculateTxSize({ method: 'swap', unspents: [] })).toBe(400)
  expect(await fee.calculateTxSize({ unspents: [{}, {}] })).toBe(379)
  expect(await fee.calculateTxSize({ method: 'send_2fa', unspents: [{}] })).toBe(300)
  expect(fee.unspents).not.toHaveBeenCalled()
})

test('an admin fee adds one output to a send, but not a swap', async () => {
  const fee = setup(true)
  const options = { feeRate: 10240, inSatoshis: true }
  expect(await fee.estimateFeeValue({ ...options, method: 'send' })).toBe('2630')
  expect(await fee.estimateFeeValue({ ...options, method: 'swap' })).toBe('2300')
  expect(fee.unspents).toHaveBeenCalledWith('default')
  expect(fee.remoteRates).not.toHaveBeenCalled()
})

test('uses the existing fee floor and rounds ties to even satoshis', async () => {
  const { estimateFeeValue } = setup()
  expect(await estimateFeeValue({ feeRate: 1, txSize: 1 })).toBe('0.00000546')
  const options = { txSize: 512, inSatoshis: true }
  expect(await estimateFeeValue({ ...options, feeRate: 2001 })).toBe('1000')
  expect(await estimateFeeValue({ ...options, feeRate: 2003 })).toBe('1002')
  await expect(estimateFeeValue({ ...options, feeRate: -1 })).rejects.toThrow('Invalid fee rate')
  await expect(estimateFeeValue({ ...options, txSize: -1 })).rejects.toThrow('Invalid transaction size')
})

test('uses the requested fee tier and falls back when the provider fails or returns invalid data', async () => {
  const { remoteRates, estimateFeeRate } = setup()
  remoteRates.mockResolvedValue({ low_fee_per_kb: '546', medium_fee_per_kb: 545, high_fee_per_kb: '40000' })
  expect(await estimateFeeRate({ speed: 'slow' })).toBe('546')
  expect(await estimateFeeRate({ speed: 'normal' })).toBe(15000)
  expect(await estimateFeeRate()).toBe('40000')
  remoteRates.mockRejectedValueOnce(new Error('offline'))
  expect(await estimateFeeRate()).toBe(30000)
  remoteRates.mockResolvedValue({ high_fee_per_kb: 'NaN' })
  expect(await estimateFeeRate()).toBe(30000)
})

test('zero overrides and invalid output counts cannot trigger a fallback quote', async () => {
  const fee = setup()
  await expect(fee.estimateFeeValue({ txSize: 0 })).rejects.toThrow('Invalid transaction size')
  await expect(fee.estimateFeeValue({ txSize: 226, feeRate: 0 })).rejects.toThrow('Invalid fee rate')
  await expect(fee.calculateTxSize({ txOut: -1 })).rejects.toThrow('Invalid output count')
  await expect(fee.calculateTxSize({ txOut: 1.5 })).rejects.toThrow('Invalid output count')
  expect(fee.unspents).not.toHaveBeenCalled()
  expect(fee.remoteRates).not.toHaveBeenCalled()
})
