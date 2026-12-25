import '@fontsource-variable/instrument-sans'
import { createRoot } from 'react-dom/client'
import App from './App'
import { installTextSelectionClickGuard } from './lib/selection'
import './styles.css'
import './card-detail.css'
import './activity-panel.css'
import './mindmap.css'
import './tree-nav.css'
import './node-edit.css'
import './read-state.css'
import './perspective.css'
import './locate.css'
import './pan.css'
import './selection.css'
import './flow-filter.css'
import './theme.css'
import './card-navigation.css'
import './performance-mode.css'

const pathname = window.location.pathname.replace(/\/+$/, '') || '/'
const lowerPathname = pathname.toLowerCase()
const isDrawRoute = pathname === '/draw' || pathname.startsWith('/draw/')
const isUiLabRoute = lowerPathname === '/uilab' || lowerPathname.startsWith('/uilab/')

if (isDrawRoute) {
  // Fallback for older servers that still serve index.html for /draw; current
  // production serves draw.html (a dedicated entry) before this bundle loads.
  // The draw bootstrap installs its own shared text-selection click guard.
  void import('../draw/bootstrap')
} else if (isUiLabRoute) {
  // Fallback for servers that still serve the SPA shell for /UILab; newer
  // servers can serve uilab.html directly. The UILab bootstrap installs the
  // shared text-selection click guard.
  void import('../uilab/bootstrap')
} else {
  installTextSelectionClickGuard()
  createRoot(document.getElementById('root')!).render(<App />)
}
