import { readTapeQuery } from '@/lib/fair-wire'
import { askTape, takeTape } from '@/lib/server/fair/tapes'
import { liveGame } from '@/lib/server/games'
import { fail } from '@/lib/server/http'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../../handler'

const query = (req: Request) => readTapeQuery(new URL(req.url).searchParams) ?? fail(400, 'invalid', 'This tape does not say which run it is of.')

/** Which tapes of a visit we would like to have. Answers TapeSent, see fair-wire.ts. */
export const GET = route({ name: 'tape-ask', limits: [{ per: 'ip', max: 600, every: MINUTE }], auth: 'wallet' }, ({ req, params, wallet }) => {
  const { session, visit } = query(req)
  return askTape(liveGame(params.slug!), wallet, session, visit)
})

/** Takes the tape of one run as bytes. A whole visit comes at once when its last run made it onto a paid place. */
export const PUT = route({ name: 'tape', limits: [{ per: 'ip', max: 1_200, every: MINUTE }, { per: 'wallet', max: 120, every: MINUTE }], auth: 'wallet' }, ({ req, params, wallet }) =>
  takeTape(liveGame(params.slug!), wallet, query(req), req))
