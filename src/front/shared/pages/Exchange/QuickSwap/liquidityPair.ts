import { createCache } from 'common/helpers/cache'
import { ZERO_ADDRESS } from 'common/helpers/constants/ADDRESSES'

type Pair = {
  baseCurrency: string
  chainId: number
  factoryAddress: string
  tokenA: string
  tokenB: string
}

export type Pool = { address: string, fee: number }

export type Selection = {
  currentLiquidityPair: string | null
  uniV3PoolsByFee: Pool[]
  uniV3ActivePoolFee: number
}

type Providers = {
  pair: (query: Pair) => Promise<unknown>
  pools: (query: Pair) => Promise<unknown>
}

const validAddress = (value: unknown): value is string =>
  typeof value === 'string' && /^0x[0-9a-f]{40}$/i.test(value)

function toPool(value: unknown): Pool {
  if (!value || typeof value !== 'object') throw new Error('Invalid pool response')
  const { address, fee } = value as Partial<Pool>
  if (!validAddress(address) || typeof fee !== 'number' || !Number.isSafeInteger(fee) || fee <= 0) {
    throw new Error('Invalid pool response')
  }
  return { address, fee }
}

export function createPairLookup(providers: Providers) {
  const cache = createCache<string>()

  return async (query: Pair, preferredFee?: number, current = () => true): Promise<Selection> => {
    if (preferredFee !== undefined) {
      // The selected fee may change while the token pair stays the same.
      const result = await providers.pools(query)
      if (!Array.isArray(result)) throw new Error('Invalid pool list')
      const pools = result.map(toPool).filter(pool => pool.address !== ZERO_ADDRESS)
      const selected = pools.find(pool => pool.fee === preferredFee) ?? pools[0]
      return {
        currentLiquidityPair: selected?.address ?? null,
        uniV3PoolsByFee: pools,
        uniV3ActivePoolFee: selected?.fee ?? 0,
      }
    }

    const { chainId, factoryAddress, tokenA, tokenB } = query
    const key = JSON.stringify([chainId, factoryAddress, tokenA, tokenB]).toLowerCase()
    let address = cache.get(key)
    if (!address) {
      const result = await providers.pair(query)
      if (!validAddress(result)) throw new Error('Pair lookup failed')
      address = result
      if (current()) cache.set(key, address, 15)
    }
    return {
      currentLiquidityPair: address === ZERO_ADDRESS ? null : address,
      uniV3PoolsByFee: [],
      uniV3ActivePoolFee: 0,
    }
  }
}
