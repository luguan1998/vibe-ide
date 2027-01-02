// 实测：宠物 HUD 切换 CWD 后下一次输入是否注入 <project_update>，以及切走再切回不注入
// 用法：node scripts/probe-dispatch-focus.mjs
import { spawn } from 'child_process'
import { join, resolve } from 'path'
import { mkdirSync, rmSync } from 'fs'
import { tmpdir } from 'os'

const root = resolve(import.meta.dirname, '..')
const port = 9333
const userDataDir = join(tmpdir(), 'vibe-ide-probe-focus')
rmSync(userDataDir, { recursive: true, force: true })
mkdirSync(userDataDir, { recursive: true })
const sleep = ms => new Promise(r => setTimeout(r, ms))

async function connectPage(match) {
  for (let i = 0; i < 40; i++) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
      const t = targets.find(x => x.type === 'page' && match(x.url))
      if (t) return await openWS(t.webSocketDebuggerUrl)
    } catch {}
    await sleep(500)
  }
  throw new Error('target not found')
}

async function openWS(url) {
  const ws = new WebSocket(url)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let id = 0
  const pending = new Map()
  ws.onmessage = e => { const d = JSON.parse(e.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id) } }
  const send = (m, p = {}) => new Promise((res, rej) => {
    const mid = ++id
    pending.set(mid, res)
    ws.send(JSON.stringify({ id: mid, method: m, params: p }))
    setTimeout(() => { pending.delete(mid); rej(new Error('timeout ' + m)) }, 30000)
  })
  const evalJS = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.result?.exceptionDetails) throw new Error('eval: ' + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text))
    return r.result?.result?.value
  }
  return { send, evalJS, close: () => ws.close() }
}

async function waitFor(fn, timeoutMs, label) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) {
    const v = await fn().catch(() => null)
    if (v) return v
    await sleep(400)
  }
  throw new Error('waitFor timeout: ' + label)
}

