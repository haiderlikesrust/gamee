import { gameDetail, liveGame } from '@/lib/server/games'
import { MINUTE } from '@/lib/server/rate'
import { route } from '../../handler'

export const GET = route({ name: 'game', limits: [{ per: 'ip', max: 240, every: MINUTE }] }, ({ params }) => gameDetail(liveGame(params.slug!)))
