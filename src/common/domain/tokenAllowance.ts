import BigNumber from 'bignumber.js'

export function allowanceInTokens(raw: string, decimals: number) {
  if (!/^\d+$/.test(raw) || !Number.isInteger(decimals) || decimals < 0 || decimals > 255) {
    throw new Error('Invalid token allowance')
  }
  return new BigNumber(raw).shiftedBy(-decimals).toFixed()
}

export function needsApproval(allowance: string, amount: string) {
  const value = new BigNumber(allowance)
  if (!value.isFinite() || value.lt(0)) throw new Error('Invalid token allowance')
  return value.lt(amount)
}

const uint256Limit = new BigNumber(2).pow(256)

// ERC-20 methods take integer base units. A zero approval explicitly revokes a grant.
export function tokenAmountHex(amount: BigNumber.Value, decimals: number | string, allowZero = false) {
  const scale = Number(decimals)
  if (!/^\d+$/.test(String(decimals)) || !Number.isInteger(scale) || scale < 0 || scale > 255) {
    throw new Error('Invalid token decimals')
  }
  const units = new BigNumber(amount).shiftedBy(scale)
  if (!units.isInteger() || units.lt(0) || (!allowZero && units.isZero()) || units.gte(uint256Limit)) {
    throw new Error('Invalid token amount')
  }
  return '0x' + units.toString(16)
}
