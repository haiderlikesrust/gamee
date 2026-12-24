import { kvGet, kvSet, tx } from '../db'
import { env } from '../env'
import { chat, type Message } from './openrouter'

// Short questions to a small model that somebody is waiting for. No coin has earned
// this money yet, so the platform pays, with one ceiling per day for all of them.

const DAILY_USD = 5
const PER_ANSWER_USD = 0.03
interface DayTotal { count: number; usd: number }
let asking = 0

export interface Question<T> {
  /** For the log. */
  name: string
  system: string
  user: string
  /** A JSON schema the provider enforces. The answer is checked again here. */
  responseFormat: Record<string, unknown>
  maxTokens: number
  check(answer: unknown): { ok: T } | { problems: string }
  /** Called when an answer has cost money, also when it cannot be used. */
  paid?(): void
}

/** One JSON object as a schema: every key is required and nothing else is allowed. */
export const object = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false })

/** Asks once, and once more when the answer does not fit. Null when there is no usable answer, so the caller goes on with what the words said. */
export async function askSmall<T>(q: Question<T>): Promise<T | null> {
  const key = `ai.plans.${new Date().toISOString().slice(0, 10)}`
  // Answers being made right now count in full, or a burst of them could pass the ceiling together.
  if ((kvGet<DayTotal>(key)?.usd ?? 0) + (asking + 1) * PER_ANSWER_USD > DAILY_USD) {
    console.warn(`[${q.name}] the daily limit for small questions is used up, going by the words`)
    return null
  }
  let spent = 0
  const messages: Message[] = [{ role: 'system', content: q.system }, { role: 'user', content: q.user }]
  // Somebody is looking at a spinner.
  const signal = AbortSignal.timeout(30_000)
  // What the first request really was. The second one repeats it, so only what came after it has to be guessed.
  let known: { tokens: number; messages: number } | undefined
  asking++
  try {
    for (let round = 0; round < 2; round++) {
      const reply = await chat({
        model: env().MODEL_PLANNER, messages, maxTokens: q.maxTokens, minTokens: Math.min(1200, q.maxTokens), effort: 'low', responseFormat: q.responseFormat, signal,
        budgetUsd: () => PER_ANSWER_USD - spent, ...(known && { known }),
        onCharge: (_id, usd) => {
          spent += usd
          q.paid?.()
          tx(() => { const d = kvGet<DayTotal>(key) ?? { count: 0, usd: 0 }; kvSet(key, { count: d.count + 1, usd: d.usd + usd }) })
        },
      })
      if (reply.usage) known = { tokens: reply.usage.promptTokens, messages: messages.length }
      const answer = reply.message.content ?? ''
      let raw: unknown
      try { raw = JSON.parse(answer.replace(/^\s*```(?:json)?|```\s*$/g, '')) } catch { raw = undefined }
      const checked = raw === undefined ? { problems: 'It is not valid JSON.' } : q.check(raw)
      if ('ok' in checked) return checked.ok
      messages.push({ role: 'assistant', content: answer || '(empty)' }, { role: 'user', content: `That does not work yet:\n${checked.problems}\nSend the whole corrected answer.` })
    }
    console.warn(`[${q.name}] the model gave no usable answer twice, going by the words`)
  } catch (e) {
    console.warn(`[${q.name}] ${(e as Error).message}, going by the words`)
  } finally {
    asking--
  }
  return null
}
