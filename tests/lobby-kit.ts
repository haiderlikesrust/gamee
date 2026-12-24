import { KNOWN, settle, type KnownId, type MatchFormat } from '../src/lib/match'

/** A format everybody knows by its name, finished. */
export const known = (id: KnownId): MatchFormat => ({ ...settle({ ...KNOWN[id], known: id }).format, id })
