import React, { PureComponent, Fragment } from 'react'
import Link from 'local_modules/sw-valuelink'

import CSSModules from 'react-css-modules'
import styles from './index.scss'
import Swap from 'swap.swap'
import { connect } from 'redaction'
import actions from 'redux/actions'
import { BigNumber } from 'bignumber.js'
import { Redirect } from 'react-router-dom'
import { getState } from 'redux/core'
import reducers from 'redux/core/reducers'

import { Button } from 'components/controls'
import { FormattedMessage, injectIntl } from 'react-intl'
import { localisedUrl } from 'helpers/locale'
import config from 'helpers/externalConfig'
import swapsHelper from 'helpers/swaps'
import SwapApp from 'swap.app'

import helpers, {
  localStorage,
  getPairFees,
  constants,
  metamask,
  feedback,
  links,
} from 'helpers'
import { getAccount, watchAccount } from '@wagmi/core'
import { wagmiConfig } from 'lib/appkit'

import { AddressType, AddressRole } from 'domain/address'
import type { SwapAddress } from 'domain/swapEligibility'
import { SwapMode } from 'domain/swap'
import { selectOffer, type Offer } from 'common/domain/offers'
import Orders from './Orders/Orders'
import AtomicSwapForm, { type AtomicFormValues, type CurrencyOption } from './AtomicSwapForm'
import isConfiguredToken from 'helpers/isConfiguredToken'
import erc20Like from 'helpers/erc20Like'
import turboSwap from 'common/helpers/turboSwap'
import Promo from './Promo/Promo'
import Quote from './Quote'
import HowItWorks from './HowItWorks/HowItWorks'
import VideoAndFeatures from './VideoAndFeatures/VideoAndFeatures'

import { COIN_DATA, COIN_MODEL, COIN_TYPE } from 'swap.app/constants/COINS'
import getCoinInfo from 'common/coins/getCoinInfo'


type ExchangeProps = {
  isOnlyForm: boolean
  activeFiat: string
  intl: IUniversalObj
  match: IUniversalObj
  location: IUniversalObj
  history: IUniversalObj
  tokensData: IUniversalObj[]
  currencies: CurrencyOption[]
  allCurrencies: CurrencyOption[]
  addSelectedItems: CurrencyOption[]
  hiddenCoinsList: string[]
  decline: string[]
}

type ExchangeState = AtomicFormValues & {
  haveFiat: number
  getFiat: string
  peer: string
  wayToDeclinedOrder: string
  ordersIsOpen: boolean
  orderId?: string
  redirectToSwap: null | SwapMode
  balances: Record<string, number> | false
  directionOrders: IUniversalObj[]
  filteredOrders: Offer[]
  desclineOrders: Swap[]
}

const isWidgetBuild = config && config.isWidget
const isChromeExtention = config && config.dir === 'chrome-extension/application'
// A decline or timeout makes the peer a last resort for three minutes.
const deferredUntil = new Map<string, number>()

function deferPeer(peer: string) {
  const now = Math.floor(Date.now() / 1000)
  deferredUntil.forEach((until, id) => {
    if (until <= now) deferredUntil.delete(id)
  })
  deferredUntil.set(peer, now + 180)
}

@connect(
  ({
    currencies,
    rememberedOrders,
    core: { orders },
    user: { tokensData, activeFiat },
  }) => ({
    currencies: swapsHelper.isExchangeAllowed(currencies.partialItems),
    allCurrencies: currencies.items,
    addSelectedItems: swapsHelper.isExchangeAllowed(currencies.addPartialItems),
    orders: swapsHelper.filterIsPartial(orders),
    tokensData: [...Object.keys(tokensData).map((k) => tokensData[k])],
    decline: rememberedOrders.savedOrders,
    activeFiat,
  })
)
@CSSModules(styles, { allowMultiple: true })
class Exchange extends PureComponent<ExchangeProps, ExchangeState> {
  private _mounted = false

  static defaultProps = {
    orders: [],
  }

  timer: boolean
  fiatRates: { [key: string]: number }
  onRequestAnswer: (newOrder: IUniversalObj, isAccepted: boolean) => void
  private _unwatchAccount: (() => void) | null = null

  static getDerivedStateFromProps(props, state) {
    const { orders } = props
    const { haveCurrency, getCurrency, isTurbo } = state

    if (!orders.length) {
      return null
    }

    const directionOrders = orders.filter(order =>
      !order.isMy &&
      order.sellCurrency.toUpperCase() === getCurrency.toUpperCase() &&
      order.buyCurrency.toUpperCase() === haveCurrency.toUpperCase()
    )

    const filteredOrders = directionOrders.filter(order =>
      Boolean(order.isTurbo) === Boolean(isTurbo)
    )

    return {
      directionOrders,
      filteredOrders,
    }
  }

