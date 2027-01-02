import BigNumber from 'bignumber.js'

export type LimitAsset = {
  tokenKey: string
  standard: string
  baseCurrency: string
  contractAddress: string
  address: string
  decimals: number
  balance: BigNumber.Value
}

type Draft = {
  chainId?: number
  spender?: string
  maker?: LimitAsset
  taker?: LimitAsset
  makerAmount: string
  takerAmount: string
}

function address(value?: string): value is string {
  return !!value && /^0x[0-9a-f]{40}$/i.test(value) && !/^0x0{40}$/i.test(value)
}

function validAmount(amount: string, decimals: number) {
  const value = new BigNumber(amount)
  return Number.isInteger(decimals) && decimals >= 0 && value.isFinite() && value.gt(0) &&
    (value.decimalPlaces() ?? Infinity) <= decimals
}

export function prepareLimitOrder({ chainId, spender, maker, taker, makerAmount, takerAmount }: Draft) {
  if (!chainId || !Number.isSafeInteger(chainId) || chainId < 0 || !address(spender)) return
  if (!maker || !taker || !maker.tokenKey || !maker.standard || !maker.baseCurrency || !taker.baseCurrency) return
  if (!address(maker.address) || !address(maker.contractAddress) || !address(taker.contractAddress)) return
  if (maker.contractAddress.toLowerCase() === taker.contractAddress.toLowerCase()) return
  if (maker.baseCurrency.toLowerCase() !== taker.baseCurrency.toLowerCase()) return
  if (!validAmount(makerAmount, maker.decimals) || !validAmount(takerAmount, taker.decimals)) return
  const balance = new BigNumber(maker.balance)
  if (!balance.isFinite() || balance.lt(makerAmount)) return

  const order = {
    chainId, baseCurrency: maker.baseCurrency.toLowerCase(), makerAddress: maker.address,
    makerAssetAddress: maker.contractAddress, makerAssetDecimals: maker.decimals,
    takerAssetAddress: taker.contractAddress, takerAssetDecimals: taker.decimals,
    makerAmount, takerAmount,
  }
  const allowance = {
    owner: maker.address, contract: maker.contractAddress, spender, decimals: maker.decimals,
  }
  return {
    key: JSON.stringify([order, spender, maker.tokenKey, maker.standard]),
    order, allowance, standard: maker.standard, tokenKey: maker.tokenKey,
  }
}

// A refresh may reorder the list while a cancellation waits for its receipt.
export function withoutLimitOrder<T extends { signature: string }>(orders: T[], signature: string) {
  if (!signature) return orders
  const key = signature.toLowerCase()
  const remaining = orders.filter(order => order.signature?.toLowerCase() !== key)
  return remaining.length === orders.length ? orders : remaining
}
