import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { loadStations } from './data/stations'

// Fill the global stations_list from the runtime collection at startup.
loadStations().catch(() => {
  // The error is kept in the stations store and shown by the components that use it.
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

