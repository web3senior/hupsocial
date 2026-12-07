'use client'

import { createContext, useContext } from 'react'

/**
 * New Tab Links
 * Off everywhere but on surfaces that would lose their state by navigating away (Hup Island: your
 * place on the island, who's around). Wrap one in NewTabLinks and the shared components that link
 * out from inside it (Profile, its hover card, its badges) open their pages in a new tab.
 */
const NewTabContext = createContext(false)
const NEW_TAB = { target: '_blank', rel: 'noopener noreferrer' }

/** Links from shared components inside open in a new tab. */
export function NewTabLinks({ children }) {
  return <NewTabContext.Provider value>{children}</NewTabContext.Provider>
}

/** The attributes to spread onto a link: a new tab inside NewTabLinks, nothing elsewhere. */
export const useLinkTarget = () => (useContext(NewTabContext) ? NEW_TAB : null)
