import getCoinInfo from 'common/coins/getCoinInfo'
import request from 'common/utils/request'
import { links } from 'helpers'
import config from 'helpers/externalConfig'
import TOKEN_STANDARDS from 'helpers/constants/TOKEN_STANDARDS'
import { getState } from 'redux/core'
import reducers from 'redux/core/reducers'

type Price = { price: number }
type Ticker = { symbol: string, quote: Record<string, Price> }
const currentFiat = () => config.opts?.activeFiat || 'USD'
const timeout = { response: 5000, deadline: 15000 }
const cacheResponse = 60 * 60 * 1000
let pending = 0

function positive(value: unknown): number | undefined {
  if (typeof value !== 'number' && typeof value !== 'string') return
  const price = Number(value)
  if (Number.isFinite(price) && price > 0) return price
}

function priceInfo(price: number, btcPrice?: number, quote?: Price) {
  return { ...quote, price_fiat: price, price_btc: btcPrice ? positive(price / btcPrice) : undefined }
}

function customRate(name: string, blockchain: string) {
  const match = Object.values(TOKEN_STANDARDS).find(({ currency }) => currency === blockchain.toLowerCase())
  const token = match && config[match.standard]?.[name]
  return positive(token?.customFiatPrice) ?? positive(token?.customExchangeRate)
}

function applyCustomPrices(btcPrice?: number) {
  for (const { standard, currency } of Object.values(TOKEN_STANDARDS)) {
    const tokens = config[standard]
    for (const name in tokens) {
      const price = positive(tokens[name].customFiatPrice)
      if (price) reducers.user.setInfoAboutToken({
        baseCurrency: currency.toLowerCase(),
        name: name.toLowerCase(),
        infoAboutCurrency: priceInfo(price, btcPrice),
      })
    }
  }
}

async function refreshPhi(fiat: string, btcPrice?: number) {
  const quotes = await request.get('https://price.phi.network/api/ticker', {
    cacheResponse,
    timeout,
    query: { filter: 'WPHI' },
    modifyResult: body => {
      if (!positive(body?.quotes?.[fiat]?.price)) throw new Error('Invalid PHI price')
      return body.quotes
    },
  }) as Record<string, Price>
  if (currentFiat() !== fiat) return
  const quote = quotes[fiat]
  if (!positive(quote?.price)) throw new Error('Missing PHI quote for selected fiat')
  const infoAboutCurrency = priceInfo(Number(quote.price), btcPrice, quote)
  for (const name of ['phi_v1Data', 'phiData']) reducers.user.setInfoAboutCurrency({ name, infoAboutCurrency })
}

function validTickers(body, fiat: string): Ticker[] {
  if (!Array.isArray(body?.data)) throw new Error('Missing currency prices')
  const rows = body.data.filter(row => typeof row?.symbol === 'string' && positive(row.quote?.[fiat]?.price))
  if (body.data.length && !rows.length) throw new Error('No valid currency prices')
  return rows
}

export async function getInfoAboutCurrency(names: readonly string[]) {
  pending++
  try {
    if (pending === 1) reducers.user.setIsFetching({ isFetching: true })
    const fiat = currentFiat()
    const coins = names.map(name => {
      const { coin, blockchain } = getCoinInfo(name)
      const symbol = coin.replaceAll('*', '').toLowerCase()
      return { name, coin, blockchain, symbol, custom: customRate(symbol, blockchain) }
    })
    const tokens = coins.map(({ coin }) => coin === 'XDAI' ? 'DAI' : coin).join(',')
    const rows = await request.get(links.currencyCourses, {
      cacheResponse,
      timeout,
      query: { fiat, tokens },
      modifyResult: body => validTickers(body, fiat),
      cacheWhen: (rates: Ticker[]) => rates.length > 0,
    }) as Ticker[]
    if (currentFiat() !== fiat) throw new Error('Fiat currency changed during price lookup')
    if (!rows.length && !coins.some(coin => coin.custom)) throw new Error('No prices for requested currencies')
    const btcPrice = positive(rows.find(row => row.symbol.toLowerCase() === 'btc')?.quote[fiat].price)
    const { user } = getState()

    for (const { name, coin, blockchain, symbol, custom } of coins) {
      const row = rows.find(item => {
        const key = item.symbol.toLowerCase()
        return key === symbol
          || (symbol === 'xdai' && key === 'dai')
          || (symbol === 'phi' && key === 'phi_v1')
          || (config.L2_EVM_KEYS?.includes(symbol) && key === 'eth')
      })
      const quote = row?.quote[fiat]
      const multiplier = symbol === 'phi' || symbol === 'phi_v1' ? 19486972 : 1
      const price = custom ?? (quote && positive(quote.price * multiplier))
      const infoAboutCurrency = price ? priceInfo(price, btcPrice, quote) : undefined
      if (blockchain) {
        if (user.tokensData[name.toLowerCase()]) reducers.user.setInfoAboutToken({
          baseCurrency: blockchain.toLowerCase(), name: coin.toLowerCase(), infoAboutCurrency,
        })
      } else if (infoAboutCurrency && user[symbol + 'Data']) {
        reducers.user.setInfoAboutCurrency({ name: symbol + 'Data', infoAboutCurrency })
        if (symbol === 'btc') {
          for (const id of ['btcMultisigUserData', 'btcMultisigG2FAData', 'btcMultisigPinData']) {
            reducers.user.setInfoAboutCurrency({ name: id, infoAboutCurrency })
          }
        }
      }
    }

    if (names.includes('phi') || names.includes('phi_v1')) {
      void refreshPhi(fiat, btcPrice).catch(() => console.warn('PHI price unavailable'))
    }
    applyCustomPrices(btcPrice)
    return true
  } finally {
    pending--
    if (pending === 0) reducers.user.setIsFetching({ isFetching: false })
  }
}

// Wallet and invoice views can still show crypto amounts when fiat quotes are unavailable.
export async function refreshFiatPrices(names: readonly string[]) {
  try {
    return await getInfoAboutCurrency(names)
  } catch (error) {
    console.warn('Fiat prices unavailable', error instanceof Error ? error.message : 'Provider request failed')
    return false
  }
}
