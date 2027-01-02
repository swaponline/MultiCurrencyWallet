import reducers from 'redux/core/reducers'
import actions from 'redux/actions'
import { getState } from 'redux/core'
import SwapApp from 'swap.app'
import Swap from 'swap.swap'
import getCoinInfo from 'common/coins/getCoinInfo'
import helpers, { constants } from 'helpers'
import Pair from 'pages/Exchange/Orders/Pair'
import config from 'helpers/externalConfig'
import { BigNumber } from 'bignumber.js'

import metamask from 'helpers/metamask'
import { getAccount, getChainId } from '@wagmi/core'
import { wagmiConfig } from 'lib/appkit'
import { sameAddress, selectWallet, WalletQuery, walletView } from 'common/domain/walletSelection'


const debug = (...args) => console.log(...args)

const getOrders = (orders) => {
  reducers.core.getOrders({ orders })
  actions.core.addCurrencyFromOrders(orders)
}

const addCurrencyFromOrders = (orders) => {
  if (config && config.isWidget) return // НЕ добавляем валюты из ордеров в режиме виджета

  // Зачем только это???
  // Если в reducers.currencies.partialItems забыли добавить?
  // Так там автоматически генерирует....
  // TODO Проверить зависимости и удалить

  const currenciesGetState = getState().currencies
  const allCurrencyies = currenciesGetState.items.map((item) => item.name.toLowerCase()) // все валюты достпуные в клиенте
  const partialCurrency = currenciesGetState.partialItems // получаем все премиальные валюты

  const sellOrderArray = orders.map((item) => item.sellCurrency.toLowerCase()) // получаем из ордерова валюты на продажу
  const buyOrderArray = orders.map((item) => item.buyCurrency.toLowerCase()) // получаем из ордерова валюты на покупку

  let sortedArray = [...sellOrderArray] // записываем sellOrderArray в массив

  // terators/generators require regenerator-runtime
  for (const sellCurrency of sellOrderArray) {
    // eslint-disable-line
    for (const buyCurrency of buyOrderArray) {
      // eslint-disable-line
      if (sellCurrency !== buyCurrency) {
        if (!sellOrderArray.includes(sellCurrency)) {
          sortedArray.push(sellCurrency.toLowerCase())
        } else if (!sellOrderArray.includes(buyCurrency)) {
          sortedArray.push(buyCurrency.toLowerCase())
        }
      }
    }
  }

  let hasUpdates = false

  sortedArray.forEach((item) => {
    // добавляем объект в дроп, еще раз проверяя, на совпадения
    if (!partialCurrency.map((item) => item.name.toLowerCase()).includes(item)) {
      if (allCurrencyies.includes(item)) {
        // не пускаю валюты не существующие в клиенте
        hasUpdates = true
        partialCurrency.push({
          name: item.toUpperCase(),
          title: item.toUpperCase(),
          icon: item.toLowerCase(),
          value: item.toLowerCase(),
        })
      }
    }
  })

  if (hasUpdates) {
    reducers.currencies.updatePartialItems(partialCurrency)
  }
}
//@ts-ignore
const getSwapById = (id) => new Swap(id, SwapApp.shared())

const getUserData = (currency) => {
  const { user } = getState()
  const targetData = user[`${currency.toLowerCase()}Data`]

  if (targetData) {
    return targetData
  }

  return {}
}

const setFilter = (filter) => {
  reducers.core.setFilter({ filter })
}

const acceptRequest = (orderId, participantPeer) => {
  //@ts-ignore: strictNullChecks
  const order = SwapApp.shared().services.orders.getByKey(orderId)
  order.acceptRequest(participantPeer)
}

const declineRequest = (orderId, participantPeer) => {
  //@ts-ignore: strictNullChecks
  const order = SwapApp.shared().services.orders.getByKey(orderId)
  order.declineRequest(participantPeer)
}

const rememberOrder = (orderId) => {
  reducers.rememberedOrders.savedOrders(orderId)
  localStorage.setItem(
    constants.localStorage.savedOrders,
    JSON.stringify(getState().rememberedOrders.savedOrders)
  )
}

const saveDeletedOrder = (orderId) => {
  reducers.rememberedOrders.deletedOrders(orderId)
  localStorage.setItem(
    constants.localStorage.deletedOrders,
    JSON.stringify(getState().rememberedOrders.deletedOrders)
  )
}

const forgetOrders = (orderId) => {
  reducers.rememberedOrders.forgetOrders(orderId)
  localStorage.setItem(
    constants.localStorage.savedOrders,
    JSON.stringify(getState().rememberedOrders.savedOrders)
  )
}

