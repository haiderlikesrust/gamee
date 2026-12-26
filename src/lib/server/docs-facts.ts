// Small facts for /docs that belong to the server or to no single place.

export { EVENT_STEPS } from '../limits'
/** Whether a creator can use it on this site right now. */
export { higgsfieldOn } from './lookup'

/** Ways to ask for playing together. tests/docs.test.ts checks that the site understands each of them. */
export const SAID_TOGETHER = ['Two against two, first to ten points wins', 'Four friends play as one team against waves of enemies', 'Everybody for themselves, the last one standing wins'] as const
