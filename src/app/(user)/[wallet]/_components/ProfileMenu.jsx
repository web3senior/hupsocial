'use client'

import { useRef } from 'react'
import clsx from 'clsx'
import {
  ArrowSquareOutIcon,
  CopyIcon,
  DotsThreeIcon,
  FlagIcon,
  ProhibitIcon,
  QrCodeIcon,
  RobotIcon,
  RssSimpleIcon,
  SignOutIcon,
  SparkleIcon,
  UserCircleIcon,
} from '@phosphor-icons/react'
import NativePopover from '@/components/ui/NativePopover'
import { toast } from '@/components/NextToast'
import { useBlockedUsers } from '@/hooks/useBlockedUsers'
import UPlogo from '@/../public/up.png'
import { ProfileQRCode } from './ProfileQRCode'
import styles from './ProfileMenu.module.scss'

/**
 * The profile's ⋯ menu. Everything a visitor reaches for once rather than every visit — the share
 * link, the QR code, the explorer, the machine-readable feeds, blocking — lives here, so the
 * header itself carries only who this is and the two buttons that matter.
 * @param {Object} props
 * @param {string} props.addr The profile's wallet.
 * @param {string|null} props.username Its handle, when it has one.
 * @param {string} props.explorerUrl The wallet on the active chain's block explorer.
 * @param {boolean} props.isUniversalProfile Whether it is a LUKSO Universal Profile.
 * @param {boolean} props.selfView Whether the viewer is looking at their own profile.
 * @param {Function} [props.onDisconnect] Disconnects the viewer's wallet (own profile only).
 * @param {Function} [props.onViewPicture] Opens the profile picture; left out where the picture itself does.
 * @param {Function} [props.onDecorate] Opens the picture's decorations; left out where the picture has a button for it.
 * @param {Function} [props.onReportIntro] Reports the profile's intro, for people who can.
 */
export default function ProfileMenu({ addr, username, explorerUrl, isUniversalProfile, selfView, onDisconnect, onViewPicture, onDecorate, onReportIntro }) {
  const qrRef = useRef(null)
  const { address: viewer, isBlocked, toggleBlock, isSaving, isLoading, error } = useBlockedUsers()

  const profilePath = username ? `/@${username}` : `/${addr}`
  const profileUrl = `https://hup.social${profilePath}`
  const canBlock = Boolean(viewer) && !selfView
  const blocked = canBlock && isBlocked(addr)

  const copyLink = async (close) => {
    close()
    try {
      await navigator.clipboard.writeText(profileUrl)
      toast('Profile link copied to clipboard.', 'success')
    } catch (copyError) {
      console.error('Failed to copy to clipboard:', copyError)
      toast('Could not copy the link.', 'error')
    }
  }

  const trigger = (
    <button type="button" className={styles['profile-menu__trigger']} aria-label="More options" title="More options">
      <DotsThreeIcon size={20} weight="bold" aria-hidden="true" />
    </button>
  )

  return (
    <>
      <NativePopover trigger={trigger} placement="bottom-end">
        {({ close }) => (
          <div className={styles['profile-menu']}>
            <div className={styles['profile-menu__group']}>
              <button type="button" className={styles['profile-menu__row']} onClick={() => copyLink(close)}>
                <span className={styles['profile-menu__label']}>Copy link</span>
                <CopyIcon size={18} aria-hidden="true" />
              </button>
              <button
                type="button"
                className={styles['profile-menu__row']}
                onClick={() => {
                  close()
                  qrRef.current?.open()
                }}
              >
                <span className={styles['profile-menu__label']}>QR code</span>
                <QrCodeIcon size={18} aria-hidden="true" />
              </button>
              {[
                { label: 'View picture', Icon: UserCircleIcon, act: onViewPicture },
                { label: 'Decorate picture', Icon: SparkleIcon, act: onDecorate },
              ]
                .filter(({ act }) => act)
                .map(({ label, Icon, act }) => (
                  <button
                    key={label}
                    type="button"
                    className={styles['profile-menu__row']}
                    onClick={() => {
                      close()
                      act()
                    }}
                  >
                    <span className={styles['profile-menu__label']}>{label}</span>
                    <Icon size={18} aria-hidden="true" />
                  </button>
                ))}
            </div>

            <div className={styles['profile-menu__group']}>
              <a href={explorerUrl} target="_blank" rel="noopener noreferrer" onClick={close} className={styles['profile-menu__row']}>
                <span className={styles['profile-menu__label']}>View on explorer</span>
                <ArrowSquareOutIcon size={18} aria-hidden="true" />
              </a>
              {isUniversalProfile && (
                <a
                  href={`https://universaleverything.io/${addr}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={close}
                  className={styles['profile-menu__row']}
                >
                  <span className={styles['profile-menu__label']}>Universal Everything</span>
                  <img alt="" src={UPlogo.src} width={18} height={18} />
                </a>
              )}
              <a href={`${profilePath}/rss.xml`} target="_blank" rel="noopener noreferrer" onClick={close} className={styles['profile-menu__row']}>
                <span className={styles['profile-menu__label']}>RSS feed</span>
                <RssSimpleIcon size={18} aria-hidden="true" />
              </a>
              <a href={`${profilePath}/llms.txt`} target="_blank" rel="noopener noreferrer" onClick={close} className={styles['profile-menu__row']}>
                <span className={styles['profile-menu__label']}>llms.txt</span>
                <RobotIcon size={18} aria-hidden="true" />
              </a>
            </div>

            {canBlock && (
              <div className={styles['profile-menu__group']}>
                {onReportIntro && (
                  <button
                    type="button"
                    className={clsx(styles['profile-menu__row'], styles['profile-menu__row--danger'])}
                    onClick={() => {
                      close()
                      onReportIntro()
                    }}
                  >
                    <span className={styles['profile-menu__label']}>Report intro</span>
                    <FlagIcon size={18} aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  className={clsx(styles['profile-menu__row'], !blocked && styles['profile-menu__row--danger'])}
                  disabled={isSaving || isLoading || Boolean(error)}
                  title="Hide this user's posts in your feeds"
                  onClick={() => {
                    close()
                    toggleBlock(addr)
                  }}
                >
                  <span className={styles['profile-menu__label']}>{isSaving ? 'Saving…' : blocked ? 'Unblock' : 'Block'}</span>
                  <ProhibitIcon size={18} aria-hidden="true" />
                </button>
              </div>
            )}

            {selfView && onDisconnect && (
              <div className={styles['profile-menu__group']}>
                <button
                  type="button"
                  className={clsx(styles['profile-menu__row'], styles['profile-menu__row--danger'])}
                  onClick={() => {
                    close()
                    onDisconnect()
                  }}
                >
                  <span className={styles['profile-menu__label']}>Disconnect</span>
                  <SignOutIcon size={18} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        )}
      </NativePopover>

      <ProfileQRCode ref={qrRef} profileUrl={profileUrl} />
    </>
  )
}
