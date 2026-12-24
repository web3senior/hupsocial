'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { useConnection, useSignMessage } from 'wagmi'
import useSWR from 'swr'
import { requestAuthNonce } from '@/lib/api'
import { normalizeAddress } from '@/lib/address'
import { patronSettingsMessage } from '@/lib/patrons'

async function load(url) {
  const response = await fetch(url, { cache: 'no-store' })
  if (!response.ok) throw new Error('Could not load funding settings.')
  return response.json()
}

export function usePatronSettings() {
  const { address, chainId } = useConnection()
  const wallet = normalizeAddress(address)
  const { signMessageAsync } = useSignMessage()
  const router = useRouter()
  const url = wallet ? `/api/v1/patrons?wallet=${wallet}` : '/api/v1/patrons'
  const { data, error, mutate } = useSWR(url, load)
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState('')

  async function save(setting, value) {
    if (!wallet || saving) return false
    setSaving(true)
    setFailure('')
    try {
      const nonce = await requestAuthNonce(wallet)
      if (!nonce) throw new Error('Could not start wallet verification.')
      const claim = { setting, value, wallet, nonce, chainId }
      const signature = await signMessageAsync({ account: address, message: patronSettingsMessage(claim) })
      const response = await fetch('/api/v1/patrons', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...claim, signature }),
      })
      const result = await response.json()
      if (!response.ok || !result.success) throw new Error(result.error || 'Could not save your setting.')
      await mutate()
      router.refresh()
      return result
    } catch (err) {
      setFailure(err.shortMessage || err.message)
      return false
    } finally {
      setSaving(false)
    }
  }

  return { wallet, data, saving, save, error: failure || error?.message }
}
