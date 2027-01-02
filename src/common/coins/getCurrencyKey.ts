const bitcoinAliases = new Set(['currency', 'btc (sms-protected)', 'btc (pin-protected)', 'btc (multisig)'])

export function getCurrencyKey(currency: string, returnToken: boolean, isToken: (key: string) => boolean): string {
  const name = currency.toLowerCase()
  const key = bitcoinAliases.has(name) ? 'btc' : name
  return !returnToken && isToken(key) ? 'token' : key
}
