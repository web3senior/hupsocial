'use client'

/**
 * @file components/intro/ProfileIntro.jsx
 * @description The top of a profile page whose owner has an intro (lib/intro/server.js): their picture
 * as a small talking hologram, with the UP! mark on it when it is a Universal Profile. The sound is
 * fetched when somebody asks to hear it.
 */

import { useMemo, useState } from 'react'
import { introLight, OWN_VOICE } from '@/config/intro'
import { openSound } from '@/lib/mp3Encode'
import { defaultPfp } from '@/lib/pfp'
import IntroIdentity from './IntroIdentity'
import { fetchSound, once } from './sound'

/**
 * @param {Object} props
 * @param {Object} props.profile From useProfile, with its `intro`.
 * @param {import('react').ReactNode} props.children The name and what stands under it.
 */
export default function ProfileIntro({ profile, children, ...rest }) {
  const { intro, profileImage } = profile
  const [broken, setBroken] = useState(null)
  const { recording } = intro
  const load = useMemo(() => recording && once(async () => openSound(await (await fetchSound(recording)).arrayBuffer())), [recording])

  return (
    <IntroIdentity
      {...rest}
      name={profile.name}
      picture={broken === profileImage ? defaultPfp(profile.wallet_address) : profileImage}
      onPictureError={() => setBroken(profileImage)}
      text={intro.text}
      seconds={intro.seconds}
      locale={intro.locale}
      load={load ?? undefined}
      own={intro.voice === OWN_VOICE}
      light={introLight(intro.light, profile.accent)}
      base={intro.base}
      universal={profile.source === 'universal_profile'}
    >
      {children}
    </IntroIdentity>
  )
}
