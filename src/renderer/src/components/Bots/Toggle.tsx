export function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`bot-switch${checked ? ' bot-switch--on' : ''}`}
    >
      <span className="bot-switch__knob bg-white shadow-sm" />
    </button>
  )
}
