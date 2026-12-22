'use client'

import { useActiveWallet } from '@/hooks/useActiveWallet'
import { useProfile } from '@/hooks/useProfile'
import { useSidebarStore } from '@/stores/useSidebarStore'
import { openConnect } from '@/lib/connectDialog'
import { toast } from '@/components/NextToast'
import Avatar from '@/components/ui/Avatar'
import PremiumBadge from '@/components/ui/PremiumBadge'
import styles from './ComposePrompt.module.scss'

// Threads-style prompt at the top of the feed card. A tap opens the real composer, which
// Aside renders off the same store flag as the sidebar's Post button.
export default function ComposePrompt() {
  const { address, isConnected } = useActiveWallet()
  const { profile } = useProfile(isConnected && address ? address : null)
  const openComponent = useSidebarStore((state) => state.openComponent)

  const handleCompose = () => {
    // Same gate as the sidebar: no wallet, no composer
    if (!isConnected) {
      if (!openConnect()) toast('Please connect wallet', 'error')
      return
    }
    openComponent()
  }

  return (
    <div className={styles.prompt}>
      {/* 38px, the same picture size Post hands its Profile byline, so the prompt and the
          posts under it share one avatar column */}
      <span className={styles.prompt__picture}>
        <Avatar className={styles.prompt__avatar} src={isConnected ? profile?.profileImage : null} size={38} />
        {isConnected && <PremiumBadge roles={profile?.roles} premium={profile?.premium} className={styles.prompt__badge} />}
      </span>
      <button type="button" className={styles.prompt__field} onClick={handleCompose}>
        What&apos;s new?
      </button>
      {/* Threads' outlined Post button; it opens the same composer as the field */}
      <button type="button" className={styles.prompt__post} onClick={handleCompose}>
        Post
      </button>
    </div>
  )
}
