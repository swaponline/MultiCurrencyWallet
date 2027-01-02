import { buildApiSwapParams, canCoverSwap, QuoteRequest, readApiQuote } from 'pages/Exchange/QuickSwap/swapApi'
import { EVM_COIN_ADDRESS } from 'common/helpers/constants/ADDRESSES'

jest.mock('pages/Exchange/QuickSwap/constants', () => ({
  COIN_DECIMALS: 18, GWEI_DECIMALS: 9, MAX_PERCENT: 100,
}))

const address = (c: string) => '0x' + c.repeat(40)
const input: QuoteRequest = {
  route: '/price', chainId: 1, spender: address('b'), slippage: 0.5,
  spendedAmount: '1.000001', fromWallet: { address: address('1'), balance: '3', decimals: 6 },
  toWallet: { contractAddress: address('a'), decimals: 8 },
  zeroxApiKey: 'fixture', serviceFee: false, gasLimit: '', gasPrice: '',
}
const price = { sellAmount: '1000001', buyAmount: '200000001', gasPrice: '2000000000', gas: '200000' }
const quote = { ...price, chainId: 1, to: input.spender, data: '0x12ab', value: price.sellAmount }
const fallbackError = new Error(JSON.stringify({ code: 105, reason: 'Error' }))
const current = () => true

function providers() {
  const get = jest.fn(async (_url: string, _headers: unknown): Promise<unknown> => price)
  const estimateGas = jest.fn(async (): Promise<unknown> => '250000')
  return { get, estimateGas }
}

test('builds exact base units, sends the key only in headers and preserves fee parameters', () => {
  const { endpoint, headers } = buildApiSwapParams({
    ...input, serviceFee: { address: address('c'), percent: 0.01 }, affiliateAddress: address('d'),
  })
  const params = new URLSearchParams(endpoint.split('?')[1])
  expect(endpoint).not.toContain('fixture')
  expect(headers).toEqual({ '0x-api-key': 'fixture' })
  expect(params.get('sellToken')).toBe(EVM_COIN_ADDRESS)
  expect(params.get('sellAmount')).toBe('1000001')
  expect(params.get('takerAddress')).toBe(input.fromWallet.address)
  expect(params.get('feeRecipient')).toBe(address('c'))
  expect(params.get('buyTokenPercentageFee')).toBe('0.01')
  expect(params.get('slippagePercentage')).toBe('0.005')
  expect(params.get('affiliateAddress')).toBe(address('d'))
})

test('zero-decimal assets remain whole and an amount smaller than one unit is rejected', () => {
  const request = { ...input, fromWallet: { decimals: 0 }, spendedAmount: '2' }
  expect(buildApiSwapParams(request).sellAmount).toBe('2')
  expect(() => buildApiSwapParams({ ...request, spendedAmount: '0.5' })).toThrow('sell amount')
  expect(() => buildApiSwapParams({ ...input, spendedAmount: '0.0000001' })).toThrow('sell amount')
})

test('quotes display the fee for the exact gas parameters used and leave the response untouched', async () => {
  const read = providers()
  read.get.mockResolvedValueOnce(Object.freeze(quote))
  const result = await readApiQuote({ ...input, route: '/quote', gasPrice: '3.2', gasLimit: '150000' }, read, current)
  expect(result).toMatchObject({
    receivedAmount: '2.00000001', swapFee: '0.00048',
    swapData: { to: input.spender, gas: '150000', gasPrice: '3200000000' },
  })
  expect(quote.gas).toBe('200000')
  expect(read.get.mock.calls[0][0]).toContain('/quote?')
  expect(read.estimateGas).not.toHaveBeenCalled()
})

test('a provider returning the same error forever causes one price retry and then stops', async () => {
  const read = providers()
  read.get.mockResolvedValue(fallbackError)
  await expect(readApiQuote(input, read, current)).rejects.toBe(fallbackError)
  expect(read.get).toHaveBeenCalledTimes(2)
  expect(read.get.mock.calls[0][0]).not.toContain('skipValidation')
  expect(read.get.mock.calls[1][0]).toContain('skipValidation=true')
  expect(read.estimateGas).not.toHaveBeenCalled()
})

test('a final quote never uses the price fallback', async () => {
  const read = providers()
  read.get.mockResolvedValue(fallbackError)
  const request: QuoteRequest = { ...input, route: '/quote' }
  expect(buildApiSwapParams(request, true).endpoint).not.toContain('skipValidation')
  await expect(readApiQuote(request, read, current)).rejects.toBe(fallbackError)
  expect(read.get).toHaveBeenCalledTimes(1)
})

