import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, expect, test } from 'vitest'
import { writeOnce } from '../src/lib/server/uploads'

const dir = mkdtempSync(path.join(tmpdir(), 'coinop-once-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

test('many ask for the same new picture at once: each one gets it, whole, and nothing is left over', async () => {
  const bytes = Buffer.alloc(300_000, 7)
  for (let i = 0; i < 40; i++) {
    const file = path.join(dir, 'new', `${i}.webp`)
    await Promise.all(Array.from({ length: 12 }, async () => {
      await writeOnce(file, bytes)
      // Read the way a page is served: the file is open while others still want to put theirs there.
      const f = await open(file)
      expect((await f.readFile()).equals(bytes)).toBe(true)
      await f.close()
    }))
  }
  expect(readdirSync(path.join(dir, 'new')).filter((f) => f.endsWith('.part'))).toEqual([])
  expect(readFileSync(path.join(dir, 'new', '0.webp')).length).toBe(300_000)
})

test('a disk that takes nothing is still an error', async () => {
  await writeOnce(path.join(dir, 'a-file'), Buffer.from('x'))
  await expect(writeOnce(path.join(dir, 'a-file', 'below.webp'), Buffer.from('x'))).rejects.toThrow()
})
