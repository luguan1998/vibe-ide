import { useSyncExternalStore } from 'react'
import type { BotAvatarImage } from '@shared/types'

const IMAGE_AVATAR_RE = /^avatar-.+\.(webp|png|jpe?g|gif|svg)$/i

let avatars: BotAvatarImage[] = []
let loading: Promise<BotAvatarImage[]> | null = null
const listeners = new Set<() => void>()

function emit(next: BotAvatarImage[]): void {
  avatars = next
  for (const l of listeners) l()
}

export function isImageAvatar(value: string): boolean {
  return IMAGE_AVATAR_RE.test(value)
}

export function loadBotAvatars(): Promise<BotAvatarImage[]> {
  if (!loading) {
    loading = window.api.bot.avatars()
      .then(list => { emit(list); return list })
      .catch(() => { emit([]); return [] })
  }
  return loading
}

export function useBotAvatars(): BotAvatarImage[] {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => { listeners.delete(cb) } },
    () => avatars,
    () => avatars,
  )
}

export function botAvatarUrl(name: string | undefined): string | undefined {
  if (!name) return undefined
  return avatars.find(a => a.name === name)?.url
}
