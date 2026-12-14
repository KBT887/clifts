import { expect, test, type Page } from '@playwright/test'
import { openApp } from './open-app.js'

const CLICKWRAP = 'I confirm I am 18 or older and accept the Medical Disclaimer, Terms of Use, and Privacy Policy'

/** A plain coloured JPEG made in the page, with an EXIF block (Orientation 6 = turn 90 degrees clockwise) spliced in after SOI. */
async function makeJpeg(page: Page, width: number, height: number, colour: string, orientation: number): Promise<Buffer> {
  const bytes = await page.evaluate(
    async ({ width, height, colour, orientation }) => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = colour
      ctx.fillRect(0, 0, width, height)
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, width / 4, height / 4) // marks the top-left corner
      const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/jpeg', 0.9))
      const jpeg = new Uint8Array(await blob.arrayBuffer())
      // APP1 "Exif\0\0" + little-endian TIFF header + one IFD entry (Orientation, SHORT, 1).
      // prettier-ignore
      const app1 = [
        0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
        0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
        0x01, 0x00, 0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, orientation, 0x00, 0x00, 0x00,
        0x00, 0x00, 0x00, 0x00,
      ]
      return [...jpeg.slice(0, 2), ...app1, ...jpeg.slice(2)]
    },
    { width, height, colour, orientation },
  )
  return Buffer.from(bytes)
}

/** What was stored for every photo: size of the decoded image and whether its bytes carry an EXIF block. */
function storedPhotos(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ date: string; width: number; height: number; decodedW: number; decodedH: number; exif: boolean; type: string }[]>((resolve, reject) => {
        const open = indexedDB.open('CLiftsDB')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const req = open.result.transaction('progressPhotos').objectStore('progressPhotos').getAll()
          req.onsuccess = async () => {
            const out = []
            for (const row of req.result) {
              const bytes = new Uint8Array(await row.image.arrayBuffer())
              const text = new TextDecoder('latin1').decode(bytes)
              const bmp = await createImageBitmap(row.image)
              out.push({ date: row.date, width: row.width, height: row.height, decodedW: bmp.width, decodedH: bmp.height, exif: text.includes('Exif\0\0'), type: row.image.type })
            }
            open.result.close()
            resolve(out)
          }
        }
      }),
  )
}

