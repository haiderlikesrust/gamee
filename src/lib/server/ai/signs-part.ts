import { readFileSync } from 'node:fs'
import path from 'node:path'
import { settingsOf } from '../lookup'
import type { BuildContext } from './builder'
import { engineParts } from './guides'
import { listFiles } from './policy'
import { untrusted } from './prompts'
import { versionDir } from './versions'

// The coin inside its own game: what the builder is told about it, and that a build does not lose it on the way.
// The engine paints the signs (games/engine/signs.ts), so a game only ever says where they hang.

const CALLS = `ctx.signs has these, each with at (middle of the underside) and turn (0 looks along +Z): poster({ width }) and board({ width, posts: 0 }) on a wall, board({ width, posts }) on legs, flag({ height }), band({ path, height }) or band({ radius, height }) with lit running text, mark({ size, show: 'logo' | 'ticker' | 'name', flat }) as paint on crates, walls and floors.`

/** Not for a repair: it changes as little as possible. */
export function signsPart(c: Pick<BuildContext, 'game' | 'job'> & { ws: Pick<BuildContext['ws'], 'root'> }, small: boolean): string[] {
  if (c.job.kind === 'autofix') return []
  const { signs } = settingsOf(c.game)
  if (signs?.on === false) return ['# The coin in the game\nThe creator does not want the coin on posters, flags or boards. The engine hides everything of ctx.signs, so leave the calls that are there, add none, and do not paint the name, the ticker or a logo on anything in the world.']
  const guide = small && signs?.wish ? engineParts().find((p) => p.name === 'signs')?.text : undefined
  return [[
    '# The coin in the game',
    'This coin hangs in its own game, as real places have posters and boards. The engine paints its logo, ticker and name, a game only says where. ' +
    (hangsSigns(c.ws.root) ? 'Keep the signs that are there. A new place gets one or two where such a place would have them' : 'This game has none yet, so put up two to four where such a place would have them') +
    ', and one is in view within the first ten seconds of a run. Few and tasteful, never in the way.',
    ...(guide ? [] : [CALLS]),
    'Never draw the logo or write the ticker yourself, never put a price, "buy" or a promise near it, and give nothing for looking at it or hitting it.',
    ...(signs?.line ? [`The engine writes the creator's own line on them:\n${untrusted('sign line', signs.line)}`] : []),
    ...(signs?.wish ? [`Where the creator wants them. Build this in this job, unless it is there already:\n${untrusted('sign wish', signs.wish)}`] : []),
    ...(guide ? [guide] : []),
  ].join('\n')]
}

const CALL = '(?:poster|board|flag|band|mark|picture)'
/** Taken apart, or kept under another name: const { board } = ctx.signs, const s = ctx.signs. */
const TAKEN = new RegExp(`\\{[^{}]*\\b${CALL}\\b[^{}]*\\}\\s*=\\s*(?:[\\w$]+\\s*\\.\\s*)*signs\\b|\\bsigns\\s*:\\s*\\{[^{}]*\\b${CALL}\\b`), RENAMED = /(?<![\w$])([\w$]+)\s*=\s*(?:[\w$]+\s*\.\s*)*signs\b(?!\s*[.([])|\bsigns\s*:\s*([\w$]+)/g
function hangs(code: string): boolean {
  // What only stands in a comment hangs nowhere.
  const said = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')
  const names = ['signs', ...[...said.matchAll(RENAMED)].map((m) => m[1] ?? m[2]!)].map((n) => n.replaceAll('$', '\\$'))
  return TAKEN.test(said) || new RegExp(`(?<![\\w$])(?:${names.join('|')})\\s*(?:\\?\\.|\\.)\\s*${CALL}\\s*\\(`).test(said)
}
/** Whether the code in this folder hangs up anything. */
export const hangsSigns = (root: string): boolean => listFiles(root).some((f) => /\.m?js$/.test(f.path) && hangs(readFileSync(path.join(root, f.path), 'utf8')))

/** What a finished build has lost of the signs, as a sentence for the builder. */
export function signsGone(c: Pick<BuildContext, 'game' | 'job' | 'from'>, root: string): string | null {
  const { signs } = settingsOf(c.game)
  if (c.job.kind === 'autofix' || signs?.on === false || hangsSigns(root)) return null
  if (signs?.wish) return 'The creator said where the coin shall hang in the game, and nothing in the code calls ctx.signs. Build it as the task says.'
  return hangsSigns(path.join(versionDir(c.game.id, c.from), 'src')) ? 'The posters and boards with the coin are gone from the code. Put one or two back with ctx.signs, where this place would have them.' : null
}
