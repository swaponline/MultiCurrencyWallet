import { readSourceQuote } from 'pages/Exchange/QuickSwap/sourceQuote'
import { Actions, BlockReasons } from 'pages/Exchange/QuickSwap/types'

const input = { action: Actions.Swap, spend: '1.23', receive: '7', wrap: false }

function setup(address: string | null = 'pair') {
  return {
    pair: jest.fn(async () => ({
      currentLiquidityPair: address, uniV3ActivePoolFee: 3000, uniV3PoolsByFee: [],
    })),
    swap: jest.fn(async (): Promise<unknown> => '2.46'),
    liquidity: jest.fn(async () => '3.69'),
    approveA: jest.fn(async () => false),
    approveB: jest.fn(async () => true),
  }
}

test('direct swaps use the fee returned for this pair and skip the receive-side allowance', async () => {
  const read = setup()
  const result = await readSourceQuote(input, read, () => true)
  expect(read.swap).toHaveBeenCalledWith(3000)
  expect(read.approveB).not.toHaveBeenCalled()
  expect(result?.receivedAmount).toBe('2.46')
})

test('liquidity checks the newly calculated amount, never the old form value', async () => {
  const read = setup('newPair')
  const result = await readSourceQuote({ ...input, action: Actions.AddLiquidity }, read, () => true)
  expect(read.liquidity).toHaveBeenCalledWith('newPair')
  expect(read.approveB).toHaveBeenCalledWith('3.69')
  expect(result?.needApproveB).toBe(true)
})

test('only the first liquidity deposit keeps a manually entered second amount', async () => {
  const read = setup(null)
  const missing = await readSourceQuote(input, read, () => true)
  expect(missing?.blockReason).toBe(BlockReasons.PairDoesNotExist)
  expect(missing?.receivedAmount).toBe('')
  expect(read.approveA).not.toHaveBeenCalled()
  const first = await readSourceQuote({ ...input, action: Actions.AddLiquidity }, read, () => true)
  expect(first?.receivedAmount).toBe('7')
  expect(read.approveB).toHaveBeenCalledWith('7')
  expect(read.liquidity).not.toHaveBeenCalled()
})

test('wrapping is one to one and needs no pool or allowance request', async () => {
  const read = setup()
  const result = await readSourceQuote({ ...input, wrap: true }, read, () => true)
  expect(result?.receivedAmount).toBe('1.23')
  expect(read.pair).not.toHaveBeenCalled()
  expect(read.approveA).not.toHaveBeenCalled()
})

test.each([new Error('offline'), false, -1, 0, 'NaN'])('rejects invalid quote %s', async amount => {
  const read = setup()
  read.swap.mockResolvedValueOnce(amount)
  await expect(readSourceQuote(input, read, () => true)).rejects.toThrow()
  expect(read.approveA).not.toHaveBeenCalled()
})

test('a change during pool lookup cancels the rest of the reads', async () => {
  const read = setup()
  expect(await readSourceQuote(input, read, () => false)).toBeUndefined()
  expect(read.swap).not.toHaveBeenCalled()
  expect(read.approveA).not.toHaveBeenCalled()
})
