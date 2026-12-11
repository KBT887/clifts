import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './components/ErrorBoundary'
import { ensureGymProfiles, seedBuiltInLifts } from './db'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)

// Fire and forget so first paint never waits on it; a failed seed (e.g. blocked storage) retries on the next boot.
void seedBuiltInLifts().catch(() => {})
void ensureGymProfiles().catch(() => {})
