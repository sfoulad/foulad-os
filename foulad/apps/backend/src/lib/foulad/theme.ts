import { z } from "zod"

export const THEME_COLOR_TOKENS = ["primary", "accent", "background", "surface", "text", "muted"] as const

/** Partial: any subset of color tokens may be changed; the others keep their current values. */
export const ThemeTokens = z.partialRecord(z.enum(THEME_COLOR_TOKENS), z.string().regex(/^#[0-9a-fA-F]{6}$/))
