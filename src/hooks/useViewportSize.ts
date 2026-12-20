import { useKeyboardViewport } from './useKeyboardViewport'

export interface ViewportSize {
  width: number
  height: number
}

/**
 * Layout viewport size used by the tree and focus overlay.
 *
 * Reads the keyboard-aware layout viewport: while the iPad keyboard is up the
 * height stays at the pre-keyboard baseline so the camera and tree are not
 * redrawn or repositioned; only the composer follows the keyboard.
 */
export function useViewportSize(): ViewportSize {
  const { width, height } = useKeyboardViewport()
  return { width, height }
}
