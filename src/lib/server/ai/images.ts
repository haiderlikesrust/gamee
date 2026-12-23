import sharp from 'sharp'
import { get, kvGet, kvSet, run } from '../db'
import { env } from '../env'
import { higgsfieldImage, ImageRefused } from './higgsfield'
import { AiPausedError, BudgetError, chat, StoppedError, type ChatInput } from './openrouter'

// The one door for generated pictures. The caller gets clean PNG bytes and
// does not have to care who drew them.

export { ImageRefused }
export type ImageProvider = 'higgsfield' | 'openrouter'

export interface ImageInput {
  prompt: string
  aspect: 'square' | 'wide'
  /** Who should draw it. OpenRouter steps in when Higgsfield cannot. */
  provider: ImageProvider
  /** Dollars this picture may cost. Asked again before every request. */
  budgetUsd: () => number
  onCharge: ChatInput['onCharge']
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

/** Throws BudgetError, ImageRefused, StoppedError or AiPausedError when that is the reason, otherwise a plain Error. */
export async function makeImage(input: ImageInput): Promise<{ data: Buffer; provider: ImageProvider }> {
  const { budgetUsd, onCharge, signal } = input
  const aspect = input.aspect === 'wide' ? '3:2' : '1:1'
  if (input.provider === 'higgsfield') {
    try {
      const data = await decode(await higgsfieldImage({ prompt: input.prompt, aspect, budgetUsd, onCharge, signal }))
      if (get('SELECT 1 FROM kv WHERE key = ?', TROUBLE_KEY)) run('DELETE FROM kv WHERE key = ?', TROUBLE_KEY)
      return { data, provider: 'higgsfield' }
    } catch (e) {
      if (e instanceof StoppedError || e instanceof BudgetError || e instanceof ImageRefused || e instanceof AiPausedError) throw e
      noteTrouble((e as Error).name === 'HiggsfieldError' ? (e as Error).message : 'Higgsfield sent a picture that could not be read.')
    }
  }
  const reply = await chat({
    model: env().MODEL_IMAGE, image: { aspect }, maxTokens: 4000, minTokens: 2000, signal, onCharge, budgetUsd,
    messages: [{ role: 'user', content: input.prompt }],
  })
  const url = reply.images[0]
  if (!url) {
    if (reply.finishReason === 'content_filter') throw new ImageRefused('The safety filter refused this picture.')
    throw new Error('The image model sent no picture')
  }
  return { data: await decode(Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')), provider: 'openrouter' }
}
