import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`logo ${compact ? 'logo--compact' : ''}`}>
      <svg viewBox="0 0 32 34" aria-hidden="true" className="logo-mark">
        <path d="M16 2.4 29.2 9.6v6.2L16 22.9 2.8 15.8V9.6L16 2.4Z" fill="var(--accent)" />
        <path d="M16 11.1 29.2 18.3v5.4L16 30.9 2.8 23.7v-5.4L16 11.1Z" fill="var(--ink)" opacity=".92" />
        <path d="M16 18.7 29.2 25.9v1.2L16 34.2 2.8 27.1v-1.2L16 18.7Z" fill="var(--sand)" opacity=".55" />
        <path d="M16 2.4v9.6M16 18.7v9.4M2.8 15.8l13.2 7.3 13.2-7.3" stroke="var(--paper)" strokeWidth=".7" opacity=".45" fill="none" />
      </svg>
      {!compact && (
        <div className="logo-type">
          <span className="logo-word">cityprint</span>
          <span className="logo-studio">studio</span>
        </div>
      )}
    </div>
  )
}

interface SectionProps {
  index: string
  title: string
  icon?: ReactNode
  children: ReactNode
  defaultOpen?: boolean
  summary?: ReactNode
  className?: string
}

export function Section({ index, title, icon, children, defaultOpen = true, summary, className = '' }: SectionProps) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <section className={`section ${open ? 'section--open' : ''} ${className}`}>
      <button className="section-head" type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        <span className="section-index">{index}</span>
        <span className="section-icon">{icon}</span>
        <span className="section-title">{title}</span>
        <span className="section-summary">{summary}</span>
        <ChevronDown size={15} className="section-chevron" />
      </button>
      {open && <div className="section-body">{children}</div>}
    </section>
  )
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
  disabled
}: {
  checked: boolean
  onChange: (value: boolean) => void
  label: string
  description?: string
  disabled?: boolean
}) {
  return (
    <label className={`toggle-row ${disabled ? 'is-disabled' : ''}`}>
      <span className="toggle-copy">
        <span className="toggle-label">{label}</span>
        {description && <span className="toggle-desc">{description}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        className={`switch ${checked ? 'switch--on' : ''}`}
        onClick={() => onChange(!checked)}
      >
        <span className="switch-knob" />
      </button>
    </label>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel
}: {
  value: T
  options: Array<{ value: T; label: string; icon?: ReactNode; title?: string }>
  onChange: (value: T) => void
  ariaLabel: string
}) {
  return (
    <div className="segmented" role="group" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          title={option.title ?? option.label}
          className={`segmented-item ${value === option.value ? 'is-active' : ''}`}
          onClick={() => onChange(option.value)}
        >
          {option.icon}
          <span>{option.label}</span>
        </button>
      ))}
    </div>
  )
}

export function NumberField({
  value,
  onChange,
  min,
  max,
  step = 1,
  unit,
  label,
  ariaLabel,
  disabled,
  compact
}: {
  value: number
  onChange: (value: number) => void
  min?: number
  max?: number
  step?: number
  unit?: string
  label?: string
  ariaLabel?: string
  disabled?: boolean
  compact?: boolean
}) {
  const [draft, setDraft] = useState(String(value))
  const focused = useRef(false)
  useEffect(() => {
    if (!focused.current) setDraft(String(Number(value.toFixed(4))))
  }, [value])

  const commit = () => {
    let parsed = Number.parseFloat(draft.replace(/,/g, ''))
    if (!Number.isFinite(parsed)) {
      setDraft(String(value))
      return
    }
    if (min !== undefined) parsed = Math.max(min, parsed)
    if (max !== undefined) parsed = Math.min(max, parsed)
    const stepped = Math.round(parsed / step) * step
    const final = Number(stepped.toFixed(4))
    setDraft(String(final))
    if (final !== value) onChange(final)
  }

  return (
    <label className={`number-field ${compact ? 'number-field--compact' : ''} ${disabled ? 'is-disabled' : ''}`}>
      {label && <span className="field-label">{label}</span>}
      <span className="number-input-wrap">
        <input
          type="text"
          inputMode="decimal"
          value={draft}
          aria-label={ariaLabel ?? label}
          disabled={disabled}
          onFocus={() => {
            focused.current = true
          }}
          onBlur={() => {
            focused.current = false
            commit()
          }}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.currentTarget.blur()
            }
            if (event.key === 'Escape') {
              setDraft(String(value))
              event.currentTarget.blur()
            }
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault()
              const delta = (event.key === 'ArrowUp' ? 1 : -1) * step * (event.shiftKey ? 10 : 1)
              const next = Number((value + delta).toFixed(4))
              onChange(Math.max(min ?? -Infinity, Math.min(max ?? Infinity, next)))
            }
          }}
        />
        {unit && <span className="number-unit">{unit}</span>}
      </span>
    </label>
  )
}

export function SliderRow({
  label,
  value,
  min,
  max,
  step,
  onChange,
  format,
  hint
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  onChange: (value: number) => void
  format: (value: number) => string
  hint?: string
}) {
  return (
    <div className="slider-row">
      <div className="slider-head">
        <span className="field-label">{label}</span>
        <span className="slider-value">{format(value)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      {hint && <span className="field-hint">{hint}</span>}
    </div>
  )
}

export function Spinner({ size = 16 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} aria-hidden="true" />
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>
}

export function InfoTip({ children }: { children: ReactNode }) {
  const id = useId()
  return (
    <span className="info-tip" tabIndex={0} aria-describedby={id}>
      <span className="info-dot">i</span>
      <span className="info-bubble" role="tooltip" id={id}>
        {children}
      </span>
    </span>
  )
}
