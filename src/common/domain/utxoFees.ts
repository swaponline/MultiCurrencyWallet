import BigNumber from 'bignumber.js'
import size from './transactionSizes'

export type FeeSpeed = 'slow' | 'normal' | 'fast'

const fields = { slow: 'low_fee_per_kb', normal: 'medium_fee_per_kb', fast: 'high_fee_per_kb' }

export function readUtxoRate(payload: unknown, speed: FeeSpeed): string | undefined {
  if (!payload || typeof payload !== 'object') return
  const value = (payload as Record<string, unknown>)[fields[speed]]
  if (typeof value !== 'string' && typeof value !== 'number') return
  const rate = new BigNumber(value)
  if (rate.isFinite() && rate.gte(size.DUST_SAT)) return rate.toString()
}

export function checkFeeSize(txSize: number) {
  if (!Number.isSafeInteger(txSize) || txSize <= 0) throw new RangeError('Invalid transaction size')
}

export function calculateUtxoFee(txSize: number, feeRate: BigNumber.Value, inSatoshis = false) {
  checkFeeSize(txSize)
  const rate = new BigNumber(feeRate)
  if (!rate.isFinite() || !rate.gt(0)) throw new RangeError('Invalid fee rate')
  const amount = rate.times(txSize).div(1024).dp(0, BigNumber.ROUND_HALF_EVEN)
  if (!amount.isFinite()) throw new RangeError('Invalid fee amount')
  const fee = BigNumber.maximum(size.DUST_SAT, amount)
  return (inSatoshis ? fee : fee.times(1e-8)).toString()
}
