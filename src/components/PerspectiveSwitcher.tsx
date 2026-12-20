import type { PerspectiveId } from '../lib/perspective'
import { PerspectiveTabs } from './PerspectiveTabs'

interface PerspectiveSwitcherProps {
  value: PerspectiveId
  onChange: (next: PerspectiveId) => void
}

/** Compact perspective control in the center of the desktop top bar. */
export function PerspectiveSwitcher({ value, onChange }: PerspectiveSwitcherProps) {
  return (
    <div className="perspective-switcher">
      <PerspectiveTabs value={value} onChange={onChange} />
    </div>
  )
}
