// Both wallet configurations currently use the same NEXT explorer.
const nextExplorer = 'https://next.swaponline.io/mainnet'

export const mainnet = {
  bitpay: ['https://api.bitcore.io/api/BTC/mainnet'],
  blockcypher: 'https://api.blockcypher.com/v1/btc/main',
  nextExplorer,
  nextExplorerCustom: nextExplorer,
}

export const testnet = {
  bitpay: ['https://api.bitcore.io/api/BTC/testnet'],
  blockcypher: 'https://api.blockcypher.com/v1/btc/test3',
  nextExplorer,
  nextExplorerCustom: nextExplorer,
}

export const getUtxoApi = (network) => network === 'MAINNET' ? mainnet : testnet
