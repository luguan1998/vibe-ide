import { useCallback, useSyncExternalStore } from 'react'

export type DraftAttachment =
  | { id: string; kind: 'prompt'; label: string; text: string }
  | { id: string; kind: 'text'; label: string; text: string }
  | { id: string; kind: 'image'; label: string; text: string; src: string; path: string; ephemeral?: boolean }
  | { id: string; kind: 'ref'; label: string; text: string }

export type AiDraft = { text: string; attachments: DraftAttachment[] }
export const EMPTY_DRAFT: AiDraft = { text: '', attachments: [] }
const EMPTY = EMPTY_DRAFT

let drafts: Record<string, AiDraft> = {}
const listeners = new Set<() => void>()
function emit() { for (const l of listeners) l() }

export const draftStore = {
  subscribe(cb: () => void) {
    listeners.add(cb)
    return () => { listeners.delete(cb) }
  },
  get(sid: string | null | undefined): AiDraft {
    return (sid && drafts[sid]) || EMPTY
  },
  update(sid: string, updater: (draft: AiDraft) => AiDraft) {
    const cur = drafts[sid] || EMPTY
    const next = updater(cur)
    if (next === cur) return
    drafts = { ...drafts, [sid]: next }
    emit()
  },
  clear(sid: string) {
    const cur = drafts[sid]
    if (!cur) return
    for (const a of cur.attachments) {
      if (a.kind === 'image' && a.ephemeral) window.api.file.delete(a.path).catch(() => {})
    }
    const next = { ...drafts }
    delete next[sid]
    drafts = next
    emit()
  },
}

export function useAiDraft(sid: string | null): AiDraft {
  const getSnapshot = useCallback(() => draftStore.get(sid), [sid])
  return useSyncExternalStore(draftStore.subscribe, getSnapshot)
}
