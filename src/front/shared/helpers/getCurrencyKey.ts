import { getCurrencyKey } from 'common/coins/getCurrencyKey'
import isConfiguredToken from './isConfiguredToken'

const isToken = (name: string) => isConfiguredToken({ name })

export default (currency: string, returnToken = false) => getCurrencyKey(currency, returnToken, isToken)
