import { prizeCases } from './match-prize-cases'
import { pretendStage } from './match-stage'

// The prize of a match, with a program that says whatever a case wants to hear. The cases stand in match-prize-cases.ts.
await prizeCases('match-prize', pretendStage)
