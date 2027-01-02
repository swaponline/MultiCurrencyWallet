import size from './transactionSizes'

type Counts = Readonly<Record<string, number>>

// Script weights are in weight units. Shared by BTC, GHOST and NEXT estimates.
const inputs: Counts = {
  'MULTISIG-P2SH': size.MULTISIG_P2SH_IN_SIZE * 4,
  'MULTISIG-P2WSH': size.MULTISIG_P2WSH_IN_SIZE + 41 * 4,
  'MULTISIG-P2SH-P2WSH': size.MULTISIG_P2SH_P2WSH_IN_SIZE + 76 * 4,
  'P2PKH': size.P2PKH_IN_SIZE * 4,
  'P2WPKH': size.P2WPKH_IN_SIZE + 41 * 4,
  'P2SH-P2WPKH': size.P2SH_P2WPKH_IN_SIZE + 64 * 4,
}

const outputs: Counts = {
  P2SH: size.P2SH_OUT_SIZE * 4,
  P2PKH: size.P2PKH_OUT_SIZE * 4,
  P2WPKH: size.P2WPKH_OUT_SIZE * 4,
  P2WSH: size.P2WSH_OUT_SIZE * 4,
}

function checkCount(n: number) {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError('value out of range')
}

function varIntLength(n: number) {
  checkCount(n)
  if (n < 0xfd) return 1
  if (n <= 0xffff) return 3
  return n <= 0xffffffff ? 5 : 9
}

function inputWeight(key: string) {
  if (!key.startsWith('MULTISIG')) return inputs[key]
  const [type, counts, extra] = key.split(':')
  if (!counts || extra !== undefined || !/^\d+-\d+$/.test(counts)) throw new Error(`invalid input: ${key}`)
  const [required, total] = counts.split('-').map(Number)
  if (!Number.isSafeInteger(required) || !Number.isSafeInteger(total) || required < 1 || required > total) {
    throw new RangeError('Invalid multisig threshold')
  }
  const multiplier = type === 'MULTISIG-P2SH' ? 4 : 1
  const weight = inputs[type] + (73 * required + 34 * total) * multiplier
  if (!Number.isSafeInteger(weight)) throw new RangeError('Invalid multisig weight')
  return weight
}

export function getByteCount(inputCounts: Counts, outputCounts: Counts): number {
  let totalWeight = 8 * 4
  let inputCount = 0
  let outputCount = 0
  let hasWitness = false
  for (const [type, n] of Object.entries(inputCounts)) {
    checkCount(n)
    const weight = inputWeight(type)
    if (!Number.isFinite(weight)) throw new Error(`invalid input: ${type}`)
    totalWeight += weight * n
    inputCount += n
    if (type.includes('W')) hasWitness = true
  }
  for (const [type, n] of Object.entries(outputCounts)) {
    checkCount(n)
    const weight = outputs[type]
    if (!Number.isFinite(weight)) throw new Error(`invalid output: ${type}`)
    totalWeight += weight * n
    outputCount += n
  }
  if (hasWitness) totalWeight += 2
  totalWeight += (varIntLength(inputCount) + varIntLength(outputCount)) * 4
  checkCount(totalWeight)
  return Math.ceil(totalWeight / 4)
}

// The existing send and swap estimates adjust the fixed overhead by the
// difference between the input and output counts. Keep one formula for all three coins.
export function estimateUtxoBytes(txIn: number, txOut: number, inputSize: number) {
  checkCount(txIn)
  checkCount(txOut)
  if (!Number.isSafeInteger(inputSize) || inputSize <= 0) throw new RangeError('Invalid input size')
  const bytes = txIn * (inputSize + 1) + txOut * (size.P2PKH_OUT_SIZE - 1) + size.TX_SIZE
  checkCount(bytes)
  return bytes
}

type MultisigSize = {
  method: 'send_multisig' | 'send_2fa'
  txIn?: number
  recipient: string
  admin?: string
}

export function getBtcMultisigSize({ method, txIn, recipient, admin }: MultisigSize) {
  const changeAndPayments: Record<string, number> = { P2SH: 1 }
  for (const type of [recipient, admin]) {
    if (type !== undefined) changeAndPayments[type] = (changeAndPayments[type] ?? 0) + 1
  }
  if (method === 'send_multisig') {
    return getByteCount({ 'MULTISIG-P2SH:2-2': 1 }, changeAndPayments)
  }
  if (txIn === undefined) throw new RangeError('Missing input count for a two-factor transfer')
  return getByteCount({ 'MULTISIG-P2SH:2-3': txIn }, changeAndPayments)
}

type CoinSize = {
  method: string
  txIn: number
  txOut: number
  defaultSize?: number
  hasAdminFee: boolean
}

// GHOST and NEXT use a different input estimate from BTC for both multisig modes.
export function getGhostNextTxSize({ method, txIn, txOut, defaultSize, hasAdminFee }: CoinSize) {
  if (!Number.isSafeInteger(txOut) || txOut < 1) throw new RangeError('Invalid output count')
  if (method === 'send_multisig' || method === 'send_2fa') {
    const script = method === 'send_multisig' ? 'MULTISIG-P2SH-P2WSH:2-2' : 'MULTISIG-P2SH-P2WSH:2-3'
    const bytes = getByteCount({ [script]: 1 }, { P2PKH: hasAdminFee ? 3 : 2 })
    return estimateUtxoBytes(txIn, txOut, bytes)
  }
  if (txIn === 0) {
    if (!defaultSize || !Number.isSafeInteger(defaultSize) || defaultSize < 0) {
      throw new Error(`No default transaction size for ${method}`)
    }
    return defaultSize
  }
  return estimateUtxoBytes(txIn, txOut, size.P2PKH_IN_SIZE)
}
