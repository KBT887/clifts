import type { CDPSession, Page } from '@playwright/test'

/** Real touch gestures through CDP (page.touchscreen only taps). Needs a context with hasTouch + isMobile. */
export interface TouchPad {
  start(x: number, y: number): Promise<void>
  move(x: number, y: number): Promise<void>
  end(): Promise<void>
  cancel(): Promise<void>
  /** Straight line in `steps` touchmove events, from (x0,y0) to (x1,y1). */
  drag(x0: number, y0: number, x1: number, y1: number, steps?: number): Promise<void>
}

export async function createTouchPad(page: Page): Promise<TouchPad> {
  const cdp: CDPSession = await page.context().newCDPSession(page)
  const point = (x: number, y: number) => [{ x, y, id: 0, radiusX: 4, radiusY: 4, force: 1 }]
  const pad: TouchPad = {
    start: (x, y) => cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(x, y) }).then(() => undefined),
    move: (x, y) => cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(x, y) }).then(() => undefined),
    end: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }).then(() => undefined),
    cancel: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] }).then(() => undefined),
    async drag(x0, y0, x1, y1, steps = 24) {
      await pad.start(x0, y0)
      for (let i = 1; i <= steps; i++) {
        await pad.move(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps)
      }
    },
  }
  return pad
}
