import { useEffect, useState } from 'react'
import { ListTodo, Plus, X } from 'lucide-react'
import { useI18n } from '../../i18n'

interface TodoNote {
  id: string
  text: string
}

function loadTodos(storageKey: string): TodoNote[] {
  try {
    const raw = localStorage.getItem(storageKey)
    const arr = raw ? JSON.parse(raw) : []
    return Array.isArray(arr) ? arr.filter(n => n && typeof n.id === 'string' && typeof n.text === 'string') : []
  } catch {
    return []
  }
}

export function BotTodoSection({ storageKey, variant }: { storageKey: string; variant: 'panel' | 'fill' }) {
  const { t } = useI18n()
  const [todos, setTodos] = useState<TodoNote[]>(() => loadTodos(storageKey))
  const [todoFocusId, setTodoFocusId] = useState<string | null>(null)

  useEffect(() => {
    setTodos(loadTodos(storageKey))
  }, [storageKey])

  const saveTodos = (next: TodoNote[]) => {
    setTodos(next)
    try {
      if (next.length) localStorage.setItem(storageKey, JSON.stringify(next))
      else localStorage.removeItem(storageKey)
    } catch {}
  }

  const addTodo = () => {
    const id = `todo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    saveTodos([...todos, { id, text: '' }])
    setTodoFocusId(id)
  }

  const updateTodoText = (id: string, text: string) => {
    saveTodos(todos.map(n => (n.id === id ? { ...n, text } : n)))
  }

  const removeTodo = (id: string) => {
    saveTodos(todos.filter(n => n.id !== id))
  }

  const header = (
    <div className={`flex items-center px-3 pr-1.5 gap-2 text-ide-text-muted ${variant === 'fill' ? 'h-9 text-sm' : 'h-8 text-xs'}`}>
      <span className="shrink-0 w-4 h-4 flex items-center justify-center"><ListTodo size={variant === 'fill' ? 14 : 12} /></span>
      <span className="flex-1 text-left">{t('Todo')}</span>
      <button
        type="button"
        onClick={addTodo}
        title={t('Add todo')}
        className={`shrink-0 rounded-md flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors ${variant === 'fill' ? 'w-7 h-7' : 'w-6 h-6'}`}
      >
        <Plus size={variant === 'fill' ? 14 : 13} />
      </button>
    </div>
  )

  const list = todos.map(note => (
    <div key={note.id} className="group relative bot-todo-note">
      <textarea
        autoFocus={note.id === todoFocusId}
        value={note.text}
        onChange={e => updateTodoText(note.id, e.target.value)}
        placeholder={t('Jot down tasks...')}
        rows={2}
        onBlur={() => { if (todoFocusId === note.id) setTodoFocusId(null) }}
        className="w-full pl-3 pr-7 py-2 rounded-lg bg-transparent text-xs text-ide-text leading-relaxed resize-none outline-none focus:outline-none focus-visible:outline-none placeholder:text-ide-text-muted/50"
      />
      <button
        type="button"
        onClick={() => removeTodo(note.id)}
        title={t('Delete')}
        className="hidden group-hover:flex absolute top-1.5 right-1.5 w-5 h-5 rounded items-center justify-center text-ide-text-muted hover:text-ide-danger hover:bg-ide-danger/10 transition-colors"
      >
        <X size={11} />
      </button>
    </div>
  ))

  if (variant === 'fill') {
    return (
      <>
        <div className="shrink-0">{header}</div>
        <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-2 space-y-1.5">{list}</div>
      </>
    )
  }

  return (
    <div className="shrink-0 border-b border-ide-border/50">
      {header}
      {todos.length > 0 && (
        <div className="max-h-[32vh] overflow-y-auto px-2 pb-2 space-y-1.5">{list}</div>
      )}
    </div>
  )
}
