import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useTheme } from '@renderer/themes/context'
import { getMonaco } from '@renderer/utils/monacoSingleton'
import { ModalOverlay } from './ModalOverlay'
import { MdTable } from './AiTab/markdownShared'

const LANG_MAP: Record<string, string> = {
  js: 'javascript', ts: 'typescript', py: 'python', sh: 'shell',
  bash: 'shell', zsh: 'shell', rb: 'ruby', yml: 'yaml',
  md: 'markdown', jsx: 'javascript', tsx: 'typescript',
  csharp: 'csharp', cs: 'csharp', cpp: 'cpp', cc: 'cpp',
  java: 'java', kt: 'kotlin', scala: 'scala', go: 'go',
  rs: 'rust', swift: 'swift', objc: 'objective-c',
  sql: 'sql', mysql: 'sql', postgres: 'sql',
  dockerfile: 'dockerfile', make: 'makefile',
  toml: 'ini', ini: 'ini', conf: 'ini',
  less: 'less', scss: 'scss', sass: 'scss',
  xml: 'xml', svg: 'xml', html: 'html',
  lua: 'lua', r: 'r', perl: 'perl', php: 'php',
  dart: 'dart', elixir: 'elixir', erlang: 'erlang',
  graphql: 'graphql', proto: 'protobuf',
  vb: 'vb', ps1: 'powershell', ps: 'powershell',
  coffee: 'coffee', clojure: 'clojure',
}

function mapLanguage(lang: string): string {
  return LANG_MAP[lang] || lang
}

// Concurrency limiter: max 2 simultaneous colorize calls
const MAX_CONCURRENT = 2
let running = 0
const queue: (() => void)[] = []

function enqueue(task: () => void): () => void {
  let cancelled = false
  const run = () => { if (!cancelled) task() }
  if (running < MAX_CONCURRENT) {
    running++
    run()
  } else {
    queue.push(run)
  }
  return () => {
    cancelled = true
    // Remove from the pending queue so a cancelled task never occupies a
    // concurrency slot when it is eventually shifted out to run.
    const i = queue.indexOf(run)
    if (i >= 0) queue.splice(i, 1)
  }
}

function colorizeDone() {
  running--
  if (queue.length > 0) {
    running++
    queue.shift()!()
  }
}

let mermaidInitialized = false
let mermaidPromise: Promise<any> | null = null
function loadMermaid(): Promise<any> {
  if (!mermaidPromise) mermaidPromise = import('mermaid').then(m => m.default)
  return mermaidPromise
}

class MermaidErrorBoundary extends React.Component<{ children: React.ReactNode; code: string }, { hasError: boolean }> {
  constructor(props: { children: React.ReactNode; code: string }) {
    super(props)
    this.state = { hasError: false }
  }
  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="md-mermaid md-mermaid-error-state">
          <div className="md-mermaid-error">Mermaid render error</div>
          <pre><code>{this.props.code}</code></pre>
        </div>
      )
    }
    return this.props.children
  }
}

