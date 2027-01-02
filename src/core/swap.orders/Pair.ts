import { createMarket, createPairParser } from 'common/domain/market'
import COIN_DATA from 'swap.app/constants'
import TRADE_TICKERS from 'swap.app/constants/TRADE_TICKERS'

const parser = createPairParser(TRADE_TICKERS, message => console.error(new Error(message)))
export const { parsePair, parseTicker } = parser

const Pair = createMarket(parser, currency => {
  const precision = COIN_DATA[currency]?.precision
  return typeof precision === 'number' ? precision : 18
})

export default Pair
