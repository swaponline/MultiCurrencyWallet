import { walletFees } from './utxoFees'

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

export default {
  ...walletFees('next'),
  network: networks.mainnet,
  networks,
}
