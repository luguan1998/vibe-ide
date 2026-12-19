export interface LocalTimeInfo {
  epochMs: number
  local: string
  weekday: string
}

export function localTimeInfo(date = new Date()): LocalTimeInfo {
  const pad = (n: number) => String(n).padStart(2, '0')
  return {
    epochMs: date.getTime(),
    local: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`,
    weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][date.getDay()],
  }
}
