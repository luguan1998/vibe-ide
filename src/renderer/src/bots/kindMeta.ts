import { Dices, FlaskConical, Globe, Palette, Send, Sparkles, Workflow } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { BotKind } from '@shared/types'

export const BOT_KINDS: BotKind[] = ['dispatch', 'appearance', 'codegraph', 'browser', 'trpg', 'alchemy', 'custom']

export const BOT_KIND_LABELS: Record<BotKind, string> = {
  dispatch: 'Dispatcher',
  appearance: 'Manual',
  codegraph: 'Code Graph',
  browser: 'Browser Control',
  trpg: 'Game Master',
  alchemy: 'Alchemist',
  custom: 'Custom',
}

export const BOT_KIND_ICONS: Record<BotKind, LucideIcon> = {
  dispatch: Send,
  appearance: Palette,
  codegraph: Workflow,
  browser: Globe,
  trpg: Dices,
  alchemy: FlaskConical,
  custom: Sparkles,
}

export const BOT_KIND_TAGLINES: Record<BotKind, string> = {
  dispatch: 'Observes, delegates and reports across all your sessions',
  appearance: 'Manual + custom UI',
  codegraph: 'Explores code and draws its call graph',
  browser: 'Drives the built-in browser by your side',
  trpg: 'Hosts tabletop RPG adventures with dice and a living world',
  alchemy: 'Climbs a measurable goal with isolated worktree experiments',
  custom: 'Follows the soul you wrote for it',
}

export const BOT_KIND_HINTS: Record<BotKind, string> = {
  dispatch: 'Dispatches and monitors project sessions',
  appearance: 'Manual + custom UI',
  codegraph: 'Draws call graphs of code',
  browser: 'Browser automation',
  trpg: 'Hosts TRPG campaigns',
  alchemy: 'Turns a measurable goal into keep-or-discard experiments',
  custom: 'No special abilities; long-term memory and proactive triggers (default)',
}
