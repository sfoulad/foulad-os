import type { AiUsage } from "./types"

/**
 * Prices in US dollars per million tokens, checked 2026-12-03 against the current Claude API model table: input and
 * output as listed; cache reads $0.20 (Opus 5.5) and $0.10 (Sonnet 5.5); cache writes at the 5-minute rate, 1.25x
 * input. Haiku 5.5's cache-read price is not published in the table used (0.1x of input assumed: TO VERIFY) and its
 * prices apply to prompts up to 100K tokens (the Claude provider refuses longer ones). Configured `model_prices`
 * override these. Unknown models have no price: they are refused, never guessed.
 */
export const PRICES: Record<string, { input: number; output: number; cache_read: number; cache_write: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cache_read: 0.2, cache_write: 5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cache_read: 0.1, cache_write: 2.5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cache_read: 0.01, cache_write: 0.125 },
  // Fake provider used by tests: same scale as Sonnet so ceilings behave realistically.
  "fake-model": { input: 2, output: 10, cache_read: 0.2, cache_write: 2.5 },
}

/** usd_e4 = ten-thousandths of a dollar; per-million-token price p => p * tokens / 100 usd_e4. Always rounded up. */
const e4 = (perMTok: number, tokens: number) => (perMTok * Math.max(0, tokens || 0)) / 100

export type Prices = Record<string, { input: number; output: number; cache_read: number; cache_write: number }>

/** Configured prices (execution control `model_prices`) override the defaults per model. */
export function priceOf(model: string, prices?: Prices | null) {
  const p = prices?.[model] ?? PRICES[model]
  if (!p) throw Object.assign(new Error(`No price for model ${model}`), { code: "unknown_model" })
  return p
}

/** Actual cost of a run from the provider's usage block. */
export function costOf(model: string, u: AiUsage, prices?: Prices | null): number {
  const p = priceOf(model, prices)
  return Math.ceil(e4(p.input, u.input_tokens) + e4(p.output, u.output_tokens) + e4(p.cache_read, u.cache_read_input_tokens) + e4(p.cache_write, u.cache_creation_input_tokens))
}

/** Worst-case cost reserved before a run: every input token uncached at the cache-write price, full max_tokens. */
export function worstCase(model: string, inputTokens: number, maxOutputTokens: number, prices?: Prices | null): number {
  const p = priceOf(model, prices)
  return Math.ceil(e4(Math.max(p.input, p.cache_write), inputTokens) + e4(p.output, maxOutputTokens))
}

/** Rough token estimate for budgeting before a run (4 characters per token, rounded up, plus 10%). */
export const estimateTokens = (...texts: string[]) => Math.ceil((texts.join("").length / 4) * 1.1) + 16
