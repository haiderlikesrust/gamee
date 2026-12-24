import { prizeCases } from './match-prize-cases'
import { realStage, ROOMS_URL } from './match-real'

// The same cases with the real program of rooms/, tickets of our site and pretend players in the rooms.
await prizeCases('match-prize-real', realStage, { ROOMS_URL })
