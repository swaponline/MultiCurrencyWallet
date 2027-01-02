import initializedApp from './setupSwapApp'
import { rimraf } from 'rimraf'

jest.unmock('swap.app')
jest.setTimeout(30000)

const app = initializedApp
if (!app) throw new Error('Swap tests require an initialized app')
const { orders, room } = app.services
if (!orders || !room) throw new Error('Swap tests require the orders and room services')

const _ORDER = {
  sellCurrency: 'BTC',
  sellAmount: 1,
  buyCurrency: 'ETH',
  buyAmount: 20,
}

beforeAll(() => {
  orders.getMyOrders().forEach(({ id }) => orders.remove(id))
})

afterAll(async () => await rimraf('.storage'))

test('check app loaded', () => {
  expect(app.isTestNet()).toBe(true)
  expect(app.isMainNet()).toBe(false)
})

test('sets the right type of room', () => {
  expect(room.roomName).toBe('swap.core.tests.swap.online')
})

test('create an order', async () => {
  orders.create(_ORDER)

  const myOrders = orders.items
    .filter(({ isMy }) => isMy)
    .map(({ buyCurrency, sellCurrency, buyAmount, sellAmount }) => ({ buyCurrency, sellCurrency, buyAmount, sellAmount }))

  expect(myOrders.length).toEqual(1)

  const { buyCurrency, sellCurrency, buyAmount, sellAmount } = myOrders[0]

  expect(buyCurrency).toEqual(_ORDER.buyCurrency)
  expect(buyAmount.comparedTo(_ORDER.buyAmount)).toEqual(0)
})
