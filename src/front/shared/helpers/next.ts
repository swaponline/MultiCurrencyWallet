import actions from 'redux/actions'
import config from './externalConfig'
import DEFAULT_CURRENCY_PARAMETERS from 'common/helpers/constants/DEFAULT_CURRENCY_PARAMETERS'
import { getGhostNextTxSize } from 'common/domain/utxoSize'
import { estimateWalletFee, fetchFeeRate, walletAddress } from './utxoFees'
import type { FeeOptions, RateOptions, SizeOptions } from './utxoFees'

const networks = {
  mainnet: {
    messagePrefix: 'Nextcoin Signed Message:\n',
    bip32: {
      public:  0x0488B21E,
      private: 0x0488ADE4,
    },
    pubKeyHash: 75,
    scriptHash: 5,
    wif: 128,
  },
}

const hasAdminFee = Boolean(config.opts?.fee?.next?.fee)
const network = networks.mainnet

const calculateTxSize = async ({ unspents, address, txOut = 2, method = 'send', fixed }: SizeOptions = {}) => {
  const defaultSize = DEFAULT_CURRENCY_PARAMETERS.next.size[method]
  if (fixed) {
    if (!Number.isSafeInteger(defaultSize) || defaultSize <= 0) {
      throw new Error(`No fixed transaction size for ${method}`)
    }
    return defaultSize
  }
  const inputs = unspents ?? await actions.next.fetchUnspents(address || walletAddress('next', method))
  if (!Array.isArray(inputs)) throw new TypeError('Invalid unspent outputs')
  return getGhostNextTxSize({ method, txIn: inputs.length, txOut, defaultSize, hasAdminFee })
}

const estimateFeeRate = ({ speed = 'fast' }: RateOptions = {}) =>
  fetchFeeRate(config.feeRates?.next, speed, DEFAULT_CURRENCY_PARAMETERS.next.rate[speed])

const estimateFeeValue = (options: FeeOptions) =>
  estimateWalletFee(options, { hasAdminFee, calculateTxSize, estimateFeeRate })

export default {
  calculateTxSize,
  estimateFeeValue,
  estimateFeeRate,
  network,
  networks,
}