  constructor(props) {
    super(props)

    const {
      allCurrencies,
      intl: { locale },
      history,
      location,
      match,
    } = props

    this.fiatRates = {}
    this.onRequestAnswer = (newOrder, isAccepted) => {}

    const isRootPage = history.location.pathname === '/'
    const {
      url,
      params: { buy, sell },
    } = match || { params: { buy: 'btc', sell: '{eth}usdt' } }

    if (sell && buy && !isRootPage) {
      if (
        !allCurrencies.map((item) => item.value.toUpperCase()).includes(sell.toUpperCase()) ||
        !allCurrencies.map((item) => item.value.toUpperCase()).includes(buy.toUpperCase())
      ) {
        history.push(localisedUrl(locale, `${links.exchange}/eth-to-btc`))
      }
    }

    let haveCurrency = sell || config.opts.defaultExchangePair.sell
    let getCurrency = buy || (!isWidgetBuild ? config.opts.defaultExchangePair.buy : config.erc20token)

    const exchangeSettings = localStorage.getItem(constants.localStorage.exchangeSettings)

    if (exchangeSettings) {
      haveCurrency = exchangeSettings.atomicCurrency?.sell || haveCurrency
      getCurrency = exchangeSettings.atomicCurrency?.buy || getCurrency
    }

    if (!(buy && sell) && !props.location.hash.includes('#widget') && !isRootPage) {
      if (url !== '/wallet') {
        history.push(localisedUrl(locale, `${links.exchange}/${haveCurrency}-to-${getCurrency}`))
      }
    }

    const {
      haveType,
      fromAddress,
      getType,
      toAddress,
    } = this.getAddressesDataByCurrencies({haveCurrency, getCurrency})

    this.state = {
      isTokenSell: isConfiguredToken({ name: haveCurrency }),
      isPendingTokenApprove: false,
      hasTokenAllowance: false,
      haveCurrency,
      haveType,
      getCurrency,
      getType,
      exHaveRate: 0,
      exGetRate: 0,
      haveAmount: 0,
      getAmount: 0,
      haveFiat: 0,
      getFiat: '',
      maxAmount: 0,
      maxBuyAmount: 0,
      peer: '',
      wayToDeclinedOrder: '',
      goodRate: 0,
      directionOrders: [],
      filteredOrders: [],
      isNonOffers: false,
      isNoAnyOrders: false,
      isDeclinedOffer: false,
      isWaitForPeerAnswer: false,
      desclineOrders: [],
      pairFees: false,
      balances: false,
      haveBalance: false,
      fromAddress,
      toAddress,
      isTurbo: false,
      redirectToSwap: null,
      isPending: true,
      ordersIsOpen: false,
    }

    if (config.isWidget) {
      this.setState(() => ({
        getCurrency: config.erc20token,
      }))
    }
  }

  reportError = (error: IError, details: string = '-') => {
    feedback.exchangeForm.failed(`details(${details}) : error message(${error.message})`)

    console.group('%c Exchange', 'color: red;')
    console.error(`details(${details}) : error(${JSON.stringify(error)})`)
    console.log('%c Stack trace', 'color: brown')
    console.trace()
    console.groupEnd()

    actions.notifications.show(
      constants.notifications.ErrorNotification,
      { error: error.message }
    )
  }

  getAddressesDataByCurrencies(params) {
    const { haveCurrency, getCurrency } = params

    const haveType = this.getDefaultWalletType(haveCurrency.toUpperCase())
    const getType = this.getDefaultWalletType(getCurrency.toUpperCase())

    const fromAddress = this.makeAddressObject(haveType, haveCurrency.toUpperCase())
    const toAddress = this.makeAddressObject(getType, getCurrency.toUpperCase())

    return {
      haveType,
      fromAddress,
      getType,
      toAddress,
    }
  }

  makeAddressObject(type, currency) {
    const wallet =
      type !== AddressType.Custom
        ? actions.core.getWallet({
            currency,
            addressType: type,
          })
        : false

    switch (type) {
      case AddressType.Metamask:
        return {
          type: AddressType.Metamask,
          currency,
          value: wallet ? wallet.address : '',
        }
      case AddressType.Custom:
        return {
          type: AddressType.Custom,
          currency,
          value: ``,
        }
      default:
        return {
          type: AddressType.Internal,
          currency,
          value: wallet ? wallet.address : '',
        }
    }
  }

  getExchangeSettingsFromLocalStorage() {
    const exchangeSettings = localStorage.getItem(constants.localStorage.exchangeSettings)

    return exchangeSettings || {}
  }

  setDefaultCurrencyType(currency, type) {
    const exchangeSettings = this.getExchangeSettingsFromLocalStorage()
    const userWalletTypes = exchangeSettings.userWalletTypes || {}

    userWalletTypes[currency] = type

    const newExchangeData = {
      atomicCurrency: exchangeSettings.atomicCurrency,
      userWalletTypes,
    }

    localStorage.setItem(
      constants.localStorage.exchangeSettings,
      newExchangeData
    )
  }

  getLocalStorageWalletType = (currency) => {
    const exchangeSettings = this.getExchangeSettingsFromLocalStorage()
    const { userWalletTypes } = exchangeSettings

    if (userWalletTypes && userWalletTypes[currency.toUpperCase()]) {
      return userWalletTypes[currency.toUpperCase()]
    }

    const ticker = currency.toUpperCase()
    const isUTXOModel = COIN_DATA[ticker] && COIN_DATA[ticker].model === COIN_MODEL.UTXO
    const isWalletCreate = localStorage.getItem(constants.localStorage.isWalletCreate)

    if (isUTXOModel && isWalletCreate) {
      this.setDefaultCurrencyType(currency.toUpperCase(), AddressType.Internal)
      return AddressType.Internal
    }

    return false
  }

  getDefaultWalletType(currency) {
    const storageType = this.getLocalStorageWalletType(currency)

    if (storageType) {
      return storageType
    }

    let resultType = 'Internal'

    if (COIN_DATA[currency]) {
      if (COIN_DATA[currency].model === COIN_MODEL.UTXO) {
        resultType = AddressType.Custom
      } else if (
        COIN_DATA[currency].type === COIN_TYPE.ETH_TOKEN ||
        COIN_DATA[currency].type === COIN_TYPE.BNB_TOKEN ||
        COIN_DATA[currency].model === COIN_MODEL.AB
      ) {
        resultType = AddressType.Metamask
      }
    } else {
      console.group('Exchange > %c getDefaultWalletType', 'color: yellow;')
      console.warn(`Unknown coin ${currency}`)
      console.groupEnd()
    }

    return resultType
  }

