import BigNumber from 'bignumber.js'
import { getOrderQuote, type MarketOffer } from 'common/domain/orderQuote'

const selection = { haveCurrency: 'btc', getCurrency: 'eth', haveAmount: '0.5', isTurbo: false }
const offer: MarketOffer = {
  id: 'one',
  owner: { peer: 'alice' },
  buyAmount: new BigNumber(3),
  sellAmount: new BigNumber(2),
  buyCurrency: 'BTC',
  sellCurrency: 'ETH',
}
const quote = (orders: MarketOffer[]) => getOrderQuote(orders, selection, () => 'normal', 8)

test('clears a previously selected peer, price and order ID when the last offer disappears', () => {
  const selected = quote([offer])
  expect(selected.orderId).toBe('one')
  expect(selected.getAmount).toBe(0.33333333)
  expect(selected.peer).toBe('alice')
  expect({ ...selected, ...quote([]) }).toMatchObject({
    isNonOffers: true, isNoAnyOrders: true, showTurboSwitch: false,
    goodRate: 0, peer: '', orderId: undefined, maxAmount: 0, getAmount: 0,
  })
})

test('filters by side, ownership and mode without hiding available turbo offers', () => {
  const turbo = { ...offer, id: 'turbo', isTurbo: true }
  const orders = [turbo, { ...offer, isMy: true }, { ...offer, buyCurrency: 'BNB' }]
  expect(quote(orders)).toMatchObject({ isNoAnyOrders: true, showTurboSwitch: true })
  expect(getOrderQuote(orders, { ...selection, isTurbo: true }, () => 'normal', 4))
    .toMatchObject({ orderId: 'turbo', getAmount: 0.3333, isNonOffers: false })
  expect(quote([{ ...turbo, sellCurrency: 'BTC' }]).showTurboSwitch).toBe(false)
})

test('reports available liquidity without a match when the amount exceeds the limit', () => {
  const small = { ...offer, buyAmount: new BigNumber('0.4') }
  expect(quote([small])).toMatchObject({
    isNonOffers: true, isNoAnyOrders: false, maxAmount: 2, orderId: undefined, getAmount: 0,
  })
  expect(quote([small]).maxBuyAmount.toString()).toBe('0.4')
})

test('an asset with no configured precision still produces a finite quote', () => {
  const result = getOrderQuote([offer], selection, () => 'normal')
  expect(result.getAmount).toBeCloseTo(1 / 3)
})
