import Withdraw from 'components/modals/WithdrawModal/WithdrawModal'
import Invoice from 'components/modals/InvoiceModal/InvoiceModal'
import actions from 'redux/actions'

jest.mock('react-intl', () => ({ defineMessages: messages => messages, injectIntl: View => View, FormattedMessage: () => null }))
jest.mock('redaction', () => ({ connect: () => View => View }))
jest.mock('react-css-modules', () => () => View => View)
jest.mock('react-device-detect', () => ({ isMobile: false }))
jest.mock('helpers', () => ({
  constants: { localStorage: { invoicesEnabled: 'invoices' }, tokenDecimals: {}, notifications: {}, modals: {} },
  feedback: { withdraw: { started: jest.fn(), finished: jest.fn(), failed: jest.fn() } },
  adminFee: { isEnabled: () => false },
  routing: { redirectTo: jest.fn() },
  transactions: { getInfo: () => ({ tx: 'receipt' }), getTxRouter: () => 'receipt' },
  user: { filterUserCurrencyData: items => items },
}))
jest.mock('redux/actions', () => ({
  core: { getHiddenCoins: () => [], getWallet: jest.fn(), getWallets: () => [] },
  user: { getWithdrawWallet: jest.fn() },
  invoices: { markInvoice: jest.fn(), addInvoice: jest.fn() },
  notifications: { show: jest.fn() },
  modals: { close: jest.fn(), open: jest.fn() },
  erc20: { send: jest.fn(), getBalance: jest.fn() },
}))
jest.mock('helpers/getCurrencyKey', () => key => key)
jest.mock('helpers/isConfiguredToken', () => () => true)
jest.mock('helpers/locale', () => ({}))
jest.mock('helpers/constants/TOKEN_STANDARDS', () => ({}))
jest.mock('helpers/lsDataCache', () => ({ push: jest.fn() }))
jest.mock('helpers/erc20Like', () => ({}))
jest.mock('helpers/ethLikeHelper', () => ({}))
jest.mock('helpers/domUtils', () => ({}))
jest.mock('swap.app/util/typeforce', () => ({}))
jest.mock('common/utils/coin/btc', () => ({}))
jest.mock('components/modal/Modal/Modal', () => () => null)
jest.mock('components/forms/FieldLabel/FieldLabel', () => () => null)
jest.mock('components/forms/Input/Input', () => () => null)
jest.mock('components/controls/Button/Button', () => () => null)
jest.mock('components/ui/Tooltip/Tooltip', () => () => null)
jest.mock('components/QrReader', () => () => null)
jest.mock('components/InvoiceInfoBlock/InvoiceInfoBlock', () => () => null)
jest.mock('components/AdminFeeInfoBlock/AdminFeeInfoBlock', () => () => null)
jest.mock('components/ui/CurrencySelect/CurrencySelect', () => () => null)
jest.mock('components/modals/WithdrawModal/components/CurrencyList', () => () => null)
jest.mock('components/modals/WithdrawModal/components/FeeInfoBlock', () => () => null)

const wallet = {
  currency: 'USD', tokenKey: '{eth}usd', address: 'owner', contractAddress: 'asset',
  standard: 'erc20', decimals: 6, isToken: true, balance: '10',
}
const lookup = actions.core.getWallet as jest.Mock
const withdraw = actions.user.getWithdrawWallet as jest.Mock
const send = actions.erc20.send as jest.Mock
const create = actions.invoices.addInvoice as jest.Mock
const mark = actions.invoices.markInvoice as jest.Mock

function dialog(View, data: object = {}) {
  const instance = new View({
    name: 'form', intl: { locale: 'en', formatMessage: () => '' }, coinsData: [],
    data: { address: wallet.address, currency: wallet.currency, itemCurrency: wallet, ...data },
  })
  instance.setState = (patch, done) => {
    Object.assign(instance.state, typeof patch === 'function' ? patch(instance.state) : patch)
    return done?.()
  }
  Object.assign(instance.state, { amount: '2', address: 'recipient' })
  instance.handleGoToInvoice = jest.fn()
  return instance
}

beforeEach(() => {
  jest.clearAllMocks()
  lookup.mockReturnValue(wallet)
  withdraw.mockReturnValue(wallet)
  send.mockResolvedValue({ transactionHash: 'receipt' })
  create.mockResolvedValue({ answer: 'ok', invoiceId: 'receipt' })
  mark.mockResolvedValue(true)
})

afterEach(() => { localStorage.removeItem('invoices') })