  componentDidMount() {
    this._mounted = true

    const {
      isTokenSell,
      haveCurrency,
      getCurrency,
      haveAmount,
    } = this.state

    actions.core.updateCore()
    this.returnNeedCurrency(haveCurrency, getCurrency)
    this.checkPair()
    this.getFiatBalance()

    this.timer = true
    const timerProcess = () => {
      if (!this.timer) return
      this.setOrders()
      this.checkUrl()
      this.getCorrectDecline()
      setTimeout(timerProcess, 2000)
    }
    timerProcess()

    SwapApp.onInit(() => {
      //@ts-ignore: strictNullChecks
      SwapApp.shared().services.room.on('new orders', () => this.checkPair())
    })

    setTimeout(() => {
      if (this._mounted) {
        this.setState({
          isFullLoadingComplete: true,
        })
      }
    }, 60 * 1000) // 1 minute
    
    this.getInfoAboutCurrency()
    this.fetchPairFeesAndBalances()

    if (isTokenSell && haveAmount) {
      this.updateTokenAllowance()
    }

    this._unwatchAccount = watchAccount(wagmiConfig, {
      onChange: () => this.fetchPairFeesAndBalances(),
    })
  }

  componentDidUpdate(prevProps, prevState) {
    const { haveCurrency: prevHaveCurrency } = prevState
    const { haveCurrency, haveAmount } = this.state

    if (prevHaveCurrency !== haveCurrency) {
      const isTokenSell = isConfiguredToken({ name: haveCurrency })

      this.setState(() => ({
        isTokenSell,
      }))

      if (isTokenSell && haveAmount) {
        this.updateTokenAllowance()
      }
    }
  }

  componentDidCatch(error, info) {
    console.group('%c Exchange', 'color: red;')
    console.error(error)
    console.trace()
    console.groupEnd()
  }

  updateTokenAllowance = async () => {
    const { tokensData } = this.props
    const { haveCurrency, haveAmount } = this.state

    const tokenObj = tokensData.find(tokenObj => {
      return tokenObj.tokenKey === haveCurrency.toLowerCase()
    })

    if (tokenObj) {
      const allowance = await erc20Like[tokenObj.standard].checkAllowance({
        owner: tokenObj.address,
        spender: config.swapContract[tokenObj.standard],
        contract: tokenObj.contractAddress,
        decimals: tokenObj.decimals,
      })

      this.setState(() => ({
        hasTokenAllowance: new BigNumber(allowance).isGreaterThanOrEqualTo(haveAmount),
      }))
    }
  }

  getInfoAboutCurrency = async (): Promise<void> => {
    const { currencies } = this.props
    const currencyNames = currencies.map(({ name }) => name)

    await actions.user.getInfoAboutCurrency(currencyNames)
  }

  getBalance(currency) {
    const { balances } = this.state

    return balances && balances[currency.toUpperCase()] ? balances[currency.toUpperCase()] : 0
  }

  fetchPairFeesAndBalances = async () => {
    await this.fetchPairFees()
    await this.fetchBalances()
  }

  updateFees = () => {
    const updateCacheValue = true

    this.fetchPairFees(updateCacheValue)
  }

  fetchPairFees = async (updateCacheValue = false): Promise<void> => {
    const {
      haveCurrency: sell,
      getCurrency: buy,
    } = this.state

    this.setState(() => ({ isPending: true }))

    const pairFees = await getPairFees({
      sellCurrency: sell,
      buyCurrency: buy,
      updateCacheValue,
    })

    const buyExRate = await this.fetchFiatExRate(pairFees.buy.coin)
    const sellExRate = await this.fetchFiatExRate(pairFees.sell.coin)

    if (!this._mounted) return

    this.setState(() => ({
      isPending: false,
      pairFees: {
        ...pairFees,
        buyExRate,
        sellExRate,
      }
    }))
  }

  fetchBalances = async (): Promise<void> => {
    const {
      haveCurrency: sellCurrency,
      getCurrency: buyCurrency,
      pairFees,
    } = this.state

    if (!pairFees || !this._mounted) return

    this.setState(() => ({ isPending: true }))

    const buyWallet = actions.core.getWallet({ currency: buyCurrency })
    const sellWallet = actions.core.getWallet({ currency: sellCurrency })
    const feeBuyWallet = actions.core.getWallet({ currency: pairFees.buy.coin })
    const feeSellWallet = actions.core.getWallet({ currency: pairFees.sell.coin })

    const balances = {}
    balances[`${buyCurrency.toUpperCase()}`] = await actions.core.fetchWalletBalance(buyWallet)
    balances[`${sellCurrency.toUpperCase()}`] = await actions.core.fetchWalletBalance(sellWallet)

    if (balances[`${feeBuyWallet.currency}`] === undefined) {
      balances[`${feeBuyWallet.currency}`] = await actions.core.fetchWalletBalance(
        feeBuyWallet
      )
    }

    if (balances[`${feeSellWallet.currency}`] === undefined) {
      balances[`${feeSellWallet.currency}`] = await actions.core.fetchWalletBalance(
        feeSellWallet
      )
    }

    this.setState(() => ({
      isPending: false,
      balances,
    }))

    this.checkBalanceOnAllCurrency()
  }

  checkBalanceOnAllCurrency() {
    const { balances } = this.state

    if (Object.keys(balances).length) {
      for (let currency in balances) {
        if (balances[currency] > 0) {
          this.setState({
            haveBalance: true,
          })
          break
        }
      }
    }
  }

  componentWillUnmount() {
    this.updateExchangeSettings()
    this._mounted = false
    this.timer = false

    if (this._unwatchAccount) {
      this._unwatchAccount()
      this._unwatchAccount = null
    }
  }

  updateExchangeSettings = () => {
    const exchangeSettings = this.getExchangeSettingsFromLocalStorage()
    const { haveCurrency, getCurrency, haveType, getType } = this.state

    const newExchangeSettings = {
      ...exchangeSettings,
      userWalletTypes: {
        [haveCurrency.toUpperCase()]: haveType,
        [getCurrency.toUpperCase()]: getType,
      },
      atomicCurrency: {
        sell: haveCurrency,
        buy: getCurrency,
      },
    }

    localStorage.setItem(
      constants.localStorage.exchangeSettings,
      newExchangeSettings
    )
  }

