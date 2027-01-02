import SwapApp from 'swap.app/SwapApp'

const setup = () => SwapApp.init({
  services: [],
  swaps: [],
  flows: [],
  env: { storage: { setItem: jest.fn(), getItem: jest.fn(), removeItem: jest.fn() } },
}, true)

beforeEach(() => {
  jest.useFakeTimers()
  SwapApp._swapAppInstance = null
})

afterEach(() => {
  SwapApp._swapAppInstance = null
  jest.clearAllTimers()
  jest.useRealTimers()
})

test('leaving before initialization cancels the outstanding wait', () => {
  const ready = jest.fn()
  const cancel = SwapApp.onInit(ready)
  jest.advanceTimersByTime(450)
  expect(ready).not.toHaveBeenCalled()
  cancel()
  expect(jest.getTimerCount()).toBe(0)
  setup()
  jest.advanceTimersByTime(200)
  expect(ready).not.toHaveBeenCalled()
})

test('a late initialization supplies the shared instance exactly once to each active observer', () => {
  const first = jest.fn()
  const second = jest.fn()
  const cancel = SwapApp.onInit(first)
  SwapApp.onInit(second)
  cancel()
  const app = setup()
  jest.advanceTimersByTime(500)
  expect(first).not.toHaveBeenCalled()
  expect(second).toHaveBeenCalledTimes(1)
  expect(second).toHaveBeenCalledWith(app)
  expect(jest.getTimerCount()).toBe(0)
})

test('an already initialized app is available immediately without a timer', () => {
  const app = setup()
  const ready = jest.fn()
  const cancel = SwapApp.onInit(ready)
  expect(ready).toHaveBeenCalledWith(app)
  cancel()
  expect(jest.getTimerCount()).toBe(0)
})
