import moment from 'moment'
import {
  LimitOrderBuilder,
  LimitOrderProtocolFacade,
  Web3ProviderConnector,
  PrivateKeyProviderConnector,
  LimitOrderPredicateBuilder,
  LimitOrderPredicateCallData,
} from '@1inch/limit-order-protocol'
import utils from 'common/utils'
import { sameAddress } from 'common/domain/walletSelection'
import { needsApproval } from 'common/domain/tokenAllowance'
import { limitFill } from 'common/domain/limitFill'
import { isSuccessfulReceipt } from 'common/domain/transactionReceipt'
import erc20Like from 'helpers/erc20Like'
import { apiLooper, externalConfig, metamask, feedback, quickswap } from 'helpers'
import { getState } from 'redux/core'
import actions from 'redux/actions'
import reducers from 'redux/core/reducers'

const reportError = (part, error) => {
  feedback.actions.failed(`1inch - part: ${part}, error message - ${error?.message || 'Unknown error'}`)

  console.group('%c 1inch', 'color: red')
  console.log(error)
  console.groupEnd()
}

const filterCurrencies = (params) => {
  const { currencies: activeCurrencies } = quickswap.filterCurrencies(params)
  const { oneinch } = getState()
  const oneinchChainIds = Object.keys(oneinch.blockchains).map(Number)

  return {
    currencies: activeCurrencies.filter(({ blockchain }) => {
      const chainId = externalConfig.evmNetworks[blockchain]?.networkVersion
      return !!chainId && !!oneinch.blockchains[chainId] && !!externalConfig.limitOrder?.[blockchain.toLowerCase()]
    }),
    wrongNetwork: quickswap.isWrongNetwork(oneinchChainIds),
  }
}

const fetchSpenderContractAddress = async (params): Promise<string | false> => {
  const { chainId } = params

  try {
    const data: any = await apiLooper.get('oneinch', `/${chainId}/approve/spender`)

    return data.address
  } catch (error) {
    reportError('spender contract fetching', error)

    return false
  }
}

const getWeb3Connector = (baseCurrency, owner) => {
  let web3 = metamask.getWeb3()
  let connector

  if (!web3) {
    const privateKey = actions[baseCurrency].getPrivateKeyByAddress(owner)

    web3 = actions[baseCurrency].getCurrentWeb3()
    connector = new PrivateKeyProviderConnector(privateKey.replace('0x', ''), web3 as any)
  } else {
    connector = new Web3ProviderConnector(web3)
  }

  return connector
}

const createLimitOrder = async (params) => {
  const {
    chainId,
    baseCurrency,
    makerAddress,
    makerAssetAddress,
    makerAssetDecimals,
    takerAssetAddress,
    takerAssetDecimals,
    makerAmount,
    takerAmount,
  } = params

  const contractAddress = externalConfig.limitOrder[baseCurrency]
  const connector = getWeb3Connector(baseCurrency, makerAddress)
  const builder = new LimitOrderBuilder(contractAddress, chainId, connector)
  const protocolFacade = new LimitOrderProtocolFacade(contractAddress, connector)
  const predicateBuilder = new LimitOrderPredicateBuilder(protocolFacade)

  const { and, timestampBelow, nonceEquals } = predicateBuilder

  const makerNonce = await protocolFacade.nonce(contractAddress)

  const orderPredicate: LimitOrderPredicateCallData = and(
    // a created, but not approved limit order is valid only for 1 minute
    timestampBelow(utils.getUnixTimeStamp() + 60_000),
    nonceEquals(makerAddress, makerNonce)
  )

  const makerUnitAmount = utils.amount.formatWithDecimals(makerAmount, makerAssetDecimals)
  const takerUnitAmount = utils.amount.formatWithDecimals(takerAmount, takerAssetDecimals)

  const order = builder.buildLimitOrder({
    makerAssetAddress,
    takerAssetAddress,
    makerAddress,
    makerAmount: makerUnitAmount,
    takerAmount: takerUnitAmount,
    predicate: orderPredicate,
  })

  const orderTypedData = builder.buildLimitOrderTypedData(order)
  const orderHash = builder.buildLimitOrderHash(orderTypedData)
  const signature = await builder.buildOrderSignature(makerAddress, orderTypedData)

  return sendLimitOrder({
    chainId,
    order,
    orderHash,
    makerAmount: makerUnitAmount,
    takerAmount: takerUnitAmount,
    makerAddress,
    signature,
  })
}

