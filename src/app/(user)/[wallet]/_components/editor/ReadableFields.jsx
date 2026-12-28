'use client'

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CaretDownIcon } from '@phosphor-icons/react'
import { formatName } from 'readable-sdk'
import TextField from '@/components/ui/TextField'
import { readableRegistry } from '@/config/readable'
import { shortAddress } from '@/lib/address'
import { parseTunnelAddress, tunnelLookupText } from '@/lib/tunnel'
import styles from './ReadableFields.module.scss'

const REGISTRY_DOWN = 'The Readable registry could not be read. Try again in a moment.'
const TYPING_PAUSE_MS = 400

const walletOf = (name) => readableRegistry.getAddress(name, 'eth')
const recordOf = (name) => readableRegistry.getProfile(name)

/** A problem with one field, for the editor to show there and not under the form. */
const problemWith = (field, message) => Object.assign(new Error(message), { field })

const ask = (question) =>
  question.catch((cause) => {
    throw new Error(REGISTRY_DOWN, { cause })
  })

/**
 * The wallet behind what was typed as Tunnel address. Asked again when the profile is saved, because a
 * number can change hands after it was typed.
 * @param {string} text
 * @returns {Promise<string>} '' for an empty field.
 */
export async function resolveTunnelAddress(text) {
  const address = parseTunnelAddress(text)
  const name = address ? null : tunnelLookupText(text)
  if (!name) return address ?? ''
  const found = parseTunnelAddress(await ask(walletOf(name)))
  if (!found) throw problemWith('tunnelAddress', `${formatName(name)} doesn’t point to a wallet. Check it and try again.`)
  return found
}

/** The number the way the registry writes it, '' for an empty field. */
export async function resolveReadableNumber(text) {
  if (!text) return ''
  const record = await ask(recordOf(text))
  if (!record) throw problemWith('readableNumber', `${formatName(text)} isn’t a registered Readable number. Check it on readable.name and try again.`)
  return record.name
}

/** What the registry says about a name, asked once the typing pauses. Null while there is nothing to say. */
function useRegistry(key, name, read) {
  const [asked, setAsked] = useState(null)
  useEffect(() => {
    const timer = setTimeout(() => setAsked(name), TYPING_PAUSE_MS)
    return () => clearTimeout(timer)
  }, [name])
  const answer = useQuery({ queryKey: [key, asked], queryFn: () => read(asked), enabled: Boolean(asked), retry: false })
  // An answer about what was in the field a moment ago is no answer
  return asked && asked === name ? answer : null
}

/** The line under a field while its name is looked up; null leaves the field's own hint there. */
const Found = ({ name, answer, none, children }) => (
  <span role="status">
    {answer.isPending ? `Looking up ${formatName(name)}…` : answer.isError ? REGISTRY_DOWN : answer.data ? children(answer.data) : `${formatName(name)} ${none}`}
  </span>
)

/**
 * The two fields few people need, folded away: the Readable number under the name, and the Tunnel
 * account that Message opens.
 * @param {Object} props
 * @param {React.Ref<HTMLDetailsElement>} props.ref To unfold it when one of them has a problem.
 * @param {(name: string) => object} props.field From useChecked.
 * @param {string[]} props.changed Only what was edited is looked up.
 */
export default function ReadableFields({ ref, field, changed }) {
  const number = field('readableNumber')
  const tunnel = field('tunnelAddress')
  const numberName = changed.includes('readableNumber') ? number.value.trim() || null : null
  const tunnelName = changed.includes('tunnelAddress') ? tunnelLookupText(tunnel.value) : null
  const numberAnswer = useRegistry('readable-profile', numberName, recordOf)
  const tunnelAnswer = useRegistry('readable-address', tunnelName, walletOf)

  return (
    <details ref={ref} className={styles.readable}>
      <summary className={styles.readable__summary}>
        Readable number and Tunnel
        <CaretDownIcon size={16} weight="bold" aria-hidden="true" />
      </summary>
      <div className={styles.readable__fields}>
        <TextField
          {...number}
          label="Readable number"
          inputMode="tel"
          placeholder="+0 4242"
          autoComplete="off"
          spellCheck={false}
          // An error says the same with more words
          hint={
            number.error ? null : numberAnswer ? (
              <Found name={numberName} answer={numberAnswer} none="isn’t a registered Readable number.">
                {({ name, address }) => (
                  <>
                    <strong>{name}</strong> {address ? <>points to {shortAddress(address)}.</> : 'is registered.'}
                  </>
                )}
              </Found>
            ) : (
              'Shows under your name. Empty shows the primary name this wallet chose on readable.name.'
            )
          }
        />
        <TextField
          {...tunnel}
          label="Tunnel address"
          placeholder="0x…, +0 4242 or an invite link"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          hint={
            tunnel.error ? null : tunnelAnswer ? (
              <Found name={tunnelName} answer={tunnelAnswer} none="doesn’t point to a wallet.">
                {(address) => (
                  <>
                    <strong>{formatName(tunnelName)}</strong> points to {shortAddress(address)}, which is what gets saved.
                  </>
                )}
              </Found>
            ) : (
              'The account people reach you at on Tunnel. Empty uses this wallet.'
            )
          }
        />
      </div>
    </details>
  )
}
