import React, { Component } from 'react'
import CSSModules from 'react-css-modules'

import { BigNumber } from 'bignumber.js'

import actions from 'redux/actions'
import SwapApp from 'swap.app'
import Swap from 'swap.swap'

import { constants, links, feedback } from 'helpers'
import config from 'helpers/externalConfig'

import styles from './MarketmakerSettings.scss'

import { FormattedMessage, injectIntl } from 'react-intl'

import SwapRow from './SwapRow'
import FAQ from './FAQ'

import Toggle from 'components/controls/Toggle/Toggle'
import InlineLoader from 'components/loaders/InlineLoader/InlineLoader'
import Tooltip from 'components/ui/Tooltip/Tooltip'

import btc from './images/btcIcon.svg'
import wbtc from './images/wbtcIcon.svg'

import metamask from 'helpers/metamask'
import { Button } from 'components/controls'

import { AddressType, AddressFormat } from 'domain/address'
import { sameAddress, samePaymentWallet } from 'common/domain/walletSelection'
import { createLatestRead } from 'common/helpers/latestRead'
import getCoinInfo from 'common/coins/getCoinInfo'
import Address from 'components/ui/Address/Address'

const emptyWallets = {
  utxoWallet: null, utxoBalance: 0,
  evmCoinWallet: null, ethBalance: 0,
  tokenWallet: null, tokenBalance: 0,
}

@CSSModules(styles, { allowMultiple: true })
class MarketmakerSettings extends Component<any, any> {
  _mounted = false
  private readonly balances = createLatestRead()
  private stopInit?: () => void
  private stopEvents?: () => void
  _metamaskEnabled = false

  constructor(props) {
    super(props)

    const {
      match: {
        params: {
          token: marketToken = "{eth}usdt",
          utxoCoin = 'btc'
        }
      }
    } = props

    const mnemonic = localStorage.getItem(constants.privateKeyNames.twentywords)
    const mnemonicSaved = (mnemonic === `-`)
    const isWalletCreated = localStorage.getItem(constants.localStorage.isWalletCreate)

    this.state = {
      swapsIds: [],
      swapsByIds: {},
      marketToken,
      utxoCoin,
      ...emptyWallets,
      isBalanceFetching: true,
      isWalletCreated,
      isMarketEnabled: false,
      isEthBalanceOk: false,
      isUtxoBalanceOk: false,
      isTokenBalanceOk: false,
      marketSpread: 0, // 0% spread
      mnemonicSaved,
    }
  }

  extractSwapStatus(swap) {
    const {
      id,
      isMy,
      isTurbo,
      buyCurrency,
      sellCurrency,
      buyAmount,
      sellAmount,
      createUnixTimeStamp,
      buyBlockchain,
      sellBlockchain,
      flow: {
        state,
      },
    } = swap
    return {
      id,
      isMy,
      buyCurrency,
      sellCurrency,
      buyAmount,
      sellAmount,
      createUnixTimeStamp,
      buyBlockchain,
      sellBlockchain,
      ...state,
    }
  }

  private getInternalWallets() {
    if (metamask.isConnected()) return null
    const { marketToken, utxoCoin } = this.state
    const get = (currency: string) => actions.core.getWallet({ currency, addressType: AddressType.Internal }) || null
    const utxoWallet = get(utxoCoin)
    const tokenWallet = get(marketToken)
    if (!utxoWallet?.address || !tokenWallet?.address || !tokenWallet.isToken || !tokenWallet.blockchain ||
        !['btc', 'ghost', 'next'].includes(utxoCoin.toLowerCase()) ||
        tokenWallet.tokenKey?.toLowerCase() !== marketToken.toLowerCase()) return null

    const evmCoinWallet = get(tokenWallet.blockchain)
    if (!evmCoinWallet || evmCoinWallet.currency?.toLowerCase() !== tokenWallet.blockchain.toLowerCase() ||
        !sameAddress(evmCoinWallet.address, tokenWallet.address)) return null
    return { utxoWallet, tokenWallet, evmCoinWallet }
  }