function MermaidBlock({ code }: { code: string }) {
  const { theme } = useTheme()
  const [svg, setSvg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [zoomed, setZoomed] = useState(false)
  const [scale, setScale] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const dragRef = useRef<{ dragging: boolean; startX: number; startY: number; panX: number; panY: number }>({ dragging: false, startX: 0, startY: 0, panX: 0, panY: 0 })

  useEffect(() => {
    let cancelled = false
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--ide-bg').trim()
    const bgRgb = bg.split(/\s+/).map(Number)
    const bgIsLight = bgRgb.length === 3 && (bgRgb[0] * 0.299 + bgRgb[1] * 0.587 + bgRgb[2] * 0.114) > 128
    const isDark = !theme.monacoTheme.includes('light') && !bgIsLight
    const id = `mermaid-${Math.random().toString(36).slice(2)}`
    ;(async () => {
      try {
        const mermaid = await loadMermaid()
        if (cancelled) return
        if (!mermaidInitialized) {
          mermaid.initialize({
            startOnLoad: false,
            theme: isDark ? 'dark' : 'default',
            securityLevel: 'loose',
            // 失败时 mermaid 自己清掉 append 到 body 的临时容器再 throw，否则残留 div 带 "Syntax error" SVG 永不消失
            suppressErrorRendering: true,
          })
          mermaidInitialized = true
        } else {
          mermaid.initialize({ theme: isDark ? 'dark' : 'default', suppressErrorRendering: true })
        }
        const { svg: renderedSvg } = await mermaid.render(id, code)
        if (!cancelled) {
          setSvg(renderedSvg)
          setError(null)
        }
      } catch (err: any) {
        if (!cancelled) {
          setError(err?.message || 'Mermaid render error')
          setSvg(null)
        }
      }
    })()
    return () => {
      cancelled = true
      // 兜底清掉 mermaid 失败时 append 到 body 的临时容器（d{id}/iframe），防历史残留与时序漏网
      document.querySelectorAll('body > div[id^="dmermaid-"], body > iframe[id^="imermaid-"]').forEach(el => el.remove())
    }
  }, [code, theme.monacoTheme])

  useEffect(() => {
    if (!zoomed) return
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation()
        setZoomed(false)
        setScale(1)
        setPan({ x: 0, y: 0 })
      }
    }
    window.addEventListener('keydown', handler, true)
    return () => window.removeEventListener('keydown', handler, true)
  }, [zoomed])

  if (error) {
    return (
      <div className="md-mermaid md-mermaid-error-state">
        <div className="md-mermaid-error">{error}</div>
        <pre><code>{code}</code></pre>
      </div>
    )
  }

  if (!svg) {
    return (
      <div className="md-mermaid">
        <span className="md-code-lang">mermaid</span>
        <div className="text-ide-text-muted text-sm">Rendering...</div>
      </div>
    )
  }

  return (
    <>
      <div
        className="md-mermaid cursor-zoom-in hover:shadow-lg hover:border-ide-accent/30 transition-shadow"
        onClick={() => setZoomed(true)}
      >
        <span className="md-code-lang">mermaid</span>
        <div dangerouslySetInnerHTML={{ __html: svg }} />
      </div>

      {zoomed && (
        <ModalOverlay
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 pt-10 animate-fade-in"
          onClose={() => { setZoomed(false); setScale(1); setPan({ x: 0, y: 0 }) }}
        >
          <div
            className="bg-ide-bg rounded-lg shadow-2xl w-[88vw] h-[92vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-3 py-1.5 border-b border-ide-border shrink-0 bg-ide-sidebar gap-2">
              <span className="md-code-lang static text-xs">mermaid</span>
              <div className="flex items-center gap-0.5">
                <button
                  className="w-6 h-6 rounded text-ide-text-muted hover:bg-ide-hover hover:text-ide-text flex items-center justify-center transition-colors text-sm leading-none select-none"
                  onClick={() => setScale(s => Math.max(0.1, +(s * 0.8).toFixed(2)))}
                  title="Zoom out"
                >−</button>
                <button
                  className="min-w-[42px] h-6 rounded text-xs text-ide-text-muted hover:bg-ide-hover hover:text-ide-text flex items-center justify-center transition-colors font-mono select-none"
                  onClick={() => { setScale(1); setPan({ x: 0, y: 0 }) }}
                  title="Reset zoom"
                >{Math.round(scale * 100)}%</button>
                <button
                  className="w-6 h-6 rounded text-ide-text-muted hover:bg-ide-hover hover:text-ide-text flex items-center justify-center transition-colors text-sm leading-none select-none"
                  onClick={() => setScale(s => Math.min(10, +(s * 1.25).toFixed(2)))}
                  title="Zoom in"
                >+</button>
              </div>
              <button
                className="w-5 h-5 rounded text-ide-text-muted bg-ide-hover hover:bg-ide-accent hover:text-white flex items-center justify-center transition-colors text-sm leading-none shrink-0"
                onClick={() => { setZoomed(false); setScale(1); setPan({ x: 0, y: 0 }) }}
              >
                ×
              </button>
            </div>
            <div
              className="overflow-auto p-4 flex items-center justify-center flex-1 cursor-grab"
              onWheel={(e) => {
                e.stopPropagation()
                setScale(s => {
                  const next = e.deltaY < 0 ? s * 1.15 : s * 0.85
                  return Math.min(10, Math.max(0.1, +next.toFixed(2)))
                })
              }}
              onMouseDown={(e) => {
                if (e.button !== 0) return
                dragRef.current = { dragging: true, startX: e.clientX, startY: e.clientY, panX: pan.x, panY: pan.y }
                ;(e.currentTarget as HTMLElement).style.cursor = 'grabbing'
              }}
              onMouseMove={(e) => {
                if (!dragRef.current.dragging) return
                setPan({
                  x: dragRef.current.panX + (e.clientX - dragRef.current.startX),
                  y: dragRef.current.panY + (e.clientY - dragRef.current.startY),
                })
              }}
              onMouseUp={() => {
                dragRef.current.dragging = false
              }}
              onMouseLeave={() => {
                if (dragRef.current.dragging) {
                  dragRef.current.dragging = false
                }
              }}
            >
              <div
                style={{
                  transform: `scale(${scale}) translate(${pan.x / scale}px, ${pan.y / scale}px)`,
                  transition: dragRef.current.dragging ? 'none' : 'transform 0.15s ease-out',
                }}
                dangerouslySetInnerHTML={{ __html: svg }}
              />
            </div>
          </div>
        </ModalOverlay>
      )}
    </>
  )
}

