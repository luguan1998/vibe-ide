export interface FocusProject {
  key: string
  path: string
}

function dirName(p: string): string {
  const clean = p.replace(/\\/g, '/').replace(/\/+$/, '')
  return clean.split('/').pop() || clean
}

export function buildFocusUpdate(currentDisabled: string[], toldDisabled: string[], projects: FocusProject[]): string | null {
  const cur = new Set(currentDisabled)
  const told = new Set(toldDisabled)
  if (cur.size === told.size && Array.from(cur).every(k => told.has(k))) return null
  const pathOf = new Map<string, string>()
  for (const p of projects) if (!pathOf.has(p.key)) pathOf.set(p.key, p.path)
  const keys = Array.from(new Set([...pathOf.keys(), ...cur, ...told]))
  const fmt = (k: string) => {
    const p = pathOf.get(k) || k
    return `${dirName(p)} (${p})`
  }
  const focus = keys.filter(k => !cur.has(k))
  const removed = keys.filter(k => !told.has(k) && cur.has(k))
  const line = `关注：${focus.length ? focus.map(fmt).join('、') : '无'}${removed.length ? ` ｜ 移出：${removed.map(fmt).join('、')}` : ''}。仅关注中的项目参与调度。`
  return `<project_update>\n${line}\n</project_update>`
}
