import BigNumber from 'bignumber.js'

export type Offer = {
  id: string
  owner: { peer: string }
  buyAmount: BigNumber
  sellAmount: BigNumber
}

type Match = { goodRate: BigNumber, orderId: string, peer: string }

export function selectOffer(orders: readonly Offer[], haveAmount: BigNumber.Value, isBanned: (peer: string) => boolean) {
  const requested = new BigNumber(haveAmount)
  const quotes = orders
    .map(order => ({ order, rate: order.buyAmount.dividedBy(order.sellAmount) }))
    .sort((a, b) => Number(b.rate) - Number(a.rate))

  let maxSell = new BigNumber(0)
  let maxBuy = new BigNumber(0)
  let maxReceive = new BigNumber(0)
  let match: Match | undefined

  // Prefer available peers. As in the exchange UI, retry deferred peers only
  // if none of the available offers can fill the request.
  for (const deferred of [false, true]) {
    for (const { order, rate } of quotes) {
      const peer = order.owner.peer
      if (isBanned(peer) !== deferred) continue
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
