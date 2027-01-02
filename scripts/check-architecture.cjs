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

// Webpack consults these roots before node_modules, including for bare imports.
// A directory without an index (e.g. shared/redux) does not hide an npm package.
const frontModules = new Set()
for (const base of ['client', 'shared', 'local_modules']) {
  const dir = path.join(root, 'src/front', base)
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (fs.readdirSync(path.join(dir, entry.name)).some(name => /^index\.(jsx?|tsx?)$/.test(name))) {
        frontModules.add(entry.name)
      }
    } else if (/\.(jsx?|tsx?)$/.test(entry.name)) {
      frontModules.add(entry.name.replace(/\.[^.]+$/, ''))
      frontModules.add(entry.name)
    }
  }
}

function destination(file, request) {
  const posix = path.posix
  const name = request.slice(request.lastIndexOf('!') + 1).split(/[?#]/)[0]
  if (name.startsWith('.')) {
    return posix.join('src', posix.dirname(file), name).replace(/^src\//, '')
  }
  const paths = compilerOptions.paths
  const prefix = name.split('/')[0]
  const alias = Object.hasOwn(paths, name) ? paths[name] : name.includes('/') && paths[prefix + '/*']
  if (alias) {
    return posix.normalize(alias[0].replace('*', name.slice(prefix.length + 1))).replace(/^src\//, '')
  }
  if (frontModules.has(prefix)) return 'front/' + name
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
    const allowed = file.startsWith('common/domain/')
      ? target.startsWith('common/domain/') || name === 'bignumber.js'
      : !Object.hasOwn(layers, to) || layers[layer].includes(to)
    if (!allowed) {
      const line = source.slice(0, pos).split('\n').length
      errors.push('src/' + file + ':' + line + ' imports ' + name + ' (' + layer + ' -> ' + to + ')')
    }
  }
  return errors
}

if (require.main === module) {
  const files = ts.sys.readDirectory(path.join(root, 'src'), ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts'],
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