const removeOrder = (orderId) => {
  actions.feed.deleteItemToFeed(orderId)
  //@ts-ignore: strictNullChecks
  SwapApp.shared().services.orders.remove(orderId)
  actions.core.updateCore()
}

const showMyOrders = () => {
  //@ts-ignore: strictNullChecks
  SwapApp.shared().services.orders.showMyOrders()
}

const hideMyOrders = () => {
  //@ts-ignore: strictNullChecks
  SwapApp.shared().services.orders.hideMyOrders()
}

const deletedPartialCurrency = (orderId) => {
  //@ts-ignore: strictNullChecks
  const deletedOrder = SwapApp.shared().services.orders.getByKey(orderId)
  const deletedOrderSellCurrency = deletedOrder.sellCurrency
  const deletedOrderBuyCurrency = deletedOrder.buyCurrency
  //@ts-ignore: strictNullChecks
  const orders = SwapApp.shared().services.orders.items

  const deletedOrderSell = orders.filter(
    (item) => item.sellCurrency.toUpperCase() === deletedOrderSellCurrency
  )
  const deletedOrderBuy = orders.filter(
    (item) => item.buyCurrency.toUpperCase() === deletedOrderBuyCurrency
  )

  // currencies which must be all time in the drop-down
  const premiumCurrencies = [
    ...Object.keys(config.enabledEvmNetworks),
    'BTC',
    'GHOST',
    'NEXT',
    'SWAP',
  ]

  if (deletedOrderSell.length === 1 && !premiumCurrencies.includes(deletedOrderSellCurrency)) {
    reducers.currencies.deletedPartialCurrency(deletedOrderSellCurrency)
  } else if (deletedOrderBuy.length === 1 && !premiumCurrencies.includes(deletedOrderBuyCurrency)) {
    reducers.currencies.deletedPartialCurrency(deletedOrderBuyCurrency)
  }
}

//@ts-ignore: strictNullChecks
const hasHiddenOrders = () => SwapApp.shared().services.orders.hasHiddenOrders()

const sendRequest = (orderId, destination = {}, callback) => {
  //@ts-ignore
  const { address: destinationAddress } = destination

  //@ts-ignore: strictNullChecks
  const order = SwapApp.shared().services.orders.getByKey(orderId)
  const { address, reputation, reputationProof } = getUserData(order.buyCurrency)

  const requestOptions = {
    address: destinationAddress,
    participantMetadata: {
      address,
      reputation,
      reputationProof,
    },
  }

  order.sendRequest(callback, requestOptions)
}

const sendRequestForPartial = (orderId, newValues, destination = {}, callback) => {
  //@ts-ignore
  const { address: destinationAddress } = destination

  //@ts-ignore: strictNullChecks
  const order = SwapApp.shared().services.orders.getByKey(orderId)

  const { address, reputation, reputationProof } = getUserData(order.buyCurrency)

  const requestOptions = {
    address: destinationAddress,
    participantMetadata: {
      address,
      reputation,
      reputationProof,
    },
  }

  order.sendRequestForPartial(
    newValues,
    requestOptions,
    (newOrder, isAccepted) => {
      console.log('newOrder', newOrder)
      console.log('isAccepted', isAccepted)

      callback(newOrder, isAccepted)
    },
    (oldOrder, newOrder) => {
      //@ts-ignore: strictNullChecks
      const oldPrice = Pair.fromOrder(oldOrder).price
      //@ts-ignore: strictNullChecks
      const newPrice = Pair.fromOrder(newOrder).price

      console.log('prices', oldPrice.toString(), newPrice.toString())
      // | new - old | / old < 5%
      return newPrice.minus(oldPrice).abs().div(oldPrice).isLessThanOrEqualTo(0.05)
    }
  )
}

const createOrder = (data, isPartial = false) => {
  //@ts-ignore: strictNullChecks
  const order = SwapApp.shared().services.orders.create(data)

  if (!order) return

  if (!isPartial) {
    return order
  }

  actions.core.setupPartialOrder(order)
  return order
}

