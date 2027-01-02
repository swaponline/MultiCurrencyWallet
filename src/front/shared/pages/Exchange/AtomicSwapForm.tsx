import type { ReactElement } from 'react'
import { BigNumber } from 'bignumber.js'
import { FormattedMessage, useIntl } from 'react-intl'
import CSSModules from 'react-css-modules'
import { AddressType, AddressRole } from 'domain/address'
import { feeConsumesAmount, getSwapBlocker } from 'domain/swapEligibility'
import type { SwapAddress, SwapBlocker } from 'domain/swapEligibility'
import type { IPairFees } from 'helpers/getPairFees'
import SelectGroup from 'components/SelectGroup'
import { Button } from 'components/controls'
import InlineLoader from 'components/loaders/InlineLoader/InlineLoader'
import ThemeTooltip from 'components/ui/Tooltip/ThemeTooltip'
import Switching from 'components/controls/Switching/Switching'
import NetworkStatus from 'components/NetworkStatus/NetworkStatus'
import Toggle from 'components/controls/Toggle/Toggle'
import TurboIcon from 'shared/components/ui/TurboIcon/TurboIcon'
import AddressSelect from './AddressSelect/AddressSelect'
import styles from './index.scss'

export type AtomicFormValues = {
  haveCurrency: string
  getCurrency: string
  haveType: string
  getType: string
  fromAddress: SwapAddress
  toAddress: SwapAddress
  haveAmount: number
  getAmount: number
  exHaveRate: number
  exGetRate: number
  maxAmount: number
  maxBuyAmount: BigNumber | number
  goodRate: BigNumber | number
  pairFees: (IPairFees & { sellExRate: number, buyExRate: number }) | false
  haveBalance: boolean
  isTurbo: boolean
  isTokenSell: boolean
  isPendingTokenApprove: boolean
  hasTokenAllowance: boolean
  isNonOffers: boolean
  isWaitForPeerAnswer: boolean
  isDeclinedOffer: boolean
  isPending: boolean
  isNoAnyOrders?: boolean
  isFullLoadingComplete?: boolean
}

export type CurrencyOption = {
  addAssets?: boolean
  fullTitle: string
  icon: string
  name: string
  title: string
  value: string
}

type AmountLink = {
  value: string | number
  set: (value: string | number) => void
}

type FormProps = {
  values: AtomicFormValues
  activeFiat: string
  currencies: CurrencyOption[]
  addSelectedItems: CurrencyOption[]
  sendLink: AmountLink
  receiveLink: AmountLink
  sellBalance: number
  buyBalance: number
  connected: boolean
  wrongNetwork: string | null
  onSwitchNetwork?: () => void
  showTurboSwitch: boolean
  isTurboAllowed: boolean
  hasIncompleteSwaps: boolean
  liquidityUrl?: string
  onSendCurrency: (option: CurrencyOption) => void
  onReceiveCurrency: (option: CurrencyOption) => void
  onAddress: (role: AddressRole, address: SwapAddress) => void
  onFlip: () => void
  onToggleTurbo: () => void
  onDeclineHelp: () => void
  onRefreshFees: () => void
  onApprove: () => void
  onSwap: () => void
  onCreateOffer: () => void
  onContinue: () => void
}

const blockedLabels: Record<SwapBlocker, ReactElement> = {
  unsupportedAddress: <FormattedMessage id="swapDisabled" defaultMessage="Swap Disabled" />,
  wrongNetwork: <FormattedMessage id="incorrectNetwork" defaultMessage="Please choose correct network" />,
  missingAmount: <FormattedMessage id="enterYouSend" defaultMessage='Enter "You send" amount' />,
  missingSource: <FormattedMessage id="selectSendType" defaultMessage='Select type of "From address"' />,
  connectSource: <FormattedMessage id="connectYourWallet" defaultMessage='Connect your wallet in "From address"' />,
  missingDestination: <FormattedMessage id="setDestination" defaultMessage="Set Destination" />,
  connectDestination: <FormattedMessage id="connectDestinationWallet" defaultMessage="Connect your Destination wallet" />,
  missingExternalDestination: <FormattedMessage id="enterToAddress" defaultMessage="Enter Destination wallet" />,
  noOffers: <FormattedMessage id="noOffers" defaultMessage="No Offers" />,
  feesPending: <FormattedMessage id="Table96" defaultMessage="Loading..." />,
  feesUnavailable: <FormattedMessage id="ExchangeQuoteUnavailable" defaultMessage="Quote unavailable" />,
  lowAmount: <FormattedMessage id="lowAmount" defaultMessage="Low amount" />,
  insufficientFunds: <FormattedMessage id="enterLesserAmount" defaultMessage='Enter lesser amount to "You send"' />,
  missingQuote: <FormattedMessage id="errorWithGetAmount" defaultMessage='"You get" no more than 0' />,
  waitingForPeer: <FormattedMessage id="waitPeerAnswer" defaultMessage="Wait peer answer" />,
}

