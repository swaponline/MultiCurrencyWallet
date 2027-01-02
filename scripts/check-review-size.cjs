const { execFileSync } = require('node:child_process')
const path = require('node:path')
const fs = require('node:fs')
const { TextDecoder } = require('node:util')

// Keep in sync with scripts/security/diff_audit.py at the pin in security-audit.yml.
// The review uses UTF-8 bytes of the diff with 40 lines of context, including its headers.
const fileLimit = 500_000
const partLimit = 30_000
const crossLimit = 120_000
const partCountLimit = 40
const locks = new Set(['package-lock.json', 'composer.lock', 'poetry.lock', 'uv.lock', 'yarn.lock', 'pnpm-lock.yaml'])
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })

// Larger diffs use numbered rows and repeat the previous 20 rows at each cut.
// Track only row sizes and coordinates. Never print the source text.
function splitPoints(diff) {
  const rows = []
  let oldLine, newLine
  for (const row of diff.split('\n')) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(row)
    if (hunk) {
      oldLine = Number(hunk[1])
      newLine = Number(hunk[2])
    } else if (oldLine !== undefined && /^[ +\-]/.test(row)) {
      const old = row[0] === '+' ? '-' : oldLine++
      const next = row[0] === '-' ? '-' : newLine++
      const location = 'old:' + old + ' new:' + next
      rows.push({ location, bytes: location.length + Buffer.byteLength(row) + 2 })
    }
  }

  const cuts = []
  const ranges = []
  let start = 0
  while (start < rows.length) {
    let stop = start
    let size = 0
    while (stop < rows.length && size < partLimit) size += rows[stop++].bytes
    ranges.push({ first: rows[start].location, last: rows[stop - 1].location })
    if (stop === rows.length) break
    cuts.push(rows[stop - 1].location)
    start = Math.max(start + 1, stop - 20)
  }
  return { cuts, ranges }
}

function measure(file, raw) {
  const bytes = raw.length
  if (bytes > fileLimit) return { file, bytes, error: 'over 500000 bytes' }
  let diff
  try {
    diff = decoder.decode(raw)
  } catch {
    return { file, bytes, error: 'non-UTF-8 diff' }
  }
  if (/^(?:Binary files .+ differ|GIT binary patch)$/m.test(diff)) {
    return { file, bytes, error: 'binary diff' }
  }
  if (bytes > partLimit) return { file, bytes, ...splitPoints(diff) }
  return { file, bytes, cuts: [] }
}

function summarize(files) {
  const reviewed = files.filter(item => !item.error)
  const related = reviewed.filter(item => !locks.has(path.posix.basename(item.file)))
  const crossBytes = related.length < 2 ? 0 :
    related.reduce((sum, item) => sum + item.bytes, related.length - 1)
  const parts = reviewed.reduce((sum, item) => sum + 1 + item.cuts.length, crossBytes ? 1 : 0)
  return { files, parts, crossBytes }
}

function inspect(args, cwd = process.cwd()) {
  const git = (args, maxBuffer = 16 * 1024 * 1024) => execFileSync('git', ['--literal-pathspecs', ...args], {
    cwd, maxBuffer, stdio: ['ignore', 'pipe', 'pipe'],
  })
  const ref = name => git(['rev-parse', '--verify', '--end-of-options', name + '^{commit}']).toString().trim()
  const listParts = args[0] === '--parts'
  if (listParts) args = args.slice(1)
  const cached = args[0] === '--cached'
  const refs = cached ? args.slice(1) : args
  if (refs.length > (cached ? 1 : 2) || refs.some(name => name.startsWith('-'))) {
    throw new Error('Usage: check-review-size.cjs [--parts] [base [head]] or [--parts] --cached [base]')
  }
  const base = ref(refs[0] || (cached ? 'HEAD' : 'origin/master'))
  const head = ref(refs[1] || 'HEAD')
  if (cached && git(['ls-files', '--unmerged', '-z']).length) throw new Error('Resolve staged conflicts first')

  // A staged merge will have more than one parent. Using HEAD alone would count
  // unrelated changes pulled in from the base branch as changes made by this PR.
  const parents = [head]
  if (cached && refs.length) {
    const marker = path.resolve(cwd, git(['rev-parse', '--git-path', 'MERGE_HEAD']).toString().trim())
    if (fs.existsSync(marker)) {
      for (const sha of fs.readFileSync(marker, 'utf8').trim().split(/\r?\n/)) {
        if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha)) throw new Error('Invalid merge parent')
        parents.push(sha)
      }
    }
  }
  const ancestor = git(['merge-base', base, ...parents]).toString().trim()
  const diff = ['diff', '--no-ext-diff', '--no-textconv', '--no-color', '--no-renames',
    ...(cached ? ['--cached', ancestor] : [ancestor, head])]
  const names = decoder.decode(git([...diff, '--name-only', '-z', '--'])).split('\0').filter(Boolean)
  const files = names.map(file => {
    if (/[\x00-\x1f]/.test(file)) throw new Error('Control character in changed path')
    try {
      return measure(file, git([...diff, '--unified=40', '--', file], fileLimit))
    } catch (error) {
      if (error.code !== 'ENOBUFS') throw error
      return { file, error: 'over 500000 bytes' }
    }
  })
  return { ...summarize(files), listParts }
}

function format({ files, parts, crossBytes, listParts }) {
  const messages = [files.length + ' changed files, ' + parts + ' review parts before limits.']
  let number = 0
  for (const { file, bytes, error, cuts, ranges } of files) {
    if (error) {
      messages.push('Skipped ' + file + ' (' + error + ').')
      continue
    }
    if (listParts) {
      if (ranges?.length) {
        for (const { first, last } of ranges) {
          messages.push('#' + (++number) + ' ' + file + ' [' + first + ' to ' + last + ']')
        }
      } else {
        messages.push('#' + (++number) + ' ' + file)
      }
    }
    if (bytes > partLimit) {
      messages.push(file + ' (' + bytes + ' bytes) needs numbered excerpts. ' +
        (cuts.length ? 'First cut after ' + cuts[0] + '.' : 'One excerpt.'))
    }
  }
  if (listParts && crossBytes) messages.push('#' + (number + 1) + ' [cross-file]')
  if (crossBytes) messages.push('Cross-file diff uses ' + crossBytes + ' of ' + crossLimit + ' bytes.')
  if (crossBytes > crossLimit) messages.push('Cross-file review will be skipped.')
  if (parts > partCountLimit) messages.push('Parts after ' + partCountLimit + ' will be skipped.')
  return messages.join('\n')
}

if (require.main === module) {
  try {
    console.log(format(inspect(process.argv.slice(2))))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}

module.exports = { format, inspect, measure, summarize }
