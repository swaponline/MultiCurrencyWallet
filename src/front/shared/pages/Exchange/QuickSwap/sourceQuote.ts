import BigNumber from 'bignumber.js'
import { Actions, BlockReasons } from './types'
import type { Selection } from './liquidityPair'

type Input = {
  action: Actions
  spend: string
  receive: string
  wrap: boolean
}

type Reads = {
  pair: () => Promise<Selection>
  swap: (fee: number) => Promise<unknown>
  liquidity: (address: string) => Promise<unknown>
  approveA: () => Promise<boolean>
  approveB: (amount: string) => Promise<boolean>
}

const positive = (value: string) => {
  const amount = new BigNumber(value)
  return amount.isFinite() && amount.gt(0)
}

function quoteAmount(value: unknown) {
  // Some legacy adapters return an Error as the resolved value.
  if (value instanceof Error) throw value
  if ((typeof value !== 'string' && typeof value !== 'number') || !positive(String(value))) {
    throw new Error('Invalid quoted amount')
  }
  return String(value)
}

export async function readSourceQuote(input: Input, read: Reads, current: () => boolean) {
  const { action, spend, receive, wrap } = input
  const canSpend = positive(spend)
  if (wrap) {
    return {
      currentLiquidityPair: null, uniV3PoolsByFee: [], uniV3ActivePoolFee: 0,
      needApproveA: false, needApproveB: false, blockReason: undefined,
      receivedAmount: canSpend ? spend : '',
    }
  }

  const pair = await read.pair()
  if (!current()) return
  const { currentLiquidityPair: address, uniV3ActivePoolFee: fee } = pair
  const adding = action === Actions.AddLiquidity
  let receivedAmount = ''
  if (canSpend && address) {
    if (adding) receivedAmount = quoteAmount(await read.liquidity(address))
    else if (action === Actions.Swap) receivedAmount = quoteAmount(await read.swap(fee))
  } else if (adding && !address && positive(receive)) {
    // When creating a pool the second amount is supplied by the user.
    receivedAmount = receive
  }
  if (!current()) return
  const [needApproveA, needApproveB] = await Promise.all([
    canSpend && (address || adding) ? read.approveA() : false,
    adding && receivedAmount ? read.approveB(receivedAmount) : false,
  ])
  return {
    ...pair, receivedAmount, needApproveA, needApproveB,
    blockReason: address ? undefined : BlockReasons.PairDoesNotExist,
  }
}
