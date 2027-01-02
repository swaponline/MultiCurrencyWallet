import BigNumber from 'bignumber.js'
import { AddressType } from './address'

export type SwapAddress = {
  type: AddressType
  value: string
  currency: string
}

export type CoinFee = {
  coin: string
  fee: number
  isUTXO: boolean
}

export type SwapFees = {
  sell: CoinFee
  buy: CoinFee
  byCoins: Record<string, CoinFee>
}

type SwapInput = {
  fromAddress: SwapAddress
  toAddress: SwapAddress
  haveCurrency: string
  haveAmount: BigNumber.Value
  getAmount: BigNumber.Value
  pairFees: SwapFees | false
  isPending: boolean
  isNonOffers: boolean
  isTokenSell: boolean
  isWaitForPeerAnswer: boolean
}

export type SwapBlocker =
  | 'unsupportedAddress' | 'wrongNetwork' | 'missingAmount'
  | 'missingSource' | 'connectSource' | 'missingDestination' | 'connectDestination'
  | 'missingExternalDestination' | 'noOffers' | 'feesPending' | 'feesUnavailable' | 'lowAmount'
  | 'insufficientFunds' | 'missingQuote' | 'waitingForPeer'

const supportedTypes = [AddressType.Internal, AddressType.Metamask, AddressType.Custom]

function addressBlocker(input: SwapInput, connected: boolean): SwapBlocker | null {
  const { fromAddress: from, toAddress: to } = input
  if (from.type === AddressType.Internal && !from.value) return 'missingSource'
  if (from.type === AddressType.Metamask && (!from.value || !connected)) return 'connectSource'
  if (to.type === AddressType.Internal && !to.value) return 'missingDestination'
  if (to.type === AddressType.Metamask && (!to.value || !connected)) return 'connectDestination'
  // An external source is funded separately. An external destination needs a recipient.
  if (to.type === AddressType.Custom && !to.value) return 'missingExternalDestination'
  return null
}

export function feeConsumesAmount({ pairFees, haveAmount, getAmount }: SwapInput): boolean {
  if (!pairFees) return false
  const { sell, buy } = pairFees
  return (sell.isUTXO && new BigNumber(sell.fee).gte(haveAmount)) ||
    (buy.isUTXO && new BigNumber(buy.fee).gte(getAmount))
}

export function getSwapBlocker(
  input: SwapInput,
  balance: BigNumber.Value,
  connected: boolean,
  wrongNetwork: boolean
): SwapBlocker | null {
  const { fromAddress, toAddress, haveAmount, getAmount, pairFees } = input
  if (!supportedTypes.includes(fromAddress.type) || !supportedTypes.includes(toAddress.type)) {
    return 'unsupportedAddress'
  }
  if (wrongNetwork) return 'wrongNetwork'
  if (!new BigNumber(haveAmount).gt(0)) return 'missingAmount'

  const blocker = addressBlocker(input, connected)
  if (blocker) return blocker
  if (input.isNonOffers) return 'noOffers'
  if (input.isPending) return 'feesPending'
  if (!pairFees) return 'feesUnavailable'
  if (feeConsumesAmount(input)) return 'lowAmount'

  if (fromAddress.type !== AddressType.Custom) {
    const spendable = new BigNumber(balance)
    const fee = pairFees.byCoins[input.haveCurrency.toUpperCase()]?.fee
    const hasNativeFunds = fee > 0 && spendable.minus(fee).gte(haveAmount)
    const hasTokenFunds = input.isTokenSell && spendable.gte(haveAmount)
    if (!hasNativeFunds && !hasTokenFunds) return 'insufficientFunds'
  }

  if (!new BigNumber(getAmount).gt(0)) return 'missingQuote'
  if (input.isWaitForPeerAnswer) return 'waitingForPeer'
  return null
}
