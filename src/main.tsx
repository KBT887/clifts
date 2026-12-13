import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './components/ErrorBoundary'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)

// Fire and forget in a lazy chunk so first paint never bundles or waits on the full lift catalog; retries on next boot if blocked.
void import('./db/boot')
  .then((m) => m.bootSeed())
  .catch(() => {})
