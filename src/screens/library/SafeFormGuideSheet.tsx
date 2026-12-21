import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import type { FormGuideSheetProps } from './FormGuideSheet'

const FormGuideSheet = lazy(() => import('./FormGuideSheet'))

/** A failed guide chunk or render fault closes only the guide, never the app. */
class FormGuideBoundary extends Component<{ onClose: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch() {
    this.props.onClose()
  }

  render() {
    return this.state.failed ? null : this.props.children
  }
}

/** The lazy 3D Form Guide behind its own error boundary; returns focus to the control that opened it. */
export function SafeFormGuideSheet(props: FormGuideSheetProps) {
  const [opener] = useState(() => (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null))
  useEffect(
    () => () => {
      // Wait a frame: the guide's modal closes in this same commit and the opener stays inert until it has.
      if (opener && typeof requestAnimationFrame !== 'undefined') requestAnimationFrame(() => opener.isConnected && opener.focus({ preventScroll: true }))
    },
    [opener],
  )
  return (
    <FormGuideBoundary onClose={props.onClose}>
      <Suspense fallback={null}>
        <FormGuideSheet {...props} />
      </Suspense>
    </FormGuideBoundary>
  )
}