  checkUrl = () => {
    const {
      allCurrencies,
      intl: { locale },
      history,
      match: {
        params: { buy: buyValue, sell: sellValue },
      },
    } = this.props

    if (
      sellValue && buyValue &&
      (
        !allCurrencies.map((item) => item.value.toUpperCase()).includes(sellValue.toUpperCase()) ||
        !allCurrencies.map((item) => item.value.toUpperCase()).includes(buyValue.toUpperCase())
      )
    ) {
      history.push(localisedUrl(locale, `${links.exchange}/eth-to-btc`))
    }

    const { getCurrency, haveCurrency } = this.state

    if (haveCurrency && sellValue && sellValue !== haveCurrency) {
      this.handleSetHaveValue({ value: sellValue })
    }

    if (getCurrency && sellValue && buyValue && buyValue !== getCurrency) {
      this.checkValidUrl(sellValue, buyValue)
    }
  }

  checkValidUrl = (sellValue, buyValue) => {
    const avaliablesBuyCurrency = actions.pairs.selectPairPartial(sellValue).map((el) => el.value)
    if (avaliablesBuyCurrency.includes(buyValue)) {
      return this.handleSetGetValue({ value: buyValue })
    }
    if (avaliablesBuyCurrency.includes(sellValue)) {
      const filterSameVale = avaliablesBuyCurrency.filter((el) => el !== sellValue)
      if (filterSameVale.includes('btc')) {
        this.handleSetGetValue({ value: 'btc' })
      } else {
        this.handleSetGetValue({ value: filterSameVale[0] })
      }
    }
  }

  changeUrl = (sell, buy) => {
    const {
      intl: { locale },
      isOnlyForm,
    } = this.props

    if (!this.props.location.hash.includes('#widget') && !isOnlyForm) {
      this.props.history.push(localisedUrl(locale, `${links.exchange}/${sell}-to-${buy}`))
    }
  }

  fetchFiatExRate = async (coin) => {
    const { activeFiat } = this.props

    try {
      if (this.fiatRates[coin]) {
        return this.fiatRates[coin]
      } else {
        const exRate = await actions.user.getExchangeRate(coin, activeFiat)
        this.fiatRates[coin] = exRate
        return exRate
      }
    } catch (error) {
      this.reportError(error, `Cryptonator offline: Fail fetch ${coin} exRate for fiat ${activeFiat}`)
      return 0
    }
  }

  getFiatBalance = async (): Promise<void> => {
    const { haveCurrency, getCurrency } = this.state

    const exHaveRate = await this.fetchFiatExRate(haveCurrency)
    const exGetRate = await this.fetchFiatExRate(getCurrency)
    this.setState({
      exHaveRate,
      exGetRate,
    })
  }

  createOffer = async () => {
    feedback.createOffer.started()

    const { haveCurrency, getCurrency } = this.state

    actions.modals.open(constants.modals.Offer, {
      sellCurrency: haveCurrency,
      buyCurrency: getCurrency,
    })
  }

  checkBalanceForSwapPossibility = (checkParams) => {
    const { sellCurrency, buyCurrency, amount, fromType, isSilentError } = checkParams
    const buyWallet = actions.core.getWallet({ currency: buyCurrency })
    const sellWallet = actions.core.getWallet({ currency: sellCurrency })
    const {
      coin: sellCoin,
      blockchain: sellBlockchain,
    } = getCoinInfo(sellCurrency)
    const {
      coin: buyCoin,
      blockchain: buyBlockchain,
    } = getCoinInfo(buyCurrency)
    const { pairFees, balances } = this.state
    if (!pairFees || !balances) return false

    const isUserSellToken = sellWallet.isToken
    const isUserBuyToken = buyWallet.isToken
    const sellBalance = new BigNumber(balances[sellCurrency.toUpperCase()] || 0)
    let enoughBalanceForSellAmount = false
    let enoughBalanceForFullPayment = false
    let balanceIsOk = false

    try {
      const sellFee = pairFees.sell.fee
      const buyFee = pairFees.buy.fee
      const isUTXOSell = pairFees.sell.isUTXO
      const sellBlockchainBalance = new BigNumber((isUserSellToken) ? balances[sellBlockchain] : 0)
      const buyBlockchainBalance = new BigNumber((isUserBuyToken) ? balances[buyBlockchain] : 0)

      enoughBalanceForSellAmount = sellBalance.isGreaterThanOrEqualTo(amount)

      if (isUserSellToken && enoughBalanceForSellAmount && sellBlockchainBalance.isGreaterThanOrEqualTo(sellFee)) {
        enoughBalanceForFullPayment = true
      }
      else if (isUserBuyToken && (fromType === AddressType.Custom || enoughBalanceForSellAmount) &&  buyBlockchainBalance.isGreaterThanOrEqualTo(buyFee)) {
        enoughBalanceForFullPayment = true
      }
      else if (isUTXOSell && sellBalance.isGreaterThanOrEqualTo(new BigNumber(amount).plus(sellFee)) && buyBlockchainBalance.isGreaterThanOrEqualTo(buyFee)) {
        enoughBalanceForFullPayment = true
      }
      else if (fromType === AddressType.Custom && buyBlockchainBalance.isGreaterThanOrEqualTo(buyFee)) {
        enoughBalanceForFullPayment = true
      }
      else if (sellBalance.isGreaterThanOrEqualTo(new BigNumber(amount).plus(sellFee))) {
        enoughBalanceForFullPayment = true
      }

      if (enoughBalanceForFullPayment) {
        balanceIsOk = true
      }
    } catch (error) {
      this.reportError(error, `from checkBalanceForSwapPossibility()`)
      return false
    }
    if (isSilentError) {
      return balanceIsOk
    }

    if (!balanceIsOk) {
      const { address } = actions.core.getWallet({ currency: sellCurrency })
      const {
        sell: {
          fee: sellFee,
          coin: sellCoin,
        },
        buy: {
          fee: buyFee,
          coin: buyCoin,
        },
      } = pairFees

      const alertMessage = (
        <Fragment>
          <FormattedMessage
            id="AlertOrderNonEnoughtBalance"
            defaultMessage="Please top up your balance before you start the swap"
          />
          <br />

          {!enoughBalanceForFullPayment && fromType === AddressType.Custom ? (
            <FormattedMessage
              id="NotEnoughForBuy"
              defaultMessage="You must have at least Miner commission {buyFee} {buyCoin}"
              values={{
                buyFee,
                buyCoin: this.renderCoinName(buyCoin),
              }}
            />
          ) : (
            <FormattedMessage
              id="Swap_NeedMoreAmount"
              defaultMessage="You must have at least {amount} {currency} on your balance. {br} Miner commission {sellFee} {sellCoin} and {buyFee} {buyCoin}"
              values={{
                amount,
                currency: this.renderCoinName(sellCurrency),
                sellFee,
                sellCoin: this.renderCoinName(sellCoin),
                buyFee,
                buyCoin: this.renderCoinName(buyCoin),
                br: <br />,
              }}
            />
          )}
        </Fragment>
      )

      actions.modals.open(constants.modals.AlertWindow, {
        title: (
          <FormattedMessage
            id="AlertOrderNonEnoughtBalanceTitle"
            defaultMessage="Not enough balance."
          />
        ),
        message: alertMessage,
        canClose: true,
        currency: this.renderCoinName(buyCurrency),
        address,
        actionType: 'deposit',
      })
      return false
    }
    return true
  }

