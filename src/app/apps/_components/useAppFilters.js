'use client'

import { useState } from 'react'
import { appHost } from '@/lib/apps'

const EVERYTHING = { query: '', network: 'all', category: 'all', runsInHup: false }

/**
 * What the directory is narrowed down to, and what is left of it.
 * @param {object[]} apps
 * @returns {{query: string, network: string, category: string|number, runsInHup: boolean,
 * found: object[], active: number, narrow: (change: object) => void, clear: () => void}}
 * `active` counts the filters in use.
 */
export default function useAppFilters(apps) {
  const [chosen, setChosen] = useState(EVERYTHING)
  const { query, network, category, runsInHup } = chosen

  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const found = apps.filter((app) => {
    if (runsInHup && !app.embeddable) return false
    if (network !== 'all' && app.network.id !== Number(network)) return false
    if (category !== 'all' && app.category.id !== category) return false
    const text = [app.name, app.description, app.category.name, app.network.name, appHost(app.url), app.ownerRow?.display_name, app.ownerRow?.username, ...app.tags].join(' ').toLowerCase()
    return words.every((word) => text.includes(word))
  })

  return {
    ...chosen,
    found,
    active: [words.length > 0, network !== 'all', category !== 'all', runsInHup].filter(Boolean).length,
    narrow: (change) => setChosen((current) => ({ ...current, ...change })),
    clear: () => setChosen(EVERYTHING),
  }
}
