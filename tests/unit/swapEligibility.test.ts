import { AddressType } from 'common/domain/address'
import { getSwapBlocker, feeConsumesAmount } from 'common/domain/swapEligibility'

const sell = { coin: 'BTC', fee: 0.0001, isUTXO: true }
const buy = { coin: 'ETH', fee: 0.0002, isUTXO: false }
const swap = {
  fromAddress: { type: AddressType.Internal, currency: 'BTC', value: 'source' },
  toAddress: { type: AddressType.Internal, currency: 'ETH', value: 'recipient' },
  haveCurrency: 'btc',
  haveAmount: '0.1',
  getAmount: 2,
  isTokenSell: false,
  pairFees: { sell, buy, byCoins: { BTC: sell, ETH: buy } },
  isPending: false,
  isNonOffers: false,
  isWaitForPeerAnswer: false,
}

test('spendable amount includes the network fee, down to the last decimal', () => {
  expect(getSwapBlocker(swap, '0.1001', false, false)).toBeNull()
  expect(getSwapBlocker(swap, '0.100099999999999999', false, false)).toBe('insufficientFunds')
  expect(getSwapBlocker({ ...swap, haveAmount: '0.0001' }, 1, false, false)).toBe('lowAmount')
  expect(feeConsumesAmount({ ...swap, pairFees: { ...swap.pairFees, buy: sell }, getAmount: 0.0001 })).toBe(true)
})

test('tokens use their own balance while fees are paid in the native coin', () => {
  const token = { ...swap, haveCurrency: '{eth}usdt', isTokenSell: true }
  expect(getSwapBlocker(token, '0.1', false, false)).toBeNull()
  expect(getSwapBlocker(token, '0.09', false, false)).toBe('insufficientFunds')
})

test('pending fees, missing amounts, absent offers and peer wait all block submission', () => {
  expect(getSwapBlocker({ ...swap, isPending: true }, 1, false, false)).toBe('feesPending')
  expect(getSwapBlocker({ ...swap, pairFees: false }, 1, false, false)).toBe('feesUnavailable')
  expect(getSwapBlocker({ ...swap, haveAmount: '' }, 1, false, false)).toBe('missingAmount')
  expect(getSwapBlocker({ ...swap, getAmount: 0 }, 1, false, false)).toBe('missingQuote')
  expect(getSwapBlocker({ ...swap, isNonOffers: true }, 1, false, false)).toBe('noOffers')
  expect(getSwapBlocker({ ...swap, isWaitForPeerAnswer: true }, 1, false, false)).toBe('waitingForPeer')
})

test('connected addresses require both a connection and the matching network', () => {
  const fromAddress = { ...swap.fromAddress, type: AddressType.Metamask }
  expect(getSwapBlocker({ ...swap, fromAddress }, 1, false, false)).toBe('connectSource')
  expect(getSwapBlocker({ ...swap, fromAddress }, 1, true, true)).toBe('wrongNetwork')
  expect(getSwapBlocker({ ...swap, fromAddress }, 1, true, false)).toBeNull()
  const toAddress = { ...swap.toAddress, type: AddressType.Metamask, value: '' }
  expect(getSwapBlocker({ ...swap, toAddress }, 1, true, false)).toBe('connectDestination')
})

test('only an external sender can omit the wallet balance and address', () => {
  const fromAddress = { ...swap.fromAddress, type: AddressType.Custom, value: '' }
  expect(getSwapBlocker({ ...swap, fromAddress }, 0, false, false)).toBeNull()
  const toAddress = { ...swap.toAddress, type: AddressType.Custom, value: '' }
  expect(getSwapBlocker({ ...swap, toAddress }, 1, true, false)).toBe('missingExternalDestination')
  expect(getSwapBlocker({ ...swap, toAddress: { ...toAddress, type: AddressType.Internal } }, 1, true, false))
    .toBe('missingDestination')
})
