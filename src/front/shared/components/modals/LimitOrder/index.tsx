import { Component } from 'react'
import { FormattedMessage } from 'react-intl'
import { connect } from 'redaction'
import { createLatestRead } from 'common/helpers/latestRead'
import { LimitAsset, prepareLimitOrder } from 'common/domain/limitOrder'
import { needsApproval } from 'common/domain/tokenAllowance'
import erc20Like from 'helpers/erc20Like'
import { feedback, externalConfig, constants, transactions, metamask } from 'helpers'
import actions from 'redux/actions'
import Link from 'local_modules/sw-valuelink'
import ModalForm from './ModalForm'

type ComponentProps = {
  name: string
  allCurrencies: IUniversalObj[]
  tokensWallets: IUniversalObj
}

type Approval = 'idle' | 'checking' | 'required' | 'ready' | 'failed'
type Order = NonNullable<ReturnType<typeof prepareLimitOrder>>
type ComponentState = ReturnType<typeof selectPair> & {
  makerAmount: string
  takerAmount: string
  approval: Approval
  checkedKey?: string
  isPending: boolean
}

const noCurrency = { blockchain: '-', fullTitle: '-', name: '-', value: '', notExist: true }

function selectPair(allCurrencies: ComponentProps['allCurrencies'], maker?: string, taker?: string) {
  const { currencies, wrongNetwork } = actions.oneinch.filterCurrencies({
    currencies: allCurrencies, onlyTokens: true,
  })
  const makerAsset = currencies.find(item => item.value === maker) || currencies[0] || noCurrency
  const takerList = currencies.filter(item =>
    item.blockchain === makerAsset.blockchain && item.value !== makerAsset.value)
  const takerAsset = takerList.find(item => item.value === taker) || takerList[0] || noCurrency
  const wallet = (currency: string): LimitAsset | undefined => {
    const asset = currency && actions.core.getWallet({ currency })
    if (!asset || !asset.address || !asset.contractAddress || !asset.tokenKey || !asset.baseCurrency ||
        !asset.standard || asset.decimals === undefined || asset.balance === undefined) return
    const { tokenKey, standard, baseCurrency, contractAddress, address, decimals, balance } = asset
    return { tokenKey, standard, baseCurrency, contractAddress, address, decimals, balance }
  }
  const makerWallet = wallet(makerAsset.value)
  const takerWallet = wallet(takerAsset.value)

  return {
    wrongNetwork, makerAsset, takerAsset, makerWallet, takerWallet,
    network: externalConfig.evmNetworks[makerAsset.blockchain],
    currencies: currencies.length ? currencies : [noCurrency],
    takerList: takerList.length ? takerList : [noCurrency],
    enoughSwapCurrencies: !!makerWallet && !!takerWallet,
  }
}

class LimitOrder extends Component<ComponentProps, ComponentState> {
  private readonly reads = createLatestRead()
  private timer?: ReturnType<typeof setTimeout>
  private closed = false
  private submitting = false
  private created = false

  constructor(props: ComponentProps) {
    super(props)
    this.state = {
      ...selectPair(props.allCurrencies),
      makerAmount: '', takerAmount: '', approval: 'idle', isPending: false,
    }
  }

  componentDidUpdate(prevProps: ComponentProps, prevState: ComponentState) {
    const { makerAsset, takerAsset, makerAmount, takerAmount } = this.state
    if (prevProps.allCurrencies !== this.props.allCurrencies || prevProps.tokensWallets !== this.props.tokensWallets) {
      const pair = selectPair(this.props.allCurrencies, makerAsset.value, takerAsset.value)
      const samePair = pair.makerAsset.value === makerAsset.value && pair.takerAsset.value === takerAsset.value
      this.setState({ ...pair, makerAmount: samePair ? makerAmount : '', takerAmount: samePair ? takerAmount : '' })
      return
    }

    if (prevState.makerAmount !== makerAmount || prevState.takerAmount !== takerAmount ||
        prevState.makerWallet !== this.state.makerWallet || prevState.takerWallet !== this.state.takerWallet ||
        prevState.wrongNetwork !== this.state.wrongNetwork) {
      this.scheduleCheck()
    }
  }

  componentWillUnmount() {
    this.closed = true
    clearTimeout(this.timer)
    this.reads.cancel()
  }

  private draft() {
    const { network, makerWallet, takerWallet, wrongNetwork, makerAmount, takerAmount } = this.state
    if (!makerWallet || !takerWallet || !network || wrongNetwork) return
    if (metamask.isConnected() && (
      metamask.getChainId() !== network.networkVersion ||
      metamask.getAddress()?.toLowerCase() !== makerWallet.address?.toLowerCase()
    )) return
    return prepareLimitOrder({
      maker: makerWallet, taker: takerWallet, makerAmount, takerAmount,
      chainId: network.networkVersion,
      spender: externalConfig.limitOrder?.[makerWallet.baseCurrency?.toLowerCase()],
    })
  }

