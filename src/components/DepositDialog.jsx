'use client'

import { forwardRef } from 'react'
import useSWRImmutable from 'swr/immutable'
import QRCode from 'qrcode'
import { usePublicClient } from 'wagmi'
import { lukso } from 'wagmi/chains'
import { WarningIcon } from '@phosphor-icons/react'
import DialogSheet from '@/components/ui/DialogSheet'
import CopyButton from '@/components/ui/CopyButton'
import Shimmer from '@/components/ui/Shimmer'
import styles from './DepositDialog.module.scss'

// Dark on white whatever the theme: phone scanners read inverted codes poorly
const renderQr = ([, address]) =>
  QRCode.toDataURL(address, { margin: 0, width: 320, color: { dark: '#191B1A', light: '#ffffff' } })

/* What the dialog says for each kind of account. `unknown` covers the moment before the LUKSO
   read answers and the case where it fails: it promises nothing about other networks, because
   telling a Universal Profile owner "every EVM network" is the mistake that loses funds. */
const COPY = {
  solana: {
    description: 'Send any Solana asset to your wallet address.',
    label: 'Your Solana deposit address',
    warning: (
      <>
        Only send assets on the <strong>Solana</strong> network. Assets sent on any other network may be permanently lost.
      </>
    ),
  },
  eoa: {
    description: 'Send any EVM asset to your wallet address.',
    label: 'Your EVM deposit address',
    warning: (
      <>
        This address works on every <strong>EVM</strong> network. Never send from Solana, Bitcoin or another non-EVM network.
      </>
    ),
  },
  profile: {
    description: 'Send LYX or any LUKSO asset to your Universal Profile.',
    label: 'Your LUKSO deposit address',
    warning: (
      <>
        Only send assets on the <strong>LUKSO</strong> network. A Universal Profile exists on LUKSO alone, so assets sent to this address on
        Ethereum, Base or any other network may be permanently lost.
      </>
    ),
  },
  unknown: {
    description: 'Send assets to your wallet address.',
    label: 'Your deposit address',
    warning: (
      <>
        Send only on the network this wallet is on. If this is a Universal Profile, that is <strong>LUKSO</strong> alone, and assets sent on
        any other network may be permanently lost.
      </>
    ),
  },
}

/**
 * The wallet's own address as text and as a QR code, for funding it from an exchange or another
 * wallet. Nothing moves through Hup — this only says where to send. An EOA's address is the same
 * on every EVM chain; a Universal Profile is a contract deployed on LUKSO, so the same address
 * elsewhere is nobody's account. The two are told apart by whether LUKSO holds code there.
 * @param {{address: string|null, isSolana: boolean}} props
 */
const DepositDialog = forwardRef(function DepositDialog({ address, isSolana }, ref) {
  const luksoClient = usePublicClient({ chainId: lukso.id })
  const { data: qr } = useSWRImmutable(address ? ['deposit-qr', address] : null, renderQr)
  // A failed read stays undefined rather than becoming "no code", so it never reads as an EOA
  const { data: accountKind } = useSWRImmutable(address && !isSolana && luksoClient ? ['deposit-account-kind', address] : null, async () => {
    const code = await luksoClient.getCode({ address })
    return code && code !== '0x' ? 'profile' : 'eoa'
  })
  const copy = COPY[isSolana ? 'solana' : (accountKind ?? 'unknown')]

  return (
    <DialogSheet ref={ref} lightDismiss aria-label="Deposit" className={styles.deposit}>
      <DialogSheet.Header title="Deposit" description={copy.description} onClose={() => ref?.current?.close()} />

      <DialogSheet.Body className={styles.deposit__body}>
        <div className={styles.deposit__main}>
          <div className={styles.deposit__details}>
            <p className={styles.deposit__label}>{copy.label}</p>
            <p className={styles.deposit__address}>{address}</p>
            <CopyButton
              value={address ?? ''}
              label="Copy address"
              title="Copy address"
              copiedTitle="Copied"
              size={16}
              variant="chip"
              className={styles.deposit__copy}
            />
          </div>

          <div className={styles.deposit__qr}>
            {qr ? <img src={qr} alt={`QR code for ${address}`} /> : <Shimmer />}
          </div>
        </div>
      </DialogSheet.Body>

      <DialogSheet.Footer className={styles.deposit__footer}>
        <WarningIcon size={16} aria-hidden="true" />
        <span>{copy.warning}</span>
      </DialogSheet.Footer>
    </DialogSheet>
  )
})

export default DepositDialog
