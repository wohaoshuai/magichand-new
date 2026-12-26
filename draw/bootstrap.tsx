import '@fontsource-variable/instrument-sans'
import { createRoot } from 'react-dom/client'
import '../src/styles.css'
import '../src/theme.css'
import './draw.css'
import DrawApp from './DrawApp'
import { installTextSelectionClickGuard } from '../src/lib/selection'
import { hasStoredDrawBoards, startDrawBoardSync } from './board-sync'

/**
 * Standalone draw entry. Loaded directly by draw.html (production / dev) or
 * lazily from src/main.tsx when an older server serves the SPA shell for /draw.
 * Keeping mount logic here means draw never has to be imported by the main app bundle.
 */
installTextSelectionClickGuard()

// Capture before DrawApp's mount effect seeds localStorage on a fresh browser.
const hadLocalDrawBoards = hasStoredDrawBoards()

const container = document.getElementById('root')
if (container) {
  createRoot(container).render(<DrawApp />)
  // Start after mount so DrawApp's storage listener is attached before the
  // first server store is adopted; hydrate() writes localStorage immediately.
  window.setTimeout(() => {
    startDrawBoardSync(hadLocalDrawBoards)
  }, 0)
}
