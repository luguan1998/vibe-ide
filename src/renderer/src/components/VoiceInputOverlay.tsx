import { useSyncExternalStore } from 'react'
import { AlertCircle, Loader2, Mic, X } from 'lucide-react'
import { getVoiceState, subscribeVoice, cancelVoiceInput, type VoiceState } from '../voiceInput'
import { useI18n } from '../i18n'

function errorText(state: VoiceState, t: (key: string) => string): string {
  switch (state.errorCode) {
    case 'mic-denied': return t('Microphone permission denied')
    case 'mic-missing': return t('No microphone found')
    case 'mic-failed': return t('Failed to access microphone')
    case 'model-missing': return t('Voice model not found')
    case 'binary-missing': return t('Voice engine binary missing')
    case 'start-failed': return t('Voice engine failed to start')
    case 'transcribe-failed': return t('Speech recognition failed')
    case 'no-cursor': return t('No focused text input')
    default: return t('Voice input failed')
  }
}

function WaveDots({ level, flip }: { level: number; flip?: boolean }) {
  const activity = Math.max(0, Math.min(1, level * 2.4))
  const dots = [0, 1, 2, 3]
  return (
    <span className="flex items-center gap-[5px]">
      {(flip ? [...dots].reverse() : dots).map((i) => {
        const k = 1 - i * 0.22
        const opacity = 0.25 + activity * 0.75 * k
        const scale = 0.65 + activity * 0.55 * k
        return (
          <span
            key={i}
            className="block w-[6px] h-[6px] rounded-full bg-white transition-all duration-100"
            style={{ opacity, transform: `scale(${scale.toFixed(3)})` }}
          />
        )
      })}
    </span>
  )
}

export default function VoiceInputOverlay() {
  const state = useSyncExternalStore(subscribeVoice, getVoiceState)
  const { t } = useI18n()
  if (state.status === 'idle') return null

  if (state.status === 'error') {
    const title = errorText(state, t)
    return (
      <div className="fixed bottom-6 inset-x-0 z-[200] flex justify-center pointer-events-none">
        <div
          className="max-w-[min(560px,calc(100vw-32px))] flex items-start gap-2.5 px-3 py-2 rounded-xl bg-ide-sidebar border border-ide-danger/50 shadow-xl animate-fade-in pointer-events-auto"
          onMouseDown={(e) => e.preventDefault()}
        >
          <AlertCircle size={15} className="shrink-0 mt-0.5 text-ide-danger" />
          <div className="min-w-0 flex flex-col gap-0.5">
            <span className="text-xs text-ide-text">{title}</span>
            {state.detail && (
              <span className="text-[11px] text-ide-text-muted font-mono break-all select-text">{state.detail}</span>
            )}
            {state.errorCode === 'model-missing' && (
              <button
                type="button"
                onClick={() => {
                  cancelVoiceInput()
                  window.dispatchEvent(new CustomEvent('vibe-open-voice-settings'))
                }}
                className="self-start mt-0.5 px-2 py-0.5 rounded text-[11px] bg-ide-accent hover:bg-ide-accent-hover text-white transition-colors"
              >
                {t('Open Voice Settings')}
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => cancelVoiceInput()}
            className="shrink-0 w-5 h-5 ml-1 rounded flex items-center justify-center text-ide-text-muted hover:text-ide-text hover:bg-ide-hover transition-colors"
            title={t('Close')}
          >
            <X size={12} />
          </button>
        </div>
      </div>
    )
  }

  if (state.status === 'listening') {
    return (
      <div className="fixed bottom-6 inset-x-0 z-[200] flex justify-center pointer-events-none">
        <div
          title={t('Release to finish · Esc to cancel')}
          className="h-10 px-4 rounded-full bg-ide-accent text-white shadow-xl animate-fade-in flex items-center gap-3 select-none"
          onMouseDown={(e) => e.preventDefault()}
        >
          <WaveDots level={state.level} flip />
          <Mic size={22} strokeWidth={2.2} className="shrink-0" />
          <WaveDots level={state.level} />
        </div>
      </div>
    )
  }

  const label = state.status === 'scanning'
    ? t('Starting voice for the first time...')
    : state.status === 'transcribing'
      ? state.firstLoad ? t('Transcribing... First model load may be slow') : t('Transcribing...')
      : t('Starting...')
  return (
    <div className="fixed bottom-6 inset-x-0 z-[200] flex justify-center pointer-events-none">
      <div
        className="flex items-center gap-2.5 px-4 py-2 rounded-full bg-ide-sidebar border border-ide-border shadow-xl animate-fade-in"
        onMouseDown={(e) => e.preventDefault()}
      >
        <Loader2 size={14} className="shrink-0 text-ide-accent animate-spin" />
        <span className="text-xs text-ide-text whitespace-nowrap">{label}</span>
      </div>
    </div>
  )
}
