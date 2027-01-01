import config from 'app-config'
import TOKEN_STANDARDS from 'helpers/constants/TOKEN_STANDARDS'
import { COIN_DATA, COIN_MODEL } from 'swap.app/constants/COINS'
import getCoinInfo from 'common/coins/getCoinInfo'

export default function isConfiguredToken({ name }: { name: string }): boolean {
  const {
    coin: coinName,
    blockchain,
  } = getCoinInfo(name)

  if (!blockchain) return false

  const isUTXOModel = COIN_DATA[name.toUpperCase()] && COIN_DATA[name.toUpperCase()].model === COIN_MODEL.UTXO
  if (isUTXOModel) return false

  for (const prop in TOKEN_STANDARDS) {
    const standard = TOKEN_STANDARDS[prop].standard

    if (!config[standard]) continue

    const baseCurrency = TOKEN_STANDARDS[prop].currency
    const lowerName = coinName.toLowerCase()

    if (
      Object.keys(config[standard])?.includes(lowerName) &&
      name.toLowerCase().startsWith(`{${baseCurrency}}`)
    ) {
      return true
    }
  }

  return false
}
