import '@fontsource-variable/instrument-sans'
import { createRoot } from 'react-dom/client'
import '../src/styles.css'
import '../src/theme.css'
import './uilab.css'
import UILabApp from './UILabApp'
import { installTextSelectionClickGuard } from '../src/lib/selection'

/**
 * Standalone UILab entry. Loaded directly by uilab.html (production / dev) or
 * lazily from src/main.tsx when the current server still falls back to the SPA
 * shell for /UILab. UILab stays independent from the main Magic Hand bundle.
 */
installTextSelectionClickGuard()
document.title = 'Magic Hand — UI Lab'

const container = document.getElementById('root')
if (container) {
  createRoot(container).render(<UILabApp />)
}
