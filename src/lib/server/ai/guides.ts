import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { GameLook, TemplateId } from '../../types'
import { readManifest } from './policy'
import { PlaytestUnavailable } from './stage'
import { templateDir } from './templates'

// The pages the builder model works from: games/ENGINE.md, the guides in games/docs and the
// TEMPLATE.md of each kind of game. A small job has little money, so it starts with the pages its game
// is made of and is told which others there are. The tool read_guide gives it any of them.

export const readDoc = (file: string, what: string) => {
  if (!existsSync(file)) throw new PlaytestUnavailable(`${what} is missing at ${path.relative(process.cwd(), file)}. The builder cannot work without it.`)
  return readFileSync(file, 'utf8').replaceAll('\r\n', '\n')
}

const NAME = /^[a-z][a-z-]*$/
const line = (guide: string, word: string) => guide.match(new RegExp(`^${word}:[ \\t]*(.*)$`, 'm'))?.[1]?.split(',').map((x) => x.trim()).filter((x) => NAME.test(x))
/** The guides a template asks for with a line like "Guides: models, props", the most useful one first. Each is a file in games/docs. */
export const guidesOf = (templateGuide: string) => line(templateGuide, 'Guides') ?? []
/** The parts of ENGINE.md its code is written with, from a line like "Engine: players, physics". Null when it does not say. */
export const partsOf = (templateGuide: string) => line(templateGuide, 'Engine') ?? null

/**
 * The guide for the files a game has. A kind that was made new in another look keeps the guide of the games
 * that were launched before, as games/docs/older/<kind>-<look>.md: they still have their old files.
 */
export function templateGuide(template: TemplateId, look?: GameLook): TemplateGuide {
  const dir = templateDir(template), m = readManifest(dir), now = 'error' in m ? 'soft' : m.manifest.look, older = path.resolve('games/docs/older', `${template}-${look}.md`)
  return look && now !== look && existsSync(older) ? { text: readDoc(older, 'The template guide'), look } : { text: readDoc(path.join(dir, 'TEMPLATE.md'), 'The template guide'), look: now }
}
export interface TemplateGuide { text: string; look: GameLook }

// ---- The engine reference in parts ----------------------------------------------------------------

/** `<!-- part name: what it is about -->` up to `<!-- end -->`. Everything outside of them is for every game. One that says nothing about itself is left out without a word. */
const PART = /<!-- part ([a-z-]+)(?:: (.+?))? -->\n([\s\S]*?)<!-- end -->\n/g
/** The text with only these parts, or with all of them. */
const withParts = (text: string, only: string[] | null) => text.replace(PART, (_, name: string, about: string | undefined, part: string) => (!only || only.includes(name) ? part : ''))
const engineText = () => readDoc(path.resolve('games/ENGINE.md'), 'The engine reference')
/** What stands in the reference under one name, also in several places. */
export function engineParts() {
  const parts = new Map<string, { name: string; about: string; text: string }>()
  for (const [, name, about, text] of engineText().matchAll(PART)) {
    const known = parts.get(name!)
    parts.set(name!, { name: name!, about: about ?? known?.about ?? '', text: `${known ? `${known.text}\n\n` : ''}${text!.trim()}` })
  }
  return [...parts.values()]
}
/** Nobody needs these to change a finished game. The task brings the last one along when there are packs. */
const NOT_NEEDED = ['guide-list', 'example', 'card-packs']

// ---- What a job is given, and what it can ask for ---------------------------------------------------

const LOOK_OF = (doc: string): GameLook | null => (/^real(-|$)/.test(doc) ? 'real' : /^blocky(-|$)/.test(doc) ? 'blocky' : null)
/** Models and props are made of clay, the other three guides fit every look. */
const CLAY = ['models', 'props']
/** The job that builds a missing part gets this one with its task. In the list of pages it would change what every game reads, also those from before there were parts. */
const OWN_JOB = 'new-part'
/** The guides whose calls exist in the engine of this look and go with its picture. */
function docsFor(look: GameLook) {
  const dir = path.resolve('games/docs')
  return (existsSync(dir) ? readdirSync(dir) : []).flatMap((f) => (f.endsWith('.md') ? [f.slice(0, -3)] : [])).filter((n) => NAME.test(n) && n !== OWN_JOB && (LOOK_OF(n) ?? look) === look && (look === 'soft' || !CLAY.includes(n))).sort()
}
const docFile = (name: string) => path.resolve('games/docs', `${name}.md`)
const readGuide = (name: string) => readDoc(docFile(name), `The guide "${name}"`)
/** "Movers: top-down heroes, planes" is about "top-down heroes, planes". */
const aboutGuide = (name: string) => (readGuide(name).match(/^# (.+)$/m)?.[1] ?? name).replace(/^[^:]*: /, '')

/** A small job changes a finished game and has few turns, and every page it is given costs some of them. So it gets the parts and the first guide, and the names of the rest. */
export function pagesFor({ text: guide, look }: TemplateGuide, small: boolean) {
  const wanted = guidesOf(guide), given = wanted.slice(0, small ? 1 : undefined)
  const only = small ? (partsOf(guide) ?? engineParts().map((p) => p.name).filter((n) => !NOT_NEEDED.includes(n))) : null
  const left = only ? engineParts().filter((p) => p.about && !only.includes(p.name)) : []
  const others = docsFor(look).filter((n) => !given.includes(n)).sort((a, b) => Number(wanted.includes(b)) - Number(wanted.includes(a)))
  const cut = small ? given.flatMap((n) => [...readGuide(n).matchAll(PART)].map(([, , about]) => `${n} (all of it, with ${about})`)) : []
  const list = [
    ...(left.length ? [`Parts of the reference: ${left.map((p) => `${p.name} (${p.about})`).join(', ')}.`] : []),
    ...(cut.length + others.length ? [`Guides: ${[...cut, ...others.map((n) => `${n} (${aboutGuide(n)})`)].join(', ')}.`] : []),
  ]
  return {
    engine: withParts(engineText(), only),
    guides: given.map((n) => `\n\n# Guide: ${n}\n${withParts(readGuide(n), small ? [] : null)}`).join(''),
    more: list.length ? `\n\n# Pages you do not have\nread_guide gives you any of these. A page costs budget, so ask only for what your plan needs, and never guess a call you have not read about.\n${list.map((l) => `- ${l}`).join('\n')}` : '',
  }
}

/** What read_guide returns, or null with the names there are. */
export function guidePage(name: unknown, look: GameLook): { text: string } | { names: string[] } {
  const parts = engineParts(), docs = docsFor(look)
  const n = typeof name === 'string' ? name.trim().replace(/^(games\/)?docs\//, '').replace(/\.md$/, '') : ''
  const part = parts.find((p) => p.name === n)
  if (part) return { text: part.text }
  return docs.includes(n) || (n === OWN_JOB && existsSync(docFile(n))) ? { text: withParts(readGuide(n), null) } : { names: [...parts.map((p) => p.name), ...docs] }
}
