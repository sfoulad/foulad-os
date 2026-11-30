import type { AiUsage } from "./types"

/**
 * Prices in US dollars per million tokens (owner-supplied facts, 2026-11; "to verify" against Anthropic's current
 * pricing before the first live run). Cache read and cache write multipliers are TO VERIFY (assumed 0.1x and
 * 1.25x of input). Unknown models have no price: they are refused, never guessed.
 */
export const PRICES: Record<string, { input: number; output: number; cache_read: number; cache_write: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cache_read: 0.4, cache_write: 5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cache_read: 0.2, cache_write: 2.5 },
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
