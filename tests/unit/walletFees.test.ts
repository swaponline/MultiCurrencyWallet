import actions from 'redux/actions'
import { getState } from 'redux/core'
import request from 'common/utils/request'
import ghost from 'helpers/ghost'
import next from 'helpers/next'

jest.mock('redux/actions', () => ({
  ghost: { fetchUnspents: jest.fn() },
  next: { fetchUnspents: jest.fn() },
}))
jest.mock('redux/core', () => ({ getState: jest.fn() }))
jest.mock('common/utils/request', () => ({ get: jest.fn() }))
jest.mock('helpers/externalConfig', () => ({
  feeRates: { ghost: '/rates/ghost', next: '/rates/next' },
  opts: { fee: { ghost: { fee: 0.1 } } },
}))

const provider = request.get as jest.Mock

beforeEach(() => {
  jest.clearAllMocks()
  ;(getState as jest.Mock).mockReturnValue({
    user: { ghostData: { address: 'ghost-fixture' }, nextData: { address: 'next-fixture' } },
  })
  ;(actions.ghost.fetchUnspents as jest.Mock).mockResolvedValue([{}])
  ;(actions.next.fetchUnspents as jest.Mock).mockResolvedValue([{}])
  provider.mockResolvedValue({ high_fee_per_kb: '10240' })
})

test('each wallet uses its own outputs, endpoint and fee policy', async () => {
  await expect(ghost.estimateFeeValue({ method: 'send', inSatoshis: true })).resolves.toBe('2630')
  await expect(next.estimateFeeValue({ method: 'send', inSatoshis: true })).resolves.toBe('2300')
  expect(actions.ghost.fetchUnspents).toHaveBeenCalledWith('ghost-fixture')
  expect(actions.next.fetchUnspents).toHaveBeenCalledWith('next-fixture')
  expect(provider.mock.calls).toEqual([
    ['/rates/ghost', { cacheResponse: 60000 }],
    ['/rates/next', { cacheResponse: 60000 }],
  ])
})

test('a fixed swap estimate needs neither an address nor a provider when a rate is supplied', async () => {
  await expect(ghost.estimateFeeValue({ method: 'swap', fixed: true, feeRate: 10240 })).resolves.toBe('0.00004')
  expect(getState).not.toHaveBeenCalled()
  expect(actions.ghost.fetchUnspents).not.toHaveBeenCalled()
  expect(provider).not.toHaveBeenCalled()
})

test('missing multisig accounts cannot borrow the regular wallet address', async () => {
  await expect(next.estimateFeeValue({ method: 'send_multisig' })).rejects.toThrow('Missing next wallet address')
  expect(actions.next.fetchUnspents).not.toHaveBeenCalled()
})

test('an output lookup failure cannot be confused with an empty wallet', async () => {
  const read = actions.ghost.fetchUnspents as jest.Mock
  read.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ length: 1 })
  await expect(ghost.estimateFeeValue({ address: 'selected' })).rejects.toThrow('offline')
  expect(read).toHaveBeenCalledWith('selected')
  await expect(ghost.estimateFeeValue({})).rejects.toThrow('Invalid unspent outputs')
  expect(provider).not.toHaveBeenCalled()
})

test('a rate request failure still uses the configured local fee tier', async () => {
  provider.mockRejectedValueOnce(new Error('offline'))
  await expect(next.estimateFeeRate({ speed: 'normal' })).resolves.toBe(15000)
})

test('a direct size read without a supplied address uses the active account for that coin', async () => {
  await expect(ghost.calculateTxSize()).resolves.toBe(230)
  await expect(next.calculateTxSize()).resolves.toBe(230)
  expect(actions.ghost.fetchUnspents).toHaveBeenCalledWith('ghost-fixture')
  expect(actions.next.fetchUnspents).toHaveBeenCalledWith('next-fixture')
  expect(provider).not.toHaveBeenCalled()
})

test('fixed size and supplied inputs avoid reading the current account', async () => {
  await expect(ghost.calculateTxSize({ method: 'swap', fixed: true })).resolves.toBe(400)
  await expect(next.calculateTxSize({ unspents: [{}, {}] })).resolves.toBe(379)
  expect(getState).not.toHaveBeenCalled()
  expect(actions.ghost.fetchUnspents).not.toHaveBeenCalled()
  expect(actions.next.fetchUnspents).not.toHaveBeenCalled()
})

test('the default send includes the admin output and a swap omits it', async () => {
  const options = { feeRate: 10240, inSatoshis: true }
  await expect(ghost.estimateFeeValue(options)).resolves.toBe('2630')
  await expect(ghost.estimateFeeValue({ ...options, method: 'swap' })).resolves.toBe('2300')
  await expect(next.estimateFeeValue(options)).resolves.toBe('2300')
  expect(provider).not.toHaveBeenCalled()
})

test('two-factor and multisig estimates read the right account for the selected coin', async () => {
  ;(getState as jest.Mock).mockReturnValueOnce({
    user: { ghostMultisigSMSData: { address: 'ghost-2fa' } },
  }).mockReturnValueOnce({
    user: { nextMultisigUserData: { address: 'next-multisig' } },
  })
  const options = { feeRate: 10240, inSatoshis: true }
  await expect(ghost.estimateFeeValue({ ...options, method: 'send_2fa' })).resolves.toBe('3340')
  await expect(next.estimateFeeValue({ ...options, method: 'send_multisig' })).resolves.toBe('2920')
  expect(actions.ghost.fetchUnspents).toHaveBeenCalledWith('ghost-2fa')
  expect(actions.next.fetchUnspents).toHaveBeenCalledWith('next-multisig')
})

test('zero overrides cannot trigger a fallback quote', async () => {
  await expect(ghost.estimateFeeValue({ txSize: 0 })).rejects.toThrow('Invalid transaction size')
  await expect(next.estimateFeeValue({ txSize: 226, feeRate: 0 })).rejects.toThrow('Invalid fee rate')
  expect(actions.ghost.fetchUnspents).not.toHaveBeenCalled()
  expect(actions.next.fetchUnspents).not.toHaveBeenCalled()
  expect(provider).not.toHaveBeenCalled()
})

test('an invalid remote tier uses the local rate for the requested speed only', async () => {
  provider.mockResolvedValueOnce({ high_fee_per_kb: '8000', low_fee_per_kb: '545' })
  await expect(next.estimateFeeRate({ speed: 'slow' })).resolves.toBe(5000)
})
