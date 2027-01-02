import { COIN_DATA, COIN_MODEL, COIN_TYPE } from 'swap.app/constants/COINS'
import helpers from 'helpers'
import getCoinInfo from 'common/coins/getCoinInfo'
import type { CoinFee, SwapFees } from 'domain/swapEligibility'
import erc20Like from 'helpers/erc20Like'

export type IPairFees = SwapFees & { have: CoinFee, get: CoinFee }
export type PairFeesParams = {
  sellCurrency: string
  buyCurrency: string
  updateCacheValue?: boolean
}

type Side = 'sell' | 'buy'
const cache = new Map<string, Promise<CoinFee>>()

async function estimateFee(ticker: string, side: Side): Promise<CoinFee> {
  const coin = COIN_DATA[ticker]
  if (!coin) throw new Error(`Unknown swap currency: ${ticker}`)

  const isUTXO = coin.model === COIN_MODEL.UTXO
  const swapABMethod = side === 'buy' && coin.model === COIN_MODEL.AB ? 'withdraw' : 'deposit'
  const native = coin.type === COIN_TYPE.NATIVE
  if (!native && ![COIN_TYPE.ETH_TOKEN, COIN_TYPE.BNB_TOKEN, COIN_TYPE.MATIC_TOKEN].includes(coin.type)) {
    throw new Error(`Unsupported swap currency: ${ticker}`)
  }
  const provider = native ? helpers[coin.ticker.toLowerCase()] : erc20Like[coin.standard?.toLowerCase()]
  if (typeof provider?.estimateFeeValue !== 'function') {
    throw new Error(`No swap fee estimator for ${ticker}`)
  }

  const value = await provider.estimateFeeValue(native ? {
    method: 'swap',
    swapABMethod,
    swapUTXOMethod: side === 'buy' && isUTXO ? 'withdraw' : 'deposit',
  } : {
    method: 'swap',
    speed: 'fast',
    swapABMethod,
  })
  // UTXO estimators may return a decimal string. Never substitute zero for a failed estimate.
  const fee = typeof value === 'string' ? Number(value) : value
  if (!Number.isFinite(fee) || fee <= 0) throw new Error(`Invalid swap fee for ${ticker}`)
  return { coin: native ? coin.ticker : coin.blockchain, fee, isUTXO }
}

function readFee(currency: string, side: Side, refresh: boolean): Promise<CoinFee> {
  const { coin, blockchain } = getCoinInfo(currency)
  const ticker = blockchain || coin
  const key = `${side}:${ticker}`
  const cached = cache.get(key)
  if (cached && !refresh) return cached

  const pending = estimateFee(ticker, side).catch(error => {
    // An older request may fail after a successful manual refresh.
    if (cache.get(key) === pending) cache.delete(key)
    throw error
  })
  cache.set(key, pending)
  return pending
}

export async function getPairFees({
  sellCurrency, buyCurrency, updateCacheValue = false,
}: PairFeesParams): Promise<IPairFees> {
  const [sell, buy] = await Promise.all([
    readFee(sellCurrency, 'sell', updateCacheValue),
    readFee(buyCurrency, 'buy', updateCacheValue),
  ])
  return { sell, buy, have: sell, get: buy, byCoins: { [buy.coin]: buy, [sell.coin]: sell } }
}