const sendLimitOrder = async (params) => {
  const { chainId, order, orderHash, makerAmount, takerAmount, makerAddress, signature } = params
  const createDateTime = moment().toISOString()

  return await apiLooper.post('limitOrders', `/${chainId}/limit-order`, {
    body: {
      createDateTime,
      data: {
        getMakerAmount: order.getMakerAmount,
        getTakerAmount: order.getTakerAmount,
        interaction: order.interaction,
        makerAsset: order.makerAsset,
        makerAssetData: order.makerAssetData,
        permit: order.permit,
        predicate: order.predicate,
        salt: order.salt,
        takerAsset: order.takerAsset,
        takerAssetData: order.takerAssetData,
      },
      orderHash,
      makerAmount,
      takerAmount,
      orderMaker: makerAddress,
      remainingMakerAmount: makerAmount,
      signature,
    },
    reportErrors: (error) => {
      reportError('send a limit order', error)

      return true
    },
  })
}

const getOrderAccount = (baseCurrency: string, chainId: number | string) => {
  const protocol = externalConfig.limitOrder?.[baseCurrency]
  const network = externalConfig.evmNetworks[baseCurrency.toUpperCase()]
  const connected = metamask.isConnected()
  if (!protocol || !network || Number(network.networkVersion) !== Number(chainId) ||
      (connected && metamask.getChainId() !== Number(chainId))) return

  const owner = connected ? metamask.getAddress() : getState().user[baseCurrency + 'Data']?.address
  if (owner) return { owner, protocol, connected }
}

const fillLimitOrder = async (params) => {
  const { order, chainId, name, from, baseCurrency, standard, takerDecimals, amountToBeFilled } = params

  try {
    const account = getOrderAccount(baseCurrency, chainId)
    if (!account || !sameAddress(from, account.owner) || !order?.data ||
        typeof order.signature !== 'string' || !order.signature.trim()) return false

    const { owner, protocol, connected } = account
    const { signature } = order
    const data = { ...order.data }
    const contract = data.takerAsset
    const currentQuote = () => {
      const current = getOrderAccount(baseCurrency, chainId)
      if (!current || current.connected !== connected || !sameAddress(owner, current.owner) ||
          !sameAddress(protocol, current.protocol) || order.signature !== signature ||
          !sameAddress(contract, order.data.takerAsset)) return
      const wallet = actions.core.getWallet({ address: owner, currency: name, connected })
      if (!wallet || wallet.tokenKey !== name || wallet.standard !== standard ||
          wallet.baseCurrency?.toLowerCase() !== baseCurrency || wallet.decimals !== takerDecimals ||
          !!wallet.isMetamask !== connected || !sameAddress(wallet.address, owner) ||
          !sameAddress(wallet.contractAddress, contract)) return
      return limitFill(order, takerDecimals, wallet.balance)?.quote(amountToBeFilled)
    }

    const quote = currentQuote()
    if (!quote) return false
    const unchanged = () => {
      const next = currentQuote()
      return next?.takerUnits === quote.takerUnits && next.makerUnits === quote.makerUnits
    }
    const allowance = await erc20Like[standard].readAllowance({
      spender: protocol, contract, decimals: takerDecimals, owner,
    })
    if (!unchanged()) return false

    if (needsApproval(allowance, quote.amount)) {
      const hash = await actions[standard].approve({ from: owner, name, to: protocol, amount: quote.amount })
      if (typeof hash !== 'string' || !hash.trim() || !unchanged()) return false
    }

    const connector = new Web3ProviderConnector(actions[baseCurrency].getCurrentWeb3())
    const facade = new LimitOrderProtocolFacade(protocol, connector)
    const receipt = await actions[baseCurrency].send({
      from: owner,
      to: protocol,
      data: facade.fillLimitOrder(data, signature, '0', quote.takerUnits, quote.makerUnits),
      amount: 0,
      gasLimit: 150_000,
      waitReceipt: true,
    })
    return isSuccessfulReceipt(receipt) ? receipt : false
  } catch (error) {
    reportError('fill a limit order', error)
    return false
  }
}

