/**
 * Decides whether a pointer entering a card or pill should trigger hover
 * growth.
 *
 * Fingers never hover, and a pen that is touching the glass is panning, not
 * hovering. Hover-capable pens (for example an Apple Pencil held just above
 * the screen) report buttons = 0 / pressure = 0, so those still get the
 * magnify feedback.
 */
export function isHoverPointer(
  input: { pointerType?: string; buttons?: number; pressure?: number },
): boolean {
  const pointerType = input.pointerType || 'mouse'
  if (pointerType === 'touch') return false
  if (pointerType === 'mouse') return true
  return (input.buttons ?? 0) === 0 && (input.pressure ?? 0) === 0
}