test('an unreadable provider error is preserved without a JSON parse failure', async () => {
  const read = providers()
  const offline = new Error('offline')
  read.get.mockResolvedValueOnce(offline)
  await expect(readApiQuote(input, read, current)).rejects.toBe(offline)
  expect(read.get).toHaveBeenCalledTimes(1)
})

test('a retry estimates gas locally and a failed estimate cannot be presented as a price', async () => {
  const read = providers()
  read.get.mockResolvedValueOnce(fallbackError)
  expect((await readApiQuote(input, read, current))?.swapFee).toBe('0.0005')
  read.get.mockResolvedValueOnce(fallbackError)
  read.estimateGas.mockResolvedValueOnce(new Error('no estimate'))
  await expect(readApiQuote(input, read, current)).rejects.toThrow('no estimate')
})

test('a superseded price never starts a retry', async () => {
  const read = providers()
  read.get.mockResolvedValueOnce(fallbackError)
  expect(await readApiQuote(input, read, () => false)).toBeUndefined()
  expect(read.get).toHaveBeenCalledTimes(1)
  expect(read.estimateGas).not.toHaveBeenCalled()
})

test.each([
  { sellAmount: '1000000' }, { buyAmount: '0' }, { gasPrice: 'NaN' }, { gas: -1 },
  { value: '1000002' }, { value: undefined }, { sellTokenAddress: address('1') },
  { buyTokenAddress: address('b') }, { takerAddress: address('c') }, { from: address('2') },
  { chainId: 56 }, { data: '' }, { data: '0x' }, { to: address('e') },
])('rejects a malformed or mismatched final quote %j', async fields => {
  const read = providers()
  read.get.mockResolvedValueOnce({ ...quote, ...fields })
  await expect(readApiQuote({ ...input, route: '/quote' }, read, current)).rejects.toThrow()
})

test('requires a funded taker for final quotes, but still offers indicative prices', () => {
  const request = { ...input, fromWallet: { ...input.fromWallet, balance: '0' } }
  expect(buildApiSwapParams(request).endpoint).not.toContain('takerAddress')
  expect(() => buildApiSwapParams({ ...request, route: '/quote' })).toThrow('funded account')
})

test('tokens may only use the configured spender and zero native transfer value', async () => {
  const read = providers()
  const request: QuoteRequest = {
    ...input, route: '/quote',
    fromWallet: { ...input.fromWallet, isToken: true, contractAddress: address('c') },
  }
  const reply = { ...quote, sellTokenAddress: address('C'), allowanceTarget: input.spender, value: '0' }
  read.get.mockResolvedValueOnce({ ...reply, value: '1000' })
  await expect(readApiQuote(request, read, current)).rejects.toThrow('native swap value')
  read.get.mockResolvedValueOnce({ ...reply, allowanceTarget: address('4') })
  await expect(readApiQuote(request, read, current)).rejects.toThrow('address')
  read.get.mockResolvedValueOnce({ ...reply, nonce: 10 })
  const result = await readApiQuote(request, read, current)
  expect(result?.swapData).toMatchObject({ value: '0', from: input.fromWallet.address })
  expect(result?.swapData).not.toHaveProperty('nonce')
})

test('rejects invalid scales, missing token contracts and extreme quantities before sending a request', () => {
  for (const toWallet of [{ decimals: -1 }, { decimals: '' }, { decimals: 256 }, { isToken: true }]) {
    expect(() => buildApiSwapParams({ ...input, toWallet })).toThrow()
  }
  expect(() => buildApiSwapParams({ ...input, spendedAmount: '1e100000' })).toThrow('sell amount')
  expect(() => buildApiSwapParams({ ...input, slippage: 101 })).toThrow('slippage')
})

test('reserves the gas payment in the native wallet and never trusts a failed or unrelated balance', () => {
  const account = { address: address('1'), balance: '2' }
  const token = { ...account, isToken: true }
  expect(canCoverSwap(account, account, '2', '0.01')).toBe(false)
  expect(canCoverSwap(account, account, '1.99', '0.01')).toBe(true)
  expect(canCoverSwap(token, account, '2', '0.01')).toBe(true)
  expect(canCoverSwap(token, {}, '2', '0.01')).toBe(false)
  expect(canCoverSwap(token, { ...account, balance: '0.009' }, '2', '0.01')).toBe(false)
  expect(canCoverSwap(token, { ...account, balanceError: true }, '2', '0.01')).toBe(false)
  expect(canCoverSwap(token, { ...account, address: address('2') }, '2', '0.01')).toBe(false)
})
