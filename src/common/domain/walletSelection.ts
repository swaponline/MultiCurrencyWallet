export function sameAddress(a?: string, b?: string) {
  if (!a || !b) return false
  // EVM checksums may differ in case. A UTXO address must match exactly.
  return a === b || (/^0x[0-9a-f]{40}$/i.test(a) && a.toLowerCase() === b.toLowerCase())
}

// Browser consumers only need wallet identity, balances and display metadata.
// Opt new fields in explicitly so store credentials and signing functions stay private.
const walletFields = new Set([
  'address', 'addressOfMyOwnWallet', 'currency', 'fullName', 'fullTitle', 'name',
  'balance', 'unconfirmedBalance', 'isBalanceFetched', 'balanceError', 'infoAboutCurrency',
  'isMetamask', 'isConnected', 'unknownNetwork', 'isToken', 'isERC20', 'standard', 'tokenKey',
  'baseCurrency', 'blockchain', 'contractAddress', 'decimals', 'publicKey', 'publicKeys',
  'index', 'active', 'isBTC', 'isRegistered', 'isSmsProtected', 'isPinProtected', 'isUserProtected',
])

export function walletView(wallet: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(wallet).filter(([field]) => walletFields.has(field)))
}
