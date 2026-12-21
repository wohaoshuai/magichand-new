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

installTextSelectionClickGuard()

createRoot(document.getElementById('root')!).render(<App />)
