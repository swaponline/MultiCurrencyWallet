import { createMarket, createPairParser } from 'common/domain/market'
import CorePair from 'swap.orders/Pair'
import WalletPair from 'pages/Exchange/Orders/Pair'
import BotPair from '../../src/bot/microbot/Pair'

jest.mock('app-config', () => ({ isWidget: true }))
jest.mock('helpers/constants/TOKEN_DECIMALS', () => ({ ETH: 18, BTC: 8 }))
jest.mock('helpers/constants/TRADE_TICKERS', () => ['ETH-BTC'])
jest.mock('../../src/bot/config/storage', () => ({ hasTradeConfig: () => false }))
jest.mock('../../src/bot/config/constants', () => ({
  PAIR_TYPES: { BID: 'bid', ASK: 'ask' },
  TOKEN_DECIMALS: { ETH: 18, BTC: 8, default: 18 },
  TRADE_TICKERS: ['ETH-BTC'],
}))

const bid = { buyCurrency: 'ETH', sellCurrency: 'BTC', buyAmount: '4', sellAmount: '0.5' }
const ask = { buyCurrency: 'BTC', sellCurrency: 'ETH', buyAmount: '0.5', sellAmount: '4' }

test.each([bid, ask])('keeps MAIN quantities in the wallet and core and BASE quantities in the bot', order => {
  const bot = BotPair.fromOrder(order)
  expect(bot.amount.toString()).toBe('0.5')
  expect(bot.toOrder()).toMatchObject(order)
  for (const Pair of [CorePair, WalletPair]) {
    const pair = Pair.fromOrder(order)!
    expect(pair.amount.toString()).toBe('4')
    expect(pair.total.toString()).toBe('0.5')
    expect(pair.price.toString()).toBe('0.125')
    expect(pair.isBid()).toBe(order.buyCurrency === 'ETH')
    expect(pair.toOrder()).toMatchObject(order)
    expect(Pair.check(order, 'BTC-ETH')).toBe(true)
  }
})

test('applies the selected precision only when producing an order', () => {
  const parser = createPairParser(['ETH-BTC'], jest.fn())
  const Pair = createMarket(parser, currency => currency === 'BTC' ? 8 : 18)
  const quote = new Pair({ ticker: 'ETH-BTC', price: '0.123456789', amount: '1', type: 'ask' })
  expect(quote.total.toString()).toBe('0.123456789')
  expect(quote.toOrder().buyAmount).toBe('0.12345679')
  expect(Pair.compareOrders(ask, { ...ask, buyAmount: '1' })).toBe(-1)
})

test('isolates malformed tickers and preserves the bot rejection policy', () => {
  const order = { ...bid, sellCurrency: 'OTHER' }
  expect(WalletPair.fromOrder(order)).toBeUndefined()
  expect(WalletPair.check(order, 'ETH-BTC')).toBe(false)
  expect(() => BotPair.fromOrder(order)).toThrow('No such tickers')
  const { parsePair } = createPairParser(['ETH-BTC'], jest.fn())
  expect(() => parsePair('ETH-BTC-USD')).toThrow('Wrong tokens')
  expect(() => parsePair('')).toThrow('Empty string')
})
