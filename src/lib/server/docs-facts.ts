// Small facts for /docs that belong to the server or to no single place.

import { needsComputer } from '../base-limits'
import { TEMPLATES, type TemplateId } from '../types'
import { labels, partsOf } from './ai/parts'
import { templatesOnDisk } from './ai/templates'

export { EVENT_STEPS } from '../limits'
/** Whether a creator can use it on this site right now. */
export { higgsfieldOn } from './lookup'
export { PART } from './ai/missing-part'

/** As the launch page calls them. */
const titles = (ids: TemplateId[]) => ids.map((id) => TEMPLATES[id].name)
/** The starting games that are made of building blocks. */
export const blockGames = () => titles(templatesOnDisk().filter((id) => partsOf(id).length > 0))
/** Blocks that a game can get on top, each with the first game it was tried in. */
export const readyBlocks = () => labels().filter((p) => p.how === 'take').flatMap((p) => { const at = templatesOnDisk().find((id) => p.tried.includes(id)); return at ? [{ name: p.name, game: TEMPLATES[at].name }] : [] })
/** The starting games that need the keys of a computer or a gamepad. */
export const computerGames = () => titles(templatesOnDisk().filter(needsComputer))

/** Ways to ask for playing together. tests/docs.test.ts checks that the site understands each of them. */
export const SAID_TOGETHER = ['Two against two, first to ten points wins', 'Four friends play as one team against waves of enemies', 'Everybody for themselves, the last one standing wins'] as const
