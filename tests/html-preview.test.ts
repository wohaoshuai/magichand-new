import { describe, expect, it } from 'vitest'
import { previewAssetUrl, rewriteCssAssetUrls } from '../src/lib/html-preview'

describe('html preview asset rewriting', () => {
  it('rewrites relative assets inside the workspace and leaves external/data URLs alone', () => {
    expect(previewAssetUrl('/workspace/report/index.html', './styles.css')).toBe(
      '/api/files/raw?path=%2Fworkspace%2Freport%2Fstyles.css',
    )
    expect(previewAssetUrl('/workspace/report/index.html', '../logo.png?v=2#top')).toBe(
      '/api/files/raw?path=%2Fworkspace%2Flogo.png',
    )
    expect(previewAssetUrl('/workspace/report/index.html', 'https://example.com/a.css')).toBeNull()
    expect(previewAssetUrl('/workspace/report/index.html', 'data:image/png;base64,abc')).toBeNull()
    expect(previewAssetUrl('/workspace/report/index.html', '//cdn.example.com/a.css')).toBeNull()
    expect(previewAssetUrl('/workspace/report/index.html', '/root.css')).toBeNull()
    expect(previewAssetUrl('/workspace/report/index.html', '#section')).toBeNull()
  })

  it('rewrites relative URLs in inline CSS but preserves quotes and existing URLs', () => {
    const css = "body { background: url('./bg.png'); } .x { mask: url(https://example.com/m.svg); }"
    expect(rewriteCssAssetUrls(css, '/workspace/report/index.html')).toContain(
      "url('/api/files/raw?path=%2Fworkspace%2Freport%2Fbg.png')",
    )
    expect(rewriteCssAssetUrls(css, '/workspace/report/index.html')).toContain(
      'url(https://example.com/m.svg)',
    )
  })
})
