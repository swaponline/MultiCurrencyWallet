import ghost from 'helpers/ghost'
import next from 'helpers/next'
import actions from 'redux/actions'

jest.mock('redux/actions', () => ({
  ghost: { fetchUnspents: jest.fn() },
  next: { fetchUnspents: jest.fn() },
}))
jest.mock('redux/core', () => ({ getState: jest.fn() }))
jest.mock('common/utils/request', () => ({ get: jest.fn() }))
jest.mock('helpers/externalConfig', () => ({
  opts: { fee: { ghost: { fee: 0.1 } } },
}))

test.each([
  ['GHOST', ghost, 326, 334],
  ['NEXT', next, 292, 300],
] as const)('%s keeps its configured output count for both multisig methods', async (_, wallet, multisig, twoFactor) => {
  const unspents = [{}]
  await expect(wallet.calculateTxSize({ unspents, method: 'send_multisig' })).resolves.toBe(multisig)
  await expect(wallet.calculateTxSize({ unspents, method: 'send_2fa' })).resolves.toBe(twoFactor)
})

test.each([ghost, next])('fixed, empty and supplied inputs use local size estimates', async wallet => {
  await expect(wallet.calculateTxSize({ fixed: true, method: 'swap' })).resolves.toBe(400)
  await expect(wallet.calculateTxSize({ unspents: [] })).resolves.toBe(226)
  await expect(wallet.calculateTxSize({ unspents: [{}, {}] })).resolves.toBe(379)
  await expect(wallet.calculateTxSize({ unspents: [{}], txOut: 3 })).resolves.toBe(263)
  expect(actions.ghost.fetchUnspents).not.toHaveBeenCalled()
  expect(actions.next.fetchUnspents).not.toHaveBeenCalled()
})

test('invalid sizes cannot look like empty wallets', async () => {
  await expect(ghost.calculateTxSize({ unspents: [{}], txOut: 0 })).rejects.toThrow('Invalid output count')
  await expect(next.calculateTxSize({ unspents: [{}], txOut: 2.5 })).rejects.toThrow('Invalid output count')
  await expect(ghost.calculateTxSize({ fixed: true, method: 'unknown' })).rejects.toThrow('No fixed transaction size')
  await expect(next.calculateTxSize({ unspents: [], method: 'unknown' })).rejects.toThrow('No default transaction size')
})
