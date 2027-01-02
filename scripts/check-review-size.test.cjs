const { test } = require('node:test')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { format, inspect, measure, summarize } = require('./check-review-size.cjs')

test('a 30000 byte diff stays whole and numbering counts UTF-8 bytes and the overlap', () => {
  const exact = Buffer.from('@@ -1 +1 @@\n-' + 'x'.repeat(29_986) + '\n')
  assert.equal(exact.length, 30_000)
  assert.deepEqual(measure('small', exact).cuts, [])
  // Each added row has 200 bytes of text plus the prefix, its coordinates and a newline.
  const text = '@@ -0,0 +1,300 @@\n' + ('+' + 'я'.repeat(100) + '\n').repeat(300)
  const file = measure('large', Buffer.from(text))
  assert.deepEqual(file.cuts, ['old:- new:140', 'old:- new:259'])
  const output = format(summarize([file]))
  assert.match(output, /First cut after old:- new:140/)
  assert.doesNotMatch(output, /я/)
})

test('old and new coordinates restart at each hunk and deletions only advance the old side', () => {
  const line = '-' + 'd'.repeat(1000) + '\n'
  const diff = '@@ -2 +2 @@\n unchanged\n@@ -700,31 +900,0 @@\n' + line.repeat(31)
  assert.deepEqual(measure('removed', Buffer.from(diff)).cuts, ['old:729 new:-'])
})

test('cross-file bytes include separators and omit lockfiles and unsupported files', () => {
  const row = (file, bytes) => ({ file, bytes, cuts: [] })
  const a = row('a', 60_000)
  const b = row('b', 59_999)
  const skip = [
    row('nested/package-lock.json', 100),
    measure('binary', Buffer.from('Binary files a/bin and b/bin differ\n')),
    measure('invalid', Buffer.from([255])),
    measure('huge', Buffer.alloc(500_001)),
  ]
  assert.equal(summarize([a, ...skip]).crossBytes, 0)
  const exact = summarize([a, b, ...skip])
  assert.equal(exact.crossBytes, 120_000)
  assert.equal(exact.parts, 4)
  assert.doesNotMatch(format(exact), /Cross-file review will be skipped/)
  assert.match(format(exact), /Skipped binary/)
  assert.match(format(exact), /Skipped invalid/)
  assert.match(format(exact), /Skipped huge/)
  assert.match(format(summarize([a, row('b', 60_000)])), /Cross-file review will be skipped/)
})

test('the cross-file pass also counts toward the 40 part cap', () => {
  const files = Array.from({ length: 40 }, (_, i) => ({ file: String(i), bytes: 42, cuts: [] }))
  assert.equal(summarize(files).parts, 41)
  assert.match(format(summarize(files)), /Parts after 40/)
  assert.doesNotMatch(format(summarize(files.slice(1))), /Parts after 40/)
})

test('compares the branch with the merge base, isolates literal file names and reads only staged edits', t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'mcw-review-'))
  t.after(() => fs.rmSync(cwd, { force: true, recursive: true }))
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
    '-c', 'commit.gpgSign=false', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8' }).trim()
  const write = (file, text) => fs.writeFileSync(path.join(cwd, file), text)
  const commit = parent => {
    git('add', '--all')
    const tree = git('write-tree')
    const sha = git('commit-tree', tree, '-m', 'fixture', ...(parent ? ['-p', parent] : []))
    git('update-ref', 'HEAD', sha)
    return sha
  }
  git('init', '-q')
  write('old.txt', 'before\n')
  const parent = commit()
  write('base-only.txt', 'unrelated\n')
  const base = commit(parent)
  git('checkout', '--quiet', '--detach', parent)
  fs.renameSync(path.join(cwd, 'old.txt'), path.join(cwd, 'moved.txt'))
  write('a[1].txt', 'literal\n')
  write('a1.txt', 'other\n')
  const head = commit(parent)
  const report = inspect([base, head], cwd)
  assert.deepEqual(report.files.map(item => item.file), ['a1.txt', 'a[1].txt', 'moved.txt', 'old.txt'])
  const raw = git('--literal-pathspecs', 'diff', '--unified=40', parent, head, '--', 'a[1].txt')
  assert.equal(report.files[1].bytes, Buffer.byteLength(raw + '\n'))
  git('merge', '--no-commit', '--no-ff', '--quiet', base)
  const merging = inspect(['--parts', '--cached', base], cwd)
  const result = git('commit-tree', git('write-tree'), '-m', 'merge fixture', '-p', head, '-p', base)
  assert.deepEqual(merging, inspect(['--parts', base, result], cwd))
  assert.equal(merging.listParts, true)
  assert.deepEqual(merging.files, report.files)
  git('merge', '--abort')
  write('a1.txt', 'staged\n')
  write('large.txt', 'b'.repeat(501_000))
  git('add', 'a1.txt', 'large.txt')
  write('a[1].txt', 'unstaged\n')
  const staged = inspect(['--cached'], cwd)
  assert.deepEqual(staged.files.map(item => item.file), ['a1.txt', 'large.txt'])
  assert.match(staged.files[1].error, /500000/)
  assert.throws(() => inspect(['--help'], cwd), /Usage/)
  assert.throws(() => inspect(['HEAD', 'HEAD', 'HEAD'], cwd), /Usage/)
})

test('part numbers disambiguate equal basenames, skipped files and overlapping lines', () => {
  const block = '@@ -800,31 +799,0 @@\n' + ('-' + 'x'.repeat(1000) + '\n').repeat(31)
  const report = summarize([
    measure('one/index.tsx', Buffer.from('@@ -1 +1 @@\n-old\n+new\n')),
    measure('image.bin', Buffer.from('Binary files a/bin and b/bin differ\n')),
    measure('two/index.tsx', Buffer.from(block)),
  ])
  const output = format({ ...report, listParts: true })
  assert.match(output, /#1 one\/index\.tsx/)
  assert.match(output, /#2 two\/index\.tsx \[old:800 new:- to old:829 new:-\]/)
  assert.match(output, /#3 two\/index\.tsx \[old:810 new:- to old:830 new:-\]/)
  assert.match(output, /#4 \[cross-file\]/)
  assert.doesNotMatch(output, /xxx/)
  assert.doesNotMatch(format(report), /#1 one/)
})
