'use client'

import { ThemeProvider } from 'next-themes'
import { useThemeClock } from '@/hooks/useThemeChoice'

export function Providers({ children }) {
  return (
    <ThemeProvider
      attribute="data-theme"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      <ThemeClock />
      {children}
    </ThemeProvider>
  )
}

// A component only because the clock has to read the provider's own context
function ThemeClock() {
  useThemeClock()
  return null
}
