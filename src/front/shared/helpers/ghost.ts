import actions from 'redux/actions'
import config from './externalConfig'
import DEFAULT_CURRENCY_PARAMETERS from 'common/helpers/constants/DEFAULT_CURRENCY_PARAMETERS'
import { getGhostNextTxSize } from 'common/domain/utxoSize'
import { estimateWalletFee, fetchFeeRate, walletAddress } from './utxoFees'
import type { FeeOptions, RateOptions, SizeOptions } from './utxoFees'

const networks = {
  mainnet: {
    messagePrefix: '\x18Bitcoin Signed Message:\n',
    bech32: 'gp',
    bip32: {
      public:  0x68DF7CBD,
      private: 0x8E8EA8EA,
    },
    pubKeyHash: 0x26,
    scriptHash: 0x61,
    wif: 0xA6,
  },
  testnet: {
    messagePrefix: '\x18Bitcoin Signed Message:\n',
    bech32: 'tghost',
    bip32: {
      public: 0xe1427800,
      private: 0x04889478,
    },
    pubKeyHash: 0x4B,
    scriptHash: 0x89,
    wif: 0x2e,
  }
}

const hasAdminFee = Boolean(config.opts?.fee?.ghost?.fee)
const network = process.env.MAINNET ? networks.mainnet : networks.testnet

const calculateTxSize = async ({ unspents, address, txOut = 2, method = 'send', fixed }: SizeOptions = {}) => {
  const defaultSize = DEFAULT_CURRENCY_PARAMETERS.ghost.size[method]
  if (fixed) {
    if (!Number.isSafeInteger(defaultSize) || defaultSize <= 0) {
      throw new Error(`No fixed transaction size for ${method}`)
    }
    return defaultSize
  }
  const inputs = unspents ?? await actions.ghost.fetchUnspents(address || walletAddress('ghost', method))
  if (!Array.isArray(inputs)) throw new TypeError('Invalid unspent outputs')
  return getGhostNextTxSize({ method, txIn: inputs.length, txOut, defaultSize, hasAdminFee })
}

const estimateFeeRate = ({ speed = 'fast' }: RateOptions = {}) =>
  fetchFeeRate(config.feeRates?.ghost, speed, DEFAULT_CURRENCY_PARAMETERS.ghost.rate[speed])

const estimateFeeValue = (options: FeeOptions) =>
  estimateWalletFee(options, { hasAdminFee, calculateTxSize, estimateFeeRate })

export default {
  calculateTxSize,
  estimateFeeValue,
  estimateFeeRate,
  network,
  networks,
}
