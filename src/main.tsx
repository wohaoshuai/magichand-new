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

const isDrawRoute =
  window.location.pathname === '/draw' || window.location.pathname.startsWith('/draw/')

if (isDrawRoute) {
  // Fallback for older servers that still serve index.html for /draw; current
  // production serves draw.html (a dedicated entry) before this bundle loads.
  // The draw bootstrap installs its own shared text-selection click guard.
  void import('../draw/bootstrap')
} else {
  installTextSelectionClickGuard()
  createRoot(document.getElementById('root')!).render(<App />)
}
