import React, { useState } from 'react'
import type { AiPermissionRequest } from '@shared/types'
import { asToolArray } from '@shared/types'
import { useI18n } from '../../i18n'
import { ChevronDown, ChevronUp, Check, HelpCircle } from 'lucide-react'
import { PANEL_MAX_W } from './layout'

type AskQuestion = {
  question: string
  header: string
  multiSelect: boolean
  options: Array<{ label: string; description?: string; preview?: string }>
}

function parseAskQuestions(input: Record<string, any> | undefined): AskQuestion[] {
  return asToolArray<unknown>(input?.questions)
    .filter((q): q is Record<string, any> => !!q && typeof q === 'object')
    .map(q => ({
      question: q.question == null ? '' : String(q.question),
      header: q.header == null ? '' : String(q.header),
      multiSelect: !!q.multiSelect,
      options: asToolArray<unknown>(q.options)
        .filter((o): o is Record<string, any> => !!o && typeof o === 'object')
        .map(o => ({
          label: o.label == null ? '' : String(o.label),
          description: typeof o.description === 'string' ? o.description : undefined,
          preview: typeof o.preview === 'string' && o.preview.trim() ? o.preview : undefined,
        })),
    }))
    .filter(q => q.question)
}

type AskQuestionOption = AskQuestion['options'][number]

const QUESTION_PREVIEW_CLS = 'px-2 py-1.5 text-[11px] leading-snug font-mono whitespace-pre overflow-auto max-h-48 rounded bg-ide-bg/80 border border-ide-border text-ide-text'
const QUESTION_ROW_CLS = 'ai-tab__question-option w-full text-left px-2.5 py-2 rounded border transition-colors'
const FLOATING_CARD_WRAP_CLS = `shrink-0 w-full ${PANEL_MAX_W} mx-auto px-2 mb-1 animate-fade-in`

function QuestionHeader({ header, multi }: { header: string; multi?: boolean }) {
  const { t } = useI18n()
  if (!header && !multi) return null
  return (
    <div className="ai-tab__question-header flex items-end gap-2 mb-1.5">
      {header && (
        <span className="text-[13px] font-medium text-ide-text leading-none pb-1 border-b-2 border-ide-accent">
          {header}
        </span>
      )}
      {multi && (
        <span className="text-[11px] text-ide-text-muted/60 leading-none pb-1">{t('multi-select')}</span>
      )}
    </div>
  )
}

function QuestionMarker({ selected, multi, dashed, active }: { selected: boolean; multi?: boolean; dashed?: boolean; active?: boolean }) {
  return (
    <span className={`w-4 h-4 shrink-0 mt-[3px] flex items-center justify-center border transition-colors ${multi ? 'rounded' : 'rounded-full'} ${dashed ? 'border-dashed' : ''} ${selected || active ? 'border-ide-accent' : 'border-ide-border'} ${selected ? 'bg-ide-accent' : ''}`}>
      {selected && (multi
        ? <Check size={11} strokeWidth={3} className="text-white" />
        : <span className="w-1.5 h-1.5 rounded-full bg-white" />)}
    </span>
  )
}

function QuestionOptionBody({ opt, withPreview }: { opt: AskQuestionOption; withPreview?: boolean }) {
  return (
    <div className="flex-1 min-w-0">
      <div className="text-[13px] text-ide-text leading-snug break-words">{opt.label}</div>
      {opt.description && (
        <div className="mt-0.5 text-[11px] text-ide-text-muted leading-snug break-words">{opt.description}</div>
      )}
      {withPreview && opt.preview && (
        <pre className={`ai-tab__question-preview mt-1.5 ${QUESTION_PREVIEW_CLS}`}>{opt.preview}</pre>
      )}
    </div>
  )
}

