'use client'

import { usePatronSettings } from '@/hooks/usePatronSettings'
import styles from './page.module.scss'

export default function Visibility() {
  const { wallet, data, save, saving, error } = usePatronSettings()
  if (!wallet || !data?.available) return null

  return (
    <div className={styles.patrons__visibility}>
      <div>
        <strong>My contributions</strong>
        <p>Applies to all past and future amounts and transaction links from this wallet. Transfers stay public onchain.</p>
        {error && <p role="alert">{error}</p>}
      </div>
      <button disabled={saving} onClick={() => save('visibility', !data.visible)}>
        {saving ? 'Signing…' : data.visible ? 'Hide my amounts' : 'Show my amounts'}
      </button>
    </div>
  )
}
