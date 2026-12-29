import type { BotKind } from '../shared/types'

const COMMON_DISALLOWED_TOOLS = [
  'CronCreate', 'CronDelete', 'CronList', 'ScheduleWakeup', 'RemoteTrigger',
  'Task', 'Agent', 'Workflow', 'TaskCreate', 'TaskGet', 'TaskUpdate', 'TaskList', 'TaskStop', 'SendMessage', 'ListAgents',
  'EnterPlanMode', 'ExitPlanMode', 'EnterWorktree', 'ExitWorktree',
  'ReportFindings',
]

const ROLE_DISALLOWED_TOOLS: Partial<Record<BotKind, string[]>> = {
  dispatch: ['Edit', 'Write', 'NotebookEdit', 'Grep', 'Glob', 'Bash'],
  appearance: ['Edit', 'Write', 'NotebookEdit'],
  codegraph: ['Edit', 'Write', 'NotebookEdit'],
  browser: ['WebFetch', 'WebSearch'],
  trpg: ['Edit', 'Write', 'NotebookEdit', 'Glob', 'Grep'],
  alchemy: ['Edit', 'Write', 'NotebookEdit'],
}

export function botDisallowedTools(kind?: BotKind): string[] {
  return [...COMMON_DISALLOWED_TOOLS, ...(kind ? ROLE_DISALLOWED_TOOLS[kind] ?? [] : [])]
}