export const AiAskQuestionCard = React.memo(function AiAskQuestionCard({ perm, sessionId, onRespond, bare }: {
  perm: AiPermissionRequest
  sessionId: string
  onRespond: (sid: string, rid: string, approved: boolean, tool: string, toolInput?: Record<string, any>) => void
  bare?: boolean
}) {
  const { t } = useI18n()

  const questions = parseAskQuestions(perm.toolInput)

  const [selections, setSelections] = useState<Record<string, Set<string>>>(() => {
    const init: Record<string, Set<string>> = {}
    for (const q of questions) init[q.question] = new Set<string>()
    return init
  })
  const [customOpen, setCustomOpen] = useState<Record<string, boolean>>({})
  const [customValues, setCustomValues] = useState<Record<string, string>>({})
  const [activeOpt, setActiveOpt] = useState<Record<number, string>>({})
  const [activeQ, setActiveQ] = useState(0)
  const [collapsed, setCollapsed] = useState(false)

  // 全脏数据（清洗后无可用题目）→ 降级为普通 Approve/Deny 卡,不阻塞会话
  if (questions.length === 0) {
    return <AiPermissionCard perm={perm} sessionId={sessionId} onRespond={onRespond} />
  }

  const tabbed = questions.length > 1

  const isAnswered = (q: AskQuestion) =>
    (selections[q.question]?.size ?? 0) >= 1 || (customValues[q.question] || '').trim().length > 0

  const allAnswered = questions.every(isAnswered)

  const buildAnswers = (selOverride?: Record<string, Set<string>>): Record<string, string> => {
    const sel = selOverride ?? selections
    const answers: Record<string, string> = {}
    for (const q of questions) {
      const parts = [...(sel[q.question] || [])]
      const custom = (customValues[q.question] || '').trim()
      if (custom) {
        answers[q.question] = q.multiSelect && !parts.includes(custom) ? [...parts, custom].join(', ') : custom
      } else {
        answers[q.question] = parts.join(', ')
      }
    }
    return answers
  }

  const handleSubmit = () => {
    onRespond(sessionId, perm.requestId, true, perm.tool, { ...perm.toolInput, answers: buildAnswers() })
  }

  const toggleCustom = (qText: string) => {
    const opening = !customOpen[qText]
    if (opening && !questions.find(q => q.question === qText)?.multiSelect) {
      setSelections(prev => ({ ...prev, [qText]: new Set() }))
    }
    setCustomOpen(prev => ({ ...prev, [qText]: !prev[qText] }))
  }

  const commitCustom = (qText: string) => {
    const val = (customValues[qText] || '').trim()
    if (val) {
      const isMulti = questions.find(q => q.question === qText)?.multiSelect
      if (!isMulti) setSelections(prev => ({ ...prev, [qText]: new Set() }))
    } else {
      setCustomValues(prev => ({ ...prev, [qText]: '' }))
    }
    setCustomOpen(prev => ({ ...prev, [qText]: false }))
  }

  const toggle = (qText: string, label: string, multi: boolean) => {
    const prevSet = selections[qText] || new Set<string>()
    const next = new Set<string>(multi ? prevSet : [])
    if (multi) {
      if (prevSet.has(label)) next.delete(label)
      else next.add(label)
    } else {
      next.add(label)
      setCustomValues(prev => ({ ...prev, [qText]: '' }))
    }
    setSelections(prev => ({ ...prev, [qText]: next }))
  }

  const renderQuestion = (q: AskQuestion, qi: number) => {
    const shown = q.options.find(o => o.label === (activeOpt[qi] ?? q.options.find(op => op.preview)?.label))
    const customVal = (customValues[q.question] || '').trim()
    const customActive = !!customOpen[q.question] || !!customVal
    return (
      <div key={qi} className={tabbed ? '' : 'mb-3 last:mb-0'}>
        <QuestionHeader header={tabbed ? '' : q.header} multi={q.multiSelect} />
        <div className={`text-[13px] text-ide-text mb-1.5 ${tabbed ? '' : 'pr-6'}`}>{q.question}</div>
        <div className="flex flex-col gap-1">
          {q.options.map((opt, oi) => {
            const selected = selections[q.question]?.has(opt.label) ?? false
            return (
              <button
                key={oi}
                type="button"
                onClick={() => {
                  if (opt.preview) setActiveOpt(prev => ({ ...prev, [qi]: opt.label }))
                  toggle(q.question, opt.label, q.multiSelect)
                }}
                className={`${QUESTION_ROW_CLS} flex items-start gap-2 ${
                  selected
                    ? 'ai-tab__question-option--selected bg-ide-accent/15 border-ide-accent/50'
                    : 'border-ide-border hover:bg-ide-hover'
                }`}
              >
                <QuestionMarker selected={selected} multi={q.multiSelect} />
                <QuestionOptionBody opt={opt} />
              </button>
            )
          })}
          <button
            type="button"
            onClick={() => toggleCustom(q.question)}
            className={`${QUESTION_ROW_CLS} flex items-start gap-2 ${
              customActive
                ? 'bg-ide-accent/15 border-ide-accent/50'
                : 'border-dashed border-ide-border hover:bg-ide-hover'
            }`}
          >
            <QuestionMarker selected={!!customVal} active={!!customOpen[q.question]} multi={q.multiSelect} dashed={!customActive} />
            <div className={`flex-1 min-w-0 text-[13px] leading-snug truncate ${customActive ? 'text-ide-text' : 'text-ide-text-muted'}`}>
              {customVal || t('Other')}
            </div>
          </button>
        </div>
        {shown?.preview && (q.multiSelect || !customActive) && (
          <pre className={`ai-tab__question-preview mt-1.5 ${QUESTION_PREVIEW_CLS}`}>{shown.preview}</pre>
        )}
        {customOpen[q.question] && (
          <div className="flex items-center gap-1.5 mt-1.5 animate-fade-in">
            <input
              autoFocus
              value={customValues[q.question] || ''}
              onChange={(e) => setCustomValues(prev => ({ ...prev, [q.question]: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  e.stopPropagation()
                  commitCustom(q.question)
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  setCustomOpen(prev => ({ ...prev, [q.question]: false }))
                }
              }}
              placeholder={t('Enter custom answer...')}
              className="flex-1 min-w-0 px-2 py-1.5 text-[12px] bg-ide-bg/80 border border-ide-accent/50 rounded focus:outline-none focus:border-ide-accent text-ide-text placeholder:text-ide-text-muted/50"
            />
            <button
              onClick={() => commitCustom(q.question)}
              className="px-3 py-1.5 text-[12px] font-medium bg-ide-accent hover:bg-ide-accent-hover text-white rounded transition-colors"
            >
              {t('OK')}
            </button>
          </div>
        )}
      </div>
    )
  }

  const content = collapsed ? (
    <button
      type="button"
      onClick={() => setCollapsed(false)}
      title={t('Expand')}
      className="ai-tab__question-head flex items-center gap-1.5 w-full text-left"
    >
      <HelpCircle size={13} className="shrink-0 text-ide-accent" />
      <span className="truncate text-[13px] leading-none text-ide-text">{questions[0].question}</span>
      <span className="flex-1" />
      <span className="shrink-0 text-[11px] leading-none tabular-nums text-ide-text-muted">
        {questions.filter(isAnswered).length}/{questions.length}
      </span>
      <ChevronUp size={14} className="shrink-0 text-ide-text-muted" />
    </button>
  ) : (
    <>
      <button
        type="button"
        onClick={() => setCollapsed(true)}
        title={t('Collapse')}
        className="ai-tab__question-collapse absolute top-1 right-3 z-10 flex items-center justify-center w-6 h-6 rounded text-ide-text-muted hover:bg-ide-hover hover:text-ide-text transition-colors"
      >
        <ChevronDown size={14} />
      </button>
      {tabbed && (
        <div className="ai-tab__question-tabs flex items-end gap-3 shrink-0 mb-2 pr-9 border-b border-ide-border/60 overflow-x-auto">
          {questions.map((q, qi) => (
            <button
              key={qi}
              type="button"
              onClick={() => setActiveQ(qi)}
              className={`ai-tab__question-tab shrink-0 pb-1.5 text-[13px] leading-none whitespace-nowrap border-b-2 transition-colors ${
                qi === activeQ
                  ? 'border-ide-accent text-ide-text font-medium'
                  : 'border-transparent text-ide-text-muted hover:text-ide-text'
              }`}
            >
              {q.header || `Q${qi + 1}`}
            </button>
          ))}
        </div>
      )}
      <div className="ai-tab__question-body flex-1 min-h-0 overflow-y-auto">
        {tabbed ? renderQuestion(questions[activeQ], activeQ) : questions.map((q, qi) => renderQuestion(q, qi))}
      </div>

      <div className="flex gap-1.5 mt-2 shrink-0">
        <button
          type="button"
          disabled={!allAnswered}
          onClick={handleSubmit}
          className={`ai-tab__question-submit-btn px-4 py-1.5 text-[13px] font-medium rounded transition-colors ${
            allAnswered
              ? 'bg-ide-accent hover:bg-ide-accent-hover text-white'
              : 'bg-ide-accent/30 text-white/50 cursor-not-allowed'
          }`}
        >
          {tabbed ? `${questions.filter(isAnswered).length}/${questions.length} ${t('Submit')}` : t('Submit')}
        </button>
        <button
          onClick={() => onRespond(sessionId, perm.requestId, false, perm.tool, perm.toolInput)}
          className="ai-tab__question-deny-btn px-4 py-1.5 text-[13px] font-medium border border-ide-border hover:bg-ide-hover text-ide-text-muted rounded transition-colors"
        >
          {t('Deny')}
        </button>
      </div>
    </>
  )

  if (bare) {
    return (
      <div className={`ai-tab__question-card relative flex flex-col ${collapsed ? '' : 'max-h-[60vh]'}`}>
        {content}
      </div>
    )
  }

  return (
    <div className={FLOATING_CARD_WRAP_CLS}>
      <div className={`ai-tab__question-card relative flex flex-col rounded-xl border border-ide-accent/40 bg-ide-sidebar shadow-md px-3 py-2.5 ${collapsed ? '' : 'max-h-[60vh]'}`}>
        {content}
      </div>
    </div>
  )
})

export const AiAskQuestionDetail = React.memo(function AiAskQuestionDetail({ input }: { input: Record<string, any> }) {
  const questions = parseAskQuestions(input)
  if (questions.length === 0) return null
  return (
    <div className="ai-tab__question-detail font-sans">
      {questions.map((q, qi) => (
        <div key={qi} className="mb-2.5 last:mb-0">
          <QuestionHeader header={q.header} multi={q.multiSelect} />
          <div className="text-[13px] text-ide-text mb-1.5">{q.question}</div>
          <div className="flex flex-col gap-1">
            {q.options.map((opt, oi) => (
              <div key={oi} className={`${QUESTION_ROW_CLS} flex items-start gap-2 border-ide-border`}>
                <QuestionOptionBody opt={opt} withPreview />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
})

export const AiPermissionCard = React.memo(function AiPermissionCard({ perm, sessionId, onRespond }: {
  perm: AiPermissionRequest
  sessionId: string
  onRespond: (sid: string, rid: string, approved: boolean, tool: string, toolInput?: Record<string, any>) => void
}) {
  const { t } = useI18n()
  return (
    <div className={FLOATING_CARD_WRAP_CLS}>
      <div className="ai-tab__permission-card rounded-xl border border-ide-warning/40 bg-ide-sidebar shadow-md px-3 py-2.5">
        <div className="flex items-start gap-2">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-5 h-5 text-ide-warning shrink-0 mt-0.5">
            <path d="M12 9v4M12 17h.01M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
          </svg>
          <div className="flex-1 min-w-0">
            <div className="ai-tab__permission-title text-[13px] font-medium text-ide-warning">{t('AI wants permission to run:')}</div>
            <div className="ai-tab__permission-cmd mt-1 px-1.5 py-1 bg-ide-bg/80 rounded text-[12px] font-mono text-ide-text truncate">
              <span className="text-ide-accent">{perm.tool}</span>
              {perm.command && <span className="text-ide-text-muted"> → {perm.command}</span>}
            </div>
          </div>
        </div>
        <div className="flex gap-1.5 mt-2 ml-7">
          <button
            onClick={() => onRespond(sessionId, perm.requestId, true, perm.tool, perm.toolInput)}
            className="ai-tab__permission-approve-btn px-4 py-1.5 text-[13px] font-medium bg-ide-accent hover:bg-ide-accent-hover text-white rounded transition-colors"
          >
            {t('Approve')}
          </button>
          <button
            onClick={() => onRespond(sessionId, perm.requestId, false, perm.tool, perm.toolInput)}
            className="ai-tab__permission-deny-btn px-4 py-1.5 text-[13px] font-medium border border-ide-border hover:bg-ide-hover text-ide-text-muted rounded transition-colors"
          >
            {t('Deny')}
          </button>
        </div>
      </div>
    </div>
  )
})