  private isCurrentSelection(selection) {
    const current = this.getInternalWallets()
    return current && selection.utxoWallet && selection.tokenWallet && selection.evmCoinWallet &&
      samePaymentWallet(selection.utxoWallet, current.utxoWallet) &&
      samePaymentWallet(selection.tokenWallet, current.tokenWallet) &&
      samePaymentWallet(selection.evmCoinWallet, current.evmCoinWallet)
  }

  fetchWalletsWithBalances() {
    if (!this._mounted || !this.state.mnemonicSaved) return
    this.setState({ ...emptyWallets, isBalanceFetching: true })
    return this.balances.run(async current => {
      const wallets = this.getInternalWallets()
      if (!wallets) throw new Error('Missing internal market wallet')
      const [utxoBalance, ethBalance, tokenBalance] = await Promise.all([
        actions.core.readWalletBalance(wallets.utxoWallet),
        actions.core.readWalletBalance(wallets.evmCoinWallet),
        actions.core.readWalletBalance(wallets.tokenWallet),
      ])
      if (!current() || !this.isCurrentSelection(wallets)) throw new Error('Wallet changed')
      return { ...wallets, utxoBalance, ethBalance, tokenBalance }
    }, snapshot => {
      this.setState({ ...snapshot, isBalanceFetching: false })
    }, () => {
      this.setState({ ...emptyWallets, isBalanceFetching: false })
    })
  }

  componentDidUpdate(prevProps) {
    const {
      match: {
        params: {
          token: prevMarketToken = '{eth}usdt',
          utxoCoin: prevUtxoCoin = 'btc'
        },
      },
    } = prevProps

    const {
      match: {
        params: {
          token: marketToken = '{eth}usdt',
          utxoCoin = 'btc'
        }
      }
    } = this.props
    const { mnemonicSaved } = this.state

    if (prevMarketToken.toLowerCase() !== marketToken.toLowerCase() ||
        prevUtxoCoin.toLowerCase() !== utxoCoin.toLowerCase()) {
      this.balances.cancel()
      this.setState({ ...emptyWallets, marketToken, utxoCoin, isBalanceFetching: mnemonicSaved },
        () => this.fetchWalletsWithBalances())
    }
  }

  componentDidMount() {
    this._mounted = true
    this.stopInit = SwapApp.onInit(app => {
      if (!this._mounted) return
      let isMarketEnabled = !!app.services.orders?.getMyOrders().length

      if (isMarketEnabled && metamask.isConnected()) {
        isMarketEnabled = false
        this.cleanupMarketMakerOrder()
        actions.notifications.show(constants.notifications.Message, {
          message: (
            <FormattedMessage
              id="MM_TurnOffMarketmaking"
              defaultMessage="Marketmaking disabled because of your external wallet is connected"
            />
          ),
        })
        feedback.marketmaking.disabled('User connected to external wallet')
      }

      this.fetchWalletsWithBalances()
      this.restoreSwaps(app)
      const swapsIds: string[] = []
      const swapsByIds = {}
      for (const swap of app.getAttachedSwaps()) {
        if (!swap?.flow) continue
        const status = this.extractSwapStatus(swap)
        swapsIds.push(status.id)
        swapsByIds[status.id] = status
      }

      const attached = this.onSwapAttachedHandle.bind(this)
      const entered = this.onSwapEnterStep.bind(this)
      app.on('swap attached', attached)
      app.on('swap enter step', entered)
      this.stopEvents = () => {
        app.off('swap attached', attached)
        app.off('swap enter step', entered)
      }

      this.setState({
        swapsIds,
        swapsByIds,
        isMarketEnabled,
      })
    })
    feedback.marketmaking.enteredSettings()
  }

  private restoreSwaps(app: SwapApp) {
    let ids: unknown
    try {
      ids = JSON.parse(localStorage.getItem('swapId') || '[]')
    } catch {
      return
    }
    if (!Array.isArray(ids)) return
    for (const id of ids) {
      if (typeof id !== 'string' || !id) continue
      try {
        new Swap(id, app)
      } catch {
        // A stale local id should not hide the rest of the history.
      }
    }
  }

