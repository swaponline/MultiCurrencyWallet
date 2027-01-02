import { BigNumber } from 'bignumber.js'

export const feeInNativeUnits = (gasLimit: number, gasPrice: number): number =>
  new BigNumber(gasLimit).multipliedBy(gasPrice).multipliedBy(1e-18).toNumber()

type GasPolicy = {
  price_fixed?: number
  price: { fast: number }
}

// Preserve the wallet's fixed price and minimum price rules for native coins and tokens.
export async function estimateGasPrice(policy: GasPolicy, readPrice: () => Promise<string>): Promise<number> {
  if (policy.price_fixed) return policy.price_fixed

  let response: string
  try {
    response = await readPrice()
  } catch {
    return policy.price.fast
  }

  const wei = new BigNumber(response)
  return wei.isGreaterThan(policy.price.fast) ? wei.toNumber() : policy.price.fast
}
