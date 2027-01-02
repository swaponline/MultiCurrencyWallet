import { limitFill } from 'common/domain/limitFill'

const order = { makerAmount: '3000000', takerAmount: '2000000000000000000', remainingMakerAmount: '1000000' }

test('a partial fill rounds the remaining spend down to whole taker units', () => {
  const fill = limitFill(order, 18, '10')!
  expect(fill.remaining.toFixed()).toBe('0.666666666666666666')
  expect(fill.quote('0.666666666666666667')).toBeUndefined()
  expect(fill.quote('0.2')).toEqual({
    amount: '0.2', takerUnits: '200000000000000000', makerUnits: '300000',
  })
  expect(fill.quote('0.000000000000000001')).toBeUndefined()
})

test('balance and amount checks do not lose the last decimal place', () => {
  const fill = limitFill(order, 18, '0.123456789012345678')!
  expect(fill.available.toFixed()).toBe('0.123456789012345678')
  expect(fill.quote('0.123456789012345679')).toBeUndefined()
  expect(fill.quote('0.123456789012345678')?.takerUnits).toBe('123456789012345678')
})

test('a zero-decimal token only accepts whole units', () => {
  const fill = limitFill({ makerAmount: '7', takerAmount: '3', remainingMakerAmount: '7' }, 0, '5')!
  expect(fill.quote('0.5')).toBeUndefined()
  expect(fill.quote('1')?.makerUnits).toBe('2')
  expect(fill.quote('3')?.makerUnits).toBe('7')
})

test.each(['', '0', '-1', '3.2', 'NaN', '1e6', '3000001', '9'.repeat(78)])(
  'an invalid or exhausted remainder cannot be executed (%s)', remainingMakerAmount => {
    expect(limitFill({ ...order, remainingMakerAmount }, 18, '1')).toBeUndefined()
  }
)

test('invalid decimals, unavailable balance and oversized orders cannot be filled', () => {
  expect(limitFill(order, -1, '1')).toBeUndefined()
  expect(limitFill(order, 256, '1')).toBeUndefined()
  expect(limitFill(order, 6, 'NaN')).toBeUndefined()
  expect(limitFill({ ...order, takerAmount: '9'.repeat(78) }, 6, '1')).toBeUndefined()
})
