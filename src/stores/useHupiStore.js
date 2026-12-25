import { create } from 'zustand'

/**
 * A question asked from outside Hupi's page (the search popup's "Ask Hupi" row). It waits here until
 * the conversation can send it, so having to connect a wallet or sign in first does not lose it.
 */
export const useHupiStore = create((set, get) => ({
  question: null,
  ask: (question) => set({ question }),
  // Read and cleared in one step, so a question is only ever sent once
  takeQuestion: () => {
    const { question } = get()
    if (question) set({ question: null })
    return question
  },
}))
