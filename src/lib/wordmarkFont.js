/**
 * @file lib/wordmarkFont.js
 * @description The face Hup's name is set in wherever it appears as a wordmark (splash footer,
 * sidebar header). One instance so every wordmark shares the same self-hosted file; next/font
 * serves it from our origin, so no visitor's browser asks Google for it.
 */

import { Plus_Jakarta_Sans } from 'next/font/google'

export const wordmarkFont = Plus_Jakarta_Sans({ subsets: ['latin'], weight: '700', display: 'swap' })
