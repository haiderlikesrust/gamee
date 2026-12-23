import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from 'vitest'

// The builder stops when a guide is missing, so a typing mistake here would stop every build of that game type.
const root = path.resolve(import.meta.dirname, '../games')
const line = (text: string) => (text.match(/^Guides:\s*(.+)$/m)?.[1] ?? '').split(',').map((x) => x.trim()).filter(Boolean)

for (const id of readdirSync(path.join(root, 'templates'))) {
  const file = path.join(root, 'templates', id, 'TEMPLATE.md')
  if (!existsSync(file)) continue
  test(`${id} names guides, and they exist`, () => {
    const names = line(readFileSync(file, 'utf8'))
    expect(names.length).toBeGreaterThan(0)
    for (const n of names) expect(existsSync(path.join(root, 'docs', `${n}.md`)), n).toBe(true)
  })
}
