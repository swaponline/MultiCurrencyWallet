import { AddressType } from './address'

type WalletIdentity = {
  currency?: string
  address?: string
  blockchain?: string
  tokenKey?: string
  isConnected?: boolean
  isMetamask?: boolean
}

export type WalletQuery = {
  currency?: string
  address?: string
  addressType?: string
  connected?: boolean
  blockchain?: string
}

export function sameAddress(a?: string, b?: string) {
  if (!a || !b) return false
  // EVM checksums may differ in case. A UTXO address must match exactly.
  return a === b || (/^0x[0-9a-f]{40}$/i.test(a) && a.toLowerCase() === b.toLowerCase())
}

export function selectWallet<T extends WalletIdentity>(wallets: readonly T[], query: WalletQuery): T | false {
  const { address, connected, addressType } = query
  const currency = query.currency?.toLowerCase()
  if (!currency) return false
  const token = /^\{([^{}]+)\}([^{}]+)$/.exec(currency)
  const chain = query.blockchain?.toLowerCase()
  if (token && chain && token[1] !== chain) return false
  const symbol = token ? token[2] : currency
  const network = token ? token[1] : chain
  return wallets.find(wallet => {
    if (wallet.currency?.toLowerCase() !== symbol) return false
    if (network && (wallet.blockchain?.toLowerCase() !== network ||
        wallet.tokenKey?.toLowerCase() !== '{' + network + '}' + symbol)) return false
    if (wallet.isMetamask && !wallet.isConnected) return false
    if (address !== undefined && !sameAddress(address, wallet.address)) return false
    if (connected !== undefined && !!wallet.isConnected !== connected) return false
    const origin = wallet.isMetamask ? AddressType.Metamask : AddressType.Internal
    return addressType === undefined || addressType === origin
  }) || false
}

type PaymentWallet = {
  blockchain?: string
  isConnected?: boolean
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
    selected.blockchain === current.blockchain && !!selected.isConnected === !!current.isConnected &&
    selected.decimals === current.decimals && !!selected.isToken === !!current.isToken &&
    !!selected.isMetamask === !!current.isMetamask &&
    (selected.contractAddress === current.contractAddress ||
      sameAddress(selected.contractAddress, current.contractAddress))
}

// Browser consumers only need wallet identity, balances and display metadata.
// Opt new fields in explicitly so store credentials and signing functions stay private.
const walletFields = [
  'address', 'addressOfMyOwnWallet', 'currency', 'fullName', 'fullTitle', 'name',
  'balance', 'unconfirmedBalance', 'isBalanceFetched', 'balanceError',
  'isMetamask', 'isConnected', 'unknownNetwork', 'isToken', 'isERC20', 'standard', 'tokenKey',
  'baseCurrency', 'blockchain', 'contractAddress', 'decimals',
  'index', 'active', 'isBTC', 'isRegistered', 'isSmsProtected', 'isPinProtected', 'isUserProtected',
]
const quoteFields = ['price', 'price_btc', 'price_fiat', 'last_updated']

function displayValues(input: object, fields: string[]) {
  const values: Record<string, unknown> = {}
  for (const field of fields) {
    // Enumerating the input would also read unrelated getters, including credentials.
    const value: unknown = Object.getOwnPropertyDescriptor(input, field)?.value
    if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      values[field] = value
    }
  }
  return values
}

function copyPublicKey(key: unknown) {
  if (typeof key === 'string') return key
  // Buffer.slice() is a view. Typed array map keeps the byte type and copies the data.
  if (ArrayBuffer.isView(key) && 'BYTES_PER_ELEMENT' in key && key.BYTES_PER_ELEMENT === 1) {
    return (key as Uint8Array).map(byte => byte)
  }
}

export function walletView(wallet: Record<string, unknown>) {
  const view = displayValues(wallet, walletFields)
  const quote = wallet.infoAboutCurrency
  if (quote === null) view.infoAboutCurrency = null
  if (quote && typeof quote === 'object') view.infoAboutCurrency = displayValues(quote, quoteFields)
  const key = copyPublicKey(wallet.publicKey)
  if (key !== undefined) view.publicKey = key
  if (Array.isArray(wallet.publicKeys)) {
    const keys = wallet.publicKeys.map(copyPublicKey)
    if (!keys.includes(undefined)) view.publicKeys = keys
  }
  return view
}

// Login getters outlive the login operation. Capture only public data and copy mutable
// fields again for each caller, so they cannot affect later reads or signing state.
export function walletReader(wallet: Record<string, unknown>) {
  const snapshot = walletView(wallet)
  return () => walletView(snapshot)
}
