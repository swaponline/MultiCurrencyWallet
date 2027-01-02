import { createUtxoFees } from 'common/domain/utxoFees'
import defaults from 'common/helpers/constants/DEFAULT_CURRENCY_PARAMETERS'
import actions from 'redux/actions'
import config from './externalConfig'
import { fetchFeeRates, walletAddress } from './utxoFees'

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

const { calculateTxSize, estimateFeeRate, estimateFeeValue } = createUtxoFees({
  sizes: defaults.next.size,
  rates: defaults.next.rate,
  hasAdminFee: Boolean(config.opts?.fee?.next?.fee),
  address: method => walletAddress('next', method),
  unspents: address => actions.next.fetchUnspents(address),
  remoteRates: () => fetchFeeRates(config.feeRates?.next),
})

export default {
  calculateTxSize,
  estimateFeeRate,
  estimateFeeValue,
  network: networks.mainnet,
  networks,
}
