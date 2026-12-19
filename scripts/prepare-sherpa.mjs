import { existsSync, mkdirSync, copyFileSync, readdirSync, rmSync, statSync } from 'fs'
import { spawnSync } from 'child_process'
import { createRequire } from 'module'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import { tmpdir } from 'os'
import https from 'https'

const require = createRequire(import.meta.url)
const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const RELEASE = 'v2.0.4'
const ARCHIVE = `sherpa-onnx-${RELEASE}-win-x64-shared-MD-Release-no-tts.tar.bz2`
const EXE = 'sherpa-onnx-offline-websocket-server.exe'
const target = join(root, 'resources', 'sherpa-onnx')
const targetExe = join(target, EXE)

if (process.platform !== 'win32') process.exit(0)
if (existsSync(targetExe)) process.exit(0)

const githubUrl = `https://github.com/k2-fsa/sherpa-onnx/releases/download/${RELEASE}/${ARCHIVE}`
const urls = [
  githubUrl,
  `https://gh-proxy.org/${githubUrl}`,
  `https://gh-proxy.com/${githubUrl}`,
]

function download(url, dest, redirects = 0) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'vibe-ide-build' } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode || 0) && res.headers.location) {
        res.resume()
        clearTimeout(totalTimer)
        if (redirects >= 5) return reject(new Error('too many redirects'))
        const next = new URL(res.headers.location, url).toString()
        return resolve(download(next, dest, redirects + 1))
      }
      if (res.statusCode !== 200) {
        res.resume()
        clearTimeout(totalTimer)
        return reject(new Error(`HTTP ${res.statusCode}`))
      }
      const out = createWriteStreamSafe(dest)
      res.pipe(out)
      out.on('finish', () => out.close(() => { clearTimeout(totalTimer); resolve() }))
      out.on('error', (err) => { clearTimeout(totalTimer); reject(err) })
      res.on('error', (err) => { clearTimeout(totalTimer); reject(err) })
    })
    const totalTimer = setTimeout(() => req.destroy(new Error('timeout')), 120000)
    req.on('error', (err) => { clearTimeout(totalTimer); reject(err) })
    req.setTimeout(30000, () => req.destroy(new Error('idle timeout')))
  })
}

function createWriteStreamSafe(dest) {
  const fs = require('fs')
  return fs.createWriteStream(dest)
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else out.push(full)
  }
  return out
}

async function main() {
  const work = join(tmpdir(), `vibe-sherpa-${Date.now()}`)
  mkdirSync(work, { recursive: true })
  const archivePath = join(work, ARCHIVE)
  let downloaded = false
  for (const url of urls) {
    try {
      console.log(`[sherpa] downloading ${ARCHIVE} from ${url}`)
      await download(url, archivePath)
      if (statSync(archivePath).size > 1000000) { downloaded = true; break }
    } catch (err) {
      console.warn(`[sherpa] download failed: ${err.message}`)
    }
  }
  if (!downloaded) {
    mkdirSync(target, { recursive: true })
    console.warn(`[sherpa] download failed; place ${EXE} and its DLLs in resources/sherpa-onnx manually`)
    return
  }

  const sevenZip = require('7zip-bin').path7za
  const r1 = spawnSync(sevenZip, ['x', archivePath, `-o${join(work, 'bz')}`, '-y'], { stdio: 'ignore' })
  if (r1.status !== 0) throw new Error('[sherpa] bz2 extraction failed')
  const bzFiles = readdirSync(join(work, 'bz')).filter(f => f.endsWith('.tar'))
  if (bzFiles.length === 0) throw new Error('[sherpa] tar not found after bz2 extraction')
  const r2 = spawnSync(sevenZip, ['x', join(work, 'bz', bzFiles[0]), `-o${join(work, 'tar')}`, '-y'], { stdio: 'ignore' })
  if (r2.status !== 0) throw new Error('[sherpa] tar extraction failed')

  const files = walk(join(work, 'tar'))
  const exe = files.find(f => f.toLowerCase().endsWith(`\\${EXE}`) || f.toLowerCase().endsWith(`/${EXE}`))
  if (!exe) throw new Error(`[sherpa] ${EXE} not found in archive`)
  const dlls = files.filter(f => f.toLowerCase().endsWith('.dll'))

  mkdirSync(target, { recursive: true })
  copyFileSync(exe, targetExe)
  for (const dll of dlls) {
    const dest = join(target, dll.split(/[\\/]/).pop())
    if (!existsSync(dest)) copyFileSync(dll, dest)
  }
  console.log(`[sherpa] prepared ${targetExe} + ${dlls.length} DLLs`)
}

main()
  .catch((err) => {
    console.warn(`[sherpa] ${err.message}`)
    mkdirSync(target, { recursive: true })
  })
  .finally(() => {
    try {
      const dirs = readdirSync(tmpdir()).filter(f => f.startsWith('vibe-sherpa-') && statSync(join(tmpdir(), f)).isDirectory())
      for (const d of dirs) rmSync(join(tmpdir(), d), { recursive: true, force: true })
    } catch {}
  })
