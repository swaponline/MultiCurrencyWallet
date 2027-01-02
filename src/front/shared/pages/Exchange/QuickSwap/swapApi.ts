import BigNumber from 'bignumber.js'
import { EVM_COIN_ADDRESS } from 'common/helpers/constants/ADDRESSES'
import { COIN_DECIMALS, MAX_PERCENT, GWEI_DECIMALS } from './constants'
import type { ServiceFee, SwapData } from './types'

type Asset = {
  currency?: string
  tokenKey?: string
  standard?: string
  isMetamask?: boolean
  address?: string
  contractAddress?: string
  isToken?: boolean
  decimals?: number | string
  balance?: BigNumber.Value
  balanceError?: unknown
}

function decimals(asset: Asset) {
  const scale = asset.decimals === undefined ? COIN_DECIMALS : asset.decimals
  if (!/^\d{1,3}$/.test(String(scale)) || Number(scale) > 255) throw new Error('Invalid asset decimals')
  if (asset.isToken && !asset.contractAddress) throw new Error('Missing token address')
  return Number(scale)
}

export function sameAsset(a: Asset, b: Asset) {
  return a?.address === b?.address && a?.contractAddress === b?.contractAddress &&
    a?.decimals === b?.decimals && a?.isToken === b?.isToken &&
    a?.currency === b?.currency && a?.tokenKey === b?.tokenKey && a?.standard === b?.standard &&
    !!a?.isMetamask === !!b?.isMetamask
}

export function canCoverSwap(wallet: Asset, base: Asset, spend: string, swapFee: string) {
  if (!wallet?.address || !base || wallet.balanceError || base.balanceError) return false
  if (wallet.balance === undefined || base.balance === undefined) return false
  if (base.address && base.address.toLowerCase() !== wallet.address.toLowerCase()) return false
  const amount = new BigNumber(spend)
  const balance = new BigNumber(wallet.balance)
  const feeBalance = new BigNumber(base.balance)
  const fee = new BigNumber(swapFee || 0)
  return amount.isFinite() && amount.gt(0) && fee.isFinite() && fee.gte(0) &&
    balance.isFinite() && balance.gte(wallet.isToken ? amount : amount.plus(fee)) &&
    feeBalance.isFinite() && feeBalance.gt(0) && feeBalance.gte(fee)
}

export type QuoteRequest = {
  route: '/price' | '/quote'
  slippage: number
  spendedAmount: string
  fromWallet: Asset
  toWallet: Asset
  serviceFee: ServiceFee | false
  zeroxApiKey: string
  affiliateAddress?: string
  gasLimit: string
  gasPrice: string
  chainId: number
  spender: string
}

type Providers = {
  get: (endpoint: string, headers: { '0x-api-key': string }) => Promise<unknown>
  estimateGas: (data: SwapData) => Promise<unknown>
}

const EVM_UNIT_LIMIT = new BigNumber(2).pow(256)

function positive(value: unknown, name: string) {
  if (typeof value !== 'string' && typeof value !== 'number') throw new Error('Missing ' + name)
  const amount = new BigNumber(value)
  if (!amount.isFinite() || !amount.gt(0) || amount.gte(EVM_UNIT_LIMIT)) throw new Error('Invalid ' + name)
  return amount
}

function units(value: unknown, name: string, decimals = 0) {
  const result = positive(value, name).shiftedBy(decimals)
  if (!result.isInteger() || result.gte(EVM_UNIT_LIMIT) || (typeof value === 'number' && !Number.isSafeInteger(value))) {
    throw new Error('Invalid ' + name)
  }
  return result.toFixed()
}

export function buildApiSwapParams(input: QuoteRequest, retry = false) {
  const {
    route, slippage, spendedAmount, fromWallet, toWallet, serviceFee, zeroxApiKey, affiliateAddress,
  } = input
  const sellAmount = units(spendedAmount, 'sell amount', decimals(fromWallet))
  const buyDecimals = decimals(toWallet)
  if (!(slippage > 0 && slippage <= MAX_PERCENT)) throw new Error('Invalid slippage')
  const params = new URLSearchParams({
    buyToken: toWallet.contractAddress || EVM_COIN_ADDRESS,
    sellToken: fromWallet.contractAddress || EVM_COIN_ADDRESS,
    sellAmount,
  })
  if (fromWallet.address && fromWallet.balance !== undefined && new BigNumber(fromWallet.balance).gte(spendedAmount)) {
    params.set('takerAddress', fromWallet.address)
  } else if (route === '/quote') {
    throw new Error('A funded account is required for a quote')
  }
  if (affiliateAddress) params.set('affiliateAddress', affiliateAddress)
  if (serviceFee) {
    params.set('feeRecipient', serviceFee.address)
    params.set('buyTokenPercentageFee', String(serviceFee.percent))
  }
  if (route === '/price' && retry) params.set('skipValidation', 'true')
  params.set('slippagePercentage', new BigNumber(slippage).div(MAX_PERCENT).toFixed())
  return {
    headers: { '0x-api-key': zeroxApiKey },
    endpoint: `/swap/v1${route}?${params}`,
    sellAmount,
    buyDecimals,
  }
}

