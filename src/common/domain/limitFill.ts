import BigNumber from 'bignumber.js'

export type FillAmounts = {
  makerAmount: string
  takerAmount: string
  remainingMakerAmount: string
}

const uint256Limit = new BigNumber(2).pow(256)

function units(raw: string) {
  if (typeof raw !== 'string' || !/^\d{1,78}$/.test(raw)) return
  const value = new BigNumber(raw)
  if (value.gt(0) && value.lt(uint256Limit)) return value
}

// The user pays the taker asset. The protocol expects the minimum received
// amount in maker units, even if the two tokens use different decimal scales.
export function limitFill(order: FillAmounts, decimals: number, balance: BigNumber.Value) {
  const maker = units(order.makerAmount)
  const taker = units(order.takerAmount)
  const left = units(order.remainingMakerAmount)
  if (!maker || !taker || !left || left.gt(maker)) return
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) return

  const funds = new BigNumber(balance)
  if (!funds.isFinite() || funds.lt(0)) return
  const remaining = left.times(taker).dividedToIntegerBy(maker).shiftedBy(-decimals)
  const available = BigNumber.minimum(remaining, funds).decimalPlaces(decimals, BigNumber.ROUND_DOWN)

  const quote = (amount: BigNumber.Value) => {
    const pay = new BigNumber(amount)
    if (!pay.isFinite() || !pay.gt(0) || pay.gt(available)) return
    const spend = pay.shiftedBy(decimals)
    if (!spend.isInteger()) return
    const receive = spend.times(maker).dividedToIntegerBy(taker)
    if (!receive.gt(0)) return
    return { amount: pay.toFixed(), takerUnits: spend.toFixed(), makerUnits: receive.toFixed() }
  }

  return { remaining, available, quote }
}