function AtomicSwapForm(props: FormProps) {
  const intl = useIntl()
  const {
    values, currencies, activeFiat, addSelectedItems, sellBalance, buyBalance,
    connected, wrongNetwork, onSwitchNetwork, isTurboAllowed, liquidityUrl,
  } = props
  const {
    isTokenSell, isPendingTokenApprove, hasTokenAllowance, haveCurrency, haveType, getCurrency, getType,
    isNonOffers, maxAmount, exHaveRate, exGetRate, maxBuyAmount, getAmount, goodRate, haveAmount,
    isNoAnyOrders, isFullLoadingComplete, isWaitForPeerAnswer, isDeclinedOffer, pairFees,
    haveBalance, isTurbo, isPending,
  } = values

  const sellCoin = haveCurrency.toUpperCase()
  const buyCoin = getCurrency.toUpperCase()
  const sellCoinFee = pairFees && pairFees.byCoins[sellCoin]
  const available = new BigNumber(sellBalance).minus(sellCoinFee ? sellCoinFee.fee : 0)
  const balanceTooltip = pairFees && (
    <p styleName="maxAmount">
      {available.gt(0) && (
        <>
          {sellCoinFee ? (
            <FormattedMessage id="Exchange_AvialableBalance" defaultMessage="Available: " />
          ) : (
            <FormattedMessage id="partial767" defaultMessage="Balance: " />
          )}
          {available.dp(5, BigNumber.ROUND_FLOOR).toString()} {sellCoin}
        </>
      )}
    </p>
  )

  const haveFiat = new BigNumber(exHaveRate).times(haveAmount).dp(2, BigNumber.ROUND_CEIL)
  const getFiat = new BigNumber(exGetRate).times(getAmount).dp(2, BigNumber.ROUND_CEIL)
  const fiatFeeCalculation = pairFees && pairFees.buyExRate > 0 && pairFees.sellExRate > 0
    ? new BigNumber(pairFees.buyExRate)
        .times(pairFees.buy.fee)
        .plus(new BigNumber(pairFees.sellExRate).times(pairFees.sell.fee))
        .dp(2, BigNumber.ROUND_CEIL)
        .toNumber()
    : 0
  const oneCryptoCost = new BigNumber(maxBuyAmount).gt(0) ? new BigNumber(goodRate) : new BigNumber(0)
  const isPrice = oneCryptoCost.gt(0) && oneCryptoCost.isFinite() && !isNonOffers
  const isErrorNoOrders = isNoAnyOrders && haveAmount > 0 && isFullLoadingComplete
  const isErrorLowLiquidity = !isNoAnyOrders && maxAmount > 0 && isNonOffers && haveAmount > 0
  const isLowAmount = !isPending && getAmount > 0 && haveAmount > 0 && feeConsumesAmount(values)
  const blocker = getSwapBlocker(values, sellBalance, connected, !!wrongNetwork)
  const needsApproval = isTokenSell && haveAmount > 0 && !hasTokenAllowance
  const approving = needsApproval && isPendingTokenApprove
  const actionLabel = needsApproval ? (
    <FormattedMessage id="FormattedMessageIdApprove" defaultMessage="Approve {token}" values={{ token: sellCoin }} />
  ) : (
    <FormattedMessage id="partial541" defaultMessage="Exchange now" />
  )

  return (
    <div styleName="section">
      <div styleName="formExchange">
        <div styleName="userSendAndGet">
          <div>
            <SelectGroup
              activeFiat={activeFiat}
              inputValueLink={props.sendLink}
              selectedValue={haveCurrency}
              onSelect={props.onSendCurrency}
              label={<FormattedMessage id="MyOrdersYouSend" defaultMessage="You send" />}
              id="Exchange456"
              placeholder="0.00000000"
              fiat={maxAmount > 0 && isNonOffers ? 0 : haveFiat}
              currencies={currencies}
              inputToolTip={(haveType !== AddressType.Custom) && balanceTooltip}
            />

            <AddressSelect
              label={<FormattedMessage id="Exchange_FromAddress" defaultMessage="From address" />}
              currency={haveCurrency}
              balance={sellBalance}
              selectedType={haveType}
              role={AddressRole.Send}
              hasError={false}
              placeholder="From address"
              onChange={(addrData) => props.onAddress(AddressRole.Send, addrData)}
            />
          </div>

          <div styleName="switchButton">
            <Switching noneBorder onClick={props.onFlip} />
          </div>

          <div>
            <SelectGroup
              activeFiat={activeFiat}
              dataTut="get"
              inputValueLink={props.receiveLink}
              selectedValue={getCurrency}
              onSelect={props.onReceiveCurrency}
              disabled={true} // value calculated from market price
              label={<FormattedMessage id="partial255" defaultMessage="You get" />}
              id="Exchange472"
              currencies={addSelectedItems}
              fiat={getFiat}
              error={isLowAmount}
            />

            <AddressSelect
              label={<FormattedMessage id="Exchange_ToAddress" defaultMessage="To address" />}
              role={AddressRole.Receive}
              currency={getCurrency}
              balance={buyBalance}
              selectedType={getType}
              hasError={false}
              placeholder="To address"
              onChange={(addrData) => props.onAddress(AddressRole.Receive, addrData)}
            />
          </div>
        </div>

        {props.showTurboSwitch && (
          <div styleName={`swapModeSelector ${isTurboAllowed ? '' : 'disabled'}`}>
            <div styleName="toggle">
              <div styleName="toggleText">
                <FormattedMessage id="AtomicSwap_Title" defaultMessage="Atomic swap" />
              </div>
              <Toggle checked={isTurbo} isDisabled={!isTurboAllowed} onChange={props.onToggleTurbo} />
              <div styleName="toggleText">
                <TurboIcon />
                <span>
                  <FormattedMessage id="TurboSwap_Title" defaultMessage="Turbo swap" />
                  &nbsp;
                  <a href="https://github.com/swaponline/MultiCurrencyWallet/blob/master/docs/TURBO_SWAPS.md" target="_blank" rel="noopener noreferrer">(?)</a>
                </span>
              </div>
            </div>
          </div>
        )}

        <div styleName="errors">
          {isErrorNoOrders && (
            <p styleName="error">
              <FormattedMessage
                id="PartialPriceNoOrdersReduce"
                defaultMessage="No orders found, try later or change the currency pair"
              />
            </p>
          )}

          {wrongNetwork && !onSwitchNetwork && (
            <p styleName="error">
              <FormattedMessage
                id="chooseCorrectNetwork"
                defaultMessage="Please open connected wallet and choose {br}{chainName}"
                values={{
                  br: <br />,
                  chainName: wrongNetwork
                }}
              />
            </p>
          )}

          {isErrorLowLiquidity && (
            <p styleName="error">
              <FormattedMessage
                id="PartialPriceNoOrdersReduceAllInfo"
                defaultMessage="This trade amount is too high for present market liquidity. Please reduce amount to {maxForSell}."
                values={{
                  maxForBuy: `${maxAmount} ${buyCoin}`,
                  maxForSell: `${new BigNumber(maxBuyAmount).toFixed(8)} ${sellCoin}`,
                }}
              />
            </p>
          )}

          {isLowAmount && (
            <p styleName="error">
              <FormattedMessage
                id="ErrorBtcLowAmount"
                defaultMessage="This amount is too low, does not cover mining fee"
                values={{ btcAmount: haveCurrency === 'btc' ? haveAmount : getAmount }}
              />
            </p>
          )}

          {isDeclinedOffer && (
            <div styleName="smallError">
              <p styleName="error errorLink" onClick={props.onDeclineHelp}>
                {' '}
                <FormattedMessage
                  id="PartialOfferCantProceed1"
                  defaultMessage="Request rejected, possibly you have not complete another swap {br}{link}"
                  values={{
                    link: (
                      <a className="errorLink" role="button">
                        {' '}
                        <FormattedMessage
                          id="PartialOfferCantProceed1_1"
                          defaultMessage="Check here"
                        />
                      </a>
                    ),
                    br: <br />,
                  }}
                />
              </p>
            </div>
          )}

          {blocker === 'unsupportedAddress' && (
            <p styleName="error">
              <FormattedMessage
                id="ExchangeExternalAddressUnsupported"
                defaultMessage="Swaps are temporarily unavailable for some external addresses."
              />
            </p>
          )}
        </div>

        <div styleName="conditions">
          <div styleName="price">
            <FormattedMessage id="Exchange_BestPrice" defaultMessage="Best price:" />{' '}
            {!isPrice && !isErrorNoOrders && <InlineLoader />}
            {isPrice &&
              `1 ${buyCoin} = ${oneCryptoCost.toFixed(5)} ${sellCoin}`}
            {isErrorNoOrders && '?'}
          </div>

          <div styleName="fees">
            <div styleName="serviceFee">
              <span>
                <FormattedMessage id="Exchange_ServiceFee" defaultMessage="Service fee" />:
              </span>
              &nbsp;
              <span>0</span>
            </div>

            <div styleName="minerFee">
              <span>
                <FormattedMessage id="Exchange_MinerFees" defaultMessage="Miner fee" />:
              </span>
              &nbsp;

              {isPending ? (
                <InlineLoader />
              ) : pairFees ? (
                <span>
                  {pairFees.sell.fee} {pairFees.sell.coin} + {pairFees.buy.fee} {pairFees.buy.coin}
                  {fiatFeeCalculation > 0 && (
                    <>{' ≈ '}{activeFiat === 'USD' ? `$${fiatFeeCalculation}` : `${fiatFeeCalculation} ${activeFiat}`}</>
                  )}
                </span>
              ) : (
                <span role="alert">
                  <FormattedMessage id="ExchangeQuoteRetry" defaultMessage="Could not load fees or balances. Please refresh." />
                </span>
              )}
              <button
                type="button"
                aria-label={intl.formatMessage({
                  id: 'ExchangeRefreshFees',
                  defaultMessage: 'Refresh fees and balances',
                })}
                className="fas fa-sync-alt"
                styleName="minerFeeUpdateBtn"
                onClick={props.onRefreshFees}
                disabled={isPending}
              />
              <a
                href="https://wiki.swaponline.io/faq/why-i-pay-ming-fees-of-btc-and-eth-both-why-not-seller/"
                target="_blank" rel="noopener noreferrer"
              >
                (?)
              </a>
            </div>
          </div>
        </div>

        {isWaitForPeerAnswer && (
          <div styleName="swapStartStatus">
            <div styleName="swapStartStatusLoader">
              <InlineLoader />
            </div>
            {' '}
            <FormattedMessage
              id="partial291"
              defaultMessage="Waiting for another participant (30 sec)"
            />
          </div>
        )}

        <div styleName="buttons">
          {onSwitchNetwork && !needsApproval ? (
            <Button styleName="button" onClick={onSwitchNetwork} blue>
              <FormattedMessage
                id="switchToCorrectNetwork"
                defaultMessage="Switch to {br}{chainName}"
                values={{ br: <br />, chainName: wrongNetwork }}
              />
            </Button>
          ) : (
            <Button
              id="exchangeButton"
              styleName="button"
              onClick={needsApproval ? props.onApprove : props.onSwap}
              disabled={!!blocker || approving}
              pending={approving}
              blue
            >
              {blocker ? blockedLabels[blocker] : actionLabel}
            </Button>
          )}

          <Button
            id="createOrderReactTooltipMessageForUser"
            styleName={`button ${haveBalance ? '' : 'noMoney'}`}
            onClick={haveBalance ? props.onCreateOffer : undefined}
            link
          >
            <FormattedMessage id="orders128" defaultMessage="Create offer" />
          </Button>

          <ThemeTooltip
            id="createOrderReactTooltipMessageForUser"
            effect="solid"
            place="bottom"
          >
            {haveBalance ? (
              <FormattedMessage
                id="createOrderMessageForUser"
                defaultMessage="You must be online all the time, otherwise your order will not be visible to other users"
              />
            ) : (
              <FormattedMessage
                id="createOrderNoManyMessageForUser"
                defaultMessage="Top up your balance"
              />
            )}
          </ThemeTooltip>
          {liquidityUrl && (
            <div styleName="link button-like liquidity">
              <a href={liquidityUrl}>
                <FormattedMessage id="AddLiquidity" defaultMessage="Add Liquidity" />
              </a>
            </div>
          )}

          {props.hasIncompleteSwaps && (
            <Button blue styleName="buttonContinueSwap" onClick={props.onContinue}>
              <FormattedMessage id="continueDeclined977" defaultMessage="Continue your swaps" />
            </Button>
          )}
        </div>

        <div styleName="networkStatusPlace">
          <NetworkStatus />
        </div>
      </div>
    </div>
  )
}

export default CSSModules(AtomicSwapForm, styles, { allowMultiple: true })
