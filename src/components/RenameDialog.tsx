import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { SessionRecord } from '../../shared/types'
import { useModalDismiss } from '../hooks/useModalDismiss'
import { CloseIcon, EditIcon } from './Icons'
import '../rename-dialog.css'

interface RenameDialogProps {
  session: SessionRecord
  onClose: () => void
  onRename: (title: string) => Promise<boolean>
}

const MAX_TITLE = 120

export function RenameDialog({ session, onClose, onRename }: RenameDialogProps) {
  const [value, setValue] = useState(session.title)
  const [saving, setSaving] = useState(false)
  const cardRef = useRef<HTMLFormElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const previousFocus = useRef<HTMLElement | null>(null)
  const { closing, requestClose } = useModalDismiss(onClose)
  const trimmed = value.replace(/\s+/g, ' ').trim()
  const dirty = trimmed !== session.title
  const canSave = trimmed.length > 0 && dirty && !saving

  useEffect(() => {
    previousFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    const { body } = document
    const previousOverflow = body.style.overflow
    body.style.overflow = 'hidden'
    inputRef.current?.focus()
    inputRef.current?.select()
    return () => {
      body.style.overflow = previousOverflow
      const target = previousFocus.current
      if (target && document.contains(target)) target.focus({ preventScroll: true })
    }
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (!saving) requestClose()
        return
      }
      if (event.key !== 'Tab') return
      const card = cardRef.current
      if (!card) return
      const focusables = Array.from(
        card.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled])'),
      ).filter((element) => element.getClientRects().length > 0)
      if (focusables.length === 0) {
        event.preventDefault()
        card.focus()
        return
      }
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      const current = document.activeElement
      if (event.shiftKey && (current === first || current === card || !card.contains(current))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (current === last || !card.contains(current))) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [requestClose, saving])

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSave) return
    setSaving(true)
    try {
      const ok = await onRename(trimmed)
      if (ok) requestClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={`rename-layer${closing ? ' is-closing' : ''}`}>
      <button
        type="button"
        className="rename-catcher"
        aria-label="Cancel renaming tree"
        onClick={() => {
          if (!saving) requestClose()
        }}
      />
      <form
        ref={cardRef}
        className="rename-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rename-dialog-title"
        tabIndex={-1}
        onSubmit={(event) => void submit(event)}
      >
        <header className="rename-card__head">
          <div>
            <div className="eyebrow">TREE LABEL</div>
            <div className="rename-card__title" id="rename-dialog-title">
              <EditIcon size={15} />
              Rename tree
            </div>
          </div>
          <button
            type="button"
            className="icon-button"
            onClick={requestClose}
            disabled={saving}
            aria-label="Close rename dialog"
          >
            <CloseIcon size={16} />
          </button>
        </header>

        <label className="rename-field">
          <span className="rename-field__label">Tree name</span>
          <input
            ref={inputRef}
            className="rename-field__input"
            type="text"
            name="tree-title"
            value={value}
            maxLength={MAX_TITLE}
            autoComplete="off"
            spellCheck={false}
            placeholder="Name this tree"
            onChange={(event) => setValue(event.target.value)}
            aria-describedby="rename-field-hint"
          />
          <span className="rename-field__meta">
            <span id="rename-field-hint">
              Changes the label only — nodes and session context stay the same.
            </span>
            <span className="rename-field__count">
              {value.length}/{MAX_TITLE}
            </span>
          </span>
        </label>

        <div className="rename-card__actions">
          <button type="button" className="rename-button" onClick={requestClose} disabled={saving}>
            Cancel
          </button>
          <button type="submit" className="rename-button rename-button--primary" disabled={!canSave}>
            {saving ? 'Saving…' : 'Save name'}
          </button>
        </div>
      </form>
    </div>
  )
}
