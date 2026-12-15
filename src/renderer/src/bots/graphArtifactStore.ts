import { useCallback, useSyncExternalStore } from 'react'

let selectedBySession: Record<string, string> = {}
const listeners = new Set<() => void>()

function emit() {
  for (const l of listeners) l()
}

function subscribe(cb: () => void) {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}

function getSelected(sessionId: string | null | undefined): string | null {
  return sessionId ? selectedBySession[sessionId] ?? null : null
}

function select(sessionId: string, key: string | null) {
  const current = selectedBySession[sessionId] ?? null
  if (current === key) return
  const next = { ...selectedBySession }
  if (key == null) delete next[sessionId]
  else next[sessionId] = key
  selectedBySession = next
  emit()
}

function toggle(sessionId: string, key: string) {
  select(sessionId, selectedBySession[sessionId] === key ? null : key)
}

function clear(sessionId: string) {
  select(sessionId, null)
}

export const graphArtifactStore = {
  subscribe,
  getSelected,
  select,
  toggle,
  clear,
}

export function useSelectedGraphArtifact(sessionId: string | null | undefined): string | null {
  const getSnapshot = useCallback(() => getSelected(sessionId), [sessionId])
  return useSyncExternalStore(subscribe, getSnapshot)
}
