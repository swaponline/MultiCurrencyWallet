const { test } = require('node:test')
const assert = require('node:assert/strict')
const { violations } = require('./check-architecture.cjs')

test('applications may share core and common modules', () => {
  for (const file of ['front/shared/view.tsx', 'bot/index.ts']) {
    assert.deepEqual(violations(file, "import 'swap.app'; export * from 'common/domain/network'"), [])
  }
  assert.deepEqual(violations('core/swap.app/test.ts', "import 'domain/network'; import 'web3'"), [])
})

test('shared code cannot load an application or the swap engine', () => {
  for (const source of [
    "import { x } from 'helpers'",
    "export * from 'redux/actions'",
    "require('../../front/config')",
    "import('app-config')",
    "import type { Order } from 'swap.orders/Order'",
    "import '../coins/../../bot/index'",
  ]) {
    assert.equal(violations('common/coins/index.ts', source).length, 1, source)
  }
})

test('keeps domain logic independent of API clients and applications independent of each other', () => {
  assert.equal(violations('common/domain/network.ts', "import '../utils/apiLooper'").length, 1)
  assert.equal(violations('front/client/index.ts', "import 'src/bot/app'").length, 1)
  assert.equal(violations('bot/ws.ts', "import 'components/Table'").length, 1)
  assert.deepEqual(violations('core/example.ts', "// import 'helpers'\nconst label = 'front'"), [])
})

test('domain code can only import domain modules and decimal arithmetic', () => {
  const file = 'common/domain/example.ts'
  for (const name of ['./network', 'domain/address', 'common/domain/swap', 'bignumber.js']) {
    assert.deepEqual(violations(file, "import '" + name + "'"), [])
  }
  for (const name of ['web3', 'react', 'node:fs', 'axios', 'domain/../helpers', '../../../scripts']) {
    assert.equal(violations(file, "import '" + name + "'").length, 1, name)
  }
})

test('resolves Webpack roots, loader requests and paths that re-enter src', () => {
  const file = 'common/coins/asset.ts'
  for (const name of [
    'routes', 'sw-valuelink', 'sw-valuelink/tags', 'app-config/client', 'ownBuffer.js',
    '../../../src/front/client', '!!raw-loader!shared/pages/Exchange?raw', 'src/front/shared',
  ]) {
    const errors = violations(file, "// wallet module\nexport * from '" + name + "'")
    assert.equal(errors.length, 1, name)
    assert.match(errors[0], /^src\/common\/coins\/asset\.ts:2 .*\(common -> front\)$/)
  }
  assert.deepEqual(violations(file, "import 'redux'; import '../../../src/common/domain/network'"), [])
})

test('applies the same rules to type queries, import assignments and lazy modules', () => {
  for (const source of [
    "type Settings = import('app-config/client').Settings",
    "import state = require('redux/store')",
    "const tags = () => import('sw-valuelink/tags')",
  ]) {
    assert.equal(violations('core/engine.ts', source).length, 1, source)
  }
})
