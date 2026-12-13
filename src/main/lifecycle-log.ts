import { app, BrowserWindow, powerMonitor, screen } from 'electron'
import { appendFileSync, mkdirSync, renameSync, statSync, unlinkSync } from 'fs'
import { join } from 'path'

let logPath = ''

function write(line: string): void {
  if (!logPath) return
  try {
    appendFileSync(logPath, `${new Date().toISOString()} [${process.pid}] ${line}\n`)
  } catch {}
}

export function lifecycleLog(line: string): void {
  write(line)
}

function safeUrl(wc: Electron.WebContents | undefined): string {
  try {
    return wc && !wc.isDestroyed() ? wc.getURL().slice(0, 120) : '-'
  } catch {
    return '-'
  }
}

export function initLifecycleLog(): void {
  try {
    const dir = join(app.getPath('userData'), 'logs')
    mkdirSync(dir, { recursive: true })
    logPath = join(dir, 'lifecycle.log')
    try {
      if (statSync(logPath).size > 5 * 1024 * 1024) {
        try { unlinkSync(`${logPath}.old`) } catch {}
        renameSync(logPath, `${logPath}.old`)
      }
    } catch {}
    write(`APP START ${app.getVersion()} packaged=${app.isPackaged} argv=${process.argv.slice(1).join(' ')}`)
  } catch {
    return
  }

  process.on('exit', (code) => write(`process exit code=${code}`))
  process.on('uncaughtException', (err) => write(`uncaughtException ${err?.stack || err}`))
  process.on('unhandledRejection', (reason) => {
    const e = reason as Error
    write(`unhandledRejection ${e?.stack || String(reason)}`)
  })

  app.on('before-quit', () => write('app before-quit'))
  app.on('will-quit', () => write('app will-quit'))
  app.on('quit', () => write('app quit'))
  app.on('window-all-closed', () => write('app window-all-closed'))
  app.on('render-process-gone', (_e, wc, details) => {
    write(`app render-process-gone url=${safeUrl(wc)} reason=${details.reason} exitCode=${details.exitCode}`)
  })
  app.on('child-process-gone', (_e, details) => {
    write(`app child-process-gone type=${details.type} reason=${details.reason} exitCode=${details.exitCode}`)
  })

  app.whenReady().then(() => {
    powerMonitor.on('suspend', () => write('power suspend'))
    powerMonitor.on('resume', () => write('power resume'))
    powerMonitor.on('lock-screen', () => write('power lock-screen'))
    powerMonitor.on('unlock-screen', () => write('power unlock-screen'))
    screen.on('display-added', (_e, d) => write(`display added id=${d.id}`))
    screen.on('display-removed', (_e, d) => write(`display removed id=${d.id}`))
    screen.on('display-metrics-changed', (_e, d, changed) => write(`display metrics changed id=${d.id} ${changed.join(',')}`))
  })

  setInterval(() => {
    const m = process.memoryUsage()
    const wins = BrowserWindow.getAllWindows()
      .map((w) => `${w.getTitle() || '-'}:${w.isVisible() ? 'visible' : 'hidden'}:${w.isMinimized() ? 'min' : ''}`)
      .join(' | ')
    write(`mem rss=${Math.round(m.rss / 1048576)}MB heap=${Math.round(m.heapUsed / 1048576)}MB windows=[${wins}]`)
  }, 60_000)
}

export function logWindowLifecycle(win: BrowserWindow, name: string): void {
  const events = ['close', 'closed', 'hide', 'show', 'minimize', 'restore', 'unresponsive', 'responsive'] as const
  for (const ev of events) {
    win.on(ev as 'close', () => write(`window[${name}] ${ev}`))
  }
  win.webContents.on('render-process-gone', (_e, details) => {
    write(`webContents[${name}] render-process-gone reason=${details.reason} exitCode=${details.exitCode}`)
  })
  win.webContents.on('destroyed', () => write(`webContents[${name}] destroyed`))
  win.webContents.on('preload-error', (_e, p, err) => {
    write(`webContents[${name}] preload-error ${p} ${err?.stack || err}`)
  })
}
