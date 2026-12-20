import { createRoot } from 'react-dom/client'
import 'maplibre-gl/dist/maplibre-gl.css'
import './styles/global.css'
import App from './App'

const container = document.getElementById('root')
if (!container) throw new Error('Root element missing')
createRoot(container).render(<App />)
