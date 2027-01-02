import { FormattedMessage } from 'react-intl'
import { useRef } from 'react'
import CSSModules from 'react-css-modules'
import styles from './index.scss'
import ADDRESSES from 'common/helpers/constants/ADDRESSES'
import actions from 'redux/actions'
import { feedback, constants, transactions, routing } from 'helpers'
import { ComponentState, BlockReasons, Actions, Direction } from './types'
import {
  COIN_DECIMALS,
  LIQUIDITY_SOURCE_DATA,
  SEC_PER_MINUTE,
} from './constants'
import Button from 'components/controls/Button/Button'
import ReviewSwapModal from './ReviewSwapModal'


type FooterProps = {
  approvalTarget?: string
  history: any
  parentState: ComponentState
  insufficientBalanceA: boolean
  insufficientBalanceB: boolean
  isSourceMode: boolean
  sourceAction: Actions
  reportError: (e: IError) => void
  resetSwapData: VoidFunction
  resetSpendedAmount: VoidFunction
  setBlockReason: (a: BlockReasons) => void
  isApiRequestBlocking: () => boolean
  setPending: (a: boolean) => void
  onInputDataChange: VoidFunction
  finalizeApiSwapData: () => Promise<void>
  closeReview: () => void
  isCurrentSelection: (snapshot: ComponentState, target?: string) => boolean
  isCurrentReview: (data: ComponentState['swapData']) => boolean
  baseChainWallet: IUniversalObj

  hasUniSwapV3: boolean
  useUniSwapV3: boolean

  isWrapUnwrap: boolean
  isWrappedTokenA: boolean
  isWrappedTokenB: boolean
}

