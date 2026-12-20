import { Dices, Globe, Palette, Send, Sparkles, Workflow } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { BotKind } from '@shared/types'

export const BOT_KINDS: BotKind[] = ['dispatch', 'appearance', 'codegraph', 'browser', 'trpg', 'custom']

export const BOT_KIND_LABELS: Record<BotKind, string> = {
  dispatch: 'Dispatcher',
  appearance: 'Appearance',
  codegraph: 'Code Graph',
  browser: 'Browser Control',
  trpg: 'Game Master',
  custom: 'Custom',
}

export const BOT_KIND_ICONS: Record<BotKind, LucideIcon> = {
  dispatch: Send,
  appearance: Palette,
  codegraph: Workflow,
  browser: Globe,
  trpg: Dices,
  custom: Sparkles,
}

export const BOT_KIND_TAGLINES: Record<BotKind, string> = {
  dispatch: 'Observes, delegates and reports across all your sessions',
  appearance: 'Reshapes the interface with CSS snippets',
  codegraph: 'Explores code and draws its call graph',
  browser: 'Drives the built-in browser by your side',
  trpg: 'Hosts tabletop RPG adventures with dice and a living world',
  custom: 'Follows the soul you wrote for it',
}

export const BOT_KIND_HINTS: Record<BotKind, string> = {
  dispatch: 'Coordinates your sessions',
  appearance: 'Tweaks the UI with CSS snippets',
  codegraph: 'Draws call graphs of code',
  browser: 'Drives the built-in browser',
  trpg: 'Hosts TRPG campaigns',
  custom: 'Follows your own soul and rules',
}
