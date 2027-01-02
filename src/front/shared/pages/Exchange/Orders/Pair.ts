import config from 'app-config'
import { createMarket, createPairParser } from 'common/domain/market'
import TOKEN_DECIMALS from 'helpers/constants/TOKEN_DECIMALS'
import TRADE_TICKERS from 'helpers/constants/TRADE_TICKERS'

const parser = createPairParser(TRADE_TICKERS, message => {
  if (!config?.isWidget) console.warn(message)
})
export const { parsePair, parseTicker } = parser

const Pair = createMarket(parser, currency => TOKEN_DECIMALS[currency] || 0)
export default Pair
