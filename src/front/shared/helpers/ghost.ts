import { getState } from 'redux/core'
import actions from 'redux/actions'
import config from './externalConfig'
import DEFAULT_CURRENCY_PARAMETERS from 'common/helpers/constants/DEFAULT_CURRENCY_PARAMETERS'
import { getGhostNextTxSize } from 'common/domain/utxoSize'
import request from 'common/utils/request'
import BigNumber from 'bignumber.js'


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


const hasAdminFee = (
  config
    && config.opts
    && config.opts.fee
    && config.opts.fee.ghost
    && config.opts.fee.ghost.fee
) ? config.opts.fee.ghost : false

const network = process.env.MAINNET
  ? networks.mainnet
  : networks.testnet

const DUST = 546 // description in ./btc.ts

type SizeOptions = {
  method?: string
  unspents?: readonly unknown[]
  address?: string
  txOut?: number
  fixed?: boolean | string
}

const calculateTxSize = async ({ unspents, address, txOut = 2, method = 'send', fixed }: SizeOptions = {}) => {
  const defaultSize = DEFAULT_CURRENCY_PARAMETERS.ghost.size[method]
  if (fixed) {
    if (!defaultSize) throw new Error(`No fixed transaction size for ${method}`)
    return defaultSize
  }
  const inputs = unspents ?? await actions.ghost.fetchUnspents(address)
  if (!Array.isArray(inputs)) throw new TypeError('Invalid unspent outputs')
  return getGhostNextTxSize({ method, txIn: inputs.length, txOut, defaultSize, hasAdminFee: Boolean(hasAdminFee) })
}

type EstimateFeeValueOptions = {
  method?: string
  speed: 'fast' | 'normal' | 'slow'
  feeRate?: number
  inSatoshis?: boolean
  address?: string
  txSize?: number
  fixed?: string
}

const estimateFeeValue = async (options: EstimateFeeValueOptions) => {
  let { feeRate, inSatoshis, speed, address, txSize, fixed, method } = options
  const {
    user: {
      ghostData,
      ghostMultisigSMSData,
      ghostMultisigUserData,
    },
  } = getState()

  const txOut = hasAdminFee
    ? method === 'send'
      ? 3
      : 2
    : 2

  if (!address) {
    address = ghostData.address
    //@ts-ignore
    if (method === 'send_2fa') address = ghostMultisigSMS
    if (method === 'send_multisig') address = ghostMultisigUserData.address
  }

  txSize = txSize || await calculateTxSize({ address, fixed, method, txOut })
  feeRate = feeRate || await estimateFeeRate({ speed })

  const calculatedFeeValue = BigNumber.maximum(
    DUST,
    //@ts-ignore: strictNullChecks
    new BigNumber(feeRate)
      //@ts-ignore: strictNullChecks
      .multipliedBy(txSize)
      .div(1024) // divide by one kilobyte
      .dp(0, BigNumber.ROUND_HALF_EVEN),
  )

  const finalFeeValue = inSatoshis
    ? calculatedFeeValue.toString()
    : calculatedFeeValue.multipliedBy(1e-8).toString()

  console.log(`Ghost withdraw fee speed(${speed}) method (${method}) ${finalFeeValue}`)
  return finalFeeValue
}

const estimateFeeRate = async ({ speed = 'fast' } = {}) => {
  const link = config.feeRates.ghost
  const defaultRate = DEFAULT_CURRENCY_PARAMETERS.ghost.rate

  if (!link) {
    return defaultRate[speed]
  }

  let apiResult

  try {
    apiResult = await request.get(link, { cacheResponse: 60000 })
  } catch (err) {
    console.error(`EstimateFeeRate: ${err.message}`)
    return defaultRate[speed]
  }

  const apiSpeeds = {
    slow: 'low_fee_per_kb',
    normal: 'medium_fee_per_kb',
    fast: 'high_fee_per_kb',
  }

  const apiSpeed = apiSpeeds[speed] || apiSpeeds.normal
  const apiRate = new BigNumber(apiResult[apiSpeed])

  return apiRate.isGreaterThanOrEqualTo(DUST)
    ? apiRate.toString()
    : defaultRate[speed]
}

export default {
  calculateTxSize,
  estimateFeeValue,
  estimateFeeRate,
  network,
  networks,
}
