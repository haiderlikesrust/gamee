import { z } from 'zod'
import { FACES, HANDLE, NAME_MOST } from '@/lib/profile'
import { deleteProfile, myProfile, saveProfile } from '@/lib/server/profile'
import { HOUR, MINUTE } from '@/lib/server/rate'
import { route } from '../handler'

// Only for the signed-in owner. Nobody can ask here which wallet a name belongs to, or the other way round.

const body = z.object({
  handle: z.string().regex(HANDLE, 'Use 3 to 20 small letters, numbers or underscores.'),
  name: z.string().min(1).max(NAME_MOST * 4),
  face: z.number().int().min(0).max(FACES - 1),
  open: z.boolean(), found: z.boolean(),
  shows: z.object({ earned: z.boolean(), made: z.boolean() }).strict(),
}).strict()

export const GET = route({ name: 'profile', auth: 'wallet', limits: [{ per: 'ip', max: 120, every: MINUTE }] }, ({ wallet }) => myProfile(wallet))
export const PUT = route({ name: 'profile-set', auth: 'wallet', body, limits: [{ per: 'wallet', max: 30, every: HOUR }, { per: 'ip', max: 90, every: HOUR }] }, ({ wallet, body: b }) => saveProfile(wallet, b))
export const DELETE = route({ name: 'profile-gone', auth: 'wallet', limits: [{ per: 'wallet', max: 10, every: HOUR }, { per: 'ip', max: 60, every: HOUR }] }, ({ wallet }) => deleteProfile(wallet))
