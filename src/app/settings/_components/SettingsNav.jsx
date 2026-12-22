'use client'

import Link from 'next/link'
import clsx from 'clsx'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  AtIcon,
  BellIcon,
  CaretLeftIcon,
  CaretRightIcon,
  DatabaseIcon,
  DeviceRotateIcon,
  EnvelopeSimpleIcon,
  GlobeIcon,
  KeyIcon,
  PlayCircleIcon,
  WalletIcon,
} from '@phosphor-icons/react'
import styles from './SettingsNav.module.scss'
import InAppWallet from './InAppWallet'
import SecurityVault from './SecurityVault'
import LanguagePreference from './LanguagePreference'
import PlaybackPreference from './PlaybackPreference'
import OrientationPreference from './OrientationPreference'
import StoragePreference from './StoragePreference'
import EmailNotifications from './EmailNotifications'
import EmailWallet from './EmailWallet'
import PushNotificationManager from '@/components/ui/PushNotificationManager'

const groups = [
  {
    label: 'Wallets & security',
    items: [
      { id: 'security', label: 'Security vault', icon: KeyIcon, panel: SecurityVault },
      { id: 'in-app-wallet', label: 'In-app wallet', icon: WalletIcon, panel: InAppWallet },
      { id: 'email-wallet', label: 'Email wallet', icon: AtIcon, panel: EmailWallet },
    ],
  },
  {
    label: 'Notifications',
    items: [
      { id: 'notification', label: 'Push notifications', icon: BellIcon, panel: PushNotificationManager },
      { id: 'email-notifications', label: 'Email digests', icon: EnvelopeSimpleIcon, panel: EmailNotifications },
    ],
  },
  {
    label: 'Preferences',
    items: [
      { id: 'language', label: 'Language', icon: GlobeIcon, panel: LanguagePreference },
      { id: 'playback', label: 'Playback', icon: PlayCircleIcon, panel: PlaybackPreference },
      { id: 'orientation', label: 'Orientation', icon: DeviceRotateIcon, panel: OrientationPreference },
      { id: 'storage', label: 'Post storage', icon: DatabaseIcon, panel: StoragePreference },
    ],
  },
]

const tabs = groups.flatMap((group) => group.items)

export default function SettingsNav() {
  const router = useRouter()
  const requested = useSearchParams().get('tab')
  const selected = tabs.find((item) => item.id === requested)
  const active = selected ?? tabs[0]
  const Panel = active.panel

  return (
    <div className={clsx(styles.settings, selected && styles['settings--detail'])}>
      <nav className={styles.settings__nav} aria-label="Settings">
        {groups.map(({ label, items }) => (
          <section className={styles.settings__group} key={label}>
            <h2 className={styles.settings__label}>{label}</h2>
            {items.map(({ id, label, icon: Icon }) => (
              <Link
                key={id}
                href={`/settings?tab=${id}`}
                aria-current={active.id === id ? 'page' : undefined}
                className={styles.settings__link}
              >
                <Icon size={19} aria-hidden="true" weight={active.id === id ? 'fill' : 'regular'} />
                {label}
                <CaretRightIcon className={styles.settings__arrow} size={14} aria-hidden="true" />
              </Link>
            ))}
          </section>
        ))}
      </nav>
      <section className={styles.settings__pane} aria-label={active.label}>
        <Link href="/settings" replace className={styles.settings__back}>
          <CaretLeftIcon size={16} aria-hidden="true" /> All settings
        </Link>
        {active.id === 'in-app-wallet'
          ? <InAppWallet onOpenSecurity={() => router.push('/settings?tab=security')} />
          : <Panel />}
      </section>
    </div>
  )
}
