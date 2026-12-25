import { useEffect, useMemo, useState } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import { fileLinkPath, fileRawUrl, markdownImageUrl } from '../lib/file-links'

interface MarkdownProps {
  source: string
  className?: string
  /** When provided, local file links open in the app instead of a new tab. */
  onOpenFile?: (path: string) => void
  /** Markdown file currently being previewed, used to resolve relative images. */
  baseFilePath?: string
}

function MarkdownImage({
  src,
  alt,
  title,
  baseFilePath,
}: {
  src?: string
  alt?: string
  title?: string
  baseFilePath?: string
}) {
  const resolved = markdownImageUrl(src, baseFilePath)
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [resolved])
  if (!resolved) return null
  if (failed) {
    return (
      <span className="markdown-image-fallback" role="img" aria-label={alt || 'Image unavailable'}>
        <span className="markdown-image-fallback__label">{alt || 'Image unavailable'}</span>
        {src && <code>{src}</code>}
      </span>
    )
  }
  return (
    <img
      src={resolved}
      alt={alt ?? ''}
      title={title}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  )
}

export function Markdown({ source, className, onOpenFile, baseFilePath }: MarkdownProps) {
  const components = useMemo<Components>(
    () => ({
      img: ({ src, alt, title }) => (
        <MarkdownImage src={src} alt={alt} title={title} baseFilePath={baseFilePath} />
      ),
      a: ({ href, children }) => {
        const filePath = fileLinkPath(href)
        if (filePath) {
          return (
            <a
              href={fileRawUrl(filePath)}
              target="_blank"
              rel="noreferrer noopener"
              onClick={(event) => {
                if (!onOpenFile) return
                if (
                  event.button !== 0 ||
                  event.metaKey ||
                  event.ctrlKey ||
                  event.shiftKey ||
                  event.altKey
                ) {
                  return
                }
                event.preventDefault()
                onOpenFile(filePath)
              }}
            >
              {children}
            </a>
          )
        }
        return (
          <a href={href} target="_blank" rel="noreferrer noopener">
            {children}
          </a>
        )
      },
    }),
    [onOpenFile, baseFilePath],
  )

  return (
    <div className={`markdown${className ? ` ${className}` : ''}`}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        components={components}
        skipHtml
      >
        {source}
      </ReactMarkdown>
    </div>
  )
}
