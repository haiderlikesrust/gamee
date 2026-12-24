import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { guidesOf } from '../src/lib/server/ai/guides'
import { systemPrompt } from '../src/lib/server/ai/prompts'
import { manifestSchema, type TemplateId } from '../src/lib/types'

// A kind of game can be made new. Coins that were launched before keep their own files, so the AI that
// improves them later must read the guide that fits those files and that engine.

const part = (text: string) => text.slice(text.indexOf('# The template this game started from'))

test('the first shooter, soft, keeps its guide. The modern one, realistic, has its own', () => {
  const before = systemPrompt('fps', false, 'soft'), now = systemPrompt('fps', false, 'real')
  expect(part(before)).toContain('`weapons.js`'); expect(part(before)).not.toContain('`missions.js`')
  expect(before).toContain('# Guide: models'); expect(before).not.toContain('# Guide: real')
  expect(part(now)).toContain('`missions.js`'); expect(now).toContain('# Guide: real-combat'); expect(now).not.toContain('# Guide: models')
  // Without a look, or with one nobody wrote a guide for, it is the guide of today.
  expect(systemPrompt('fps', false)).toBe(now); expect(systemPrompt('fps', false, 'blocky')).toBe(now)
})

test('every older guide belongs to a look the kind no longer has, and names guides that exist', () => {
  for (const f of readdirSync('games/docs/older')) {
    const [, kind, look] = f.match(/^([a-z]+)-(soft|real|blocky)\.md$/) ?? []
    const m = manifestSchema.parse(JSON.parse(readFileSync(`games/templates/${kind}/manifest.json`, 'utf8')))
    expect(m.look, f).not.toBe(look)
    expect(guidesOf(readFileSync(`games/docs/older/${f}`, 'utf8')).length, f).toBeGreaterThan(0)
    expect(() => systemPrompt(kind as TemplateId, false, look as 'soft')).not.toThrow()
  }
})