test('Progress photos: added without EXIF, opened, compared, deleted and kept on reload', async ({ page }) => {
  await openApp(page)
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await page.getByRole('tab', { name: 'Measurements' }).click()

  const section = page.getByRole('region', { name: 'Photos' })
  await expect(section.getByText('Add a photo to keep a dated picture log next to your measurements.')).toBeVisible()
  await expect(section.getByText('Photos stay on this phone and are included in full ZIP backups from Settings. Use Save to phone to export one photo.')).toBeVisible()

  // First photo: a 2400 x 1800 landscape file whose EXIF says it was taken turned, so it is stored upright as 1200 x 1600.
  const first = await makeJpeg(page, 2400, 1800, '#3a6ea5', 6)
  expect(first.includes(Buffer.from('Exif\0\0'))).toBe(true)
  const input = section.getByTestId('photo-file')
  await expect(input).toHaveAccessibleName('Add photo') // named by its visible label
  await input.setInputFiles({ name: 'first.jpg', mimeType: 'image/jpeg', buffer: first })
  const addSheet = page.getByRole('dialog', { name: 'Add photo' })
  await expect(addSheet.getByRole('img', { name: 'The photo to add' })).toBeVisible()
  await addSheet.getByLabel('Date').fill('2026-11-01')
  await addSheet.getByRole('button', { name: 'Save photo' }).click()
  const gate = page.getByRole('dialog', { name: 'Before your first workout' })
  await gate.getByRole('checkbox', { name: CLICKWRAP }).check()
  await gate.getByRole('button', { name: 'Accept and continue' }).click()
  await expect(addSheet).toBeHidden()

  const fmtDates = await page.evaluate(() => {
    const long = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' })
    const short = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' })
    return {
      nov1Long: long.format(new Date(2026, 10, 1)),
      dec5Long: long.format(new Date(2026, 11, 5)),
      nov1Short: short.format(new Date(2026, 10, 1)),
      dec5Short: short.format(new Date(2026, 11, 5)),
    }
  })

  const firstTile = section.getByRole('button', { name: `Photo from ${fmtDates.nov1Long}` })
  await expect(firstTile).toBeVisible()
  await expect.poll(() => firstTile.locator('img').evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0)

  const [stored] = await storedPhotos(page)
  expect(stored).toMatchObject({ date: '2026-11-01', width: 1200, height: 1600, decodedW: 1200, decodedH: 1600, exif: false, type: 'image/jpeg' })
  expect(Math.max(stored.decodedW, stored.decodedH)).toBeLessThanOrEqual(1600)

  // A future date is refused.
  const second = await makeJpeg(page, 900, 700, '#a54a3a', 1)
  await section.getByTestId('photo-file').setInputFiles({ name: 'second.jpg', mimeType: 'image/jpeg', buffer: second })
  const tomorrow = await page.evaluate(() => {
    const d = new Date()
    d.setDate(d.getDate() + 1)
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  })
  await addSheet.getByLabel('Date').fill(tomorrow)
  await addSheet.getByRole('button', { name: 'Save photo' }).click()
  await expect(addSheet.getByText('Pick today or an earlier day.')).toBeVisible()
  await addSheet.getByLabel('Date').fill('2026-12-05')
  await addSheet.getByRole('button', { name: 'Save photo' }).click()
  await expect(addSheet).toBeHidden()

  // Newest first; the small image is not enlarged.
  await expect(section.getByRole('button', { name: /^Photo from/ })).toHaveText([fmtDates.dec5Short, fmtDates.nov1Short])
  const all = await storedPhotos(page)
  expect(all.find((p) => p.date === '2026-12-05')).toMatchObject({ width: 900, height: 700, exif: false })

  // Open one large.
  await firstTile.click()
  const viewer = page.getByRole('dialog', { name: fmtDates.nov1Long })
  const big = viewer.getByRole('img', { name: `Progress photo from ${fmtDates.nov1Long}` })
  await expect.poll(() => big.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(1200)
  await expect(viewer.getByRole('button', { name: 'Save to phone' })).toBeEnabled()
  await viewer.getByRole('button', { name: 'Close' }).click()
  await expect.poll(() => viewer.evaluate((d: HTMLDialogElement) => d.open)).toBe(false)

  // Compare the two.
  await section.getByRole('button', { name: 'Compare' }).click()
  await expect(firstTile).toHaveAttribute('aria-pressed', 'false')
  await firstTile.click()
  await expect(firstTile).toHaveAttribute('aria-pressed', 'true')
  await expect(section.getByRole('status')).toHaveText('Pick two photos to compare. 1 of 2 picked.')
  await section.getByRole('button', { name: `Photo from ${fmtDates.dec5Long}` }).click()
  await expect(section.getByRole('status')).toHaveText('2 of 2 picked.')
  await section.getByRole('button', { name: 'Show side by side' }).click()
  const compare = page.getByRole('dialog', { name: 'Compare' })
  await expect(compare.locator('figcaption')).toHaveText([fmtDates.nov1Long, fmtDates.dec5Long])
  const heights = compare.getByRole('img')
  await expect.poll(() => heights.evaluateAll((imgs) => imgs.filter((i) => (i as HTMLImageElement).naturalWidth > 0).length)).toBe(2)
  const [h1, h2] = await heights.evaluateAll((imgs) => imgs.map((i) => i.getBoundingClientRect().height))
  expect(Math.abs(h1 - h2)).toBeLessThan(1.5)
  await compare.getByRole('button', { name: 'Close' }).click()
  await section.getByRole('button', { name: 'Cancel' }).click()

  // Delete the newer one (asks once).
  await section.getByRole('button', { name: `Photo from ${fmtDates.dec5Long}` }).click()
  const viewer2 = page.getByRole('dialog', { name: fmtDates.dec5Long })
  await viewer2.getByRole('button', { name: 'Delete' }).click()
  await expect(viewer2.getByText('Delete this photo?')).toBeVisible()
  await viewer2.getByRole('button', { name: 'Delete' }).click()
  await expect(section.getByRole('button', { name: /^Photo from/ })).toHaveCount(1)

  // After a reload the other photo is still there, and Settings shows the photo count included in ZIP backups.
  await page.reload()
  await page.getByRole('button', { name: 'Settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await expect(settings.getByText('Include progress photos (1)')).toBeVisible()
  await expect(settings.getByRole('button', { name: 'Export backup (ZIP)' })).toBeVisible()
  await settings.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'Body', exact: true }).click()
  await page.getByRole('tab', { name: 'Measurements' }).click()
  await expect(page.getByRole('region', { name: 'Photos' }).getByRole('button', { name: /^Photo from/ })).toHaveText([fmtDates.nov1Short])
  expect((await storedPhotos(page)).map((p) => p.date)).toEqual(['2026-11-01'])
})