  onSwapEnterStep({ swap }) {
    if (!this._mounted || !swap?.flow) return
    const status = this.extractSwapStatus(swap)
    this.setState(({ swapsByIds }) => ({ swapsByIds: { ...swapsByIds, [status.id]: status } }))
  }

  onSwapAttachedHandle({ swap }) {
    if (!this._mounted || !swap?.flow) return
    const status = this.extractSwapStatus(swap)
    this.setState(({ swapsIds, swapsByIds }) => swapsIds.includes(status.id) ? null : {
      swapsIds: [...swapsIds, status.id],
      swapsByIds: { ...swapsByIds, [status.id]: status },
    })
  }

  componentWillUnmount() {
    this._mounted = false
    this.stopInit?.()
    this.stopEvents?.()
    this.balances.cancel()
  }

  handleCreateWallet = () => {
    const {
      history,
      match: {
        params: {
          utxoCoin = 'btc'
        }
      }
    } = this.props

    history.push(`${links.createWallet}/${utxoCoin.toUpperCase()}`)
  }

  handleSaveMnemonic = () => {
    actions.modals.open(constants.modals.SaveWalletSelectMethod, {
      onClose: () => {
        const mnemonic = localStorage.getItem(constants.privateKeyNames.twentywords)
        const mnemonicSaved = (mnemonic === `-`)

        if (this._mounted) this.setState({ mnemonicSaved }, () => this.fetchWalletsWithBalances())
      }
    })
  }

  handleRestoreMnemonic() {
    actions.modals.open(constants.modals.RestoryMnemonicWallet, {
      noRedirect: true,
      onClose: () => { window.location.reload() }
    })
  }

  handleToggleMarketmaker() {
    const { isMarketEnabled } = this.state

    const {
      ethBalance,
      utxoBalance,
      tokenBalance,
      evmCoinWallet,
      tokenWallet,
      utxoCoin,
    } = this.state

    const isEthBalanceOk = new BigNumber(ethBalance).isGreaterThanOrEqualTo(0.02)
    const isTokenBalanceOk = new BigNumber(tokenBalance).isGreaterThan(0)
    const isUtxoBalanceOk = new BigNumber(utxoBalance).isGreaterThan(0)

    let hasError = false

    if (metamask.isConnected()) {
      actions.modals.open(constants.modals.AlertModal, {
        message: (
          <FormattedMessage
            id="MM_DisconnectExternalWallet"
            defaultMessage="Marketmakig works only with internal wallet. Please disconnnect external wallet"
          />
        ),
        labelOk: (
          <FormattedMessage
              id="MetamaskDisconnect"
              defaultMessage="Disconnect wallet"
            />
        ),
        canClose: true,
        onClose: () => {
          metamask.disconnect()
          actions.modals.close(constants.modals.AlertModal)
        }
      })
      feedback.marketmaking.prevented('Tried to enable mm with connected external wallet')
      return
    }
    if (!this.isCurrentSelection(this.state)) {
      this.fetchWalletsWithBalances()
      return
    }
    if (!isEthBalanceOk) {
      hasError = true
      const AB_Coin = evmCoinWallet.currency.toUpperCase()
      //@ts-ignore: strictNullChecks
      actions.modals.open(constants.modals.AlertModal, {
        message: (
          <FormattedMessage
            id="MM_NotEnoughtEth"
            defaultMessage="Not enough {AB_Coin} to pay the miners commission. You need to have at least 0.02 {AB_Coin}"
            values={{
              AB_Coin,
            }}
          />
        ),
      })
      feedback.marketmaking.prevented(`Not enough ${AB_Coin}`)
    }
    if (!isTokenBalanceOk && !isUtxoBalanceOk) {
      hasError = true
      const token = tokenWallet.tokenKey.toUpperCase()
      actions.modals.open(constants.modals.AlertModal, {
        message: (
          <FormattedMessage
            id="MM_NotEnoughCoins"
            defaultMessage="Insufficient funds. You need to top up your {utxoCoin} or {token}"
            values={{
              token,
              utxoCoin: utxoCoin.toUpperCase()
            }}
          />
        ),
      })
      feedback.marketmaking.prevented(`Not enough ${utxoCoin} or ${token}`)
    }
    if (!hasError) {
      this.setState({
        isMarketEnabled: !isMarketEnabled,
        isUtxoBalanceOk,
        isEthBalanceOk,
        isTokenBalanceOk
      }, () => {
        if (!isMarketEnabled) {
          if (!this.isCurrentSelection(this.state)) {
            this.setState({ isMarketEnabled: false })
            this.fetchWalletsWithBalances()
            return
          }
          // New state - On
          this.createMakerMakerOrder()
          feedback.marketmaking.enabled()
        } else {
          // New state - Off
          this.cleanupMarketMakerOrder()
          feedback.marketmaking.disabled()
        }
      })
    } else {
      this.setState({
        isMarketEnabled: false
      })
    }
  }

