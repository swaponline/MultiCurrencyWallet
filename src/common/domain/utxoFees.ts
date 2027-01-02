import BigNumber from 'bignumber.js'
import size from './transactionSizes'
import { getByteCount } from './utxoSize'

type Speed = 'slow' | 'normal' | 'fast'
type FeeOptions = {
  method?: string
  speed?: Speed
  address?: string
  fixed?: boolean | string
  txSize?: number
  feeRate?: BigNumber.Value
  inSatoshis?: boolean
}
type SizeOptions = FeeOptions & { unspents?: readonly unknown[], txOut?: number }
type FeeSources = {
  sizes: Readonly<Record<string, number>>
  rates: Readonly<Record<Speed, number>>
  hasAdminFee: boolean
  address: (method?: string) => string | undefined
  unspents: (address?: string) => Promise<readonly unknown[]>
  remoteRates: () => Promise<unknown>
}

const fields = { slow: 'low_fee_per_kb', normal: 'medium_fee_per_kb', fast: 'high_fee_per_kb' }

// GHOST and NEXT share the same size, fee floor and rounding rules.
export function createUtxoFees(sources: FeeSources) {
  async function estimateFeeRate({ speed = 'fast' }: { speed?: Speed } = {}) {
    const fallback = sources.rates[speed]
    try {
      const rates = await sources.remoteRates()
      if (typeof rates !== 'object' || rates === null) return fallback
      const value = (rates as Record<string, unknown>)[fields[speed]]
      if (typeof value !== 'string' && typeof value !== 'number') return fallback
      const rate = new BigNumber(value)
      return rate.isFinite() && rate.gte(size.DUST_SAT) ? rate.toString() : fallback
    } catch {
      return fallback
    }
  }

  async function calculateTxSize({ method = 'send', address, fixed, unspents, txOut = 2 }: SizeOptions = {}) {
    const defaultSize = sources.sizes[method]
    if (fixed) {
      if (!defaultSize) throw new Error(`No fixed transaction size for ${method}`)
      return defaultSize
    }

    if (!Number.isSafeInteger(txOut) || txOut <= 0) throw new RangeError('Invalid output count')
    const inputs = unspents ?? await sources.unspents(address)
    if (!Array.isArray(inputs)) throw new TypeError('Invalid unspent outputs')
    const txIn = inputs.length
    let inputSize: number = size.P2PKH_IN_SIZE
    if (method === 'send_multisig' || method === 'send_2fa') {
      const input = method === 'send_multisig' ? 'MULTISIG-P2SH-P2WSH:2-2' : 'MULTISIG-P2SH-P2WSH:2-3'
      inputSize = getByteCount({ [input]: 1 }, { P2PKH: sources.hasAdminFee ? 3 : 2 })
    } else if (txIn === 0) {
      if (!defaultSize) throw new Error(`No default transaction size for ${method}`)
      return defaultSize
    }

    return txIn * inputSize + txOut * size.P2PKH_OUT_SIZE + (size.TX_SIZE + txIn - txOut)
  }

  async function estimateFeeValue(options: FeeOptions) {
    const { method, speed, address, fixed, inSatoshis } = options
    const txSize = options.txSize ?? await calculateTxSize({
      address: fixed ? undefined : address || sources.address(method),
      method,
      fixed,
      txOut: sources.hasAdminFee && method === 'send' ? 3 : 2,
    })
    if (!Number.isSafeInteger(txSize) || txSize <= 0) throw new RangeError('Invalid transaction size')
    const rate = new BigNumber(options.feeRate ?? await estimateFeeRate({ speed }))
    if (!rate.isFinite() || !rate.gt(0)) throw new RangeError('Invalid fee rate')
    const amount = rate.times(txSize).div(1024).dp(0, BigNumber.ROUND_HALF_EVEN)
    const fee = BigNumber.maximum(size.DUST_SAT, amount)
    return (inSatoshis ? fee : fee.times(1e-8)).toString()
  }

  return { calculateTxSize, estimateFeeRate, estimateFeeValue }
}