  approveTheToken = async () => {
    const { haveCurrency, haveAmount, haveType, getCurrency, orderId } = this.state

    if (
      !this.checkBalanceForSwapPossibility({
        sellCurrency: haveCurrency,
        buyCurrency: getCurrency,
        amount: haveAmount,
        balance: this.getBalance(haveCurrency),
        fromType: haveType,
      })
    ) {
      return false
    }

    const isSwapExists = await this.checkSwapExists({ haveCurrency, getCurrency, orderId })

    if (isSwapExists) {
      actions.notifications.show(
        constants.notifications.ErrorNotification,
        { error: 'You have Exists Swap with order participant. Please use orderbook for start swap with this pair.' }
      )
      return false
    }

    this.setState(() => ({
      isPendingTokenApprove: true,
    }))

    const { coin: haveCurrencyName } = getCoinInfo(haveCurrency)
    const coinStandard = COIN_DATA[haveCurrency.toUpperCase()].standard.toLowerCase()

    actions[coinStandard]
      .approve({
        to: config.swapContract[coinStandard],
        name: haveCurrencyName,
        amount: haveAmount,
      })
      .then((txHash) => {
        this.updateTokenAllowance()

        actions.notifications.show(
          constants.notifications.Message,
          {message: (
            <FormattedMessage
              id="ExchangeTokenWasApproved"
              defaultMessage="Token was approved.{br}Explorer link: {txLink}"
              values={{
                txLink: (
                  <a
                    href={`${actions[coinStandard].explorerLink}/tx/${txHash}`}
                    target="_blank"
                  >
                    Transaction
                  </a>
                ),
                br: <br />,
              }}
            />
          )}
        )
      })
      .catch((error) => {
        this.reportError(error, `approve a token(${haveCurrency})`)
      })
      .finally(() => {
        this.setState(() => ({
          isPendingTokenApprove: false,
        }))
      })
  }

  initSwap = async () => {
    const { decline } = this.props

    const { haveCurrency, haveAmount, getCurrency, haveType, orderId } = this.state
    const haveTicker = haveCurrency.toUpperCase()
    const getTicker = getCurrency.toUpperCase()

    feedback.exchangeForm.requestedSwap(`${haveTicker}->${getTicker}`)

    if (
      !this.checkBalanceForSwapPossibility({
        sellCurrency: haveCurrency,
        buyCurrency: getCurrency,
        amount: haveAmount,
        balance: this.getBalance(haveCurrency),
        fromType: haveType,
      })
    ) {
      return false
    }

    const isSwapExists = await this.checkSwapExists({ haveCurrency, getCurrency, orderId })

    if (isSwapExists) {
      actions.notifications.show(
        constants.notifications.ErrorNotification,
        { error: 'You have Exists Swap with order participant. Please use orderbook for start swap with this pair.' }
      )
      return false
    }

    if (decline.length === 0) {
      this.sendRequestForPartial()
    } else {
      const declinedExistedSwapIndex = helpers.handleGoTrade.getDeclinedExistedSwapIndex({
        currency: haveCurrency,
        decline,
      })
      if (declinedExistedSwapIndex !== false) {
        this.openModalDeclineOrders(declinedExistedSwapIndex)
      } else {
        this.sendRequestForPartial()
      }
    }
  }

  checkSwapExists = async (params) => {
    const { haveCurrency, getCurrency, orderId } = params

    const sellWallet = actions.core.getWallet({ currency: haveCurrency })
    const buyWallet = actions.core.getWallet({ currency: getCurrency })
    const {
      coin: sellCoin,
      blockchain: sellBlockchain,
    } = getCoinInfo(haveCurrency.toUpperCase())
    const {
      coin: buyCoin,
      blockchain: buyBlockchain,
    } = getCoinInfo(getCurrency.toUpperCase())

    const isTokenSell = !!sellBlockchain
    const isTokenBuy = !!buyBlockchain

    const isEvmCoinSell = !isTokenSell && (COIN_DATA[haveCurrency.toUpperCase()].model === COIN_MODEL.AB)
    const isEvmCoinBuy = !isTokenBuy && (COIN_DATA[getCurrency.toUpperCase()].model === COIN_MODEL.AB)

    const actionType =
      (isTokenSell && sellWallet.standard) ||
      (isTokenBuy && buyWallet.standard) ||
      (isEvmCoinSell && sellCoin) ||
      (isEvmCoinBuy && buyCoin)

    const orderOwnerEvmCoin =
      (isTokenSell && sellBlockchain) ||
      (isTokenBuy && buyBlockchain) ||
      (isEvmCoinSell && sellCoin) ||
      (isEvmCoinBuy && buyCoin)

    if (!actionType || SwapApp === null || !orderId) return

    //@ts-ignore: strictNullChecks
    const order = SwapApp.shared().services.orders.getByKey(orderId)

    const orderOwnerEvmAddress = order.owner[orderOwnerEvmCoin.toLowerCase()].address

    const swapOwnerAddress = (isTokenSell || isEvmCoinSell) ? sellWallet.address : orderOwnerEvmAddress
    const swapParticipantAddress = (isTokenBuy || isEvmCoinBuy) ? buyWallet.address : orderOwnerEvmAddress

    return await actions[actionType.toLowerCase()].checkSwapExists({ownerAddress: swapOwnerAddress, participantAddress: swapParticipantAddress})
  }

