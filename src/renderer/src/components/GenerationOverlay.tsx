import { Check, Cpu, Loader2, Sparkles } from 'lucide-react'
import { useApp } from '@/state'

export function GenerationOverlay() {
  const { isGenerating, progress, area, settings } = useApp()
  if (!isGenerating) return null
  const radius = 34
  const circumference = 2 * Math.PI * radius
  const offset = circumference - (Math.max(0, Math.min(100, progress.percent)) / 100) * circumference
  const steps = progress.steps.filter((step) => step !== 'Starting').slice(-5)

  return (
    <div className="generation-overlay" role="status" aria-live="polite">
      <div className="generation-card">
        <div className="generation-visual">
          <svg viewBox="0 0 80 80" className="progress-ring">
            <circle cx="40" cy="40" r={radius} className="ring-track" />
            <circle
              cx="40"
              cy="40"
              r={radius}
              className="ring-value"
              strokeDasharray={circumference}
              strokeDashoffset={offset}
            />
          </svg>
          <span className="progress-number">{Math.round(progress.percent)}<small>%</small></span>
          <span className="orbit-dot orbit-dot--1" />
          <span className="orbit-dot orbit-dot--2" />
          <span className="orbit-dot orbit-dot--3" />
        </div>
        <div className="generation-copy">
          <p className="modal-kicker">
            <Cpu size={12} /> running locally on this Mac
          </p>
          <h2>{progress.step || 'Starting the build'}</h2>
          <p className="generation-detail">{progress.detail || 'Getting things ready…'}</p>
          <div className="generation-steps">
            {steps.map((step, index) => (
              <span key={`${step}-${index}`} className={`generation-step ${index === steps.length - 1 ? 'is-current' : 'is-done'}`}>
                {index === steps.length - 1 ? <Loader2 size={12} className="spin" /> : <Check size={12} />}
                {step}
              </span>
            ))}
          </div>
        </div>
        <div className="generation-meta">
          <div>
            <span>Area</span>
            <strong>{(area.widthM / 1000).toFixed(2)} km</strong>
          </div>
          <div>
            <span>Scale</span>
            <strong>{settings.scaleMmPerM.toFixed(2)} mm/m</strong>
          </div>
        </div>
      </div>
      <div className="generation-foot">
        <Sparkles size={13} /> Large areas can take a moment. Everything is cached for next time.
      </div>
    </div>
  )
}