const setupPartialOrder = (order) => {
  const pairData = Pair.fromOrder(order)

  if (!pairData || !pairData.price) {
    return
  }

  const { price } = pairData

  order.setRequestHandlerForPartial('sellAmount', ({ sellAmount }, oldOrder) => {
    const oldPair = Pair.fromOrder(oldOrder)
    debug('oldPair', oldPair)

    // if BID, then
    // price == buyAmount / sellAmount

    //@ts-ignore: strictNullChecks
    const buyAmount = oldPair.isBid() ? sellAmount.div(price) : sellAmount.times(price)

    debug('newBuyAmount', buyAmount)

    const newOrder = { sellAmount, buyAmount }
    debug('newOrder', newOrder)

    return newOrder
  })

  order.setRequestHandlerForPartial('buyAmount', ({ buyAmount }, oldOrder) => {
    const oldPair = Pair.fromOrder(oldOrder)
    debug('oldPair', oldPair)

    // BUY [main] = SELL [base] CURRENCY
    // price = [main]/[base] = [buy]/[sell]

    // BUY 10 ETH = SELL 1 BTC
    // price = 10 = buyAmount / sellAmount
    // newSellAmount = buyAmount / price

    //@ts-ignore: strictNullChecks
    const sellAmount = oldPair.isBid() ? buyAmount.times(price) : buyAmount.div(price)

    debug('newSellAmount', sellAmount)

    const newOrder = { sellAmount, buyAmount }
    debug('newOrder', newOrder)

    return newOrder
  })
}

const initPartialOrders = () => {
  //@ts-ignore: strictNullChecks
  SwapApp.shared().services.orders.items.forEach((order) => {
    if (order && order.isMy && order.isPartial) {
      actions.core.setupPartialOrder(order)
    }
  })
}

const requestToPeer = (event, peer, data, callback) => {
  //@ts-ignore: strictNullChecks
  SwapApp.shared().services.orders.requestToPeer(event, peer, data, callback)
}

const updateCore = () => {
  SwapApp.onInit(() => {
    //@ts-ignore: strictNullChecks
    const orders = SwapApp.shared().services.orders.items

    getOrders(orders)

    actions.feed.getFeedDataFromOrder(orders)
  })
}

const getSwapHistory = () => {
  //@ts-ignore: strictNullChecks
  const swapId = JSON.parse(localStorage.getItem('swapId'))

  if (swapId === null || swapId.length === 0) {
    return
  }

  const historySwap = swapId.map((item) => getInformationAboutSwap(item))

  reducers.history.setSwapHistory(historySwap)
}

const getInformationAboutSwap = (swapId) => {
  if (swapId.length > 0 && typeof swapId === 'string') {
    return {
      //@ts-ignore: strictNullChecks
      ...SwapApp.shared().env.storage.getItem(`swap.${swapId}`),
      //@ts-ignore: strictNullChecks
      ...SwapApp.shared().env.storage.getItem(`flow.${swapId}`),
    }
  }
}

const getHiddenCoins = () => getState().core.hiddenCoinsList || []

const markCoinAsHidden = (coin, doBackup = false) => {
  let list = getState().core.hiddenCoinsList || []
  if (!list.includes(coin)) {
    reducers.core.markCoinAsHidden(coin)
    localStorage.setItem(
      constants.localStorage.hiddenCoinsList,
      JSON.stringify(getState().core.hiddenCoinsList)
    )

    if (doBackup) {
      actions.backupManager.serverBackup()
    }
  }
}

const markCoinAsVisible = (coin, doBackup = false) => {
  const { hiddenCoinsList } = constants.localStorage

  const findedCoin = JSON.parse(localStorage.getItem(hiddenCoinsList) || '[]').find(
    (el) => {
      if (el.includes(':')) {
        const [elCoin, elAddress] = el.split(':')
        return elCoin === coin
      }
    }
  )

  reducers.core.markCoinAsVisible(findedCoin || coin)
  localStorage.setItem(hiddenCoinsList, JSON.stringify(getState().core.hiddenCoinsList))

  if (doBackup) {
    actions.backupManager.serverBackup()
  }
}

const getWallet = (query: WalletQuery) => selectWallet(getWallets({ withInternal: true }), query)

