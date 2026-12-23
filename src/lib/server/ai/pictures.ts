import { USD } from '../../types'
import type { GameRow } from '../db'
import type { BuildContext } from './builder'
import { ImageRefused, makeImage } from './images'
import { AiPausedError, BudgetError, StoppedError, type ChargeSource } from './openrouter'
import { saveTexture, ToolError } from './tools'

// Textures for a game, made by a model. The picture on its page is made in cover-queue.ts.

export const chargeNote = (what: string, source: ChargeSource) => source === 'estimate' ? `${what} (estimated)` : source === 'unknown' ? `${what} (no answer, so the full price is assumed)` : what

export const imageProvider = (game: GameRow) => (game.higgsfield ? 'higgsfield' as const : 'openrouter' as const)
const INSTEAD = "Use one of the engine's surfaces instead."

export async function makeTexture(c: BuildContext, args: Record<string, unknown>, left: () => number, onCharge: (id: string, usd: number, source: ChargeSource) => void): Promise<string> {
  const prompt = typeof args.prompt === 'string' ? args.prompt.trim().slice(0, 800) : ''
  if (prompt.length < 8) throw new ToolError('Describe the image in the prompt.')
  try {
    const { data } = await makeImage({
      prompt: `Create one square image for a 3D browser game. No text, letters, logos, watermarks, brands or known characters.\n${prompt}`,
      aspect: 'square', provider: imageProvider(c.game), signal: c.signal, onCharge,
      // Leave enough to finish the job. A texture must not be the last thing it can afford.
      budgetUsd: () => (left() * 0.5 - 10) / USD,
    })
    return `Saved ${await saveTexture(c.ws, args.name, data)} (512x512).`
  } catch (e) {
    if (e instanceof ToolError || e instanceof AiPausedError || e instanceof StoppedError) throw e
    if (e instanceof BudgetError) throw new ToolError(`Not enough budget left for a picture. ${INSTEAD}`)
    if (e instanceof ImageRefused) throw new ToolError(`The picture was refused by a safety filter. Describe something else. ${INSTEAD}`)
    throw new ToolError(`The picture could not be made: ${(e as Error).message.slice(0, 200)}. ${INSTEAD}`)
  }
}

