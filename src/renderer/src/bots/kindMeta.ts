import { Globe, Palette, Send, Sparkles, Workflow } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { BotKind } from '@shared/types'

export const BOT_KIND_LABELS: Record<BotKind, string> = {
  dispatch: 'Dispatcher',
  appearance: 'Appearance',
  codegraph: 'Code Graph',
  browser: 'Browser Control',
  custom: 'Custom',
}

export const BOT_KIND_ICONS: Record<BotKind, LucideIcon> = {
  dispatch: Send,
  appearance: Palette,
  codegraph: Workflow,
  browser: Globe,
  custom: Sparkles,
}
