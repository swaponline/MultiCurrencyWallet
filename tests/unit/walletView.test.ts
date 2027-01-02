import { walletReader, walletView } from 'common/domain/walletSelection'

test('building a public wallet does not read a credential or copy an unknown field', () => {
  const credential = jest.fn(() => 'fake')
  const data = Object.defineProperty({ address: 'owner', newSigningFeature: jest.fn() }, 'privateKey', {
    enumerable: true, get: credential,
  })
  expect(walletView(data)).toEqual({ address: 'owner' })
  expect(credential).not.toHaveBeenCalled()
})

test('price metadata has its own allowlist and belongs to the caller', () => {
  const infoAboutCurrency = { price: 4, price_fiat: 2, price_btc: 1, account: 'fake', apply: jest.fn() }
  const wallet = walletView({ currency: 'BTC', infoAboutCurrency, sign: jest.fn() })
  expect(wallet.infoAboutCurrency).toEqual({ price: 4, price_fiat: 2, price_btc: 1 })
  expect(wallet.infoAboutCurrency).not.toBe(infoAboutCurrency)
  expect(wallet).not.toHaveProperty('sign')
})

test('single and multisig public keys keep their encoding without sharing writable storage', () => {
  const key = Buffer.from([1, 2, 3])
  const data = { publicKey: key, publicKeys: [key, 'hex'] }
  const view = walletView(data) as typeof data
  expect(view.publicKey.toString('hex')).toBe('010203')
  expect(view.publicKeys[1]).toBe('hex')
  view.publicKey[0] = 9
  ;(view.publicKeys[0] as Buffer)[1] = 8
  view.publicKeys.pop()
  expect(key.toString('hex')).toBe('010203')
  expect(data.publicKeys).toHaveLength(2)
})

test('object and function values cannot enter scalar display fields', () => {
  expect(walletView({ address: 'ok', fullName: jest.fn(), balance: { privateKey: 'fixture' },
    publicKey: { account: 'fixture' }, isConnected: false, balanceError: null,
  })).toEqual({ address: 'ok', isConnected: false, balanceError: null })
})

test('login getters capture display fields once and return a fresh value each time', () => {
  const login = { address: 'original', publicKey: Buffer.from([1]), privateKey: 'fixture' }
  const getData = walletReader(login)
  login.address = 'changed'
  login.publicKey[0] = 2
  const first = getData()
  expect(first).toEqual({ address: 'original', publicKey: Buffer.from([1]) })
  ;(first.publicKey as Buffer)[0] = 3
  expect(getData()).toEqual({ address: 'original', publicKey: Buffer.from([1]) })
})