  openModalDeclineOrders = (indexOfDecline) => {
    const declineSwap = actions.core.getSwapById(this.props.decline[indexOfDecline])

    if (declineSwap !== undefined) {
      //@ts-ignore: strictNullChecks
      actions.modals.open(constants.modals.DeclineOrdersModal, {
        declineSwap,
      })
    }
  }

  sendRequestForPartial = () => {
    const {
      peer,
      orderId,
      fromAddress,
      toAddress,
      haveAmount,
      getAmount,
      maxAmount,
      maxBuyAmount,
    } = this.state

    console.group('Exchange > sendRequestForPartial')
    console.log(`${haveAmount} FROM ${fromAddress.value}`)
    console.log(`${getAmount} TO ${toAddress.value}`)
    console.groupEnd()

    if (!String(getAmount) || !peer || !orderId || !String(haveAmount)) {
      return
    }

    const newValues = {
      sellAmount: new BigNumber(maxBuyAmount).isEqualTo(haveAmount) ? maxAmount : getAmount,
    }

    const destination = {
      address: toAddress.value,
    }

    this.setState(() => ({ isWaitForPeerAnswer: true }))

    const requestTimeoutSec = config && config.isWidgetBuild ? 60 : 30

    const requestTimeout = setTimeout(() => {
      deferPeer(peer)
      this.getLinkToDeclineSwap()
      this.setDeclinedOffer()
    }, requestTimeoutSec * 1000)

    this.onRequestAnswer = (newOrder, isAccepted) => {
      clearTimeout(requestTimeout)
      if (isAccepted) {
        this.setState(() => ({
          redirectToSwap: newOrder.isTurbo ? SwapMode.Turbo : SwapMode.Atomic,
          orderId: newOrder.id,
          isWaitForPeerAnswer: false,
        }))
      } else {
        deferPeer(peer)
        this.getLinkToDeclineSwap()
        this.setDeclinedOffer()
      }
    }

    actions.core.sendRequestForPartial(orderId, newValues, destination, this.onRequestAnswer)
  }

  getLinkToDeclineSwap = () => {
    //@ts-ignore: strictNullChecks
    const orders = SwapApp.shared().services.orders.items

    const unfinishedOrder = orders
      .filter((item) => item.isProcessing === true)
      .filter((item) => item.participant)
      .filter((item) => item.participant.peer === this.state.peer)
      .filter((item) => item.sellCurrency === this.state.getCurrency.toUpperCase())[0]

    if (!unfinishedOrder) return

    this.setState(() => ({
      wayToDeclinedOrder: `swaps/${unfinishedOrder.sellCurrency}-${unfinishedOrder.sellCurrency}/${unfinishedOrder.id}`,
    }))
  }

  returnNeedCurrency = (haveCurrency, getCurrency): void => {
    const partialItems = Object.assign(getState().currencies.partialItems)
    const partialCurrency = getState().currencies.partialItems.map((item) => item.name)
    const allCurrencies = getState().currencies.items.map((item) => item.name)
    const formCurrencies = [haveCurrency, getCurrency]
    const partialItemsArray = [...partialItems]

    formCurrencies.forEach((item) => {
      const { coin } = getCoinInfo(item)
      if (allCurrencies.includes(coin.toUpperCase())) {
        if (!partialCurrency.includes(coin.toUpperCase())) {
          partialItemsArray.push({
            name: coin.toUpperCase(),
            title: coin.toUpperCase(),
            icon: coin.toLowerCase(),
            value: coin.toLowerCase(),
            fullTitle: coin.toLowerCase(),
          })
          reducers.currencies.updatePartialItems(partialItemsArray)
        }
      } else {
        this.setState(() => ({
          haveCurrency: config && config.isWidget ? config.erc20token : 'swap',
        }))
      }
    })
  }

  setDeclinedOffer = () => {
    this.setState(() => ({
      haveAmount: 0,
      isWaitForPeerAnswer: false,
      isDeclinedOffer: true,
    }))

    setTimeout(() => {
      this.setState(() => ({
        isDeclinedOffer: false,
      }))
    }, 7 * 1000)
  }

  setNoOfferState = () => {
    this.setState(() => ({ isNonOffers: true }))
  }

  setAmountOnState = (maxAmount, getAmount, buyAmount) => {
    const { getCurrency, haveAmount } = this.state
    const {coin: getCurrencyName } = getCoinInfo(getCurrency)
    const decimalPlaces = constants.tokenDecimals[getCurrencyName.toLowerCase()]

    this.setState(() => ({
      maxAmount: Number(maxAmount),
      getAmount: new BigNumber(getAmount).dp(decimalPlaces).toNumber(),
      maxBuyAmount: buyAmount,
    }))

    return (
      new BigNumber(getAmount).isLessThanOrEqualTo(maxAmount) ||
      new BigNumber(haveAmount).isEqualTo(buyAmount)
    )
  }

  setAmount = (value): any => {
    this.setState(() => {
      return {
        haveAmount: value,
        maxAmount: 0,
      }
    }, () => {
      const { isTokenSell, haveAmount } = this.state

      if (isTokenSell && haveAmount) {
        this.updateTokenAllowance()
      }
    })
  }

