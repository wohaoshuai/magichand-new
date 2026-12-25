import { describe, expect, it } from 'vitest'
import { buildPreviewSrcDoc } from '../uilab/preview'
import { createCatalogItem } from '../uilab/boards'
import type { UiCatalog, UiComponentDef } from '../uilab/types'

const component: UiComponentDef = {
  id: 'demo',
  name: 'Demo',
  category: 'Test',
  tagline: '',
  description: '',
  tags: [],
  tokens: [],
  source: 'test',
  notes: [],
  preview: { html: '<button id="btn">Click</button>', css: '' },
}

const catalog: UiCatalog = {
  schemaVersion: 1,
  name: 'Test',
  repo: '',
  description: '',
  updatedAt: '',
  baseCss: '',
  components: [component],
}

const item = createCatalogItem(component, { id: 'item_demo' })

describe('UILab canvas gesture bridge', () => {
  it('injects the Cmd / long-press bridge only when requested', () => {
    const plain = buildPreviewSrcDoc(item, catalog, 'light', 1.3)
    expect(plain).not.toContain('uilab-preview')
    expect(plain).not.toContain('touch-action: none')

    const bridge = buildPreviewSrcDoc(item, catalog, 'light', 1.3, { gestureBridge: true })
    expect(bridge).toContain('ITEM_ID = "item_demo"')
    expect(bridge).toContain("post('meta'")
    expect(bridge).toContain("post('drag-start'")
    expect(bridge).toContain("post('drag-move'")
    expect(bridge).toContain("post('drag-end'")
    // Dragging/wheeling over a preview pans the canvas unless inner events claim it.
    // Slop values come from the shared src/lib/pan.ts physics (mouse 4 / touch 6).
    expect(bridge).toContain('PAN_SLOP_MOUSE = 4')
    expect(bridge).toContain('PAN_SLOP_TOUCH = 6')
    expect(bridge).toContain('panSlopFor')
    expect(bridge).toContain('anchorRatio = slop / moveDistance')
    expect(bridge).toContain("post('pointer-down'")
    expect(bridge).toContain("post('pan-start'")
    expect(bridge).toContain("post('pan-move'")
    expect(bridge).toContain("post('pan-end'")
    expect(bridge).toContain("post('wheel'")
    expect(bridge).toContain('deltaMode')
    expect(bridge).toContain('shiftKey')
    expect(bridge).toContain('hasInternalWheelHandler')
    expect(bridge).toContain('isScrollableAncestor')
    expect(bridge).toContain("type === 'wheel'")
    expect(bridge).toContain('uilab-preview-panning')
    expect(bridge).toContain('touch-action: none')
    expect(bridge).toContain('-webkit-touch-callout: none')
    expect(bridge).toContain('window.parent.postMessage')
    // Desktop mouse long press + component-owned gesture priority detection.
    expect(bridge).toContain("type === 'pointerdown'")
    expect(bridge).toContain("type === 'mousedown'")
    expect(bridge).toContain("type === 'touchstart'")
    expect(bridge).toContain('hasInternalGestureHandler')
    expect(bridge).toContain("data-uillab-longpress")
    expect(bridge).toContain('ui-lab-longpress-claim'.replace('ui-lab', 'uilab'))
    expect(bridge).toContain('setPointerCapture')
    // Screen-space drag deltas prevent moving-iframe coordinate feedback drift.
    expect(bridge).toContain('startScreenX')
    expect(bridge).toContain('dx: e.screenX - dragStartScreenX')
  })
})