const results = []
const check = (name, ok, extra = '') => {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`)
}

const electronExe = join(root, 'node_modules', 'electron', 'dist', 'electron.exe')
const proc = spawn(electronExe, [
  `--remote-debugging-port=${port}`,
  '--no-sandbox',
  `--user-data-dir=${userDataDir}`,
  root,
  'E:/ai/testgit',
], { stdio: 'ignore', env: { ...process.env, ELECTRON_IS_DEV: '0' } })

let main, pet
try {
  main = await connectPage(u => u.includes('renderer/index.html'))
  console.log('main connected')
  const S = (id, cwd, name) => ({ id, cwd, name, activeTabId: id + '-t0', tabs: [{ id: id + '-t0', kind: 'terminal', name, cwd, active: true, createdAt: Date.now(), loaded: false }] })
  const seed = { activeTabId: 'seed-news-t0', sessions: [
    S('seed-news', 'E:\\ai\\news', 'news'),
    S('seed-testgit', 'E:\\ai\\testgit', 'testgit'),
    S('seed-claudeui', 'E:\\ai\\claudeui', 'claudeui'),
  ] }
  await main.send('Runtime.evaluate', { expression: `localStorage.setItem('vibe-ide-open-sessions', ${JSON.stringify(JSON.stringify(seed))})` })
  await main.send('Page.enable')
  await main.send('Page.reload')
  await sleep(8000)

  pet = await connectPage(u => u.includes('renderer-pet'))
  console.log('pet connected')

  await waitFor(() => pet.evalJS(`!!document.querySelector('.desktop-pet__hitarea')`), 15000, 'pet hitarea')
  await pet.evalJS(`document.querySelector('.desktop-pet__hitarea').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); true`)
  await waitFor(() => pet.evalJS(`!!document.querySelector('.desktop-pet__hud-cwd-btn')`), 8000, 'hud cwd btn')

  const clickCwd = async (name) => {
    await pet.evalJS(`document.querySelector('.desktop-pet__hud-cwd-btn')?.click(); true`)
    await waitFor(() => pet.evalJS(`document.querySelectorAll('.desktop-pet__hud-nav').length >= 2`), 5000, 'nav items')
    const names = await pet.evalJS(`Array.from(document.querySelectorAll('.desktop-pet__hud-nav')).map(b => b.textContent)`)
    console.log('nav:', JSON.stringify(names))
    const ok = await pet.evalJS(`(() => { const b = Array.from(document.querySelectorAll('.desktop-pet__hud-nav')).find(x => x.textContent.includes(${JSON.stringify(name)})); if (!b) return false; b.click(); return true })()`)
    if (!ok) throw new Error('nav item not found: ' + name)
    await sleep(900)
  }

  const sendText = async (text) => {
    await pet.evalJS(`(() => { const ta = document.querySelector('.desktop-pet__hud-input'); const set = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set; set.call(ta, ${JSON.stringify(text)}); ta.dispatchEvent(new Event('input', { bubbles: true })); ta.focus(); return true })()`)
    await sleep(200)
    await pet.evalJS(`document.querySelector('.desktop-pet__hud-input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); true`)
  }

  const botState = async () => main.evalJS(`(() => { try { const l = JSON.parse(localStorage.getItem('vibe-ide-bots-v1') || '[]'); const b = l.find(x => x.kind === 'dispatch'); return b ? { disabledCwds: b.disabledCwds || [], focusTold: b.focusTold || [] } : null } catch { return null } })()`)
  const userBubbles = async () => main.evalJS(`Array.from(document.querySelectorAll('.ai-tab__user-bubble')).map(x => x.textContent)`)

  // ── 场景 1：全部 → 单选 news，再发消息 ──
  await clickCwd('news')
  const st1 = await botState()
  check('单选 news 后 disabledCwds=另两个项目', st1 && st1.disabledCwds.length === 2 && st1.disabledCwds.includes('E:/ai/testgit') && st1.disabledCwds.includes('E:/ai/claudeui'), JSON.stringify(st1))
  await sendText('测试注入第一条')
  const st2 = await waitFor(async () => {
    const s = await botState()
    return s && s.focusTold.length === 2 ? s : null
  }, 30000, 'focusTold updated after first send')
  check('发送后 focusTold 写回为当前 disabledCwds', JSON.stringify(st2.focusTold) === JSON.stringify(st2.disabledCwds), JSON.stringify(st2))

  const petBubble1 = await waitFor(() => pet.evalJS(`(() => { const b = document.querySelector('.desktop-pet__hud-input-bubble'); return b && b.textContent.includes('测试注入第一条') ? b.textContent : null })()`), 10000, 'pet bubble 1')
  check('宠物气泡只显示原话（无 project_update 块）', petBubble1 === '测试注入第一条', JSON.stringify(petBubble1))

  // 主窗口切到 BotChat 查看真实发送内容
  await main.evalJS(`(() => { const s = Array.from(document.querySelectorAll('.bot-slot')).find(x => x.textContent.includes('宠物')); if (s) s.click(); return !!s })()`)
  const bubbles1 = await waitFor(async () => {
    const arr = await userBubbles()
    return arr.some(t => t.includes('测试注入第一条')) ? arr : null
  }, 15000, 'bot chat user bubble 1')
  const msg1 = bubbles1.find(t => t.includes('测试注入第一条')) || ''
  console.log('MESSAGE1 >>>\n' + msg1 + '\n<<<')
  check('注入块格式正确且带关注/移出', msg1.startsWith('<project_update>\n关注：news (E:\\ai\\news) ｜ 移出：') && msg1.includes('testgit (E:\\ai\\testgit)') && msg1.includes('claudeui (E:\\ai\\claudeui)') && msg1.includes('仅关注中的项目参与调度。\n</project_update>\n测试注入第一条'))

  // ── 场景 2：news → testgit → news（中间切换两次），发送不注入 ──
  await clickCwd('testgit')
  await clickCwd('news')
  const st3 = await botState()
  check('切走再切回后 disabledCwds 与 focusTold 相同', JSON.stringify(st3.disabledCwds) === JSON.stringify(st3.focusTold), JSON.stringify(st3))
  const beforeCount = (await userBubbles()).length
  await sendText('测试注入第二条')
  const bubbles2 = await waitFor(async () => {
    const arr = await userBubbles()
    return arr.length > beforeCount && arr.some(t => t.includes('测试注入第二条')) ? arr : null
  }, 20000, 'bot chat user bubble 2')
  const msg2 = bubbles2.find(t => t.includes('测试注入第二条')) || ''
  console.log('MESSAGE2 >>>\n' + msg2 + '\n<<<')
  check('切走再切回后发送不注入', msg2 === '测试注入第二条', JSON.stringify(msg2))
  const st4 = await botState()
  check('focusTold 保持为 news 单选状态', JSON.stringify(st4.focusTold) === JSON.stringify(st4.disabledCwds), JSON.stringify(st4))
} catch (e) {
  console.error('PROBE ERROR:', e.message)
  results.push({ name: 'probe', ok: false })
} finally {
  try { await main?.send('Browser.close') } catch {}
  await sleep(800)
  try { proc.kill() } catch {}
  const failed = results.filter(r => !r.ok)
  console.log(`\nRESULT: ${results.length - failed.length}/${results.length} passed`)
  process.exit(failed.length ? 1 : 0)
}
