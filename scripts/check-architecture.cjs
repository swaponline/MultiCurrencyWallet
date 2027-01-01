const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')

const root = path.resolve(__dirname, '..')
const { compilerOptions } = require('../tsconfig.json')
const layers = {
  common: ['common'],
  core: ['common', 'core'],
  front: ['common', 'core', 'front'],
  bot: ['common', 'core', 'bot'],
}

// Existing browser adapters. Remove each entry when its consumers move to front.
const legacy = {
  'common/erc20Like/index.ts': ['app-config', 'helpers', 'helpers/constants/TOKEN_STANDARDS', 'swap.app/constants/COINS'],
  'common/helpers/ethLikeHelper.ts': ['app-config', 'helpers'],
}

function destination(file, name) {
  const posix = path.posix
  if (name.startsWith('.')) return posix.join(posix.dirname(file), name)
  const paths = compilerOptions.paths
  const prefix = name.split('/')[0]
  const alias = Object.hasOwn(paths, name) ? paths[name] : name.includes('/') && paths[prefix + '/*']
  if (alias) {
    return posix.normalize(alias[0].replace('*', name.slice(prefix.length + 1))).replace(/^src\//, '')
  }
  // Babel also resolves from src and Webpack searches the shared UI directory.
  if (/^(routes|styles|assets|hooks)\//.test(name)) return 'front/shared/' + name
  return posix.normalize(name).replace(/^src\//, '')
}

function violations(file, source) {
  const layer = file.split('/')[0]
  const { importedFiles } = ts.preProcessFile(source, true, true)
  const errors = []
  for (const { fileName: name, pos } of importedFiles) {
    const target = destination(file, name)
    const to = target.split('/')[0]
    if (!Object.hasOwn(layers, to)) continue
    const allowed = file.startsWith('common/domain/') ? target.startsWith('common/domain/') : layers[layer].includes(to)
    if (!allowed && !legacy[file]?.includes(name)) {
      const line = source.slice(0, pos).split('\n').length
      errors.push('src/' + file + ':' + line + ' imports ' + name + ' (' + layer + ' -> ' + to + ')')
    }
  }
  return errors
}

if (require.main === module) {
  const files = ts.sys.readDirectory(path.join(root, 'src'), ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'],
    ['**/node_modules/**'], Object.keys(layers).map(layer => layer + '/**/*'))
  if (!files.length) throw new Error('No application files found')
  const errors = files.flatMap(file => violations(
    path.relative(path.join(root, 'src'), file).split(path.sep).join('/'), fs.readFileSync(file, 'utf8')
  ))
  console.log('Checked module boundaries in ' + files.length + ' files')
  if (errors.length) {
    console.error(errors.join('\n'))
    process.exitCode = 1
  }
}

module.exports = { violations }