function Footer(props: FooterProps) {
  const {
    approvalTarget,
    history,
    parentState,
    isSourceMode,
    sourceAction,
    reportError,
    setBlockReason,
    resetSwapData,
    resetSpendedAmount,
    isApiRequestBlocking,
    insufficientBalanceA,
    insufficientBalanceB,
    setPending,
    baseChainWallet,
    onInputDataChange,
    finalizeApiSwapData,
    closeReview,
    isCurrentSelection,
    isCurrentReview,
    useUniSwapV3,
    hasUniSwapV3,
    
    isWrapUnwrap,
    isWrappedTokenA,
    isWrappedTokenB,
  } = props

  const {
    blockReason,
    network,
    spendedAmount,
    fromWallet,
    spendedCurrency,
    receivedCurrency,
    toWallet,
    swapData,
    reviewOpen,
    needApproveA,
    needApproveB,
    isPending,
    receivedAmount,
    userDeadline,
    error,
    slippage,
    currentLiquidityPair,
    swapFee,
    serviceFee,
    fiat,
    uniV3ActivePoolFee,
  } = parentState

  const submitting = useRef(false)

  // The account or amount can change before a retained button handler runs.
  const submitSelection = async (submit: () => Promise<void>) => {
    if (submitting.current || !isCurrentSelection(parentState, approvalTarget)) return
    submitting.current = true
    try {
      await submit()
    } catch (error) {
      reportError(error)
    } finally {
      submitting.current = false
    }
  }

  const approve = async (direction: Direction) => {
    if (!approvalTarget) return reportError(new Error('Missing approval target'))

    let wallet = fromWallet
    let amount = spendedAmount

    if (direction === Direction.Receive) {
      wallet = toWallet
      amount = receivedAmount
    }

    setPending(true)

    try {
      const transactionHash = await actions[wallet.standard].approve({
        from: wallet.address,
        to: approvalTarget,
        name: wallet.tokenKey,
        amount,
      })

      actions.notifications.show(constants.notifications.Transaction, {
        link: transactions.getLink(wallet.standard, transactionHash),
      })

      setPending(false)
      await onInputDataChange()
    } catch (error) {
      reportError(error)
    }
  }

  const apiSwap = async () => {
    if (submitting.current) return
    if (isSourceMode || !swapData?.data || !isCurrentReview(swapData) ||
        !approvalTarget || swapData.to !== approvalTarget || needApproveA) {
      closeReview()
      return
    }

    const baseCurrency = fromWallet.standard ? fromWallet.baseCurrency : fromWallet.currency
    const assetName = fromWallet.standard ? fromWallet.tokenKey : fromWallet.currency

    feedback.zerox.startedSwap(
      `Network: ${network.chainName}. ${fromWallet.currency} -> ${toWallet.currency}`
    )
    setPending(true)

    submitting.current = true
    try {
      const { from, to, data, gas, gasPrice, value } = swapData
      const txHash = await actions[baseCurrency.toLowerCase()].sendReadyTransaction({
        data: { from, to, data, gas, gasPrice, value, chainId: network.networkVersion },
      })

      if (txHash) {
        const txInfoUrl = transactions.getTxRouter(assetName.toLowerCase(), txHash)
        routing.redirectTo(txInfoUrl)
      }

      resetSwapData()
      resetSpendedAmount()
    } catch (error) {
      reportError(error)
    } finally {
      submitting.current = false
      setPending(false)
      closeReview()
    }
  }

  const handleWrap = async () => {
    setPending(true)

    const baseCurrency = fromWallet.standard ? fromWallet.baseCurrency : fromWallet.currency
    const result = await actions.uniswap.nativeCoinWrapper({
      baseCurrency,
      chainId: network.networkVersion,
      amount: spendedAmount,
      waitReceipt: true,
      isWrap: (isWrappedTokenB) ? true : false,
    })
    
    setPending(false)

    if (result instanceof Error) {
      if (result?.message?.match(/INSUFFICIENT_OUTPUT_AMOUNT/)) {
        setBlockReason(BlockReasons.InsufficientSlippage)
      } else {
        reportError(result)
      }
    } else if (result?.transactionHash) {
      const txInfoUrl = transactions.getTxRouter(
        fromWallet.standard ? fromWallet.tokenKey : fromWallet.currency,
        result.transactionHash
      )

      routing.redirectTo(txInfoUrl)
    }
  }

  const directSwap = async () => {
    if (sourceAction !== Actions.Swap || !isSourceMode) return

    const baseCurrency = fromWallet.standard ? fromWallet.baseCurrency : fromWallet.currency

    feedback.liquiditySource.startedSwap(
      `Network: ${network.chainName}. Source: ${
        LIQUIDITY_SOURCE_DATA[network.networkVersion]?.name
      }. Route: ${fromWallet.currency} -> ${toWallet.currency}`
    )
    setPending(true)


    try {
      let result: any = false

      if (hasUniSwapV3 && useUniSwapV3) {
        result = await actions.uniswap.swapCallbackV3({
          slippage,
          baseCurrency,
          chainId: network.networkVersion,
          owner: fromWallet.address,
          fromToken: fromWallet.contractAddress ?? ADDRESSES.EVM_COIN_ADDRESS,
          sellAmount: spendedAmount,
          fromTokenDecimals: fromWallet.decimals ?? COIN_DECIMALS,
          toToken: toWallet.contractAddress ?? ADDRESSES.EVM_COIN_ADDRESS,
          buyAmount: receivedAmount,
          toTokenDecimals: toWallet.decimals ?? COIN_DECIMALS,
          deadlinePeriod: userDeadline * SEC_PER_MINUTE,
          useFeeOnTransfer: true,
          isNative: !(fromWallet.isToken && toWallet.isToken),
          fromNative: !fromWallet.isToken,
          toNative: !toWallet.isToken,
          fee: uniV3ActivePoolFee,
        })
        
      } else {
        result = await actions.uniswap.swapCallback({
          slippage,
          routerAddress: LIQUIDITY_SOURCE_DATA[network.networkVersion]?.router,
          baseCurrency,
          owner: fromWallet.address,
          fromToken: fromWallet.contractAddress ?? ADDRESSES.EVM_COIN_ADDRESS,
          sellAmount: spendedAmount,
          fromTokenDecimals: fromWallet.decimals ?? COIN_DECIMALS,
          toToken: toWallet.contractAddress ?? ADDRESSES.EVM_COIN_ADDRESS,
          buyAmount: receivedAmount,
          toTokenDecimals: toWallet.decimals ?? COIN_DECIMALS,
          deadlinePeriod: userDeadline * SEC_PER_MINUTE,
          useFeeOnTransfer: true,
        })
      }

      setPending(false)

      if (result instanceof Error) {
        if (result?.message?.match(/INSUFFICIENT_OUTPUT_AMOUNT/)) {
          setBlockReason(BlockReasons.InsufficientSlippage)
        } else {
          reportError(result)
        }
      } else if (result?.transactionHash) {
        const txInfoUrl = transactions.getTxRouter(
          fromWallet.standard ? fromWallet.tokenKey : fromWallet.currency,
          result.transactionHash
        )

        routing.redirectTo(txInfoUrl)
      }
    } catch (error) {
      reportError(error)
    }

    setPending(false)
  }

  const addLiquidity = async () => {
    if (sourceAction !== Actions.AddLiquidity || !isSourceMode) return

    feedback.liquiditySource.addLiquidity(
      `Source: ${LIQUIDITY_SOURCE_DATA[network.networkVersion]?.name}. Asset A: ${
        fromWallet.currency
      }. Asset B: ${toWallet.currency}`
    )
    setPending(true)

    try {
      const result = await actions.uniswap.addLiquidityCallback({
        routerAddress: LIQUIDITY_SOURCE_DATA[network.networkVersion]?.router,
        baseCurrency: baseChainWallet.currency,
        // don't use slippage for the first pair creation
        slippage: currentLiquidityPair ? slippage : 0,
        tokenA: fromWallet.contractAddress ?? ADDRESSES.EVM_COIN_ADDRESS,
        tokenADecimals: fromWallet.decimals ?? COIN_DECIMALS,
        amountADesired: spendedAmount,
        tokenB: toWallet.contractAddress ?? ADDRESSES.EVM_COIN_ADDRESS,
        tokenBDecimals: toWallet.decimals ?? COIN_DECIMALS,
        amountBDesired: receivedAmount,
        owner: fromWallet.address,
        deadlinePeriod: userDeadline * SEC_PER_MINUTE,
      })

      if (result?.transactionHash) {
        const txInfoUrl = transactions.getTxRouter(
          fromWallet.standard ? fromWallet.tokenKey : fromWallet.currency,
          result.transactionHash
        )

        routing.redirectTo(txInfoUrl)
      }
    } catch (error) {
      reportError(error)
    } finally {
      setPending(false)
    }
  }

  const doNotMakeApiRequest = isApiRequestBlocking()

  const commonBlockReasons =
    isPending || (isSourceMode && !parentState.sourceChecked) ||
    (blockReason !== BlockReasons.NotApproved &&
      !!error &&
      !error.message?.match('transfer amount exceeds allowance'))
  const formFilled = !!spendedAmount && !!receivedAmount

  const approvingDoesNotMakeSense =
    sourceAction === Actions.AddLiquidity &&
    !currentLiquidityPair &&
    (insufficientBalanceA || insufficientBalanceB)

  const approveAIsAvailable =
    !commonBlockReasons && !insufficientBalanceA && spendedAmount && needApproveA
  const approveBIsAvailable =
    !commonBlockReasons && !insufficientBalanceB && receivedAmount && needApproveB

  const approveBIsNecessary = isSourceMode && sourceAction === Actions.AddLiquidity

  const apiSwapIsAvailable = swapData && !doNotMakeApiRequest && !commonBlockReasons && formFilled

  const directSwapIsAvailable =
    !commonBlockReasons && (!needApproveA || isWrapUnwrap) && !insufficientBalanceA && formFilled

  const addLiquidityIsAvailable =
    !commonBlockReasons && !needApproveA && !needApproveB && !insufficientBalanceA && !insufficientBalanceB && formFilled

  return (
    <div styleName="footer">
      {reviewOpen && swapData && (
        <ReviewSwapModal
          isPending={isPending}
          data={swapData}
          onSwap={apiSwap}
          onClose={closeReview}
          history={history}
          swapFee={swapFee}
          fiat={fiat}
          serviceFee={serviceFee}
          slippage={slippage}
          network={network}
          spendedAmount={spendedAmount}
          baseChainWallet={baseChainWallet}
          fromWallet={fromWallet}
          toWallet={toWallet}
        />
      )}
      {needApproveA && !isWrapUnwrap ? (
        <Button
          pending={isPending}
          disabled={!approveAIsAvailable || approvingDoesNotMakeSense}
          onClick={() => submitSelection(() => approve(Direction.Spend))}
          fullWidth
          brand
        >
          <FormattedMessage
            id="FormattedMessageIdApprove"
            defaultMessage="Approve {token}"
            values={{ token: spendedCurrency.name }}
          />
        </Button>
      ) : needApproveB && approveBIsNecessary && !isWrapUnwrap ? (
        <Button
          pending={isPending}
          disabled={!approveBIsAvailable || approvingDoesNotMakeSense}
          onClick={() => submitSelection(() => approve(Direction.Receive))}
          fullWidth
          brand
        >
          <FormattedMessage
            id="FormattedMessageIdApprove"
            defaultMessage="Approve {token}"
            values={{ token: receivedCurrency.name }}
          />
        </Button>
      ) : !isSourceMode ? (
        <Button pending={isPending} disabled={!apiSwapIsAvailable} onClick={() => submitSelection(finalizeApiSwapData)} brand>
          <FormattedMessage id="reviewSwap" defaultMessage="Review swap" />
        </Button>
      ) : sourceAction === Actions.Swap ? (
        <>
          {isWrapUnwrap ? (
            <Button
              pending={isPending}
              disabled={!directSwapIsAvailable}
              onClick={() => submitSelection(handleWrap)}
              brand
            >
              {isWrappedTokenA
                ? (<FormattedMessage id="quickswap_unwrap_token" defaultMessage="Unwrap coin" />)
                : (<FormattedMessage id="quickswap_wrap_token" defaultMessage="Wrap coin" />)
              }
            </Button>
          ) : (
            <Button pending={isPending} disabled={!directSwapIsAvailable} onClick={() => submitSelection(directSwap)} brand>
              <FormattedMessage id="swap" defaultMessage="Swap" />
            </Button>
          )}
        </>
      ) : sourceAction === Actions.AddLiquidity ? (
        <Button
          pending={isPending}
          disabled={!addLiquidityIsAvailable}
          onClick={() => submitSelection(addLiquidity)}
          brand
        >
          <FormattedMessage id="addLiquidity" defaultMessage="Add liquidity" />
        </Button>
      ) : null}
    </div>
  )
}

export default CSSModules(Footer, styles, { allowMultiple: true })
