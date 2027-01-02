import request from 'common/utils/request'
import { getState } from 'redux/core'

export function walletAddress(currency: 'ghost' | 'next', method?: string): string {
  const { user } = getState()
  const suffix = method === 'send_2fa' ? 'MultisigSMSData'
    : method === 'send_multisig' ? 'MultisigUserData' : 'Data'
  const address = user[currency + suffix]?.address
  if (!address) throw new Error(`Missing ${currency} wallet address`)
  return address
}

export async function fetchFeeRates(endpoint?: string) {
  return endpoint ? request.get(endpoint, { cacheResponse: 60_000 }) : undefined
}
