import { useLayoutEffect, useRef, useState } from 'react'
import { buildPreviewSrcDoc } from '../preview'
import type { UiBoardItem, UiCatalog } from '../types'
import type { UiTheme } from '../utils'

const DESIGN_WIDTH = 480
const DESIGN_HEIGHT = 300

interface UiPreviewFrameProps {
  item: UiBoardItem
  catalog: UiCatalog
  theme: UiTheme
  scale: number
  title: string
  /** Allow pointer interaction with the live component (canvas view / focus sheet). */
  interactive?: boolean
  /** Forward Cmd state and long-press drag gestures from this preview to the board. */
  gestureBridge?: boolean
}

/**
 * Fit a live component preview into its box. The preview iframe is rendered
 * at 480×300 × scale design pixels (with matching internal zoom so fonts stay
 * crisp), then scaled to fit the container. When the container has the same
 * scaled aspect ratio this is 1:1.
 */
export function UiPreviewFrame({
  item,
  catalog,
  theme,
  scale,
  title,
  interactive = false,
  gestureBridge = false,
}: UiPreviewFrameProps) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(1)
  const renderScale = Number.isFinite(scale) ? Math.min(2, Math.max(0.5, scale)) : 1
  const renderWidth = DESIGN_WIDTH * renderScale
  const renderHeight = DESIGN_HEIGHT * renderScale

  useLayoutEffect(() => {
    const element = wrapRef.current
    if (!element) return
    const update = () => {
      const width = element.clientWidth
      const height = element.clientHeight
      if (width <= 0 || height <= 0) return
      setFit(Math.min(width / renderWidth, height / renderHeight))
    }
    update()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update)
      return () => window.removeEventListener('resize', update)
    }
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => observer.disconnect()
  }, [renderWidth, renderHeight])

  return (
    <div ref={wrapRef} className={`uilab-preview-frame${interactive ? ' is-interactive' : ''}`}>
      <iframe
        title={title}
        srcDoc={buildPreviewSrcDoc(item, catalog, theme, renderScale, { gestureBridge })}
        sandbox="allow-scripts allow-forms"
        loading="lazy"
        tabIndex={interactive ? 0 : -1}
        style={{
          width: renderWidth,
          height: renderHeight,
          transform: `translate(-50%, -50%) scale(${fit})`,
          pointerEvents: interactive ? 'auto' : 'none',
        }}
      />
    </div>
  )
}
