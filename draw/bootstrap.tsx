import '@fontsource-variable/instrument-sans'
import { createRoot } from 'react-dom/client'
import '../src/styles.css'
import '../src/theme.css'
import './draw.css'
import DrawApp from './DrawApp'
import { installTextSelectionClickGuard } from '../src/lib/selection'

/**
 * Standalone draw entry. Loaded directly by draw.html (production / dev) or
 * lazily from src/main.tsx when an older server serves the SPA shell for /draw.
 * Keeping mount logic here means draw never has to be imported by the main app bundle.
 */
installTextSelectionClickGuard()

const container = document.getElementById('root')
if (container) {
  createRoot(container).render(<DrawApp />)
}
