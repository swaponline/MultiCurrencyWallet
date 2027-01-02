import { estimateUtxoBytes, getBtcMultisigSize, getByteCount } from 'common/domain/utxoSize'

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

test.each(['0-3', '2-1', '1-0', '2-3-4', '9007199254740992-9007199254740993'])(
  'rejects impossible multisig thresholds %s',
  counts => {
    expect(() => getByteCount({ ['MULTISIG-P2SH:' + counts]: 1 }, { P2SH: 1 })).toThrow()
  }
)

test('a count may fit in an integer even when the resulting transaction weight does not', () => {
  expect(() => getByteCount({ P2PKH: Number.MAX_SAFE_INTEGER }, { P2PKH: 1 })).toThrow(RangeError)
})

test('send estimates share the existing input and output adjustment and reject invalid sizes', () => {
  expect(estimateUtxoBytes(1, 2, 148)).toBe(230)
  expect(estimateUtxoBytes(2, 2, 148)).toBe(379)
  expect(estimateUtxoBytes(1, 3, 148)).toBe(263)
  expect(() => estimateUtxoBytes(1, 1, NaN)).toThrow(RangeError)
  expect(() => estimateUtxoBytes(1, -1, 108)).toThrow(RangeError)
  expect(() => estimateUtxoBytes(Number.MAX_SAFE_INTEGER, 2, 148)).toThrow(RangeError)
})