const getWallets = ({ withInternal = false, withoutExternal = false } = {}) => {
  const { user } = getState()
  const { curEnabled, ui } = config.opts
  const enabled = (key: string) => !curEnabled || !!curEnabled[key.toLowerCase()]
  const connected = metamask.isEnabled() && metamask.isConnected()
  const address = connected ? getAccount(wagmiConfig).address : undefined
  const chainId = connected ? getChainId(wagmiConfig) : undefined
  const internal = !ui?.disableInternalWallet
  const showLocal = internal && (!connected || withInternal || withoutExternal)
  if (!internal && (!address || withoutExternal)) return []

  // Preserve the existing wallet order, including multisig accounts and assets not yet initialized.
  const wallets: IUniversalObj[] = []
  if (internal && enabled('btc')) {
    wallets.push(user.btcData, user.btcMultisigSMSData, user.btcMultisigUserData)
    if (user.btcMultisigPinData?.isRegistered) wallets.push(user.btcMultisigPinData)
    wallets.push(...(user.btcMultisigUserData?.wallets || []))
  }

  for (const key of ['eth', 'bnb', 'matic', 'arbeth', 'xdai', 'ftm', 'avax', 'movr', 'one', 'aureth',
    'phi_v1', 'phi', 'fkw', 'phpx', 'ame']) {
    const native = user[key + 'Data']
    if (!native?.currency || !enabled(key)) continue
    const network = config.evmNetworks[key.toUpperCase()]
    if (!withoutExternal && address && network && network.networkVersion === chainId) {
      wallets.unshift({ ...native, address, isMetamask: true, isConnected: true })
    }
    if (showLocal) wallets.push(native)
  }

  if (internal && enabled('ghost')) wallets.push(user.ghostData)
  if (internal && enabled('next')) wallets.push(user.nextData)

  for (const key of Object.keys(user.tokensData)) {
    const token = user.tokensData[key]
    const { coin, blockchain } = getCoinInfo(key)
    if (!coin || !blockchain || !enabled(blockchain) || !token?.currency) continue
    if (connected) {
      if (!address || withoutExternal || config.evmNetworks[blockchain]?.networkVersion !== chainId ||
          !token.isMetamask || !token.isConnected || !sameAddress(token.address, address)) continue
    } else if (token.isMetamask) continue
    wallets.push(token)
  }

  // This list also backs window.getWallets. Project every store record, including
  // nested multisig entries, onto the public display fields before returning it.
  const rows: IUniversalObj[] = wallets.filter(wallet => wallet?.currency).map(walletView)
  if (!config.isWidget || !window.widgetEvmLikeTokens?.length) return rows

  const pinned = new Set(window.widgetEvmLikeTokens
    .filter(token => token?.standard && token.name)
    .map(token => token.standard.toLowerCase() + ':' + token.name.toLowerCase()))
  const rank = wallet => wallet.isMetamask && !wallet.isToken ? 0 :
    pinned.has(wallet.standard + ':' + wallet.name) ? 1 : 2
  return rows.sort((a, b) => rank(a) - rank(b))
}

window.getWallets = getWallets
window.getWallet = getWallet


const readWalletBalance = async (wallet): Promise<number> => {
  if (!wallet?.address || !wallet.currency) throw new Error('Missing wallet')
  const key = wallet.isToken ? wallet.standard : helpers.getCurrencyKey(wallet.currency.toLowerCase(), true)
  const provider = actions[key]
  if (typeof provider?.fetchBalance !== 'function') throw new Error('Missing balance provider')
  const value = wallet.isToken
    ? await provider.fetchBalance(wallet.address, wallet.contractAddress, wallet.decimals)
    : await provider.fetchBalance(wallet.address)
  const balance = new BigNumber(value).toNumber()
  if (!Number.isFinite(balance) || balance < 0) throw new Error('Invalid balance')
  return balance
}

// Existing display-only callers expect zero when a provider is unavailable.
const fetchWalletBalance = async (wallet): Promise<number> => {
  try {
    return await readWalletBalance(wallet)
  } catch {
    return 0
  }
}

const rememberSwap = (swap) => {
  //@ts-ignore: strictNullChecks
  let swapsIds = JSON.parse(localStorage.getItem('swapId'))

  if (swapsIds === null || swapsIds.length === 0) {
      swapsIds = []
  }
  if (!swapsIds.includes(swap.id)) {
    swapsIds.push(swap.id)
  }
  localStorage.setItem('swapId', JSON.stringify(swapsIds))
}


export default {
  rememberOrder,
  forgetOrders,
  getSwapById,
  getOrders,
  setFilter,
  createOrder,
  getSwapHistory,
  updateCore,
  sendRequest,
  sendRequestForPartial,
  acceptRequest,
  declineRequest,
  removeOrder,
  markCoinAsHidden,
  markCoinAsVisible,
  requestToPeer,
  getInformationAboutSwap,
  saveDeletedOrder,
  hideMyOrders,
  showMyOrders,
  hasHiddenOrders,
  setupPartialOrder,
  initPartialOrders,
  deletedPartialCurrency,
  addCurrencyFromOrders,
  getWallets,
  getWallet,
  getHiddenCoins,
  readWalletBalance,
  fetchWalletBalance,
  rememberSwap,
}
