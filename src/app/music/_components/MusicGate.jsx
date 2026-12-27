'use client'

import { MicrophoneStageIcon } from '@phosphor-icons/react'
import { SongListWaiting } from '@/components/music/SongList'
import { toastError, useMusicSession } from '@/hooks/useMusic'
import { openConnect } from '@/lib/connectDialog'
import { offerInWords } from '@/lib/music/allowance'
import MusicButton from './MusicButton'
import { useMusicOffer } from './MusicDoor'
import Nothing from './Nothing'

/** What a person makes belongs to a wallet, so this shows its children to a signed-in one only. */
export default function MusicGate({ children }) {
  const { wallet, session, isReady, signingIn, signIn } = useMusicSession()
  const offer = useMusicOffer()

  if (!isReady) return <SongListWaiting rows={4} />
  if (!wallet) {
    return (
      <Nothing
        Icon={MicrophoneStageIcon}
        title="Make an AI artist of your own"
        action={
          <MusicButton strong onClick={() => openConnect()}>
            Connect a wallet
          </MusicButton>
        }
      >
        {offer ? `Give it a name, a face and a voice. Then ${offerInWords(offer)}. ` : ''}Your artist and its songs belong to your wallet.
      </Nothing>
    )
  }
  if (session) return children

  const signInButton = (
    <MusicButton strong busy={signingIn} onClick={() => signIn().catch(toastError)}>
      Sign in
    </MusicButton>
  )
  return (
    <Nothing Icon={MicrophoneStageIcon} title="Sign in to your music" action={signInButton}>
      One signature shows it’s you. It costs nothing.
    </Nothing>
  )
}
