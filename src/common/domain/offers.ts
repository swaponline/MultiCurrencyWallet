import BigNumber from 'bignumber.js'

export type Offer = {
  id: string
  owner: { peer: string }
  buyAmount: BigNumber
  sellAmount: BigNumber
}

export type PeerPriority = 'normal' | 'deferred' | 'excluded'

type Match = { goodRate: BigNumber, orderId: string, peer: string }

export function selectOffer(
  orders: readonly Offer[],
  haveAmount: BigNumber.Value,
  priorityOf: (peer: string) => PeerPriority
) {
  const requested = new BigNumber(haveAmount)
  const quotes = orders
    .map(order => ({ order, priority: priorityOf(order.owner.peer) }))
    .filter(({ priority }) => priority !== 'excluded')
    .map(quote => ({ ...quote, rate: quote.order.buyAmount.dividedBy(quote.order.sellAmount) }))
    .sort((a, b) => Number(b.rate) - Number(a.rate))

  let maxSell = new BigNumber(0)
  let maxBuy = new BigNumber(0)
  let maxReceive = new BigNumber(0)
  let match: Match | undefined

  // A recent decline lowers priority. Excluded peers never contribute to liquidity or matches.
  for (const tier of ['normal', 'deferred'] as const) {
    for (const { order, rate, priority } of quotes) {
      if (priority !== tier) continue
      const peer = order.owner.peer
      if (maxSell.lte(order.sellAmount)) maxSell = order.sellAmount
      if (maxBuy.lte(order.buyAmount)) maxBuy = order.buyAmount
      if (!requested.lte(order.buyAmount)) continue

      const receive = requested.dividedBy(rate)
      if (maxReceive.lte(receive)) maxReceive = receive
      // The last eligible quote has the lowest rate. Keep the existing tie order.
      match = { goodRate: rate, orderId: order.id, peer }
    }
    if (match) break
  }

  return { match, maxSell, maxBuy, maxReceive }
}
