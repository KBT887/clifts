import { expect, test, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

async function makeSimpleJpeg(page: Page, width: number, height: number, colour: string): Promise<Buffer> {
  const bytes = await page.evaluate(
    async ({ width, height, colour }) => {
      const c = document.createElement('canvas')
      c.width = width
      c.height = height
      const ctx = c.getContext('2d')!
      ctx.fillStyle = colour
      ctx.fillRect(0, 0, width, height)
      const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg', 0.9))
      return [...new Uint8Array(await blob.arrayBuffer())]
    },
    { width, height, colour },
  )
  return Buffer.from(bytes)
}

test('Full ZIP backup exports compressed progress photos, survives a full wipe, and restores them intact', async ({ page }) => {
  await openApp(page)

  // Add one progress photo on Body > Measurements (also accepts clickwrap).
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await page.getByRole('tab', { name: 'Measurements' }).click()
  const jpg = await makeSimpleJpeg(page, 600, 800, '#2e8b4f')
  await page.getByTestId('photo-file').setInputFiles({ name: 'progress.jpg', mimeType: 'image/jpeg', buffer: jpg })
  const addSheet = page.getByRole('dialog', { name: 'Add photo' })
  await expect(addSheet.getByRole('img', { name: 'The photo to add' })).toBeVisible()
  await addSheet.getByLabel('Date').fill('2026-12-10')
  await addSheet.getByRole('button', { name: 'Save photo' }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
  await gate.getByRole('button', { name: 'Accept and continue' }).click()
  await expect(addSheet).toBeHidden()
  const dec10Long = await page.evaluate(() => new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(2026, 11, 10)))
  await expect(page.getByRole('button', { name: `Photo from ${dec10Long}` })).toBeVisible()

  // Switch theme to Light and set first name, then export full ZIP backup from Settings.
  await page.getByRole('button', { name: 'Workout', exact: true }).click()
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByRole('group', { name: 'Theme' }).getByRole('button', { name: 'Light' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(settings.getByText('Include progress photos (1)')).toBeVisible()

  const [dl] = await Promise.all([
    page.waitForEvent('download'),
    settings.getByRole('button', { name: 'Export backup (ZIP)' }).click(),
  ])
  expect(dl.suggestedFilename()).toMatch(/^clifts-backup-\d{4}-\d{2}-\d{2}\.zip$/)
  const dlPath = await dl.path()
  expect(dlPath).toBeTruthy()
  const zipBytes = readFileSync(dlPath!)
  expect(zipBytes[0]).toBe(0x50)
  expect(zipBytes[1]).toBe(0x4b)
  await expect(settings.getByText('ZIP backup saved (1 photo).')).toBeVisible()

  // Wipe all data completely.
  await settings.getByRole('button', { name: 'Delete all data' }).click()
  await settings.getByLabel(/Type DELETE/).fill('DELETE')
  await Promise.all([page.waitForEvent('load'), settings.getByRole('button', { name: 'Delete everything' }).click()])
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')

  // Verify the photo is gone after wipe.
  await openApp(page)
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await page.getByRole('tab', { name: 'Measurements' }).click()
  await expect(page.getByRole('button', { name: /^Photo from/ })).toHaveCount(0)

  // Restore the ZIP backup in Settings (clickwrap fires once after wipe, then file picker).
  await page.getByRole('button', { name: 'Workout', exact: true }).click()
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings2 = page.getByRole('dialog', { name: 'Settings' })
  await settings2.getByRole('button', { name: 'Import backup' }).click()
  await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    gate.getByRole('button', { name: 'Accept and continue' }).click(),
  ])
  await chooser.setFiles({ name: dl.suggestedFilename(), mimeType: 'application/zip', buffer: zipBytes })
  // Restoring replaces everything, so the confirmation appears before any data is touched.
  await page.getByTestId('import-confirm').getByRole('button', { name: 'Replace everything' }).click()
  await page.waitForEvent('load')

  // Verify theme AND progress photo both came back intact!
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await page.getByRole('tab', { name: 'Measurements' }).click()
  const tile = page.getByRole('button', { name: `Photo from ${dec10Long}` })
  await expect(tile).toBeVisible()
  await expect.poll(() => tile.locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0)
})

test('Opt-in File System folder sync links, writes ZIP, previews restore, and unlinks', async ({ page }) => {
  await page.addInitScript(() => {
    let savedBlob = new Blob([])
    const handle = {
      name: 'clifts-icloud-backup.zip',
      queryPermission: async () => 'granted',
      requestPermission: async () => 'granted',
      getFile: async () => new File([savedBlob], 'clifts-icloud-backup.zip', { type: 'application/zip' }),
      createWritable: async () => ({
        write: async (data: Blob) => {
          savedBlob = data
        },
        close: async () => {},
      }),
    }
    ;(window as unknown as { showSaveFilePicker: () => Promise<typeof handle> }).showSaveFilePicker = async () => handle
  })

  await openApp(page)
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  const syncCard = settings.getByTestId('backup-sync-card')

  await expect(syncCard.getByRole('button', { name: 'Link iCloud / Drive folder' })).toBeVisible()
  await syncCard.getByRole('button', { name: 'Link iCloud / Drive folder' }).click()
  await expect(syncCard.getByText('clifts-icloud-backup.zip', { exact: true })).toBeVisible()
  await expect(syncCard.getByText('Synced to clifts-icloud-backup.zip.')).toBeVisible()

  await syncCard.getByRole('button', { name: 'Sync now' }).click()
  await expect(syncCard.getByText('Synced to clifts-icloud-backup.zip.')).toBeVisible()

  await syncCard.getByRole('button', { name: 'Restore file' }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
  await gate.getByRole('button', { name: 'Accept and continue' }).click()
  await expect(syncCard.getByText(/Restore clifts-icloud-backup\.zip\? 0 workouts/)).toBeVisible()
  await syncCard.getByRole('button', { name: 'Cancel' }).click()

  await syncCard.getByRole('button', { name: 'Unlink folder' }).click()
  await expect(syncCard.getByText('Folder unlinked.')).toBeVisible()
  await expect(syncCard.getByRole('button', { name: 'Link iCloud / Drive folder' })).toBeVisible()
})

test('Mobile browsers without File System Access show iCloud / Drive Share Sheet and reminder cadence', async ({ page }) => {
  await page.addInitScript(() => {
    delete (window as unknown as Record<string, unknown>).showSaveFilePicker
  })
  await openApp(page)
  await page.getByRole('button', { name: 'Settings' }).click()
  const syncCard = page.getByRole('dialog', { name: 'Settings' }).getByTestId('backup-sync-card')
  await expect(syncCard.getByRole('button', { name: 'Save to iCloud / Drive' })).toBeVisible()
  const reminder = syncCard.getByRole('group', { name: 'Backup reminder' })
  await expect(reminder.getByRole('button', { name: '4th' })).toHaveAttribute('aria-pressed', 'true')
  await reminder.getByRole('button', { name: 'Every' }).click()
  await expect(reminder.getByRole('button', { name: 'Every' })).toHaveAttribute('aria-pressed', 'true')
})
