import config from 'app-config'
import { withoutLimitOrder } from 'common/domain/limitOrder'

export type OrderData = {
  makerAsset: string
  takerAsset: string
  getMakerAmount: string
  getTakerAmount: string
  makerAssetData: string
  takerAssetData: string
  salt: string
  permit: string
  predicate: string
  interaction: string
}

export type Order = {
  makerAmount: string
  takerAmount: string
  signature: string
  orderHash: string
  createDateTime: string
  orderMaker: string
  remainingMakerAmount: string
  makerBalance: string
  makerAllowance: string
  data: OrderData
  makerRate: string
  takerRate: string
}

interface State {
  blockchains: {
    // chain id
    [k: string]: {
      baseCurrency: string
    }
  }
  orders: {
    [k: string]: Order[]
  }
}

const blockchains = {}
const allowedCurrency = ['ETH', 'BNB', 'MATIC', 'XDAI', 'AVAX']

Object.keys(config.evmNetworks)
  .filter((currency) => allowedCurrency.includes(currency))
  .forEach((currency) => {
    const chainId = config.evmNetworks[currency].networkVersion

    blockchains[chainId] = config.evmNetworks[currency]
  })

export const initialState: State = {
  blockchains,
  orders: {},
}

export const addOrder = (state, { chainId, order }) => {
  const current: Order[] = state.orders[chainId] || []
  if (current.some(item => item.signature.toLowerCase() === order.signature.toLowerCase())) return state
  return {
    ...state,
    orders: { ...state.orders, [chainId]: [order, ...current] },
  }
}

export const addOrders = (state, { chainId, orders }) => {
  const ordersByChain: Order[] = []

  if (state.orders[chainId]) {
    ordersByChain.push(...state.orders[chainId])
  }

  ordersByChain.push(...orders)

  return {
    ...state,
    orders: {
      ...state.orders,
      [chainId]: ordersByChain,
    },
  }
}

export const removeOrder = (state, { chainId, signature }) => {
  const current: Order[] = state.orders[chainId]
  if (!current) return state
  const remaining = withoutLimitOrder(current, signature)
  if (remaining === current) return state
  return {
    ...state,
    orders: { ...state.orders, [chainId]: remaining },
  }
}

export const getOrders = (state, { orders }) => ({
  ...state,
  orders,
})
