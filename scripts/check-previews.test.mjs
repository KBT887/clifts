import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { findPreviewHost } from './check-previews.mjs'

let dir
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'prev-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('is empty for a clean dir', () => {
  writeFileSync(join(dir, 'a.js'), 'console.log(1)')
  expect(findPreviewHost(dir)).toEqual([])
})

it('reports a nested file containing the preview host', () => {
  mkdirSync(join(dir, 'sub'))
  writeFileSync(join(dir, 'sub', 'p.txt'), 'https://previews.movekit.com/exercises/x/video.mp4')
  expect(findPreviewHost(dir)).toEqual([join('sub', 'p.txt')])
})