function mayRetryPrice(error: Error) {
  try {
    const details = JSON.parse(error.message)
    return details?.code === 105 && details.reason === 'Error'
  } catch {
    return false
  }
}

function checkResponse(raw: unknown, input: QuoteRequest, requestedAmount: string): SwapData {
  if (raw instanceof Error) throw raw
  if (!raw || typeof raw !== 'object') throw new Error('Invalid swap response')
  const data = raw as Partial<SwapData> & {
    chainId?: number | string
    sellTokenAddress?: string
    buyTokenAddress?: string
    takerAddress?: string
  }
  const checkAddress = (actual: unknown, expected?: string) => {
    if (actual !== undefined && (typeof actual !== 'string' || actual.toLowerCase() !== expected?.toLowerCase())) {
      throw new Error('Wrong quote address')
    }
  }
  checkAddress(data.sellTokenAddress, input.fromWallet.contractAddress || EVM_COIN_ADDRESS)
  checkAddress(data.buyTokenAddress, input.toWallet.contractAddress || EVM_COIN_ADDRESS)
  checkAddress(data.takerAddress, input.fromWallet.address)
  checkAddress(data.from, input.fromWallet.address)
  if (input.fromWallet.contractAddress) checkAddress(data.allowanceTarget, input.spender)
  if (data.chainId !== undefined && Number(data.chainId) !== input.chainId) throw new Error('Wrong quote network')
  if (units(data.sellAmount, 'sell amount') !== requestedAmount) throw new Error('Wrong quote amount')
  if (input.route === '/quote' && (
    !input.spender || data.to !== input.spender || typeof data.data !== 'string' || !/^0x([0-9a-f]{2})+$/i.test(data.data)
  )) throw new Error('Invalid swap destination or data')

  // Only the displayed native amount can be sent. A token sale does not transfer native funds.
  const value = input.fromWallet.contractAddress ? '0' : requestedAmount
  if (input.route === '/quote' && String(data.value) !== value) throw new Error('Wrong native swap value')
  return {
    to: data.to,
    from: input.fromWallet.address,
    data: data.data,
    value,
    sellAmount: requestedAmount,
    buyAmount: units(data.buyAmount, 'buy amount'),
    gasPrice: units(data.gasPrice, 'gas price'),
    gas: units(data.gas, 'gas limit'),
  }
}

export async function readApiQuote(input: QuoteRequest, read: Providers, current: () => boolean) {
  const request = buildApiSwapParams(input)
  let response = await read.get(request.endpoint, request.headers)
  if (!current()) return

  // Only an indicative price may use the old fallback. A final quote always uses normal validation.
  const retry = input.route === '/price' && response instanceof Error && mayRetryPrice(response)
  if (retry) {
    const fallback = buildApiSwapParams(input, true)
    response = await read.get(fallback.endpoint, fallback.headers)
    if (!current()) return
  }

  const data = checkResponse(response, input, request.sellAmount)
  if (retry) {
    const estimate = await read.estimateGas(data)
    if (!current()) return
    if (estimate instanceof Error) throw estimate
    data.gas = units(estimate, 'estimated gas')
  }
  if (input.gasLimit) data.gas = units(input.gasLimit, 'custom gas limit')
  if (input.gasPrice) data.gasPrice = units(input.gasPrice, 'custom gas price', GWEI_DECIMALS)

  return {
    receivedAmount: new BigNumber(data.buyAmount).shiftedBy(-request.buyDecimals).toFixed(),
    swapFee: new BigNumber(data.gas).times(data.gasPrice).shiftedBy(-COIN_DECIMALS).toFixed(),
    swapData: data,
  }
}
