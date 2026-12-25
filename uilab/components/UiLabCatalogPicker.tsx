import { useEffect, useMemo, useState } from 'react'
import { createCatalogItem } from '../boards'
import type { UiBoardItem, UiCatalog } from '../types'
import type { UiTheme } from '../utils'
import { CloseIcon, PlusIcon } from './icons'
import { UiPreviewFrame } from './UiPreviewFrame'

interface UiLabCatalogPickerProps {
  catalog: UiCatalog
  theme: UiTheme
  scale: number
  onAdd: (componentId: string) => void
  onClose: () => void
}

export function UiLabCatalogPicker({
  catalog,
  theme,
  scale,
  onAdd,
  onClose,
}: UiLabCatalogPickerProps) {
  const [query, setQuery] = useState('')

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return catalog.components
    return catalog.components.filter((component) => {
      const haystack = [
        component.name,
        component.category,
        component.tagline,
        component.description,
        ...component.tags,
        component.id,
      ].join(' ').toLowerCase()
      return haystack.includes(needle)
    })
  }, [catalog.components, query])

  return (
    <div className="uilab-picker" role="dialog" aria-modal="true" aria-label="添加组件">
      <button type="button" className="uilab-focus__backdrop" aria-label="关闭组件选择器" onClick={onClose} tabIndex={-1} />
      <section className="uilab-picker__sheet">
        <header className="uilab-picker__head">
          <h2>添加组件</h2>
          <button type="button" className="uilab-focus__close" onClick={onClose} aria-label="关闭组件选择器">
            <CloseIcon size={15} />
          </button>
        </header>

        <div className="uilab-picker__toolbar">
          <input
            className="uilab-picker__search"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索组件…"
            aria-label="搜索 catalog 组件"
            autoFocus
          />
        </div>

        <div className="uilab-picker__grid">
          {filtered.map((component) => {
            const previewItem: UiBoardItem = createCatalogItem(component)
            return (
              <article key={component.id} className="uilab-picker-card" data-component-id={component.id}>
                <div className="uilab-picker-card__preview">
                  <UiPreviewFrame
                    item={previewItem}
                    catalog={catalog}
                    theme={theme}
                    scale={scale}
                    title={`${component.name} preview`}
                  />
                </div>
                <div className="uilab-picker-card__body">
                  <h3>{component.name}</h3>
                  <button
                    type="button"
                    className="uilab-picker-card__add"
                    onClick={() => onAdd(component.id)}
                    data-testid="picker-add"
                  >
                    <PlusIcon size={12} />
                    添加
                  </button>
                </div>
              </article>
            )
          })}
        </div>

        {filtered.length === 0 && (
          <div className="uilab-picker__empty">没有匹配的组件</div>
        )}
      </section>
    </div>
  )
}
