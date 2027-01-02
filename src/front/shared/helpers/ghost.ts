import { walletFees } from './utxoFees'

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

const { calculateTxSize, estimateFeeRate, estimateFeeValue } = walletFees('ghost')

export default {
  calculateTxSize,
  estimateFeeRate,
  estimateFeeValue,
  network: process.env.MAINNET ? networks.mainnet : networks.testnet,
  networks,
}
