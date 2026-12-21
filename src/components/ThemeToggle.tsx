import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react'
import { createPortal } from 'react-dom'
import {
  THEME_PREFERENCE_OPTIONS,
  type Theme,
  type ThemePreference,
} from '../lib/theme'
import { CheckIcon, MonitorIcon, MoonIcon, SunIcon } from './Icons'

interface ThemeToggleProps {
  theme: Theme
  preference: ThemePreference
  onPreferenceChange: (preference: ThemePreference) => void
  className?: string
}

function PreferenceIcon({
  preference,
  size = 15,
}: {
  preference: ThemePreference
  size?: number
}) {
  if (preference === 'system') return <MonitorIcon size={size} />
  if (preference === 'dark') return <MoonIcon size={size} />
  return <SunIcon size={size} />
}

/**
 * Compact theme menu: lets the user pick an explicit day/night palette or
 * follow the operating system. The menu is fixed-positioned so it is not
 * clipped when the control lives inside the scrollable Runtime popover.
 */
export function ThemeToggle({
  theme,
  preference,
  onPreferenceChange,
  className,
}: ThemeToggleProps) {
  const [open, setOpen] = useState(false)
  const [menuPosition, setMenuPosition] = useState<{ top: number; left: number } | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([])
  const menuId = useId()

  const currentLabel = preference === 'system' ? 'System' : preference === 'dark' ? 'Night' : 'Day'
  const systemLabel = theme === 'dark' ? 'night' : 'day'
  const title =
    preference === 'system'
      ? `Theme: System (currently ${systemLabel} on this device)`
      : `Theme: ${currentLabel}`
  const selectedIndex = Math.max(
    0,
    THEME_PREFERENCE_OPTIONS.findIndex((option) => option.id === preference),
  )

  const updateMenuPosition = useCallback(() => {
    const trigger = triggerRef.current
    if (!trigger) return
    const rect = trigger.getBoundingClientRect()
    const width = menuRef.current?.offsetWidth ?? 188
    const height = menuRef.current?.offsetHeight ?? 156
    const margin = 12
    let left = rect.left
    if (left + width > window.innerWidth - margin) {
      left = window.innerWidth - width - margin
    }
    left = Math.max(margin, left)
    let top = rect.bottom + 8
    if (top + height > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - height - 8)
    }
    setMenuPosition({ top, left })
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    updateMenuPosition()
    const frame = window.requestAnimationFrame(updateMenuPosition)
    window.addEventListener('resize', updateMenuPosition)
    window.addEventListener('scroll', updateMenuPosition, true)
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('resize', updateMenuPosition)
      window.removeEventListener('scroll', updateMenuPosition, true)
    }
  }, [open, updateMenuPosition])

  useEffect(() => {
    if (!open) return
    optionRefs.current[selectedIndex]?.focus()
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return
      if (rootRef.current?.contains(event.target)) return
      if (menuRef.current?.contains(event.target)) return
      setOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [open, selectedIndex])

  const closeMenu = (restoreFocus: boolean) => {
    setOpen(false)
    if (restoreFocus) triggerRef.current?.focus()
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!open) {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      event.preventDefault()
      event.stopPropagation()
      setOpen(true)
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeMenu(true)
      return
    }
    const count = THEME_PREFERENCE_OPTIONS.length
    let nextIndex: number | null = null
    if (event.key === 'ArrowDown') nextIndex = (selectedIndex + 1) % count
    if (event.key === 'ArrowUp') nextIndex = (selectedIndex - 1 + count) % count
    if (event.key === 'Home') nextIndex = 0
    if (event.key === 'End') nextIndex = count - 1
    if (nextIndex === null) return
    event.preventDefault()
    event.stopPropagation()
    optionRefs.current[nextIndex]?.focus()
  }

  return (
    <div
      ref={rootRef}
      className="theme-control"
      onKeyDown={onKeyDown}
      onBlur={(event) => {
        if (!open) return
        const next = event.relatedTarget
        if (next instanceof Node) {
          if (rootRef.current?.contains(next)) return
          if (menuRef.current?.contains(next)) return
        }
        setOpen(false)
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className={`link-button theme-toggle${className ? ` ${className}` : ''}${
          open ? ' is-open' : ''
        }`}
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`${title}. Change theme`}
        title={title}
      >
        <span className="theme-toggle__icon" aria-hidden="true">
          <PreferenceIcon preference={preference} />
        </span>
        <span className="theme-toggle__label">{currentLabel}</span>
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            id={menuId}
            className="theme-toggle__menu"
            role="menu"
            aria-label="Theme"
            style={{
              top: menuPosition?.top ?? 0,
              left: menuPosition?.left ?? 0,
              visibility: menuPosition ? 'visible' : 'hidden',
            }}
          >
            {THEME_PREFERENCE_OPTIONS.map((option, index) => {
              const selected = option.id === preference
              return (
                <button
                  key={option.id}
                  ref={(element) => {
                    optionRefs.current[index] = element
                  }}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  className={`theme-toggle__option${selected ? ' is-selected' : ''}`}
                  onClick={() => {
                    onPreferenceChange(option.id)
                    closeMenu(true)
                  }}
                >
                  <span className="theme-toggle__option-icon" aria-hidden="true">
                    <PreferenceIcon preference={option.id} size={14} />
                  </span>
                  <span className="theme-toggle__option-text">
                    <span className="theme-toggle__option-label">{option.label}</span>
                    <span className="theme-toggle__option-hint">{option.hint}</span>
                  </span>
                  <span className="theme-toggle__option-check" aria-hidden="true">
                    {selected && <CheckIcon size={12} />}
                  </span>
                </button>
              )
            })}
          </div>,
          document.body,
        )}
    </div>
  )
}
