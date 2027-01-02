type Receipt = { transactionHash?: unknown, status?: unknown }

// A broadcast hash identifies a transaction. The receipt must also report success
// before confirming a grant or starting a separate fee payment.
export function isSuccessfulReceipt(receipt?: Receipt | null) {
  if (typeof receipt?.transactionHash !== 'string' || !receipt.transactionHash.trim()) return false
  const { status } = receipt
  return status === true || status === 1 || status === '1' ||
    (typeof status === 'string' && /^0x0*1$/i.test(status))
}
