import path from 'node:path'
import { kvGet } from './db'
import { env } from './env'

// Where copies go and how the last ones went. Apart from backups.ts, so that the website never loads the code that
// copies and deletes files. Only the worker and two commands do.

export const GB = 1_000_000_000
/** Below this the owner is warned. */
export const LOW_SPACE = 10 * GB

/** Null when this site makes no copies: play money, and nobody asked for them. */
export function backupPlaces(): { dir: string; mirror: string | null } | null {
  const e = env()
  if (!e.BACKUP_DIR && e.CHAIN_MODE === 'demo') return null
  const at = (p: string) => path.resolve(/* turbopackIgnore: true */ process.cwd(), p)
  return { dir: at(e.BACKUP_DIR ?? './backups'), mirror: e.BACKUP_MIRROR ? at(e.BACKUP_MIRROR) : null }
}

export interface Place { is: 'data' | 'copies' | 'mirror'; path: string; free: number | null; disk: string | null }
/** The worker writes it, because a page must not wait for a slow disk. */
export interface BackupState {
  /** Newest good copy of the database, and of all files. */
  money: { name: string; at: number } | null
  files: { name: string; at: number } | null
  /** The newest one that is also in the second place. */
  mirrored: { name: string; at: number } | null
  trouble: { at: number; message: string } | null
  mirrorTrouble: { at: number; message: string } | null
  places: Place[]
  lookedAt: number
}
export const BACKUP_STATE = 'backups.state'
const EMPTY: BackupState = { money: null, files: null, mirrored: null, trouble: null, mirrorTrouble: null, places: [], lookedAt: 0 }
export const backupState = (): BackupState => kvGet<BackupState>(BACKUP_STATE) ?? EMPTY
