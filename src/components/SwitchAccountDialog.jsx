'use client'

import { forwardRef, useImperativeHandle, useRef, useState } from 'react'
import { ArrowLeftIcon, CheckCircleIcon } from '@phosphor-icons/react'
import { useConnection, useConnections, useSwitchConnection } from 'wagmi'
import clsx from 'clsx'
import { useProfile } from '@/hooks/useProfile'
import { useUiLanguage } from '@/hooks/useUiLanguage'
import { shortAddress } from '@/lib/address'
import Avatar from '@/components/ui/Avatar'
import DialogSheet from '@/components/ui/DialogSheet'
import { WalletOptions } from '@/components/ConnectWallet'
import { Spinner } from '@/components/Loading'
import styles from './SwitchAccountDialog.module.scss'

/**
 * Switch accounts. wagmi v3 can hold several wallet connections at once, and one of them is
 * the current one. This sheet lists them all, swaps the current one on tap, and adds another
 * through the usual wallet chooser, shown as a second view of the same sheet so it never
 * stacks a dialog on top of a dialog. Disconnecting the current wallet (More menu) hands the
 * app to the next connection, so an account added here stays one tap away.
 */
const SwitchAccountDialog = forwardRef(function SwitchAccountDialog(_, ref) {
  const dialogRef = useRef(null)
  const [view, setView] = useState('list')
  // Bumped on every close so the chooser remounts without a stale error
  const [session, setSession] = useState(0)
  const { t } = useUiLanguage()

  const connections = useConnections()
  const { connector: current } = useConnection()
  const { mutate: switchConnection, isPending, variables } = useSwitchConnection()

  useImperativeHandle(ref, () => ({
    open: () => {
      setView('list')
      dialogRef.current?.open()
    },
    close: () => dialogRef.current?.close(),
  }))

  const close = () => dialogRef.current?.close()

  const handleSwitch = (connector) => {
    if (connector.uid === current?.uid) return close()
    switchConnection({ connector }, { onSuccess: close })
  }

  const isAdding = view === 'add'

  return (
    <DialogSheet
      ref={dialogRef}
      lightDismiss
      aria-label={t('account.switch.title')}
      onClose={() => setSession((value) => value + 1)}
    >
      <DialogSheet.Header
        bordered
        title={isAdding ? t('account.switch.add') : t('account.switch.title')}
        onClose={close}
        lead={
          isAdding ? (
            <button type="button" className={styles['switch-account__back']} onClick={() => setView('list')} aria-label={t('more.back')}>
              <ArrowLeftIcon size={20} />
            </button>
          ) : null
        }
      />

      {isAdding ? (
        <WalletOptions key={session} onConnected={close} />
      ) : (
        <DialogSheet.Body>
          <ul className={styles['switch-account__list']}>
            {connections
              .filter((connection) => connection.accounts?.length)
              .map((connection) => (
                <li key={connection.connector.uid}>
                  <AccountRow
                    address={connection.accounts[0]}
                    walletName={connection.connector.name}
                    isCurrent={connection.connector.uid === current?.uid}
                    isSwitching={isPending && variables?.connector?.uid === connection.connector.uid}
                    disabled={isPending}
                    onSelect={() => handleSwitch(connection.connector)}
                    currentLabel={t('account.switch.current')}
                  />
                </li>
              ))}
          </ul>

          <button type="button" className={styles['switch-account__add']} onClick={() => setView('add')}>
            {t('account.switch.add')}
          </button>
        </DialogSheet.Body>
      )}
    </DialogSheet>
  )
})

function AccountRow({ address, walletName, isCurrent, isSwitching, disabled, onSelect, currentLabel }) {
  const { profile } = useProfile(address)
  const title = profile?.username || profile?.name || shortAddress(address)

  return (
    <button
      type="button"
      className={clsx(styles['switch-account__row'], isCurrent && styles['switch-account__row--current'])}
      onClick={onSelect}
      disabled={disabled}
      aria-current={isCurrent ? 'true' : undefined}
    >
      <Avatar src={profile?.profileImage} alt="" size={48} className="rounded" />

      <span className={styles['switch-account__label']}>
        <span className={styles['switch-account__name']}>{title}</span>
        <span className={styles['switch-account__meta']}>{walletName}</span>
      </span>

      {isSwitching ? (
        <Spinner size={18} />
      ) : (
        isCurrent && <CheckCircleIcon size={26} weight="fill" className={styles['switch-account__check']} aria-label={currentLabel} />
      )}
    </button>
  )
}

export default SwitchAccountDialog
