/**
 * Text selection helpers for the interface.
 *
 * Most UI copy is selectable. Map cards and pills live inside the pannable
 * canvas, so dragging their text must select it instead of opening the card or
 * letting the click that follows a selection drag activate a control.
 */

export function hasTextSelection(): boolean {
  if (typeof window === 'undefined') return false
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false
  return selection.toString().trim().length > 0
}

export function hasTextSelectionWithin(target: EventTarget | null): boolean {
  if (typeof window === 'undefined' || !(target instanceof Element)) return false
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false
  if (!selection.toString().trim()) return false
  for (let index = 0; index < selection.rangeCount; index += 1) {
    const range = selection.getRangeAt(index)
    if (typeof range.intersectsNode === 'function') {
      if (range.intersectsNode(target)) return true
    } else if (target.contains(range.commonAncestorContainer)) {
      return true
    }
  }
  return false
}

/**
 * Swallow the click produced at the end of a drag-selection so selecting copy
 * on a button, card, pill, or nav item never fires that control's action.
 * A plain click (including clicking selected text to clear/activate it) has no
 * pointer movement and passes through untouched.
 */
export function installTextSelectionClickGuard(): () => void {
  if (typeof document === 'undefined') return () => {}
  let press: { x: number; y: number; pointerId: number } | null = null
  let dragged = false
  let hadSelectionAtPress = false

  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || !event.isPrimary) return
    press = { x: event.clientX, y: event.clientY, pointerId: event.pointerId }
    dragged = false
    hadSelectionAtPress = hasTextSelection()
  }
  const onPointerMove = (event: PointerEvent) => {
    if (!press || press.pointerId !== event.pointerId) return
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > 3) dragged = true
  }
  const onPointerEnd = (event: PointerEvent) => {
    if (press && press.pointerId === event.pointerId) press = null
  }
  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented) return
    const selectedDuringPress = !hadSelectionAtPress && hasTextSelectionWithin(event.target)
    const wasSelectionGesture = hasTextSelectionWithin(event.target) && (dragged || selectedDuringPress)
    dragged = false
    hadSelectionAtPress = false
    if (!wasSelectionGesture) return
    event.preventDefault()
    event.stopPropagation()
  }
  document.addEventListener('pointerdown', onPointerDown, true)
  document.addEventListener('pointermove', onPointerMove, true)
  document.addEventListener('pointerup', onPointerEnd, true)
  document.addEventListener('pointercancel', onPointerEnd, true)
  document.addEventListener('click', onClick, true)
  return () => {
    document.removeEventListener('pointerdown', onPointerDown, true)
    document.removeEventListener('pointermove', onPointerMove, true)
    document.removeEventListener('pointerup', onPointerEnd, true)
    document.removeEventListener('pointercancel', onPointerEnd, true)
    document.removeEventListener('click', onClick, true)
  }
}