test.each([
  ['missing', false],
  ['different owner', { ...wallet, address: 'another' }],
  ['different token', { ...wallet, contractAddress: 'other' }],
  ['other chain', { ...wallet, tokenKey: '{bnb}usd' }],
  ['changed wallet type', { ...wallet, isMetamask: true }],
  ['changed precision', { ...wallet, decimals: 18 }],
])('%s blocks both a withdrawal and invoice creation', async (_, next) => {
  const payment = dialog(Withdraw)
  const invoice = dialog(Invoice, { currency: wallet.tokenKey })
  withdraw.mockReturnValue(next)
  lookup.mockReturnValue(next)
  await payment.handleSubmit()
  await invoice.handleSubmit()
  expect(send).not.toHaveBeenCalled()
  expect(create).not.toHaveBeenCalled()
  expect(payment.state.isShipped).toBe(false)
  expect(invoice.state.isShipped).toBe(false)
})

test('a balance update keeps the account, recipient and token network intact', async () => {
  const payment = dialog(Withdraw)
  withdraw.mockReturnValue({ ...wallet, balance: '9' })
  await payment.handleSubmit()
  expect(send).toHaveBeenCalledWith(expect.objectContaining({
    from: 'owner', to: 'recipient', amount: '2', name: wallet.tokenKey,
  }))
})

test('a second click before React applies the state change cannot dispatch another withdrawal', async () => {
  const payment = dialog(Withdraw)
  payment.setState = jest.fn()
  await Promise.all([payment.handleSubmit(), payment.handleSubmit()])
  expect(send).toHaveBeenCalledTimes(1)
})

test('the invoice uses the selected owner and preserves a separate payer address', async () => {
  const invoice = dialog(Invoice, { currency: wallet.tokenKey })
  await invoice.handleSubmit()
  expect(lookup).toHaveBeenCalledWith({ currency: wallet.tokenKey, address: wallet.address })
  expect(create).toHaveBeenCalledWith(expect.objectContaining({
    fromAddress: 'owner', toAddress: 'recipient', currency: '{ETH}USD',
  }))
})

test('a supplied receipt can pay an existing invoice without sending another transfer', async () => {
  const invoice = dialog(Withdraw, { invoice: { id: 'existing' } })
  invoice.state.ownTx = 'provided-receipt'
  withdraw.mockReturnValue(false)
  await invoice.handleSubmit()
  expect(actions.invoices.markInvoice).toHaveBeenCalledWith('existing', 'ready', 'provided-receipt', 'owner')
  expect(send).not.toHaveBeenCalled()
})

test.each([false, {}, { answer: 'ok' }])('unconfirmed creation response %p leaves the invoice editable', async result => {
  const onReady = jest.fn()
  const invoice = dialog(Invoice, { onReady })
  create.mockResolvedValueOnce(result)
  await invoice.handleSubmit()
  expect(invoice.state.error).toBe(true)
  expect(invoice.state.isShipped).toBe(false)
  expect(onReady).not.toHaveBeenCalled()
  expect(invoice.handleGoToInvoice).not.toHaveBeenCalled()
  await invoice.handleSubmit()
  expect(onReady).toHaveBeenCalledTimes(1)
  expect(invoice.handleGoToInvoice).toHaveBeenCalledWith('receipt')
})

test('an invoice retry after broadcast reuses the receipt and never sends another transfer', async () => {
  const onReady = jest.fn()
  const payment = dialog(Withdraw, { invoice: { id: 'existing' }, onReady })
  payment.reportError = jest.fn()
  mark.mockResolvedValueOnce(false)
  await payment.handleSubmit()
  expect(payment.reportError).toHaveBeenCalled()
  expect(payment.state.ownTx).toBe('receipt')
  expect(payment.state.isShipped).toBe(false)
  expect(actions.modals.close).not.toHaveBeenCalled()
  expect(onReady).not.toHaveBeenCalled()
  payment.state.ownTx = ''
  await payment.handleSubmit()
  payment.state.ownTx = 'receipt'
  await payment.handleSubmit()
  expect(send).toHaveBeenCalledTimes(1)
  expect(mark).toHaveBeenCalledTimes(2)
  expect(mark).toHaveBeenCalledWith('existing', 'ready', 'receipt', 'owner')
  expect(onReady).toHaveBeenCalledTimes(1)
})

test('an unconfirmed supplied receipt does not close the dialog or claim a successful payment', async () => {
  const payment = dialog(Withdraw, { invoice: { id: 'existing' } })
  payment.state.ownTx = 'provided-receipt'
  payment.reportError = jest.fn()
  mark.mockResolvedValueOnce(false)
  await payment.handleSubmit()
  expect(payment.state.isShipped).toBe(false)
  expect(payment.reportError).toHaveBeenCalled()
  expect(actions.notifications.show).not.toHaveBeenCalled()
  expect(actions.modals.close).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})
