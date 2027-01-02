import { getUtxoApi, mainnet, testnet } from 'common/coins/utxoApi'
import getCoinInfo from 'common/coins/getCoinInfo'
import { BASE_TOKEN_CURRENCY } from 'common/coins/baseTokenCurrency'
import { BASE_TOKEN_CURRENCY as coreCurrencies } from 'swap.app/constants/COINS'
import { isLegacyUtxoAddress } from 'common/domain/address'

test('web and common clients select the same endpoints', () => {
  expect(getUtxoApi('MAINNET')).toBe(mainnet)
  expect(getUtxoApi('TESTNET')).toBe(testnet)
  expect(mainnet.bitpay).not.toEqual(testnet.bitpay)
  expect(mainnet.blockcypher).not.toBe(testnet.blockcypher)
  expect(require('../../src/front/config/mainnet/api').default).toMatchObject(mainnet)
  expect(require('../../src/front/config/testnet/api').default).toMatchObject(testnet)
})

test('the swap engine and token parser share the same currency mapping', () => {
  expect(coreCurrencies).toBe(BASE_TOKEN_CURRENCY)
  expect(getCoinInfo('{bnb}usdt')).toEqual({ coin: 'USDT', blockchain: 'BNB' })
  expect(getCoinInfo('btc')).toEqual({ coin: 'BTC', blockchain: '' })
  expect(getCoinInfo('{unknown}token')).toEqual({ coin: 'TOKEN', blockchain: '' })
})

test('legacy address shape keeps both length boundaries', () => {
  expect(isLegacyUtxoAddress('a'.repeat(25))).toBe(false)
  expect(isLegacyUtxoAddress('1'.repeat(26))).toBe(true)
  expect(isLegacyUtxoAddress('Z'.repeat(35))).toBe(true)
  expect(isLegacyUtxoAddress('a'.repeat(36))).toBe(false)
  expect(isLegacyUtxoAddress('a'.repeat(30) + '-')).toBe(false)
  expect(isLegacyUtxoAddress(null)).toBe(false)
})
