import { tokenAmountHex } from 'common/domain/tokenAllowance'

test('base units remain exact through the full unsigned integer range', () => {
  expect(tokenAmountHex('1.000001', 6)).toBe('0xf4241')
  expect(tokenAmountHex('0.000000000000000000000000001', '27')).toBe('0x1')
  expect(tokenAmountHex('1e-255', 255)).toBe('0x1')
  expect(tokenAmountHex('0', 0, true)).toBe('0x0')
  const maximum = '0x' + 'f'.repeat(64)
  expect(tokenAmountHex(maximum, 0)).toBe(maximum)
  expect(() => tokenAmountHex('0x1' + '0'.repeat(64), 0)).toThrow('amount')
})

test.each(['NaN', '-1', 'Infinity', '0.0000001', '0'])('rejects invalid transfer amount %s', amount => {
  expect(() => tokenAmountHex(amount, 6)).toThrow('amount')
})

test.each(['', 'abc', '1e2', -1, 1.5, 256])('rejects invalid decimals %s', decimals => {
  expect(() => tokenAmountHex(1, decimals)).toThrow('decimals')
})
