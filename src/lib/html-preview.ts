import { resolveFileLink } from './file-links'

/**
 * Turn a relative asset reference inside an HTML preview into a safe raw-file
 * URL inside the allowed workspace roots. Absolute paths and external/data
 * URLs are left alone.
 */
export function previewAssetUrl(baseFile: string, target: string): string | null {
  const value = target.trim().replace(/^['"]|['"]$/g, '')
  if (!value) return null
  if (/^(?:[a-zA-Z][a-zA-Z\d+.-]*:|\/\/|#|\/)/.test(value)) return null
  const clean = value.split('#')[0]?.split('?')[0] ?? ''
  if (!clean) return null
  const resolved = resolveFileLink(baseFile, clean)
  return `/api/files/raw?path=${encodeURIComponent(resolved)}`
}

/** Rewrite relative url(...) references inside inline CSS to raw-file URLs. */
export function rewriteCssAssetUrls(css: string, baseFile: string): string {
  return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (match, quote, target) => {
    const url = previewAssetUrl(baseFile, target)
    return url ? `url(${quote}${url}${quote})` : match
  })
}

/**
 * Prepare workspace HTML for a sandboxed iframe preview: strip active elements
 * and event handlers, and rewrite relative asset URLs so local CSS/images load
 * through the guarded raw-file endpoint.
 */
export function sanitizeHtmlPreview(source: string, baseFile: string): string {
  if (typeof DOMParser === 'undefined') return source
  const doc = new DOMParser().parseFromString(source, 'text/html')
  for (const element of doc.querySelectorAll('script, iframe, object, embed, base')) {
    element.remove()
  }
  for (const element of doc.querySelectorAll('*')) {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase()
      if (name.startsWith('on') || name === 'srcdoc') {
        element.removeAttribute(attribute.name)
        continue
      }
      if (name === 'href' && /^\s*javascript:/i.test(attribute.value)) {
        element.removeAttribute(attribute.name)
        continue
      }
      if (name === 'style') {
        const rewritten = rewriteCssAssetUrls(attribute.value, baseFile)
        if (rewritten !== attribute.value) element.setAttribute('style', rewritten)
      }
    }
    const tag = element.tagName
    if (tag === 'STYLE' && element.textContent) {
      element.textContent = rewriteCssAssetUrls(element.textContent, baseFile)
    }
    if ((tag === 'LINK' && element.hasAttribute('href')) || (tag === 'IMG' && element.hasAttribute('src'))) {
      const attr = tag === 'LINK' ? 'href' : 'src'
      const url = previewAssetUrl(baseFile, element.getAttribute(attr) ?? '')
      if (url) element.setAttribute(attr, url)
    }
    if ((tag === 'SOURCE' || tag === 'AUDIO' || tag === 'VIDEO') && element.hasAttribute('src')) {
      const url = previewAssetUrl(baseFile, element.getAttribute('src') ?? '')
      if (url) element.setAttribute('src', url)
    }
    if (tag === 'VIDEO' && element.hasAttribute('poster')) {
      const url = previewAssetUrl(baseFile, element.getAttribute('poster') ?? '')
      if (url) element.setAttribute('poster', url)
    }
  }
  return `<!doctype html>\n${doc.documentElement.outerHTML}`
}
