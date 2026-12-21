import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const stateSlots: unknown[] = []
let stateCursor = 0

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>()
  return {
    ...actual,
    useState<T>(initial: T | (() => T)) {
      const idx = stateCursor++
      if (idx >= stateSlots.length) {
        stateSlots[idx] = typeof initial === 'function' ? (initial as () => T)() : initial
      }
      const setState = (next: T | ((prev: T) => T)) => {
        stateSlots[idx] = typeof next === 'function' ? (next as (prev: T) => T)(stateSlots[idx] as T) : next
      }
      return [stateSlots[idx] as T, setState] as const
    },
  }
})

import { LegalGate } from './Legal'

function findElements(node: ReactNode, pred: (el: ReactElement<Record<string, unknown>>) => boolean): ReactElement<Record<string, unknown>>[] {
  const out: ReactElement<Record<string, unknown>>[] = []
  const visit = (n: ReactNode) => {
    if (Array.isArray(n)) {
      for (const item of n) visit(item)
      return
    }
    if (!isValidElement(n)) return
    const el = n as ReactElement<Record<string, unknown>>
    if (pred(el)) out.push(el)
    if (el.props.children !== undefined) visit(el.props.children as ReactNode)
  }
  visit(node)
  return out
}

function renderGate(props: { open: boolean; onClose: () => void; onAccept: () => void }) {
  stateCursor = 0
  return LegalGate(props)
}

describe('LegalGate checkbox reset', () => {
  beforeEach(() => {
    stateSlots.length = 0
    stateCursor = 0
  })

  it('resets the acceptance checkbox when closed via "Not now"', () => {
    let open = true
    const onClose = vi.fn(() => {
      open = false
    })
    const onAccept = vi.fn()

    let tree = renderGate({ open, onClose, onAccept })
    const checkbox = () => findElements(tree, (el) => el.type === 'input' && el.props.type === 'checkbox')[0]
    const buttonByText = (text: string) =>
      findElements(tree, (el) => typeof el.type === 'function' && el.props.children === text)[0]

    expect(checkbox().props.checked).toBe(false)
    expect(buttonByText('Accept and continue').props.disabled).toBe(true)

    // User ticks the consent checkbox.
    ;(checkbox().props.onChange as (e: { target: { checked: boolean } }) => void)({ target: { checked: true } })
    tree = renderGate({ open, onClose, onAccept })
    expect(checkbox().props.checked).toBe(true)
    expect(buttonByText('Accept and continue').props.disabled).toBe(false)

    // User dismisses via "Not now".
    ;(buttonByText('Not now').props.onClick as () => void)()
    expect(onClose).toHaveBeenCalledTimes(1)
    tree = renderGate({ open, onClose, onAccept })
    expect(checkbox().props.checked).toBe(false)

    // Reopening the gate starts unchecked again.
    open = true
    tree = renderGate({ open, onClose, onAccept })
    expect(checkbox().props.checked).toBe(false)
    expect(buttonByText('Accept and continue').props.disabled).toBe(true)
  })

  it('resets the acceptance checkbox whenever open transitions to false externally', () => {
    const onClose = vi.fn()
    const onAccept = vi.fn()

    let tree = renderGate({ open: true, onClose, onAccept })
    const checkbox = () => findElements(tree, (el) => el.type === 'input' && el.props.type === 'checkbox')[0]
    const acceptBtn = () => findElements(tree, (el) => typeof el.type === 'function' && el.props.children === 'Accept and continue')[0]

    ;(checkbox().props.onChange as (e: { target: { checked: boolean } }) => void)({ target: { checked: true } })
    tree = renderGate({ open: true, onClose, onAccept })
    expect(checkbox().props.checked).toBe(true)
    expect(acceptBtn().props.disabled).toBe(false)

    // Parent sets open=false (e.g. Escape/backdrop or post-accept close).
    tree = renderGate({ open: false, onClose, onAccept })
    tree = renderGate({ open: true, onClose, onAccept })
    expect(checkbox().props.checked).toBe(false)
    expect(acceptBtn().props.disabled).toBe(true)
  })
})
