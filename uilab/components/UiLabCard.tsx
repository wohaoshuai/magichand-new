import { memo, type CSSProperties } from 'react'
import type { UiBoardItem, UiCatalog } from '../types'
import type { UiTheme } from '../utils'
import { CloseIcon, InfoIcon } from './icons'
import { UiPreviewFrame } from './UiPreviewFrame'

interface UiLabCardProps {
  item: UiBoardItem
  index: number
  catalog: UiCatalog
  theme: UiTheme
  scale: number
  onOpen: (itemId: string) => void
  onRemove: (itemId: string) => void
}

export const UiLabCard = memo(function UiLabCard({
  item,
  index,
  catalog,
  theme,
  scale,
  onOpen,
  onRemove,
}: UiLabCardProps) {
  return (
    <article
      className="uilab-card"
      data-kind={item.kind}
      style={{ '--item-index': index } as CSSProperties}
      data-testid="uilab-card"
      data-item-id={item.id}
    >
      <div className="uilab-card__preview">
        <UiPreviewFrame
          item={item}
          catalog={catalog}
          theme={theme}
          scale={scale}
          title={`${item.title} interactive preview`}
          interactive
        />
      </div>
      <div className="uilab-card__bar">
        <button
          type="button"
          className="uilab-card__title"
          onClick={() => onOpen(item.id)}
          title={`查看 ${item.title} 详情`}
          data-testid="card-title"
        >
          {item.title}
        </button>
        <button
          type="button"
          className="uilab-card__info"
          aria-label={`查看 ${item.title} 详情`}
          title="详情"
          onClick={() => onOpen(item.id)}
          data-testid="card-info"
        >
          <InfoIcon size={13} />
        </button>
      </div>
      <button
        type="button"
        className="uilab-card__remove"
        aria-label={`从 Board 移除 ${item.title}`}
        title="移除"
        onClick={() => onRemove(item.id)}
        data-testid="remove-item"
      >
        <CloseIcon size={12} />
      </button>
    </article>
  )
})
