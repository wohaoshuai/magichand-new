import { PERSPECTIVES, type PerspectiveId } from '../lib/perspective'

interface PerspectiveTabsProps {
  value: PerspectiveId
  onChange: (next: PerspectiveId) => void
  className?: string
  ariaLabel?: string
}

/** Segmented control shared by the desktop switcher, mobile header, and Mindmap. */
export function PerspectiveTabs({
  value,
  onChange,
  className,
  ariaLabel = 'Perspective',
}: PerspectiveTabsProps) {
  return (
    <div
      className={`perspective-tabs${className ? ` ${className}` : ''}`}
      role="group"
      aria-label={ariaLabel}
    >
      {PERSPECTIVES.map((option) => (
        <button
          key={option.id}
          type="button"
          className={`perspective-tab${value === option.id ? ' is-active' : ''}`}
          aria-pressed={value === option.id}
          title={option.hint}
          onClick={() => onChange(option.id)}
        >
          {option.name}
        </button>
      ))}
    </div>
  )
}