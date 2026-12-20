import type { Theme } from '../lib/theme'
import { MoonIcon, SunIcon } from './Icons'

interface ThemeToggleProps {
  theme: Theme
  onToggle: () => void
  className?: string
}

/** Compact top-bar control that switches between day and night palettes. */
export function ThemeToggle({ theme, onToggle, className }: ThemeToggleProps) {
  const dark = theme === 'dark'
  const label = dark ? 'Switch to day mode' : 'Switch to night mode'
  return (
    <button
      type="button"
      className={`link-button theme-toggle${className ? ` ${className}` : ''}`}
      onClick={onToggle}
      aria-label={label}
      title={label}
    >
      <span className="theme-toggle__icon" aria-hidden="true">
        {dark ? <SunIcon size={15} /> : <MoonIcon size={15} />}
      </span>
      <span className="theme-toggle__label">{dark ? 'Day' : 'Night'}</span>
    </button>
  )
}
