import BigNumber from 'bignumber.js'
import types from './pairTypes'

type Assets = { buyCurrency: string, sellCurrency: string }
type Order = Assets & { buyAmount: BigNumber.Value, sellAmount: BigNumber.Value }
type Quote = { price: BigNumber.Value, amount: BigNumber.Value, ticker: string, type: string }

export function createPairParser(tickers: readonly string[], onUnknown: (message: string) => void) {
  function parseTicker({ buyCurrency, sellCurrency }: Assets) {
    const bid = `${buyCurrency}-${sellCurrency}`.toUpperCase()
    const ask = `${sellCurrency}-${buyCurrency}`.toUpperCase()
    if (tickers.includes(bid)) return { ticker: bid, type: types.BID }
    if (tickers.includes(ask)) return { ticker: ask, type: types.ASK }

    onUnknown(`ParseTickerError: No such tickers: ${bid},${ask}`)
    return { ticker: 'none', type: types.BID }
  }

  function parsePair(ticker: string) {
    if (!ticker) throw new Error(`Empty string: ${ticker}`)
    if (typeof ticker !== 'string') throw new Error(`ParseTickerError: Not a string: ${ticker}`)

    const tokens = ticker.split('-')
    if (tokens.length !== 2) throw new Error(`ParseTickerError: Wrong tokens: ${ticker}`)
    if (!tickers.includes(ticker)) ticker = tokens.reverse().join('-')
    if (!tickers.includes(ticker)) throw new Error(`ParseTickerError: Ticker not found: ${ticker}`)

    return { MAIN: tokens[0].toUpperCase(), BASE: tokens[1].toUpperCase() }
  }

  return { parsePair, parseTicker }
}

// Web and core quote a quantity of MAIN at a price in BASE per unit of MAIN.
// The market maker stores BASE quantities and only shares the ticker parser.
export function createMarket(parser: ReturnType<typeof createPairParser>, precision: (currency: string) => number) {
  const { parsePair, parseTicker } = parser

  class Pair {
    price: BigNumber
    amount: BigNumber
    ticker: string
    main: string
    base: string
    type: string
    total: BigNumber

    constructor({ price, amount, ticker, type }: Quote) {
      this.price = new BigNumber(price)
      this.amount = new BigNumber(amount)
      const { MAIN, BASE } = parsePair(ticker)
      if (!MAIN || !BASE) throw new Error(`CreateOrderError: No currency: ${MAIN}-${BASE}`)
      this.ticker = ticker
      this.main = MAIN
      this.base = BASE
      this.type = type === types.BID ? types.BID : types.ASK
      this.total = this.price.times(this.amount)
    }

    toOrder() {
      const { ticker, price, amount } = this
      const { MAIN, BASE } = parsePair(ticker)
      if (!MAIN || !BASE) throw new Error(`CreateOrderError: No currency: ${MAIN}-${BASE}`)
      if (!this.isBid() && !this.isAsk()) throw new Error(`CreateOrderError: Wrong order type: ${this.type}`)

      const base = { currency: BASE, amount: amount.times(price) }
      const main = { currency: MAIN, amount }
      const buy = this.isAsk() ? base : main
      const sell = this.isAsk() ? main : base

      return {
        buyCurrency: buy.currency,
        sellCurrency: sell.currency,
        buyAmount: buy.amount.decimalPlaces(precision(buy.currency)).toString(),
        sellAmount: sell.amount.decimalPlaces(precision(sell.currency)).toString(),
        exchangeRate: price,
      }
    }

    static fromOrder(order: Order) {
      const { ticker, type } = parseTicker(order)
      if (ticker === 'none') return undefined
      const ask = type === types.ASK
      const main = new BigNumber(ask ? order.sellAmount : order.buyAmount)
      const base = new BigNumber(ask ? order.buyAmount : order.sellAmount)
      return new Pair({ ticker, type, price: base.div(main), amount: main })
    }

    static check(order: Order, ticker: string) {
      try {
        const pair = Pair.fromOrder(order)
        const { MAIN, BASE } = parsePair(ticker.toUpperCase())
        return pair?.ticker === `${MAIN}-${BASE}`
      } catch {
        return false
      }
    }

    static compareOrders(left: Order, right: Order) {
      const a = Pair.fromOrder(left)
      const b = Pair.fromOrder(right)
      if (!a || !b) throw new Error('Cannot compare orders for an unknown market')
      return a.price.comparedTo(b.price)
    }

    isBid() { return this.type === types.BID }
    isAsk() { return this.type === types.ASK }

    toString() {
      return `${this.isBid() ? 'bid' : 'ask'} \t${this.ticker} \t${this.price.dp(8)} \t${this.amount}`
    }
  }

  return Pair
}
