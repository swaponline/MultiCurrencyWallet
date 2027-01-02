import { prepareLimitOrder } from 'common/domain/limitOrder'
import { allowanceInTokens, needsApproval } from 'common/domain/tokenAllowance'

const address = (digit: string) => '0x' + digit.repeat(40)
const maker = {
  tokenKey: '{eth}one', standard: 'erc20', baseCurrency: 'ETH', decimals: 18,
  contractAddress: address('a'), address: address('1'), balance: '3',
}
const taker = { ...maker, tokenKey: '{eth}two', contractAddress: address('b'), decimals: 6 }
const draft = { maker, taker, makerAmount: '2', takerAmount: '4.000001', chainId: 1, spender: address('c') }

test('a limit order checks the owner, spender and token used by the maker', () => {
  const result = prepareLimitOrder(draft)
  expect(result?.allowance).toEqual({ owner: maker.address, contract: maker.contractAddress, spender: draft.spender, decimals: 18 })
  expect(result?.order).toMatchObject({
    chainId: 1, makerAmount: '2', takerAmount: '4.000001', makerAddress: maker.address,
    makerAssetAddress: maker.contractAddress, takerAssetAddress: taker.contractAddress,
  })
})

test('changing either amount, the owner, the spender or the network invalidates the previous result', () => {
  const before = prepareLimitOrder(draft)
  for (const change of [
    { makerAmount: '3' }, { takerAmount: '3' }, { chainId: 56 }, { spender: address('d') },
    { maker: { ...maker, address: address('9') } }, { maker: { ...maker, contractAddress: address('9') } },
  ]) {
    const next = prepareLimitOrder({ ...draft, ...change })
    expect(next).toBeDefined()
    expect(next?.key).not.toBe(before?.key)
  }
})

test('missing or inconsistent wallet data cannot produce an order request', () => {
  for (const change of [
    { maker: undefined }, { taker: undefined }, { spender: undefined }, { spender: address('0') },
    { chainId: 0 }, { taker: maker }, { taker: { ...taker, baseCurrency: 'BNB' } },
    { maker: { ...maker, balance: 'NaN' } }, { maker: { ...maker, address: '' } },
  ]) {
    expect(prepareLimitOrder({ ...draft, ...change })).toBeUndefined()
  }
})

test.each(['', '-1', '0', 'NaN', 'Infinity', '0.0000000000000000001'])('rejects invalid input %s', value => {
  expect(prepareLimitOrder({ ...draft, makerAmount: value })).toBeUndefined()
  expect(prepareLimitOrder({ ...draft, takerAmount: value })).toBeUndefined()
})

test('rejects an overspend or a fraction of the smallest unit', () => {
  expect(prepareLimitOrder({ ...draft, makerAmount: '3.000000000000000001' })).toBeUndefined()
  expect(prepareLimitOrder({ ...draft, takerAmount: '0.0000001' })).toBeUndefined()
})

test('compares allowances without rounding to a JavaScript number', () => {
  const allowance = allowanceInTokens('1999999999999999999', 18)
  expect(allowance).toBe('1.999999999999999999')
  expect(needsApproval(allowance, '2')).toBe(true)
  expect(needsApproval(allowanceInTokens('2000000', 6), '2')).toBe(false)
  expect(needsApproval(allowanceInTokens('0', 0), '1')).toBe(true)
  expect(() => allowanceInTokens('NaN', 18)).toThrow('Invalid')
  expect(() => needsApproval('NaN', '1')).toThrow('Invalid')
})
