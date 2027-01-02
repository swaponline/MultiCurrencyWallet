import { createCache } from 'common/helpers/cache'

const balances = createCache<number>()
const pending = new Map<string, Promise<number>>()
const timeoutMs = 30_000
const cacheSeconds = 30

export const cachedBalance = balances.get

type BalanceQuery = {
  key: string
  fetch: () => Promise<number>
  isCurrent: () => boolean
  onBalance: (amount: number) => void
  onError: () => void
}

type Network = {
  chainId: number
  walletChainId?: number
}

export function nativeBalanceKey(network: Network, currency: string, address: string) {
  return JSON.stringify([network.chainId, network.walletChainId, currency, address]).toLowerCase()
}

export function tokenBalanceKey(network: Network, token: string, address: string, contract: string, decimals: number) {
  return JSON.stringify([network.chainId, network.walletChainId, token, address, contract, decimals]).toLowerCase()
}

// Share the RPC read, but let each caller check its own wallet before publishing.
function fetchOnce(key: string, fetch: BalanceQuery['fetch']) {
  const running = pending.get(key)
  if (running) return running

  const result = fetch()
  let timer: ReturnType<typeof setTimeout>
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('Balance request timed out')), timeoutMs)
  })
  const request = Promise.race([result, timeout]).finally(() => {
    clearTimeout(timer)
    pending.delete(key)
  })
  pending.set(key, request)
  return request
}

// A response is usable only while its wallet, network and asset still match.
export async function readEvmBalance({ key, fetch, isCurrent, onBalance, onError }: BalanceQuery) {
  const cached = balances.get(key)
  let amount: number
  try {
    amount = cached === undefined ? await fetchOnce(key, fetch) : cached
    if (!Number.isFinite(amount) || amount < 0) throw new RangeError('Invalid balance')
  } catch {
    if (isCurrent()) onError()
    return
  }

  if (!isCurrent()) return
  if (cached === undefined) balances.set(key, amount, cacheSeconds)
  onBalance(amount)
  return amount
}
