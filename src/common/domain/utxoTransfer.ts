import BigNumber from 'bignumber.js'

export function toSatoshis(amount: BigNumber.Value) {
  const value = new BigNumber(amount).shiftedBy(8)
  if (!value.isInteger() || !value.gt(0) || !Number.isSafeInteger(value.toNumber())) {
    throw new RangeError('Transfer amount must be a positive whole number of satoshis')
  }
  return value.toNumber()
}

export function requireTransactionId(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{64}$/i.test(value)) {
    throw new Error('Broadcast did not return a transaction ID')
  }
  return value
}

export function isTransactionHex(value: unknown): value is string {
  return typeof value === 'string' && value.length % 2 === 0 && /^[a-f0-9]+$/i.test(value)
}

type Transaction = { getId?: () => string, txid?: string }

export function transactionId(tx: string | Transaction | undefined | null) {
  if (typeof tx === 'string') return tx
  if (typeof tx?.getId === 'function') return tx.getId()
  return typeof tx?.txid === 'string' ? tx.txid : ''
}
