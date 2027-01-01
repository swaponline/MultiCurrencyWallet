import BigNumber from 'bignumber.js'
import { selectOffer } from 'common/domain/offers'

const offer = (id: string, buy: number, sell: number) => ({
  id,
  owner: { peer: id },
  buyAmount: new BigNumber(buy),
  sellAmount: new BigNumber(sell),
})

const deferred = (peer: string) => peer === 'busy'

test('picks the best eligible offer without sorting the state array in place', () => {
  const orders = Object.freeze([offer('best', 10, 5), offer('small', 1, 8), offer('other', 20, 4)])
  const result = selectOffer(orders, 2, deferred)
  expect(result.match?.orderId).toBe('best')
  expect(result.maxReceive.toString()).toBe('1')
  expect(result.maxSell.toString()).toBe('8')
  expect(result.maxBuy.toString()).toBe('20')
})

test('preserves tie order and the exact fill boundary', () => {
  const result = selectOffer([offer('first', 10, 5), offer('last', 4, 2)], '4', deferred)
  expect(result.match?.orderId).toBe('last')
  expect(result.maxReceive.toString()).toBe('2')
})

test('only considers deferred peers when there is no available fill', () => {
  const orders = [offer('busy', 20, 20), offer('available', 2, 1)]
  const regular = selectOffer(orders, 1, deferred)
  expect(regular.match?.peer).toBe('available')
  expect(regular.maxBuy.toString()).toBe('2')
  expect(selectOffer(orders, 3, deferred).match?.peer).toBe('busy')
  expect(selectOffer(orders, 21, deferred).match).toBeUndefined()
  expect(selectOffer([], 1, deferred).match).toBeUndefined()
})
