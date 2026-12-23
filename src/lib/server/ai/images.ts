import sharp from 'sharp'
import { get, kvGet, kvSet, run } from '../db'
import { env } from '../env'
import { stopped } from '../stops'
import { higgsfieldImage, ImageRefused } from './higgsfield'
import { AiPausedError, BudgetError, StoppedError, type ChatInput } from './openrouter'
import { openRouterImage, type Quality } from './openrouter-images'

// The one door for generated pictures. The caller gets clean PNG bytes and
// does not have to care who drew them.

export { ImageRefused }
export type ImageProvider = 'higgsfield' | 'openrouter'

export interface ImageInput {
  /** As a function when the words depend on whether the reference goes along. */
  prompt: string | ((hasReference: boolean) => string)
  /** A picture to go by, as JPEG. Not every model can look at one. */
  reference?: Buffer
  /** wide is 16:9, the shape of the cards that show a cover. */
  aspect: 'square' | 'wide'
  /** Who should draw it. OpenRouter steps in when Higgsfield cannot. */
  provider: ImageProvider
  /** Dollars this picture may cost. Asked again before every request. */
  budgetUsd: () => number
  onCharge: ChatInput['onCharge']
  /** Called with the id of a request before its picture is there, see openrouter-images.ts. */
  onSent?: (generationId: string) => void
  /** Only for OpenRouter, where a better picture costs more. */
  quality?: Quality
  signal?: AbortSignal
}

/** Read by the admin page. Gone as soon as Higgsfield delivers again. */
const TROUBLE_KEY = 'higgsfield.trouble'
interface Trouble { ts: number; message: string }

function noteTrouble(message: string) {
  // The same outage would otherwise print one line per picture.
  if (kvGet<Trouble>(TROUBLE_KEY)?.message !== message) console.warn(`[images] ${message} OpenRouter makes the pictures until this is fixed.`)
  kvSet(TROUBLE_KEY, { ts: Date.now(), message } satisfies Trouble)
}

/** Nothing but pixels gets through, whatever the bytes claimed to be. */
const decode = (bytes: Buffer) => sharp(bytes, { limitInputPixels: 40e6, failOn: 'error' }).rotate().png().toBuffer()
  .catch((e: Error) => { throw new Error(`The picture model sent something that is not a usable picture (${e.message.split('\n')[0]}).`) })

/** Throws BudgetError, ImageRefused, StoppedError or AiPausedError when that is the reason, otherwise a plain Error. */
export async function makeImage(input: ImageInput): Promise<{ data: Buffer; provider: ImageProvider }> {
  const { budgetUsd, onCharge, onSent, reference, signal } = input
  const prompt = (has: boolean) => (typeof input.prompt === 'string' ? input.prompt : input.prompt(has))
  // OpenRouter's client looks at the switch by itself, Higgsfield does not go through it.
  if (stopped('building')) throw new AiPausedError('The owner of this site has paused building.')
  const aspect = input.aspect === 'wide' ? '16:9' : '1:1'
  if (input.provider === 'higgsfield') {
    try {
      const data = await decode(await higgsfieldImage({ prompt, reference, aspect, budgetUsd, onCharge, signal }))
      if (get('SELECT 1 FROM kv WHERE key = ?', TROUBLE_KEY)) run('DELETE FROM kv WHERE key = ?', TROUBLE_KEY)
      return { data, provider: 'higgsfield' }
    } catch (e) {
      if (e instanceof StoppedError || e instanceof BudgetError || e instanceof ImageRefused || e instanceof AiPausedError) throw e
      noteTrouble((e as Error).name === 'HiggsfieldError' ? (e as Error).message : 'Higgsfield sent a picture that could not be read.')
    }
  }
  // A texture is shown at 512 pixels, so the middle quality is enough for it.
  const data = await openRouterImage({ model: env().MODEL_IMAGE, prompt, reference, aspect, quality: input.quality ?? 'medium', budgetUsd, onCharge, onSent, signal })
  return { data: await decode(data), provider: 'openrouter' }
}