  setOrders = () => {
    const { filteredOrders, haveAmount } = this.state

    if (!filteredOrders.length) {
      this.setState(() => ({
        isNonOffers: true,
        isNoAnyOrders: true,
        maxAmount: 0,
        getAmount: 0,
        maxBuyAmount: 0,
      }))
      return
    }

    const now = Math.floor(Date.now() / 1000)
    const { match, maxSell, maxReceive, maxBuy } = selectOffer(
      filteredOrders,
      haveAmount,
      peer => (deferredUntil.get(peer) || 0) > now ? 'deferred' : 'normal'
    )

    if (match) {
      this.setState({ ...match, isNonOffers: false, isNoAnyOrders: false })
    } else {
      this.setState({ isNonOffers: true, isNoAnyOrders: false, getFiat: '0.00' })
    }

    if (!this.setAmountOnState(maxSell, maxReceive, maxBuy)) {
      this.setNoOfferState()
    }
  }

  handleSetGetValue = ({ value }) => this.selectCurrency('get', value)

  handleSetHaveValue = async ({ value }) => this.selectCurrency('have', value)

  selectCurrency = (side: 'get' | 'have', value: string) => {
    const haveCurrency = side === 'have' ? value : this.state.haveCurrency
    const getCurrency = side === 'get' ? value : this.state.getCurrency
    if (haveCurrency === getCurrency) {
      this.flipCurrency()
      return
    }

    const { haveType, fromAddress, getType, toAddress } =
      this.getAddressesDataByCurrencies({ haveCurrency, getCurrency })

    this.setState(
      { haveCurrency, haveType, fromAddress, getCurrency, getType, toAddress, pairFees: false },
      () => {
        const { haveCurrency, haveType, getCurrency, getType } = this.state
        this.setDefaultCurrencyType(haveCurrency.toUpperCase(), haveType)
        this.setDefaultCurrencyType(getCurrency.toUpperCase(), getType)
        this.fetchPairFeesAndBalances()
        this.changeUrl(haveCurrency, getCurrency)
        actions.analytics.dataEvent({
          action: 'exchange-click-selector',
          label: `${haveCurrency}-to-${getCurrency}`,
        })
        if (side === 'have') this.checkPair()
      }
    )
  }

  applyAddress = (addressRole: AddressRole, addressData: SwapAddress) => {
    const { type, currency } = addressData

    this.setDefaultCurrencyType(currency.toUpperCase(), type)
    feedback.exchangeForm.selectedAddress(`${addressRole} ${currency.toUpperCase()} ${type}`)

    if (addressRole === AddressRole.Send) {
      this.setState({
        fromAddress: addressData,
        haveType: type,
      })
    }
    if (addressRole === AddressRole.Receive) {
      this.setState({
        toAddress: addressData,
        getType: type,
      })
    }
  }

  flipCurrency = async () => {
    const {
      haveCurrency,
      haveType,
      getCurrency,
      getType,
      exHaveRate,
      exGetRate,
      pairFees,
      fromAddress,
      toAddress,
    } = this.state

    feedback.exchangeForm.flipped(
      `${haveCurrency}->${getCurrency} => ${getCurrency}->${haveCurrency}`
    )

    const toAddressTicker = toAddress.currency.toUpperCase()
    const isToAddressUTXOModel = COIN_DATA[toAddressTicker] && COIN_DATA[toAddressTicker].model === COIN_MODEL.UTXO
    const isWalletCreate = localStorage.getItem(constants.localStorage.isWalletCreate)

    const useInternal = isToAddressUTXOModel && isWalletCreate
    const source = useInternal ? { ...toAddress, type: AddressType.Internal } : toAddress
    if (useInternal) {
      this.setDefaultCurrencyType(toAddress.currency.toUpperCase(), AddressType.Internal)
    }

    this.resetState()
    this.changeUrl(getCurrency, haveCurrency)
    this.setState(
      {
        haveCurrency: getCurrency,
        getCurrency: haveCurrency,
        haveType: source.type,
        getType: haveType,
        exHaveRate: exGetRate,
        exGetRate: exHaveRate,
        pairFees: pairFees && {
          ...pairFees,
          buy: pairFees.sell,
          sell: pairFees.buy,
          have: pairFees.get,
          get: pairFees.have,
          buyExRate: pairFees.sellExRate,
          sellExRate: pairFees.buyExRate,
        },
        fromAddress: source,
        toAddress: fromAddress,
      },
      () => {
        actions.analytics.dataEvent({
          action: 'exchange-click-selector',
          label: `${haveCurrency}-to-${getCurrency}`,
        })
        this.fetchPairFeesAndBalances()
        this.checkPair()
      }
    )
  }

  resetState = () => {
    this.setState(() => ({
      haveAmount: 0,
      getAmount: 0,
      maxAmount: 0,
      maxBuyAmount: 0,
      peer: '',
      isNonOffers: false,
      isWaitForPeerAnswer: false,
      isDeclinedOffer: false,
    }))
  }

  checkPair = () => {
    const { getCurrency, haveCurrency } = this.state

    const noPairToken = config && config.isWidget ? config.erc20token : 'swap'

    const checkingValue = this.props.allCurrencies
      .map((item) => item.value)
      .includes(haveCurrency)
        ? haveCurrency
        : noPairToken

    const dropDownCurrencies = actions.pairs.selectPairPartial(checkingValue)
    const check = dropDownCurrencies.map((item) => item.value).includes(getCurrency)

    this.getFiatBalance()

    if (dropDownCurrencies.length && (!check || getCurrency === checkingValue)) {
      this.chooseCurrencyToRender(dropDownCurrencies)
    }
  }

  chooseCurrencyToRender = (selected) => {
    this.setState(
      () => ({
        getCurrency: selected[0].value,
      }),
      () => {
        this.getFiatBalance()
      }
    )
  }