  private scheduleCheck() {
    this.reads.cancel()
    clearTimeout(this.timer)
    if (this.closed || this.submitting) return
    const draft = this.draft()
    this.setState({ approval: draft ? 'checking' : 'idle', checkedKey: undefined })
    if (draft) this.timer = setTimeout(this.checkMakerAllowance, 300)
  }

  private checkMakerAllowance = async () => {
    clearTimeout(this.timer)
    const draft = this.draft()
    if (!draft || this.closed) return
    if (!this.submitting) this.setState({ approval: 'checking', checkedKey: undefined })
    let checked: Approval | undefined
    await this.reads.run(
      async () => {
        const value = await erc20Like[draft.standard].readAllowance(draft.allowance)
        return needsApproval(value, draft.order.makerAmount)
      },
      required => {
        if (this.draft()?.key !== draft.key) {
          this.setState({ approval: 'idle', checkedKey: undefined })
          return
        }
        checked = required ? 'required' : 'ready'
        this.setState({ approval: checked, checkedKey: draft.key })
      },
      () => this.setState({ approval: 'failed', checkedKey: undefined }),
    )
    return checked
  }

  private submit = async (action: 'required' | 'ready') => {
    const draft = this.draft()
    if (this.created || this.submitting || this.closed || !draft || this.state.approval !== action ||
        this.state.checkedKey !== draft.key) return
    this.submitting = true
    this.setState({ isPending: true })
    try {
      const checked = await this.checkMakerAllowance()
      if (this.closed || this.draft()?.key !== draft.key || checked !== action) return
      if (action === 'required') await this.approve(draft)
      else await this.createOrder(draft)
    } catch (error) {
      if (!this.closed) {
        const message = error instanceof Error ? error.message : String(error)
        actions.notifications.show(constants.notifications.ErrorNotification, { error: message })
        feedback.oneinch.failed(message)
      }
    } finally {
      this.submitting = false
      if (!this.closed) {
        this.setState({ isPending: false })
        if (this.draft()?.key !== draft.key) this.scheduleCheck()
      }
    }
  }

  private async approve({ allowance, tokenKey, standard, order }: Order) {
    const hash = await actions[standard].approve({
      from: allowance.owner, to: allowance.spender, name: tokenKey, amount: order.makerAmount,
    })
    actions.notifications.show(constants.notifications.Transaction, {
      link: transactions.getLink(order.baseCurrency, hash), completed: true,
    })
    if (!this.closed) await this.checkMakerAllowance()
  }

  private async createOrder({ order }: Order) {
    const response = await actions.oneinch.createLimitOrder(order)
    if (!response || typeof response !== 'object' || !('success' in response) || !response.success) {
      actions.notifications.show(constants.notifications.Message, {
        message: <FormattedMessage id="limitOrderIsNotCreated" defaultMessage="Something went wrong. Try again later" />,
      })
      return
    }

    this.created = true
    if (!this.closed) actions.modals.close(this.props.name)
    actions.notifications.show(constants.notifications.Message, {
      message: <FormattedMessage id="limitOrderCreated" defaultMessage="You have successfully created the order" />,
    })
    await actions.oneinch.fetchLatestLimitOrder({ chainId: order.chainId, owner: order.makerAddress })
  }

  private selectMakerAsset = (value) => {
    if (this.submitting) return
    this.setState({ ...selectPair(this.props.allCurrencies, value.value), makerAmount: '', takerAmount: '' })
  }

  private selectTakerAsset = (value) => {
    if (this.submitting) return
    this.setState({
      ...selectPair(this.props.allCurrencies, this.state.makerAsset.value, value.value),
      takerAmount: '',
    })
  }

  render() {
    const { makerAsset, takerAsset, makerWallet, takerWallet, approval, isPending, checkedKey } = this.state
    const draft = this.draft()
    const canSubmit = !!draft && draft.key === checkedKey && !isPending

    return (
      <ModalForm
        wrongNetwork={this.state.wrongNetwork}
        enoughSwapCurrencies={this.state.enoughSwapCurrencies}
        modalName={this.props.name}
        stateReference={Link.all(this, 'makerAmount', 'takerAmount')}
        availableCurrencies={this.state.currencies}
        takerList={this.state.takerList}
        makerAsset={makerAsset}
        makerWallet={makerWallet || {}}
        takerAsset={takerAsset}
        takerWallet={takerWallet || {}}
        blockApprove={!canSubmit || approval !== 'required'}
        blockCreation={!canSubmit || approval !== 'ready'}
        isPending={isPending || approval === 'checking'}
        selectMakerAsset={this.selectMakerAsset}
        selectTakerAsset={this.selectTakerAsset}
        retry={draft && approval === 'failed' ? this.checkMakerAllowance : undefined}
        needMakerApprove={approval === 'required'}
        approve={() => this.submit('required')}
        createOrder={() => this.submit('ready')}
      />
    )
  }
}

export default connect(({ currencies, user }) => ({
  allCurrencies: currencies.items,
  tokensWallets: user.tokensData,
}))(LimitOrder)
