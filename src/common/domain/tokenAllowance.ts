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