  cleanupMarketMakerOrder() {
    //@ts-ignore: strictNullChecks
    SwapApp.shared().services.orders.getMyOrders().forEach((order) => {
      //@ts-ignore: strictNullChecks
      SwapApp.shared().services.orders.remove(order.id)
    })
  }

  createMakerMakerOrder() {
    // clear old orders
    this.cleanupMarketMakerOrder()
    const {
      tokenBalance,
      tokenWallet,
      ethBalance,
      isTokenBalanceOk,
      utxoCoin,
      utxoBalance,
      isUtxoBalanceOk,
      marketSpread,
    } = this.state

    /*
           / 100 - spread[%] \
  price * |  –––––––––––––––  |
           \       100       /
    */
    if (isTokenBalanceOk) {
      const sellTokenExchangeRate =
        new BigNumber(100).minus(
          new BigNumber(100).times(marketSpread)
        ).dividedBy(100).toNumber()

      const sellAmount = new BigNumber(tokenBalance).times(sellTokenExchangeRate).toNumber()

      const sellTokenOrderData = {
        balance: tokenBalance,
        buyAmount: tokenBalance,
        ethBalance,
        exchangeRate: sellTokenExchangeRate,
        isPartial: true,
        isSending: true,
        isTokenBuy: false,
        isTokenSell: true,
        isTurbo: false,
        manualRate: true,
        minimalestAmountForBuy: 0.00038906,
        minimalestAmountForSell: 0.00038906,
        sellAmount,
        buyCurrency: utxoCoin.toUpperCase(),
        buyBlockchain: ``,
        sellCurrency: tokenWallet.tokenKey.toUpperCase(),
        sellBlockchain: tokenWallet.blockchain.toUpperCase(),
      }
      console.log(sellTokenOrderData)
      //@ts-ignore: strictNullChecks
      const sellOrder = SwapApp.shared().services.orders.create(sellTokenOrderData)
      console.log('sellOrder', sellOrder)
      actions.core.setupPartialOrder(sellOrder)
    }
    if (isUtxoBalanceOk) {
      const buyTokenExchangeRate =
        new BigNumber(100).plus(
          new BigNumber(100).times(marketSpread)
        ).dividedBy(100).toNumber()

      const buyAmount = new BigNumber(utxoBalance).times(buyTokenExchangeRate).toNumber()

      const buyTokenOrderData = {
        balance: utxoBalance,
        sellAmount: utxoBalance,
        ethBalance,
        exchangeRate: buyTokenExchangeRate,
        isPartial: true,
        isSending: true,
        isTokenBuy: true,
        isTokenSell: false,
        isTurbo: false,
        manualRate: true,
        minimalestAmountForBuy: 0.00038906,
        minimalestAmountForSell: 0.00038906,
        buyAmount,
        sellCurrency: utxoCoin,
        sellBlockchain: ``,
        buyCurrency: tokenWallet.tokenKey.toUpperCase(),
        buyBlockchain: tokenWallet.blockchain.toUpperCase(),
      }
      console.log(buyTokenOrderData)
      //@ts-ignore: strictNullChecks
      const buyOrder = SwapApp.shared().services.orders.create(buyTokenOrderData)
      console.log('buyOrder', buyOrder)
      actions.core.setupPartialOrder(buyOrder)
    }
  }

