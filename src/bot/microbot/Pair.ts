import { createPairParser } from 'common/domain/market'
import BigNumber from 'bignumber.js'

import {
  TOKEN_DECIMALS,
  TRADE_TICKERS as DEFAULT_TRADE_TICKERS,
  PAIR_TYPES
} from '../config/constants'
import * as configStorage from '../config/storage'


const TRADE_TICKERS = configStorage.hasTradeConfig()
  ? configStorage.getTradeTickers()
  : DEFAULT_TRADE_TICKERS

const PAIR_BID = PAIR_TYPES.BID
const PAIR_ASK = PAIR_TYPES.ASK

const isAsk = (type) => (type === PAIR_TYPES.ASK)
const isBid = (type) => (type === PAIR_TYPES.BID)

const filteredDecimals = ({ amount, currency }) =>
  new BigNumber(amount).decimalPlaces(TOKEN_DECIMALS[currency] || TOKEN_DECIMALS.default).toString()

const { parseTicker, parsePair } = createPairParser(TRADE_TICKERS, message => {
  throw new Error(message)
})

export default class Pair {
  price: BigNumber
  amount: BigNumber
  ticker: string
  main: string
  base: string
  type: any

  constructor({ price, amount, ticker, type }) {
    this.price = new BigNumber(price)
    this.amount = new BigNumber(amount)

    const { MAIN, BASE } = parsePair(ticker)
    if (!MAIN || !BASE) throw new Error(`CreateOrderError: No currency: ${MAIN}-${BASE}`)

    this.ticker = ticker
    this.main = MAIN
    this.base = BASE
    this.type = type === PAIR_TYPES.BID ? PAIR_TYPES.BID : PAIR_TYPES.ASK
  }

  // The bot quotes an amount of BASE and derives MAIN by dividing by price.
  toOrder() {
    const { ticker, type, price, amount } = this

    console.log(new Date().toISOString(), `create order ${this}`)
    const { MAIN, BASE } = parsePair(ticker)
    if (!MAIN || !BASE) throw new Error(`CreateOrderError: No currency: ${MAIN}-${BASE}`)

    if (![PAIR_ASK, PAIR_BID].includes(type)) throw new Error(`CreateOrderError: Wrong order type: ${type}`)

    const base = { currency: BASE, amount: amount }
    const main = { currency: MAIN, amount: amount.div(price) }

    const buy = (type == PAIR_ASK) ? base : main
    const sell = (type == PAIR_ASK) ? main : base

    return {
      buyCurrency: buy.currency,
      sellCurrency: sell.currency,
      buyAmount: filteredDecimals(buy),
      sellAmount: filteredDecimals(sell),
      exchangeRate: price, // isAsk(type) ? price : 1/price
    }
  }

  static fromOrder(order) {
    const { buyCurrency: buy, sellCurrency: sell, buyAmount, sellAmount } = order

    const { ticker, type } = parseTicker(order)

    // ASK means sellCurrency is ETH, then sell is main
    const main_amount = new BigNumber(type == PAIR_ASK ? sellAmount : buyAmount)
    const base_amount = new BigNumber(type == PAIR_ASK ? buyAmount : sellAmount)

    return new Pair({
      ticker,
      type,
      price: base_amount.div(main_amount),
      amount: base_amount,
    })
  }

  toString() {
    const type = this.type === PAIR_TYPES.BID ? 'bid' : 'ask'
    return `${type} \t${this.ticker} \t${this.price.dp(8)} \t${this.amount}`
  }

  isBid() {
    return isBid(this.type)
  }

  isAsk() {
    return isAsk(this.type)
  }
}