const cancelLimitOrder = async ({ chainId, baseCurrency, order }) => {
  try {
    const account = getOrderAccount(baseCurrency, chainId)
    if (!account || !order?.data || typeof order.signature !== 'string' || !order.signature.trim() ||
        !sameAddress(order.orderMaker, account.owner)) return false

    const { owner, protocol } = account
    const connector = new Web3ProviderConnector(actions[baseCurrency].getCurrentWeb3())
    const facade = new LimitOrderProtocolFacade(protocol, connector)
    const receipt = await actions[baseCurrency].send({
      from: owner,
      waitReceipt: true,
      to: protocol,
      data: facade.cancelLimitOrder(order.data),
      amount: 0,
    })
    if (!isSuccessfulReceipt(receipt)) return false

    reducers.oneinch.removeOrder({ chainId, signature: order.signature })
    return receipt
  } catch (error) {
    reportError('cancel a limit order', error)
    return false
  }
}

const fetchLatestLimitOrder = async (params) => {
  const { chainId, owner } = params
  try {
    const fetchedOrders: any = await apiLooper.get(
      'limitOrders',
      `/${chainId}/limit-order/address/${owner}?limit=1&sortBy=createDateTime`
    )

    const order = Array.isArray(fetchedOrders) ? fetchedOrders[0] : undefined
    if (typeof order?.signature === 'string' && order.signature) {
      reducers.oneinch.addOrder({ chainId, order })
    }
  } catch (error) {
    reportError('fetch a latest owner order', error)
  }
}

const fetchOwnerOrders = async (params) => {
  const { chainId, owner, page = 1, pageItems = 20, makerAsset = '', takerAsset = '' } = params

  const request = [
    `/${chainId}/limit-order/address/${owner}?`,
    `page=${page}&`,
    `limit=${pageItems}&`,
    `statuses=%5B1%5D&`, // only valid orders
    `sortBy=createDateTime`,
  ]

  if (takerAsset) request.push(`&takerAsset=${takerAsset.toLowerCase()}`)
  if (makerAsset) request.push(`&makerAsset=${makerAsset.toLowerCase()}`)

  try {
    const orders = await apiLooper.get('limitOrders', request.join(''))

    return orders
  } catch (error) {
    reportError('fetch an owner limit order', error)

    return []
  }
}

const fetchUserOrders = async () => {
  const { user, oneinch } = getState()

  Object.keys(oneinch.blockchains).forEach(async (chainId) => {
    const currency = oneinch.blockchains[chainId].currency.toLowerCase()
    const owner = metamask.isConnected() ? metamask.getAddress() : user[`${currency}Data`].address
    const orders = await fetchOwnerOrders({ chainId, owner })

    reducers.oneinch.addOrders({ chainId, orders })
  })
}

const fetchAllOrders = async (params) => {
  const { chainId, page = 1, pageItems = 30, takerAsset = '', makerAsset = '' } = params

  const request = [
    `/${chainId}/limit-order/all?`,
    `page=${page}&`,
    `limit=${pageItems}&`,
    `statuses=%5B1%5D&`, // only valid orders
    `sortBy=createDateTime`,
  ]

  if (takerAsset) request.push(`&takerAsset=${takerAsset.toLowerCase()}`)
  if (makerAsset) request.push(`&makerAsset=${makerAsset.toLowerCase()}`)

  try {
    const orders = await apiLooper.get('limitOrders', request.join(''))

    return orders
  } catch (error) {
    reportError('fetch all limit orders', error)

    return []
  }
}

export default {
  filterCurrencies,
  fetchSpenderContractAddress,
  createLimitOrder,
  fillLimitOrder,
  cancelLimitOrder,
  fetchLatestLimitOrder,
  fetchOwnerOrders,
  fetchUserOrders,
  fetchAllOrders,
}
