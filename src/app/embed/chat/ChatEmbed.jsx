'use client'

import { useEffect } from 'react'
import ChatDock from '@/components/chat/ChatDock'
import useThemeChoice from '@/hooks/useThemeChoice'

/** @param {{theme: 'light'|'dark'|null}} props null follows the visitor's system theme */
export default function ChatEmbed({ theme }) {
  const { choose } = useThemeChoice()

  useEffect(() => {
    choose(theme ?? 'system')
  }, [theme, choose])

  return <ChatDock embedded />
}
