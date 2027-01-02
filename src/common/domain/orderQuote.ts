import BigNumber from 'bignumber.js'
import { selectOffer, type Offer, type PeerPriority } from './offers'

export type MarketOffer = Offer & {
  isMy?: boolean
  isTurbo?: boolean
  buyCurrency: string
  sellCurrency: string
}

type Selection = {
  haveCurrency: string
  getCurrency: string
  haveAmount: BigNumber.Value
  isTurbo: boolean
}

export function getOrderQuote(
  orders: readonly MarketOffer[],
  selection: Selection,
  priorityOf: (peer: string) => PeerPriority,
  precision?: number
) {
  const { haveAmount, isTurbo } = selection
  const send = selection.haveCurrency.toUpperCase()
  const receive = selection.getCurrency.toUpperCase()
  const direction = orders.filter(order =>
    !order.isMy &&
    order.sellCurrency.toUpperCase() === receive &&
    order.buyCurrency.toUpperCase() === send
  )
  const candidates = direction.filter(order => Boolean(order.isTurbo) === isTurbo)
  const { match, maxBuy, maxSell, maxReceive } = selectOffer(candidates, haveAmount, priorityOf)
  const withinLimit = maxReceive.lte(maxSell) || maxBuy.eq(haveAmount)

  // Always replace the whole quote. No order ID or price survives an empty book.
  return {
    showTurboSwitch: direction.some(order => order.isTurbo),
    isNoAnyOrders: candidates.length === 0,
    isNonOffers: !match || !withinLimit,
    maxAmount: maxSell.toNumber(),
    maxBuyAmount: maxBuy,
    getAmount: (precision === undefined ? maxReceive : maxReceive.dp(precision)).toNumber(),
    goodRate: match?.goodRate ?? 0,
    orderId: match?.orderId,
    peer: match?.peer ?? '',
  }
}
