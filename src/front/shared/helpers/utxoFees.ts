import type BigNumber from 'bignumber.js'
import { calculateUtxoFee, checkFeeSize, readUtxoRate, FeeSpeed } from 'common/domain/utxoFees'
import request from 'common/utils/request'
import { getState } from 'redux/core'

type Currency = 'ghost' | 'next'
export type RateOptions = { speed?: FeeSpeed }
export type SizeOptions = {
  method?: string
  address?: string
  fixed?: boolean | string
  unspents?: readonly unknown[]
  txOut?: number
}
export type FeeOptions = RateOptions & Pick<SizeOptions, 'method' | 'address' | 'fixed'> & {
  txSize?: number
  feeRate?: BigNumber.Value
  inSatoshis?: boolean
}
type FeeSources = {
  hasAdminFee: boolean
  calculateTxSize: (options: SizeOptions) => Promise<number>
  estimateFeeRate: (options: RateOptions) => Promise<string | number>
}

export function walletAddress(currency: Currency, method: string): string {
  const { user } = getState()
  const suffix = method === 'send_2fa' ? 'MultisigSMSData'
    : method === 'send_multisig' ? 'MultisigUserData' : 'Data'
  const address = user[currency + suffix]?.address
  if (typeof address !== 'string' || !address.trim()) throw new Error(`Missing ${currency} wallet address`)
  return address
}

export async function fetchFeeRate(endpoint: string | undefined, speed: FeeSpeed, fallback: number) {
  if (!endpoint) return fallback
  try {
    const payload = await request.get(endpoint, { cacheResponse: 60_000 })
    const rate = readUtxoRate(payload, speed)
    if (rate !== undefined) return rate
    console.warn('Invalid fee tier, using the configured local rate', speed)
  } catch {
    console.warn('Fee lookup failed, using the configured local rate', speed)
  }
  return fallback
}

export async function estimateWalletFee(options: FeeOptions, sources: FeeSources) {
  const { method = 'send', address, fixed, speed, inSatoshis } = options
  const txSize = options.txSize ?? await sources.calculateTxSize({
    method,
    address,
    fixed,
    txOut: sources.hasAdminFee && method === 'send' ? 3 : 2,
  })
  checkFeeSize(txSize)
  const rate = options.feeRate ?? await sources.estimateFeeRate({ speed })
  return calculateUtxoFee(txSize, rate, inSatoshis)
}
