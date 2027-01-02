import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve(import.meta.dirname, '..')
const outDir = join(root, 'test', '.tmp')
let M

before(async () => {
  mkdirSync(outDir, { recursive: true })
  await build({
    entryPoints: [join(root, 'src/renderer/src/dispatchFocusNotice.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: join(outDir, 'dispatchFocusNotice.mjs'),
  })
  M = await import(pathToFileURL(join(outDir, 'dispatchFocusNotice.mjs')).href)
})

after(() => {
  rmSync(join(outDir, 'dispatchFocusNotice.mjs'), { force: true })
})

const P = (p) => ({ key: p.replace(/\\/g, '/'), path: p })
const projects = [
  P('E:\\ai\\news'),
  P('E:\\ai\\testgit'),
  P('E:\\ai\\claudeui'),
]

describe('buildFocusUpdate', () => {
  it('状态相同不注入（包括中途来回切回原样）', () => {
    assert.equal(M.buildFocusUpdate([], [], projects), null)
    const single = ['E:/ai/testgit', 'E:/ai/claudeui']
    assert.equal(M.buildFocusUpdate(single, [...single].reverse(), projects), null)
  })

  it('全部 → 单选 news：列出关注和移出的项目', () => {
    const out = M.buildFocusUpdate(['E:/ai/testgit', 'E:/ai/claudeui'], [], projects)
    assert.equal(out, '<project_update>\n关注：news (E:\\ai\\news) ｜ 移出：testgit (E:\\ai\\testgit)、claudeui (E:\\ai\\claudeui)。仅关注中的项目参与调度。\n</project_update>')
  })

  it('news → testgit：移出只报上次关注的那一个（纯 delta）', () => {
    const out = M.buildFocusUpdate(['E:/ai/news', 'E:/ai/claudeui'], ['E:/ai/testgit', 'E:/ai/claudeui'], projects)
    assert.equal(out, '<project_update>\n关注：testgit (E:\\ai\\testgit) ｜ 移出：news (E:\\ai\\news)。仅关注中的项目参与调度。\n</project_update>')
  })

  it('发布后写回 focusTold，再发同样状态不再注入', () => {
    const cur = ['E:/ai/news', 'E:/ai/claudeui']
    const first = M.buildFocusUpdate(cur, [], projects)
    assert.ok(first)
    assert.equal(M.buildFocusUpdate(cur, cur, projects), null)
  })

  it('单选 → 全部：没有移出项', () => {
    const out = M.buildFocusUpdate([], ['E:/ai/testgit', 'E:/ai/claudeui'], projects)
    assert.equal(out, '<project_update>\n关注：news (E:\\ai\\news)、testgit (E:\\ai\\testgit)、claudeui (E:\\ai\\claudeui)。仅关注中的项目参与调度。\n</project_update>')
  })

  it('已移出但当前不在会话列表的项目仍按 key 显示', () => {
    const out = M.buildFocusUpdate(['E:/ai/news', 'E:/ai/gone'], ['E:/ai/testgit'], [{ key: 'E:/ai/news', path: 'E:\\ai\\news' }, { key: 'E:/ai/testgit', path: 'E:\\ai\\testgit' }])
    assert.equal(out, '<project_update>\n关注：testgit (E:\\ai\\testgit) ｜ 移出：news (E:\\ai\\news)、gone (E:/ai/gone)。仅关注中的项目参与调度。\n</project_update>')
  })
})
