export function sameAddress(a?: string, b?: string) {
  if (!a || !b) return false
  // EVM checksums may differ in case. A UTXO address must match exactly.
  return a === b || (/^0x[0-9a-f]{40}$/i.test(a) && a.toLowerCase() === b.toLowerCase())
}

type PaymentWallet = {
  address?: string
  currency?: string
  contractAddress?: string
  tokenKey?: string
  decimals?: number | string
  standard?: string
  isMetamask?: boolean
  isToken?: boolean
}

// A balance refresh is allowed. Replacing the signer or the asset requires a new form.
export function samePaymentWallet(selected: PaymentWallet, current: PaymentWallet) {
  return !!selected.currency && selected.currency === current.currency &&
    sameAddress(selected.address, current.address) &&
    selected.tokenKey === current.tokenKey && selected.standard === current.standard &&
    selected.decimals === current.decimals && !!selected.isToken === !!current.isToken &&
    !!selected.isMetamask === !!current.isMetamask &&
    (selected.contractAddress === current.contractAddress ||
      sameAddress(selected.contractAddress, current.contractAddress))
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
