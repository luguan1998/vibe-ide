import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// 长文本气泡与用户气泡图片解析的核心不变量：
//   1. 长文本阈值以内保持原始文本渲染
//   2. @图片路径支持绝对路径（含空格）与工作区相对路径，且不被非图片后缀/邮箱误伤
//   3. 图片 token 独占一行时整行移除，混排时只去 token 保留其余文本
const root = resolve(import.meta.dirname, '..')
const outDir = join(root, 'test', '.tmp')
let L

before(async () => {
  mkdirSync(outDir, { recursive: true })
  await build({
    entryPoints: [join(root, 'src/renderer/src/components/AiTab/longText.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile: join(outDir, 'longText.mjs'),
    logLevel: 'silent',
  })
  L = await import(pathToFileURL(join(outDir, 'longText.mjs')).href)
})

after(() => {
  rmSync(join(outDir, 'longText.mjs'), { force: true })
})

const WS = 'C:\\work\\proj'

describe('long text detection', () => {
  it('short text is not long', () => {
    assert.equal(L.isLongText('hello'), false)
    assert.equal(L.isLongText('1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11'), false)
    assert.equal(L.isLongText('a'.repeat(599)), false)
    assert.equal(L.isLongText(''), false)
    assert.equal(L.isLongText('   \n  '), false)
  })

  it('long text by chars or line count', () => {
    assert.equal(L.isLongText('a'.repeat(600)), true)
    assert.equal(L.isLongText('1\n2\n3\n4\n5\n6\n7\n8\n9\n10\n11\n12'), true)
    assert.equal(L.isLongText('a\r\nb\r\nc\r\nd\r\ne\r\nf\r\ng\r\nh\r\ni\r\nj\r\nk\r\nl'), true)
  })

  it('countLines ignores leading/trailing blank lines', () => {
    assert.equal(L.countLines('\n a\nb \n'), 2)
    assert.equal(L.countLines(''), 0)
  })

  it('pastedTextTitle takes first non-empty line', () => {
    assert.equal(L.pastedTextTitle('\n  hello world \nsecond'), 'hello world')
    assert.equal(L.pastedTextTitle('   '), '')
  })
})

describe('image token parsing', () => {
  it('resolves absolute windows path with spaces', () => {
    const content = '@C:\\Users\\Foo Bar\\AppData\\Roaming\\vibe-ide\\pasted-images\\abc.png'
    const tokens = L.parseImageTokens(content, WS)
    assert.equal(tokens.length, 1)
    assert.equal(tokens[0].raw, content)
    assert.equal(tokens[0].absPath, 'C:\\Users\\Foo Bar\\AppData\\Roaming\\vibe-ide\\pasted-images\\abc.png')
  })

  it('resolves workspace relative paths', () => {
    const tokens = L.parseImageTokens('@img/shot.PNG\nnext line', WS)
    assert.equal(tokens.length, 1)
    assert.equal(tokens[0].absPath, 'C:\\work\\proj\\img\\shot.PNG')
  })

  it('ignores non-image mentions and email-like tokens', () => {
    assert.equal(L.parseImageTokens('@src/a.ts:12', WS).length, 0)
    assert.equal(L.parseImageTokens('mail foo@bar.png here', WS).length, 0)
  })

  it('relative path needs workspace', () => {
    assert.equal(L.parseImageTokens('@img/shot.png', null).length, 0)
  })

  it('strips token-only lines but keeps surrounding text', () => {
    const content = '@a.png\n@b.png\nhello'
    const tokens = L.parseImageTokens(content, WS)
    assert.equal(tokens.length, 2)
    assert.equal(L.stripImageTokens(content, tokens), 'hello')
  })

  it('strips inline token and keeps neighbors', () => {
    const content = 'look @a.png please'
    const tokens = L.parseImageTokens(content, WS)
    assert.equal(L.stripImageTokens(content, tokens), 'look  please')
  })

  it('no tokens returns content unchanged', () => {
    assert.equal(L.stripImageTokens('plain text', []), 'plain text')
  })
})