  processDisconnectWallet() {
    metamask.handleDisconnectWallet(() => {
      this.fetchWalletsWithBalances()
    })
  }

  processConnectWallet() {
    metamask.handleConnectMetamask({
      dontRedirect: true,
      // @ts-ignore
      cbFunction: (isConnected) => {
        if (isConnected) {
          this.fetchWalletsWithBalances()
        }
      },
    })
  }

  render() {
    const {
      swapsIds,
      swapsByIds,
      utxoWallet,
      utxoCoin,
      utxoBalance,
      evmCoinWallet,
      tokenWallet,
      tokenBalance,
      ethBalance,
      isBalanceFetching,
      isMarketEnabled,
      isWalletCreated,
      mnemonicSaved,
    } = this.state

    const requested = getCoinInfo(this.state.marketToken)
    const totalBalance = new BigNumber(utxoBalance).plus(tokenBalance).toNumber()

    const sortedSwaps = [...swapsIds].sort((aId, bId) => {
      return swapsByIds[bId].createUnixTimeStamp - swapsByIds[aId].createUnixTimeStamp
    })
    return (
      <div styleName="mm-settings-page">
        <div styleName="promoText">
          <h2>
            <FormattedMessage
              id="MM_Promo_Title"
              defaultMessage="Earn interest on {utxoTitle}"
              values={{
                utxoTitle: utxoWallet?.fullName || 'Bitcoin'
              }}
            />
          </h2>
          <p>
            {tokenWallet && evmCoinWallet && (
              <FormattedMessage
                id="MM_Promo_TitleBody"
                defaultMessage="On swap.io users exchange {utxoCoin} for {token} (a token that costs like {utxoCoin}, but works on {Ab_Title}), and vice versa."
                values={{
                  utxoCoin: utxoCoin.toUpperCase(),
                  token: tokenWallet.tokenKey.toUpperCase(),
                  Ab_Title: evmCoinWallet.fullName,
                  link: <a href={links.impermanentLoss} target="_blank">(?)</a>,
                }}
              />
            )}
          </p>
        </div>

        <section>
        {!mnemonicSaved && (
          <>
            <h3 styleName="start-here">
              <FormattedMessage
                id="MM_StartHere"
                defaultMessage="Start marketmaking here"
              />
            </h3>
            <p styleName="wallet-required">
              <FormattedMessage
                id="MM_Wallet_Required"
                defaultMessage="A hot wallet is required to launch marketmaking ({utxoCoin}, {AB_Coin}, {token})."
                values={{
                  utxoCoin: utxoCoin.toUpperCase(),
                  token: requested.coin,
                  AB_Coin: requested.blockchain,
                }}
              />
            </p>
            <div styleName='wallet-buttons'>
              {isWalletCreated ? (
                <div styleName='wallet-button'>
                  <Button blue onClick={this.handleSaveMnemonic}>
                    <FormattedMessage
                      id="BTCMS_SaveMnemonicButton"
                      defaultMessage="Save secret phrase"
                    />
                  </Button>
                </div>
              ) : (
                <div styleName='wallet-button'>
                  <Button blue onClick={this.handleCreateWallet}>
                    <FormattedMessage
                      id="menu.CreateWallet"
                      defaultMessage="Create wallet"
                    />
                  </Button>
                </div>
              )}
              <div styleName='wallet-button'>
                <Button blue onClick={this.handleRestoreMnemonic.bind(this)}>
                  <FormattedMessage
                    id="MM_Wallet_Restore"
                    defaultMessage="Restore from 12-word seed"
                  />
                </Button>
              </div>
            </div>
          </>
        )}
        {!isBalanceFetching && tokenWallet && evmCoinWallet && utxoWallet && mnemonicSaved ? (
          <div styleName={`section-items`}>
            <div styleName='section-items__item' style={{ zIndex: 2 }}> {/* zIndex need for Tooltip */}
              <div styleName={`mm-toggle`}>
                <p styleName='mm-toggle__text'>
                  <FormattedMessage
                    id="MM_ToggleText"
                    defaultMessage="Marketmaking {utxoCoin}/{token}"
                    values={{
                      utxoCoin: utxoCoin.toUpperCase(),
                      token: tokenWallet.tokenKey.toUpperCase(),
                    }}
                  />
                </p>
                <span styleName='mm-toggle__switch'>
                  <Toggle checked={isMarketEnabled} onChange={this.handleToggleMarketmaker.bind(this)} />
                </span>
              </div>
              <div styleName='item-text__secondary'>
                {isMarketEnabled ? (
                  <span styleName='warning'>
                    <FormattedMessage
                      id="MM_ToggleTextEnabled"
                      defaultMessage="Warning! You must be online all the time..."
                    />
                    {' '}
                    <Tooltip id="WarningMessage">
                      <span styleName="tooltipText">
                        <FormattedMessage
                          id="MM_WarningMessage"
                          defaultMessage="Warning! You must stay online all the time, otherwise you will not earn or if the swap is processing (can takes a few hour) you may LOOSE your funds! If you can't guarantee long uptime - turn off marketmakeing."
                        />
                      </span>
                    </Tooltip>
                  </span>
                ) : (
                  <FormattedMessage
                    id="MM_ToggleTextDisabled"
                    defaultMessage="Turn on this toggle to start earn"
                  />
                )}
              </div>
              <div styleName='item-text__secondary'>
                <FormattedMessage
                  id="MMPercentEarn"
                  defaultMessage="You will earn 0.5% from each swap"
                />
                {' '}
                <Tooltip id="FullEarnDiscription">
                  <span styleName="tooltipText">
                    <FormattedMessage
                      id="MM_Promo_TitleBody"
                      defaultMessage="On swap.io users exchange {utxoCoin} for {token} (a token that costs like {utxoCoin}, but works on {Ab_Title}), and vice versa."
                      values={{
                        utxoCoin: utxoCoin.toUpperCase(),
                        token: tokenWallet.tokenKey.toUpperCase(),
                        Ab_Title: evmCoinWallet.fullName,
                        link: <a href={links.impermanentLoss} target="_blank">(?)</a>,
                      }}
                    />
                  </span>
                </Tooltip>
              </div>
            </div>
            <div styleName='section-items__item'>
              <h2 styleName='item-text__secondary-title'>
                <FormattedMessage
                  id="MM_TotalEarned"
                  defaultMessage="Total earned:"
                />
              </h2>
              <p>
                <span styleName='balancePrimary'>
                  0
                </span>
                {' '}
                <span styleName='item-text__secondary'>
                  <FormattedMessage
                    id="MM_MarketmakingSimbols"
                    defaultMessage="{token} + {utxoCoin}"
                    values={{
                      utxoCoin: utxoCoin.toUpperCase(),
                      token: tokenWallet.tokenKey.toUpperCase(),
                    }}
                  />
                </span>
              </p>
              <hr />
              <h2 styleName='item-text__secondary-title'>
                <FormattedMessage
                  id="MM_MarketmakingBalanceTitle"
                  defaultMessage="Marketmaking Balance:"
                />
              </h2>
              <p>
                <span styleName='balancePrimary'>
                {isMarketEnabled ? (
                  totalBalance
                ) : (
                  '0'
                )}
                </span>
                {' '}
                <span styleName='item-text__secondary'>
                  <FormattedMessage
                    id="MM_MarketmakingSimbols"
                    defaultMessage="{token} + {utxoCoin}"
                    values={{
                      utxoCoin: utxoCoin.toUpperCase(),
                      token: tokenWallet.tokenKey.toUpperCase(),
                    }}
                  />
                </span>
              </p>
            </div>
            {(true) && (
              <>
                <div styleName='section-items__item'>
                  {utxoWallet ? (
                      <>
                        <h2 styleName='item-text__secondary-title'>
                          <FormattedMessage
                            id="MM_BTCBalance"
                            defaultMessage="Balance {utxoCoin}:"
                            values={{
                              utxoCoin: utxoCoin.toUpperCase(),
                            }}
                          />
                        </h2>
                        <p>
                          {utxoCoin === 'btc' && (
                            <>
                              <img src={btc} alt="btc" />
                              {' '}
                            </>
                          )}
                          <span id='btcBalance' styleName='balanceSecondary'>{utxoBalance}</span>
                        </p>
                        <hr />
                        <p styleName='item-text__secondary'>
                          <FormattedMessage
                            id="MM_DepositeWallet"
                            defaultMessage="to top up, transfer to"
                          />
                          <br />
                          <Address address={utxoWallet.address} format={AddressFormat.Full} />
                        </p>
                      </>
                    ) : (
                      <>
                        <h2 styleName='item-text__secondary-title'>
                          <FormattedMessage
                            id="MM_BTCBalance"
                            defaultMessage="Balance {utxoCoin}:"
                            values={{
                              utxoCoin: utxoCoin.toUpperCase()
                            }}
                          />
                        </h2>
                        <p>
                          {utxoCoin === 'btc' && (
                            <>
                              <img src={btc} alt="btc" />
                              {' '}
                            </>
                          )}
                          <span id='btcBalance' styleName='balanceSecondary'>{utxoBalance}</span>
                        </p>
                      </>
                    )
                  }
                </div>
                <div styleName='section-items__item'>
                  <h2 styleName='item-text__secondary-title'>
                    <FormattedMessage
                      id="MM_TokenBalance"
                      defaultMessage="Balance {token}:"
                      values={{
                        token: tokenWallet.tokenKey.toUpperCase(),
                      }}
                    />
                  </h2>
                  <div>
                    {utxoCoin === 'btc' && (
                      <>
                        {config.binance ? (
                          <img src={btc} alt="btcb" />
                        ): (
                          <img styleName='iconPosition' src={wbtc} alt="wbtc" />
                        )}
                        {' '}
                      </>
                    )}
                    <span id='tokenBalance' styleName='balanceSecondary'>{tokenBalance}</span>
                    {' '}
                    {tokenWallet && (
                      <Tooltip id="WhatIsToken">
                        <span styleName="tooltipText">
                          <FormattedMessage
                            id="MM_whatIsWBTCTooltip1"
                            defaultMessage="{tokenFullName} ({token}) is an {tokenStandart} token that represents {utxoTitle} ({utxoCoin}) on the {blockchainName} blockchain."
                            values={{
                              utxoTitle: utxoWallet?.fullName || 'Bitcoin',
                              utxoCoin: utxoCoin.toUpperCase(),
                              tokenFullName: tokenWallet.fullName,
                              tokenStandart: tokenWallet.standard.toUpperCase(),
                              token: tokenWallet.currency.toUpperCase(),
                              blockchainName: evmCoinWallet.fullName,
                            }}
                          />
                          <br />
                          <FormattedMessage
                            id="MM_whatIsWBTCTooltip2"
                            defaultMessage="{token} was created to allow {utxoTitle} holders to participate in decentralized finance (“DeFi”) apps that are popular on {blockchainName}."
                            values={{
                              utxoTitle: utxoWallet?.fullName || 'Bitcoin',
                              token: tokenWallet.currency.toUpperCase(),
                              blockchainName: evmCoinWallet.fullName,
                            }}
                          />
                        </span>
                      </Tooltip>
                    )}
                  </div>
                  {this._metamaskEnabled && (
                    <div style={{ marginBottom: '15px' }}>
                    {metamask.isConnected() ? (
                        <Button blue onClick={this.processDisconnectWallet.bind(this)}>
                          <FormattedMessage
                            id="MM_DisconnectMetamask"
                            defaultMessage="Disconnect Metamask"
                          />
                        </Button>
                      ) : (
                        <Button blue onClick={this.processConnectWallet.bind(this)}>
                          <FormattedMessage
                            id="MM_ConnectMetamask"
                            defaultMessage="Connect Metamask"
                          />
                        </Button>
                      )
                    }
                    </div>
                  )}
                  {evmCoinWallet && (
                    <>
                      <p styleName='item-text__secondary'>
                        <FormattedMessage
                          id="MM_ETHBalance"
                          defaultMessage="Balance {AB_Coin}: {balance} (for miners fee)"
                          values={{
                            AB_Coin: evmCoinWallet.currency.toUpperCase(),
                            balance: new BigNumber(ethBalance).dp(5).toNumber()
                          }}
                        />
                      </p>
                      <hr />
                      <p styleName='item-text__secondary'>
                        <FormattedMessage
                          id="MM_DepositeWallet"
                          defaultMessage="to top up, transfer to"
                        />
                        <br />
                        <Address address={evmCoinWallet.address} format={AddressFormat.Full} />
                      </p>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        ) : (
          <>
            {mnemonicSaved && (
              isBalanceFetching ? (
                <div styleName='controls-loader'><InlineLoader /></div>
              ) : metamask.isConnected() ? (
                <div styleName='wallet-button'>
                  <Button blue onClick={this.processDisconnectWallet.bind(this)}>
                    <FormattedMessage id="MetamaskDisconnect" defaultMessage="Disconnect wallet" />
                  </Button>
                </div>
              ) : (
                <div styleName='wallet-button'>
                  <FormattedMessage id="InfoPay_2_Error" defaultMessage="Error loading data" />
                  <Button blue onClick={() => this.fetchWalletsWithBalances()}>
                    <FormattedMessage id="swapProgressGoToWallet" defaultMessage="Check balance" />
                  </Button>
                </div>
              )
            )}
          </>
        )}
        </section>

        {/* Swaps history + Active swaps */}
        { mnemonicSaved && (
          <section>
            <h2 styleName="section-title">
              <FormattedMessage
                id="MM_SwapHistory_Title"
                defaultMessage="Swap history"
              />
            </h2>
            <table styleName="swapHistory">
              <thead>
                <tr>
                  <td>
                    <p>
                      <FormattedMessage
                        id="MM_SwapHistory_YouBuy"
                        defaultMessage="You buy"
                      />
                    </p>
                  </td>
                  <td>
                    <p>
                      <FormattedMessage
                        id="MM_SwapHistory_Step"
                        defaultMessage="Step"
                      />
                    </p>
                  </td>
                  <td>
                    <p>
                      <FormattedMessage
                        id="MM_SwapHistory_YouSell"
                        defaultMessage="You sell"
                      />
                    </p>
                  </td>
                  <td>
                    <p>
                      <FormattedMessage
                        id="MM_SwapHistory_LockTime"
                        defaultMessage="Lock time"
                      />
                    </p>
                  </td>
                  <td>
                    <p>
                      <FormattedMessage
                        id="MM_SwapHistory_Status"
                        defaultMessage="Status"
                      />
                    </p>
                  </td>
                  <td></td>
                </tr>
              </thead>
              <tbody>
                {!!sortedSwaps.length && sortedSwaps.map((swapId, rowIndex) => {
                  return (
                    <SwapRow
                      key={swapId}
                      row={swapsByIds[swapId]}
                      extractSwapStatus={this.extractSwapStatus}
                    />
                  )
                })}
                {!sortedSwaps.length && (
                  <tr>
                    <td colSpan={6}>
                      <FormattedMessage
                        id="MM_SwapHistory_Empty"
                        defaultMessage="You have not any swaps, turn on MM and wait when someone accept your orders"
                      />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </section>
        )}


        <FAQ />
      </div>
    )
  }
}

export default injectIntl(MarketmakerSettings)
