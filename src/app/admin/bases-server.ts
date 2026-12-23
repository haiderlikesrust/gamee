import { existsSync } from 'node:fs'
import { baseHash, baseState } from '@/lib/server/ai/base-state'
import { readManifest } from '@/lib/server/ai/policy'
import { folderProblem, templateDir } from '@/lib/server/ai/templates'
import { TEMPLATE_IDS, TEMPLATES } from '@/lib/types'
import type { BaseLine } from './bases'
import type { Alert } from './safety'

/** Every finished game a coin can start from, and whether somebody has seen it run. */
export function basesView(): BaseLine[] {
  return TEMPLATE_IDS.filter((id) => existsSync(templateDir(id))).map((id): BaseLine => {
    const line = { id, name: TEMPLATES[id].name }
    const problem = folderProblem(id)
    const m = readManifest(templateDir(id))
    if (problem || 'error' in m) return { ...line, state: 'unfinished', why: problem ?? ('error' in m ? m.error : null), at: null }
    const s = baseState(id)
    return s && s.hash === baseHash(templateDir(id), m.manifest.look) ? { ...line, state: s.state, why: s.why ?? null, at: s.at } : { ...line, state: 'waiting', why: null, at: null }
  })
}

export function baseAlerts(bases: BaseLine[]): Alert[] {
  const [bad, unseen] = [bases.filter((b) => b.state === 'failed'), bases.filter((b) => b.state === 'built')]
  const names = (list: BaseLine[]) => list.map((b) => b.name).join(', ')
  return [
    ...(bad.length ? [{ bad: true, title: `${bad.length === 1 ? 'One starting game does' : `${bad.length} starting games do`} not run`, text: `${names(bad)}. No coin can start from ${bad.length === 1 ? 'it' : 'them'} until the files are repaired. ${bad[0]!.why ?? ''} It is tried again every hour, and at once when a file changes.` }] : []),
    ...(unseen.length ? [{ bad: false, title: `Nobody has opened ${unseen.length === 1 ? 'one starting game' : `${unseen.length} starting games`}`, text: `${names(unseen)}. No browser could be started on this machine, so only the build was checked. Coins can start from ${unseen.length === 1 ? 'it' : 'them'} all the same.` }] : []),
  ]
}
