import React from 'react'
import { FormattedMessage } from 'react-intl'
import BigNumber from 'bignumber.js'
import { limitFill, FillAmounts } from 'common/domain/limitFill'
import CSSModules from 'react-css-modules'
import styles from './index.scss'
import { inputReplaceCommaWithDot } from 'helpers/domUtils'
import Link from 'local_modules/sw-valuelink'
import Input from 'components/forms/Input/Input'
import Modal from 'components/modal/Modal/Modal'
import Button from 'components/controls/Button/Button'

type ComponentProps = {
  takerWallet: IUniversalObj
  makerWallet: IUniversalObj
  order: FillAmounts
  remainingMakerAmount: string
  fillOrder: (amount: string) => void
  setModalIsOpened: (arg: boolean) => void
}

type ComponentState = {
  amount: string
}

class OrderPurchaseModal extends React.Component<ComponentProps, ComponentState> {
  constructor(props) {
    super(props)

    this.state = {
      amount: '',
    }
  }

  private fill = () => {
    const { order, takerWallet } = this.props
    return limitFill(order, takerWallet.decimals, takerWallet.balance)
  }

  onConfirm = () => {
    const quote = this.fill()?.quote(this.state.amount)
    if (quote) this.props.fillOrder(quote.amount)
  }

  onCancel = () => {
    const { setModalIsOpened } = this.props

    setModalIsOpened(false)
  }

  renderAmountParameter = (params) => {
    const { message, amount, currency } = params

    return (
      <span styleName="parameter">
        {message}
        {': '}
        <br />
        <span styleName="monostyle">
          {amount === undefined ? '-' : new BigNumber(amount).toFixed()} {currency}
        </span>
      </span>
    )
  }

  render() {
    const { takerWallet, makerWallet, remainingMakerAmount } = this.props
    const linked = Link.all(this, 'amount')
    const fill = this.fill()
    const confirmIsDisabled = !fill?.quote(this.state.amount)

    return (
      <Modal
        name="orderPurchaseModal"
        title={<FormattedMessage id="executeOrder" defaultMessage="Execute the order" />}
        onClose={this.onCancel}
      >
        <section styleName="modalContent">
          <p styleName="title">
            <FormattedMessage
              id="limitOrderFillDescription"
              defaultMessage="You are able to spend not your entire balance. Enter the amount of {sellToken} you want to spend."
              values={{
                sellToken: <b>{takerWallet.fullName}</b>,
              }}
            />
          </p>

          <p styleName="amountNotice">
            {this.renderAmountParameter({
              message: <FormattedMessage id="yourBalance" defaultMessage="Your balance" />,
              amount: takerWallet.balance,
              currency: takerWallet.currency,
            })}

            {this.renderAmountParameter({
              message: (
                <FormattedMessage
                  id="remainingMakerAmount"
                  defaultMessage="Remaining maker amount"
                />
              ),
              amount: remainingMakerAmount,
              currency: makerWallet.currency,
            })}

            {this.renderAmountParameter({
              message: (
                <FormattedMessage
                  id="remainingTakerAmount"
                  defaultMessage="Remaining taker amount"
                />
              ),
              amount: fill?.remaining,
              currency: takerWallet.currency,
            })}

            {this.renderAmountParameter({
              message: <FormattedMessage id="youCanSpend" defaultMessage="You can spend" />,
              amount: fill?.available,
              currency: takerWallet.currency,
            })}
          </p>

          <Input pattern="0-9\." onKeyDown={inputReplaceCommaWithDot} valueLink={linked.amount} />

          <div styleName="buttons">
            <Button disabled={confirmIsDisabled} brand fullWidth onClick={this.onConfirm}>
              <FormattedMessage id="confirmDialogDefaultTitle" defaultMessage="Confirm action" />
            </Button>

            <Button brand onClick={this.onCancel}>
              <FormattedMessage id="WithdrawModalCancelBtn" defaultMessage="Cancel" />
            </Button>
          </div>
        </section>
      </Modal>
    )
  }
}

export default CSSModules(OrderPurchaseModal, styles, { allowMultiple: true })
