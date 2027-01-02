import { estimateGasPrice, feeInNativeUnits } from 'common/domain/evmFees'

const policy = { price: { fast: 200 } }

test('a configured fixed price skips the provider', async () => {
  const readPrice = jest.fn()
  expect(await estimateGasPrice({ ...policy, price_fixed: 50 }, readPrice)).toBe(50)
  expect(readPrice).not.toHaveBeenCalled()
})

test('applies the existing price floor when the provider returns a lower price or fails', async () => {
  expect(await estimateGasPrice(policy, async () => '90')).toBe(200)
  expect(await estimateGasPrice(policy, async () => '220')).toBe(220)
  expect(await estimateGasPrice(policy, async () => { throw new Error('unavailable') })).toBe(200)
})

test('converts the gas cost from wei exactly once', () => {
  expect(feeInNativeUnits(21000, 25e9)).toBe(0.000525)
  expect(feeInNativeUnits(0, 25e9)).toBe(0)
})
