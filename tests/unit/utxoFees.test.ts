import { calculateUtxoFee, readUtxoRate } from 'common/domain/utxoFees'

test('uses the existing fee floor and rounds ties to even satoshis', () => {
  expect(calculateUtxoFee(1, 1)).toBe('0.00000546')
  expect(calculateUtxoFee(512, 2001, true)).toBe('1000')
  expect(calculateUtxoFee(512, 2003, true)).toBe('1002')
  expect(calculateUtxoFee(1024, '10240')).toBe('0.0001024')
})

test.each([0, -1, NaN, Infinity])('rejects invalid rate and size values (%s)', value => {
  expect(() => calculateUtxoFee(512, value)).toThrow('Invalid fee rate')
  expect(() => calculateUtxoFee(value, 1024)).toThrow('Invalid transaction size')
})

test('reads only the requested tier and rejects invalid or sub-dust rates', () => {
  const quote = { low_fee_per_kb: '546', medium_fee_per_kb: 545, high_fee_per_kb: 40000 }
  expect(readUtxoRate(quote, 'slow')).toBe('546')
  expect(readUtxoRate(quote, 'normal')).toBeUndefined()
  expect(readUtxoRate(quote, 'fast')).toBe('40000')
  expect(readUtxoRate(null, 'fast')).toBeUndefined()
  expect(readUtxoRate({ high_fee_per_kb: {} }, 'fast')).toBeUndefined()
  expect(readUtxoRate({ high_fee_per_kb: 'NaN' }, 'fast')).toBeUndefined()
  expect(readUtxoRate({ high_fee_per_kb: Infinity }, 'fast')).toBeUndefined()
})