function CodeBlock({ language, code, onColorized }: { language: string; code: string; onColorized?: () => void }) {
  const { theme } = useTheme()
  const [html, setHtml] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const monacoLang = mapLanguage(language)

  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(code).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    })
  }, [code])

  // Single colorize pass that re-runs on code / language / theme change.
  // getMonaco() resolves once monaco + themes are registered; we re-check
  // `cancelled` after each async hop so a fast theme/code switch can never
  // land a stale HTML payload. This replaces the old two-effect version,
  // which captured the mount-time theme (theme was absent from its deps)
  // and silently skipped re-colorize when monacoRef wasn't ready yet — the
  // root cause of the first-paint theme/font mismatch.
  useEffect(() => {
    let cancelled = false
    let release: (() => void) | null = null
    getMonaco().then(monaco => {
      if (cancelled) return
      release = enqueue(() => {
        if (cancelled) return
        monaco.editor.colorize(code, monacoLang, { theme: theme.monacoTheme }).then((h: string) => {
          colorizeDone()
          if (!cancelled) { setHtml(h); onColorized?.() }
        }).catch(colorizeDone)
      })
    })
    return () => {
      cancelled = true
      release?.()
    }
  }, [code, monacoLang, theme.monacoTheme])

  return (
    <div className="md-code-block group">
      {language !== 'plaintext' && <span className="md-code-lang">{language}</span>}
      <button
        onClick={handleCopy}
        className="absolute bottom-1.5 right-1.5 p-1 rounded bg-ide-bg/80 hover:bg-ide-hover text-ide-text-muted hover:text-ide-text opacity-0 group-hover:opacity-100 transition-opacity z-10"
        title="Copy code"
      >
        {copied ? (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3.5 h-3.5 text-ide-success">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3.5 h-3.5">
            <rect x="9" y="9" width="13" height="13" rx="2" />
            <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
          </svg>
        )}
      </button>
      {html
        ? <pre><code dangerouslySetInnerHTML={{ __html: html }} /></pre>
        : <pre><code>{code}</code></pre>
      }
    </div>
  )
}

function getMarkdownCodeOverrides(onColorized?: () => void): Record<string, React.ComponentType<any>> {
  return {
    pre: ({ children }: any) => <>{children}</>,
    table: MdTable,
    a: (props: any) => {
      const href = props.href || ''
      const isFootnote = ('data-footnote-ref' in props) || ('data-footnote-backref' in props)
      if (!isFootnote || !href.startsWith('#')) return <a {...props} />
      return (
        <a {...props} onClick={(e) => {
          e.preventDefault()
          const target = document.getElementById(href.slice(1))
          if (!target) return
          // 手动滚动最近可滚动容器(不 scrollIntoView,避免级联滚动 overflow:hidden 祖先)
          let scroller = target.parentElement
          while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY) && scroller !== document.body) scroller = scroller.parentElement
          if (scroller === document.body) scroller = null
          if (scroller) {
            const tRect = target.getBoundingClientRect()
            const sRect = scroller.getBoundingClientRect()
            scroller.scrollTo({
              top: scroller.scrollTop + (tRect.top - sRect.top) - (sRect.height / 2 - tRect.height / 2),
              behavior: 'smooth',
            })
          }
          target.classList.remove('fn-glow')
          void target.offsetWidth
          target.classList.add('fn-glow')
          setTimeout(() => target.classList.remove('fn-glow'), 2500)
        }} />
      )
    },
    code: ({ className, children, ...props }: any) => {
      const match = /language-(\w+)/.exec(className || '')
      const code = String(children).replace(/\n$/, '')
      if (match?.[1] === 'mermaid') {
        return <MermaidErrorBoundary code={code}><MermaidBlock code={code} /></MermaidErrorBoundary>
      }
      if (match || code.includes('\n')) {
        return <CodeBlock language={match?.[1] ?? 'plaintext'} code={code} onColorized={onColorized} />
      }
      return <code className={className} {...props}>{children}</code>
    },
  }
}

export function useStableCodeOverrides(onColorized?: () => void) {
  return useMemo(() => getMarkdownCodeOverrides(onColorized), [onColorized])
}

