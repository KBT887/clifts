/** RFC 4180 rows: quoted fields, "" escapes, newlines inside quotes, CRLF or LF. A leading BOM is dropped. */
export function* csvRows(text: string, delimiter: ',' | ';'): Generator<string[]> {
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0
  const n = text.length
  let row: string[] = []
  let field = ''
  let quoted = false
  while (i < n) {
    const c = text[i]
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 2
          continue
        }
        quoted = false
      } else field += c
      i++
      continue
    }
    if (c === '"' && field === '') quoted = true
    else if (c === delimiter) {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      field = ''
      yield row
      row = []
    } else field += c
    i++
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    yield row
  }
}

/** `;` when the header line has more semicolons than commas outside quotes, else `,`. */
export function detectDelimiter(text: string): ',' | ';' {
  let commas = 0
  let semis = 0
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '"') quoted = !quoted
    else if (!quoted && (c === '\n' || c === '\r')) break
    else if (!quoted && c === ',') commas++
    else if (!quoted && c === ';') semis++
  }
  return semis > commas ? ';' : ','
}

/** "62,5" and "62.5" both read as 62.5; "1.234,5" and "1,234.5" as 1234.5. Empty reads as `empty`. NaN when unreadable. */
export function parseNumber(raw: string | undefined, empty = 0): number {
  let s = (raw ?? '').trim().replace(/\s/g, '')
  if (s === '') return empty
  const comma = s.lastIndexOf(',')
  const dot = s.lastIndexOf('.')
  if (comma >= 0 && dot >= 0) s = comma > dot ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '')
  else if (comma >= 0) s = s.replace(',', '.')
  return /^[+-]?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN
}
