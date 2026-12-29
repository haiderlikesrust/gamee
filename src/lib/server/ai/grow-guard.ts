import { readFileSync } from 'node:fs'
import path from 'node:path'
import { foundKey, harmed, heavier, unreached, type World } from '../../grow'
import type { GrownRow } from '../db'
import type { PlaytestReport } from './playtest'
import { listFiles, readManifest } from './policy'

// What a part that the AI thought of by itself has to prove before players get it. Every build passes the scan and the
// playtest. This one was not asked for by anybody, so it has to show on top of that:
//   it only added, and everything that was there is as it was      harmed()
//   our test player really came to the new part                    unreached()
//   the game did not get heavier than its players can bear         heavier()
//   the same run still comes out the same twice, and matches still work
//   it holds for longer than one short test                        soak
// It is compared with the version players have, played on the same machine right before.

/** Two more runs of this length, each with its own chance, after everything else has passed. */
export const SOAK = { times: 2, seconds: 60 } as const

export function worldOf(dir: string): World {
  const m = readManifest(dir)
  if ('error' in m) throw new Error(m.error)
  const files = listFiles(dir).map((f) => f.path)
  return { manifest: m.manifest, files, code: Object.fromEntries(files.filter((f) => f.endsWith('.js')).map((f) => [f, readFileSync(path.join(dir, f), 'utf8')])) }
}

export interface Guard { /** The idea of the AI. Left out: a missing part that its creator has asked for, see missing-part.ts. */ part?: GrownRow; key: string; before: World; /** The live version, just played. */ was: PlaytestReport; /** On which machine. */ where?: string; /** Whether people can play the live version together. */ together: boolean }

/** A missing part may bring a button. So the controls count as they were when all of the old ones are still there. */
function withKeys(before: World, now: World): World {
  const { controls } = now.manifest, has = (c: World['manifest']['controls'][number]) => controls.some((x) => x.keys === c.keys && x.action === c.action)
  return before.manifest.controls.every(has) ? { ...before, manifest: { ...before.manifest, controls } } : before
}
/** Everything that speaks against it, for the AI. Null: nothing. Without a report only the files are compared. */
export function against(g: Guard, dir: string, r: PlaytestReport | null): string | null {
  const now = worldOf(dir), out = harmed(g.part ? g.before : withKeys(g.before, now), now)
  if (r) {
    const far = unreached(g.key, now.manifest, r, g.before.manifest), heavy = heavier(g.was, r)
    if (far) out.push(far)
    if (heavy) out.push(heavy)
    if (r.again?.same === false && g.was.again?.same !== false) out.push(`The same run does not come out the same twice any more, and before it did.${r.again.why ? ` ${r.again.why}` : ''} Take chance only from ctx.rng and time only from ctx.time.`)
    if (g.together && r.rooms?.some((t) => !t.ok && !t.unsure)) out.push(`People could play the last version together, and this one breaks that: ${[...new Set(r.rooms.flatMap((t) => (t.ok || t.unsure ? [] : t.reasons)))].join(' ')}`)
  }
  return out.length ? out.join('\n') : null
}

/** What the builder reads about its job. idea: already fenced. */
export const guardPart = (g: Guard, idea: string) => `# Job: a new part of the world
The game is finished and people play it. This new part was planned for it. Build exactly this and nothing else:
${idea}

# This job only adds
Players love what is there, so nothing may break. All of this is measured, and a build that fails one of them is thrown away:
- Put the new part into one to three files of its own. Touch old files only where the new part is connected, a few lines in all. Never delete, move, rename or rewrite what is there.
- In manifest.json only add: new params, new dials and the new moment. Everything that is there stays, also scoring, controls, theme, rooms and match.
- Add the moment { "key": "${g.key}", "label": "..." }, with a label that ends the sentence "When ...", like "somebody finds the canyon". Call ctx.moment('${g.key}') when a player first comes there in a run.
- Teach bot(ctx) the way: it goes to the new part, or makes it happen, within 15 seconds and plays there for a while, then goes on as before. The picture you get after a test is taken there, so let it look at the new part, and judge that picture like a player would. Put it behind if (ctx.bot.active), like all of the bot.
- The world must stay as light as it is: build the part in one group that is hidden while the player is far away, share materials and shapes, use instancing for many of the same. No new lights with shadows.
- Chance only from ctx.rng, time only from ctx.time, and nothing that depends on what one screen shows. The same run has to come out the same twice, and the same for everybody who plays together.
- Points in the new part stay within the scoring limits that are there. Nobody may stand safe there and collect without end.
- Solid things block, open ways are wide enough, nobody can fall out of the world or get stuck there, also computers.
- Leave a third of the budget for testing and repairing. A small part that is finished is worth more than a large one that is not.`

export { foundKey }
