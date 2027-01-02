import type { IPairFees, PairFeesParams } from 'helpers/getPairFees'

type QuoteReaders = {
  fees: (pair: PairFeesParams) => Promise<IPairFees>
  balance: (currency: string) => Promise<number>
  rate: (currency: string) => Promise<number>
}

type Quote = {
  pairFees: IPairFees & { sellExRate: number, buyExRate: number }
  balances: Record<string, number>
  haveBalance: boolean
}

export function createQuoteLoader(read: QuoteReaders) {
  let version = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  function cancel() {
    version++
    clearTimeout(timer)
  }

  async function load(
    pair: PairFeesParams,
    onReady: (quote: Quote) => void,
    onError: () => void
  ) {
    cancel()
    const current = version
    // A provider can stop responding. Release the form for a manual retry.
    timer = setTimeout(() => {
      cancel()
      onError()
    }, 30_000)

    let quote: Quote
    try {
      const fees = await read.fees(pair)
      if (current !== version) return

      const currencies = new Set([
        pair.sellCurrency.toUpperCase(), pair.buyCurrency.toUpperCase(), fees.sell.coin, fees.buy.coin,
      ])
      const [sellExRate, buyExRate, entries] = await Promise.all([
        read.rate(fees.sell.coin),
        read.rate(fees.buy.coin),
        Promise.all(Array.from(currencies, async currency => {
          const balance = await read.balance(currency)
          if (!Number.isFinite(balance) || balance < 0) throw new Error('Invalid wallet balance')
          return [currency, balance] as const
        })),
      ])
      quote = {
        pairFees: { ...fees, sellExRate, buyExRate },
        balances: Object.fromEntries(entries),
        haveBalance: entries.some(([, balance]) => balance > 0),
      }
    } catch {
      if (current === version) {
        clearTimeout(timer)
        onError()
      }
      return
    }

    // Only the most recent pair and account may update the form.
    if (current === version) {
      clearTimeout(timer)
      onReady(quote)
    }
  }

  return { load, cancel }
}
