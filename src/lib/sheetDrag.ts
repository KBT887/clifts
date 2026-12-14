// Pure gesture math for vertical drag-to-dismiss on bottom <Sheet> dialogs.
// Keeps full-screen sheets protected and coexists cleanly with v2.0.12 left-edge swipe-back.

export const SHEET_DRAG_DEADZONE_PX = 8
export const SHEET_DRAG_VERTICAL_RATIO = 1.25
export const SHEET_DRAG_DISMISS_RATIO = 0.26
export const SHEET_DRAG_DISMISS_MIN_PX = 92
export const SHEET_DRAG_DISMISS_MAX_PX = 148
export const SHEET_DRAG_FLICK_VELOCITY = 0.45
export const SHEET_DRAG_FLICK_MIN_PX = 36
export const SHEET_DRAG_UP_MAX_PX = 24

export type SheetDragDecision = 'pending' | 'engage' | 'cancel'

/** Only non-full topmost sheets may drag vertically to dismiss, from the grab handle/header or when scrolled to top. */
export function canStartSheetDrag({
  full,
  isTopmost,
  fromHandle,
  scrollTop,
}: {
  full: boolean
  isTopmost: boolean
  fromHandle: boolean
  scrollTop: number
}): boolean {
  if (full || !isTopmost) return false
  return fromHandle || scrollTop <= 1
}

/** Classifies initial pointer delta into pending, engage (vertical drag), or cancel (scroll/horizontal). */
export function classifySheetDrag(dx: number, dy: number, fromHandle: boolean): SheetDragDecision {
  const absX = Math.abs(dx)
  const absY = Math.abs(dy)
  if (absX < SHEET_DRAG_DEADZONE_PX && absY < SHEET_DRAG_DEADZONE_PX) return 'pending'
  if (absX > absY * 1.1) return 'cancel'
  if (dy > 0 && dy >= absX * SHEET_DRAG_VERTICAL_RATIO) return 'engage'
  // Upward drag from the grab handle stretches softly instead of hitting a hard stop;
  // upward drag from sheet content cancels immediately so scrolling down works natively.
  if (dy < 0 && fromHandle && absY >= absX * SHEET_DRAG_VERTICAL_RATIO) return 'engage'
  if (absY >= SHEET_DRAG_DEADZONE_PX) return 'cancel'
  return 'pending'
}

/** 1:1 tracking downward; smooth asymptotic rubber-band friction if pulled upward past top. */
export function sheetDragOffset(rawDy: number): number {
  if (rawDy >= 0) return rawDy
  const up = -rawDy
  return -((SHEET_DRAG_UP_MAX_PX * up) / (up + SHEET_DRAG_UP_MAX_PX * 1.6))
}

/** Vertical distance threshold (px) needed to commit a slow drag-to-dismiss. */
export function sheetDismissThreshold(sheetHeight: number): number {
  const safeH = sheetHeight > 0 ? sheetHeight : 560
  return Math.min(SHEET_DRAG_DISMISS_MAX_PX, Math.max(SHEET_DRAG_DISMISS_MIN_PX, safeH * SHEET_DRAG_DISMISS_RATIO))
}

/** Commits dismiss when dragged past threshold or flicked briskly downward. */
export function shouldCommitSheetDismiss({
  distance,
  velocityY,
  threshold,
}: {
  distance: number
  velocityY: number
  threshold: number
}): boolean {
  if (distance >= threshold) return true
  return velocityY >= SHEET_DRAG_FLICK_VELOCITY && distance >= SHEET_DRAG_FLICK_MIN_PX
}
