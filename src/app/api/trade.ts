import { z } from 'zod'

/** Base units as a decimal string. Kept under 2^63, the most a token account transaction can carry. */
export const amount = z.string().regex(/^\d{1,19}$/, 'Enter an amount').transform((v) => BigInt(v)).refine((v) => v < 2n ** 63n, 'That amount is too large')
const positive = amount.refine((v) => v > 0n, 'Enter an amount above zero')

export const tradeSchema = z.object({
  side: z.enum(['buy', 'sell']),
  amount: positive,
  slippageBps: z.coerce.number().int().min(1).max(5000).default(200),
})
