import { useEffect, useState } from 'react'
import type { UiBoardItem, UiCatalog } from '../types'
import { copyText, type UiTheme } from '../utils'
import { UiPreviewFrame } from './UiPreviewFrame'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CloseIcon,
  CopyIcon,
  TrashIcon,
} from './icons'

interface UiLabFocusPanelProps {
  item: UiBoardItem
  index: number
  total: number
  catalog: UiCatalog
  theme: UiTheme
  scale: number
  onClose: () => void
  onPrev: () => void
  onNext: () => void
  onRemove: (itemId: string) => void
}

type CodeTab = 'html' | 'css'

export function UiLabFocusPanel({
  item,
  index,
  total,
  catalog,
  theme,
  scale,
  onClose,
  onPrev,
  onNext,
  onRemove,
}: UiLabFocusPanelProps) {
  const [tab, setTab] = useState<CodeTab>('html')
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    setTab('html')
    setCopied(false)
  }, [item.id])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault()
        onPrev()
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        onNext()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, onPrev, onNext])

  const code = tab === 'html' ? item.preview.html : item.preview.css
  const copyCode = async () => {
    const ok = await copyText(code)
    if (!ok) return
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1600)
  }

  return (
    <div className="uilab-focus" role="dialog" aria-modal="true" aria-label={`${item.title} 详情`}>
      <button
        type="button"
        className="uilab-focus__backdrop"
        aria-label="关闭详情"
        onClick={onClose}
        tabIndex={-1}
      />
      <article className="uilab-focus__sheet">
        <header className="uilab-focus__bar">
          <div className="uilab-focus__context">
            <span className="uilab-focus__brand">UILab</span>
            <span className="uilab-focus__slash">/</span>
            <span className="uilab-focus__board">Component detail</span>
            <span className="uilab-focus__counter">{index + 1} / {total}</span>
          </div>
          <div className="uilab-focus__actions">
            <button type="button" className="uilab-focus__nav" onClick={onPrev} aria-label="上一个组件" title="上一个 (←)">
              <ArrowLeftIcon size={14} />
            </button>
            <button type="button" className="uilab-focus__nav" onClick={onNext} aria-label="下一个组件" title="下一个 (→)">
              <ArrowRightIcon size={14} />
            </button>
            <button type="button" className="uilab-focus__close" onClick={onClose} aria-label="关闭详情" title="关闭 (Esc)" autoFocus>
              <CloseIcon size={15} />
            </button>
          </div>
        </header>

        <div className="uilab-focus__scroll">
          <div className="uilab-focus__hero">
            <UiPreviewFrame
              item={item}
              catalog={catalog}
              theme={theme}
              scale={scale}
              title={`${item.title} interactive preview`}
              interactive
            />
          </div>

          <div className="uilab-focus__info">
            <div className="uilab-focus__info-main">
              <div className="uilab-focus__eyebrow">
                <span className="uilab-focus__category">{item.category}</span>
                <span className="uilab-focus__kind">
                  {item.kind === 'catalog' ? 'Catalog component' : item.kind === 'demo' ? 'HTML demo' : 'Composed component'}
                </span>
              </div>
              <h2>{item.title}</h2>
              {item.tagline && <p className="uilab-focus__tagline">{item.tagline}</p>}
              {item.caption && <p className="uilab-focus__caption">“{item.caption}”</p>}
              {item.description && <p className="uilab-focus__desc">{item.description}</p>}
              {item.tags.length > 0 && (
                <div className="uilab-focus__tags">
                  {item.tags.map((tag) => <span key={tag}>#{tag}</span>)}
                </div>
              )}
            </div>

            <aside className="uilab-focus__aside">
              {item.tokens.length > 0 && (
                <div className="uilab-focus__block">
                  <span className="uilab-focus__label">TOKENS</span>
                  <div className="uilab-focus__token-list">
                    {item.tokens.map((token) => <code key={token}>{token}</code>)}
                  </div>
                </div>
              )}
              {item.source && (
                <div className="uilab-focus__block">
                  <span className="uilab-focus__label">SOURCE</span>
                  <p className="uilab-focus__source">{item.source}</p>
                </div>
              )}
              {item.notes.length > 0 && (
                <div className="uilab-focus__block">
                  <span className="uilab-focus__label">DESIGN NOTES</span>
                  <ul className="uilab-focus__notes">
                    {item.notes.map((note) => <li key={note}>{note}</li>)}
                  </ul>
                </div>
              )}
              <div className="uilab-focus__block">
                <button
                  type="button"
                  className="uilab-danger-btn"
                  onClick={() => onRemove(item.id)}
                  data-testid="focus-remove"
                >
                  <TrashIcon size={13} />
                  移除
                </button>
              </div>
            </aside>
          </div>

          <section className="uilab-code" aria-label="Component code">
            <div className="uilab-code__head">
              <div className="uilab-code__tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'html'}
                  className={tab === 'html' ? 'is-active' : ''}
                  onClick={() => setTab('html')}
                >
                  HTML
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === 'css'}
                  className={tab === 'css' ? 'is-active' : ''}
                  onClick={() => setTab('css')}
                >
                  CSS
                </button>
              </div>
              <button type="button" className="uilab-code__copy" onClick={() => void copyCode()}>
                <CopyIcon size={12} />
                {copied ? '已复制' : `复制 ${tab.toUpperCase()}`}
              </button>
            </div>
            <pre className="uilab-code__pre"><code>{code}</code></pre>
          </section>
        </div>
      </article>
    </div>
  )
}