  goDeclimeFaq = () => {
    const faqLink = links.getFaqLink('requestDeclimed')
    if (faqLink) {
      window.location.href = faqLink
    }
  }

  getCorrectDecline = () => {
    const { decline } = this.props
    const localSavedOrders = localStorage.getItem(constants.localStorage.savedOrders)

    if (!localSavedOrders || localSavedOrders.length !== decline.length) {
      return
    }

    const desclineOrders = decline
      .map((swapId) => actions.core.getSwapById(swapId))
      .filter((swap) => {
        const { isFinished, isRefunded, isStoppedSwap } = swap.flow.state
        // if timeout - skip this swap. for refund, if need - use history page
        const lifeTimeout = swap.checkTimeout(60 * 60 * 3) // 3 hours
        return isFinished || isRefunded || isStoppedSwap || lifeTimeout
      })

    if (desclineOrders.length) {
      this.setState(() => ({
        desclineOrders,
      }))
    }
  }

  toggleOrdersVisibility = () => {
    this.setState((state) => ({
      ordersIsOpen: !state.ordersIsOpen
    }))
  }

  showIncompleteSwap = () => {
    const { desclineOrders } = this.state

    actions.modals.open(constants.modals.IncompletedSwaps, {
      desclineOrders,
    })
  }

  renderCoinName = (coin: string) => coin.toUpperCase()

  getNetworkStatus() {
    const { haveCurrency, getCurrency, fromAddress, toAddress } = this.state
    const connected = metamask.isConnected()
    const currencies = [haveCurrency.toUpperCase(), getCurrency.toUpperCase()]
    const incompatible = connected && currencies.find((currency, index) =>
      [fromAddress, toAddress][index].type === AddressType.Metamask &&
      !metamask.isAvailableNetworkByCurrency(currency)
    )

    if (!incompatible) return { connected, wrongNetwork: null }

    const nativeCurrency = (currency: string) => {
      const { blockchain, coin } = getCoinInfo(currency)
      return blockchain || coin
    }
    const canSwitch = !currencies.map(nativeCurrency).includes('ETH') &&
      getAccount(wagmiConfig).connector?.name === 'MetaMask'

    return {
      connected,
      wrongNetwork: config.evmNetworks?.[nativeCurrency(incompatible)]?.chainName || 'Correct Network',
      onSwitchNetwork: canSwitch ? () => metamask.addCurrencyNetwork(incompatible) : undefined,
    }
  }

  render() {
    const { currencies, activeFiat, addSelectedItems, match: { params: { linkedOrderId } } } = this.props
    const {
      haveCurrency, getCurrency, fromAddress, toAddress, orderId, redirectToSwap,
      directionOrders, desclineOrders, pairFees, balances, ordersIsOpen,
    } = this.state

    if (redirectToSwap) {
      const swapUri = ({
        [SwapMode.Atomic]: `${links.atomicSwap}/${orderId}`,
        [SwapMode.Turbo]: `${links.turboSwap}/${orderId}`,
      })[redirectToSwap]

      if (!swapUri) throw new Error('Wrong swap redirect')
      return <Redirect to={swapUri} push />
    }

    const sellCoin = haveCurrency.toUpperCase()
    const buyCoin = getCurrency.toUpperCase()
    const linked = Link.all(this, 'haveAmount', 'getAmount')
    const isTurboAllowed = turboSwap.isAssetSupported(buyCoin) &&
      turboSwap.isAssetSupported(sellCoin) &&
      fromAddress.type === AddressType.Internal &&
      toAddress.type === AddressType.Internal

    const liquidityUrl = !isWidgetBuild || config.env === 'development'
      ? `#${links.marketmaker}/${isChromeExtention ? '{MATIC}WBTC' : ''}`
      : undefined

    return (
      <div styleName="exchangeWrap">
        <div styleName="promoContainer">
          <div styleName="container">
            <Promo />

            <AtomicSwapForm
              values={this.state}
              activeFiat={activeFiat}
              currencies={currencies}
              addSelectedItems={addSelectedItems}
              sendLink={linked.haveAmount.pipe(this.setAmount)}
              receiveLink={linked.getAmount}
              sellBalance={this.getBalance(sellCoin)}
              buyBalance={this.getBalance(buyCoin)}
              {...this.getNetworkStatus()}
              showTurboSwitch={directionOrders.some(offer => offer.isTurbo)}
              isTurboAllowed={isTurboAllowed}
              hasIncompleteSwaps={desclineOrders.length > 0}
              liquidityUrl={liquidityUrl}
              onSendCurrency={this.handleSetHaveValue}
              onReceiveCurrency={this.handleSetGetValue}
              onAddress={this.applyAddress}
              onFlip={this.flipCurrency}
              onToggleTurbo={() => this.setState(state => ({ isTurbo: !state.isTurbo }))}
              onDeclineHelp={this.goDeclimeFaq}
              onRefreshFees={this.updateFees}
              onApprove={this.approveTheToken}
              onSwap={this.initSwap}
              onCreateOffer={this.createOffer}
              onContinue={this.showIncompleteSwap}
            />

            <Button
              id="orderbookBtn"
              onClick={this.toggleOrdersVisibility}
              styleName="button orderbook"
              link
            >
              <FormattedMessage id="Orderbook" defaultMessage="Orderbook" />
            </Button>

            {ordersIsOpen ? (
              <Orders
                sell={haveCurrency}
                buy={getCurrency}
                linkedOrderId={linkedOrderId}
                pairFees={pairFees}
                balances={balances}
                checkSwapAllow={this.checkBalanceForSwapPossibility}
                checkSwapExists={this.checkSwapExists}
              />
            ) : null}

            {config?.showHowItsWork && (
              <>
                <HowItWorks />
                <VideoAndFeatures />
                <Quote />
              </>
            )}
          </div>
        </div>
      </div>
    )
  }
}

export default injectIntl(Exchange)
