import { createUtxoFees } from 'common/domain/utxoFees'
import defaults from 'common/helpers/constants/DEFAULT_CURRENCY_PARAMETERS'
import request from 'common/utils/request'
import { getState } from 'redux/core'
import actions from 'redux/actions'
import config from './externalConfig'

export function walletFees(currency: 'ghost' | 'next') {
  return createUtxoFees({
    sizes: defaults[currency].size,
    rates: defaults[currency].rate,
    hasAdminFee: Boolean(config?.opts?.fee?.[currency]?.fee),
    address: method => {
      const { user } = getState()
      if (method === 'send_2fa') return user[`${currency}MultisigSMSData`]?.address
      if (method === 'send_multisig') return user[`${currency}MultisigUserData`]?.address
      return user[`${currency}Data`]?.address
    },
    unspents: async address => {
      if (!address) throw new Error(`Missing ${currency} wallet address`)
      return actions[currency].fetchUnspents(address)
    },
    remoteRates: async () => {
      const endpoint = config.feeRates?.[currency]
      return endpoint ? request.get(endpoint, { cacheResponse: 60_000 }) : undefined
    },
  })
}
