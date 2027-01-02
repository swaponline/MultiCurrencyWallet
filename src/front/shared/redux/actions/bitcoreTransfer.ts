import type BigNumber from 'bignumber.js'
import { address, payments } from 'bitcoinjs-lib'
import { isTransactionHex, requireTransactionId, toSatoshis } from 'common/domain/utxoTransfer'

export type Payment = { from: string, to: string, amount: BigNumber.Value }
type Input = { txId: string, outputIndex: number, script: string, satoshis: number }
type Adapter = {
  getPrivateKey: (from: string) => string | undefined
  fetchUnspents: (from: string) => Promise<unknown>
  serialize: (key: string, inputs: Input[], satoshis: number) => string
  broadcast: (raw: string) => Promise<unknown>
}

// Both wallets receive funds at a single public key hash. Keep the provider's
// transaction and output index, but never let it redirect change or select another script.
function spendableInputs(outputs: unknown, from: string, amount: number): Input[] {
  if (!Array.isArray(outputs) || !outputs.length) throw new Error('No spendable outputs')
  const { hash } = address.fromBase58Check(from)
  const expected = payments.p2pkh({ hash }).output?.toString('hex')
  const seen = new Set<string>()
  let total = 0
  const inputs = outputs.map(output => {
    const txId = output?.txid ?? output?.txId
    const outputIndex = output?.vout ?? output?.outputIndex
    const script = output?.scriptPubKey ?? output?.script
    const value = output?.satoshis ?? toSatoshis(output?.amount)
    const satoshis = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value
    if ((output.address != null && output.address !== from) || !isTransactionHex(script)
        || script.toLowerCase() !== expected || !isTransactionHex(txId) || txId.length !== 64
        || !Number.isInteger(outputIndex) || outputIndex < 0 || outputIndex > 0xffffffff
        || !Number.isSafeInteger(satoshis) || satoshis <= 0) {
      throw new Error('Invalid unspent output')
    }
    const id = txId.toLowerCase() + ':' + outputIndex
    if (seen.has(id)) throw new Error('Duplicate unspent output')
    seen.add(id)
    total += satoshis
    return { txId, outputIndex, script, satoshis }
  })
  if (!Number.isSafeInteger(total) || total < amount) throw new Error('Invalid or insufficient input value')
  return inputs
}

export async function sendBitcore({ from, to, amount }: Payment, adapter: Adapter) {
  function requireSender() {
    const key = from && adapter.getPrivateKey(from)
    if (!key) throw new Error('Wallet sender is unavailable')
    return key
  }

  requireSender()
  if (typeof to !== 'string' || !to) throw new Error('Missing recipient')
  const satoshis = toSatoshis(amount)
  const inputs = spendableInputs(await adapter.fetchUnspents(from), from, satoshis)
  const raw = adapter.serialize(requireSender(), inputs, satoshis)
  if (!isTransactionHex(raw)) throw new Error('Invalid serialized transaction')
  requireSender()
  return requireTransactionId(await adapter.broadcast(raw))
}
