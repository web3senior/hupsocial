'use client'

/**
 * @file app/(user)/[wallet]/_components/editor/ProfileEditor.jsx
 * @description The window in which people edit their own profile. One signature saves all of it on Hup;
 * a Universal Profile is brought up to date onchain after that, which outlives this window
 * (lib/profileUpdateTracking.js). A username is a signed claim of its own and never part of the save.
 */

import { useEffect, useEffectEvent, useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import useSWR from 'swr'
import { useConnection, usePublicClient, useSignMessage } from 'wagmi'
import { lukso } from 'wagmi/chains'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import UsernameField from '@/components/UsernameField'
import BannerEditor from '@/components/ui/BannerEditor'
import DialogSheet from '@/components/ui/DialogSheet'
import DiscardDialog from '@/components/ui/DiscardDialog'
import HelpButton from '@/components/ui/HelpButton'
import SelectField from '@/components/ui/SelectField'
import TextField from '@/components/ui/TextField'
import { ORIGIN_OPTIONS } from '@/config/originOptions'
import useChecked from '@/hooks/useChecked'
import { useProfile } from '@/hooks/useProfile'
import { sameAddress, shortAddress } from '@/lib/address'
import { getCountries, updateProfile } from '@/lib/api'
import { formatBirthday } from '@/lib/birthday'
import { getActiveChain } from '@/lib/communication'
import { isUniversalProfile, linksToRows, readLsp3Profile } from '@/lib/lsp3'
import { isCountryCode } from '@/lib/origin'
import { BIRTHDAY_MIN, changedFields, checkProfile, fieldsFromChain, localToday, profileForm, readTags } from '@/lib/profileForm'
import { syncProfileToUniversalProfile } from '@/lib/profileUpdateTracking'
import { usernameKey } from '@/lib/username'
import { handleBrokenAvatar } from '@/lib/utils'
import InterestsField from './InterestsField'
import LinksField from './LinksField'
import LookFields from './LookFields'
import PfpPicker from './PfpPicker'
import ReadableFields, { resolveReadableNumber, resolveTunnelAddress } from './ReadableFields'
import TagsField from './TagsField'
import usePictures from './usePictures'
import styles from './ProfileEditor.module.scss'

const percent = new Intl.NumberFormat('en', { style: 'percent' })

const UNFINISHED_DATE = 'Finish the date, or clear it.'

/**
 * Mounted while it is wanted: it opens as it mounts.
 * @param {Object} props
 * @param {string} props.wallet The signed-in person's own. Their profile has been read by now: the page
 *   shows no way in here before that.
 * @param {string} [props.startAt] The name of the field it opens at.
 * @param {() => void} props.onExited It is closed and out of sight.
 */
export default function ProfileEditor({ wallet, startAt = '', onExited }) {
  const formId = useId()
  const titleId = useId()
  const sheetRef = useRef(null)
  const discardRef = useRef(null)
  const formRef = useRef(null)
  const foldedRef = useRef(null)
  // The save under way, to call off when the window is closed before it was signed
  const saveRef = useRef(null)

  const { address, isConnected } = useConnection()
  const { signMessageAsync } = useSignMessage()
  const luksoClient = usePublicClient({ chainId: lukso.id })
  const { data: countries = [] } = useSWR('profile-editor-countries', getCountries, { revalidateOnFocus: false })

  const { profile, mutate } = useProfile(wallet)
  const [start, setStart] = useState(() => profileForm(profile))
  const { form, set, fill, field, leave, values, problems, errorOf, showProblems } = useChecked(() => start, checkProfile)
  const pictures = usePictures(profile)
  const [isFilled, setIsFilled] = useState(false)
  const [isDateUnfinished, setIsDateUnfinished] = useState(false)
  const [typedUsername, setTypedUsername] = useState('')
  const [failure, setFailure] = useState('')
  // What the save is at: 'checking', 'uploading', 'signing', 'saving', or null when there is none
  const [stage, setStage] = useState(null)
  const [uploaded, setUploaded] = useState(0)

  const owner = profile.wallet_address
  const changed = changedFields(form, start)
  const isChanged = changed.length > 0 || pictures.isChanged
  // Typed and not claimed: that is no change to save, but it would go with the window
  const unclaimed = typedUsername === usernameKey(profile.username) ? '' : typedUsername

  /* The LUKSO indexer answers for nobody while it is unreachable or limits us, so the chain is asked as
     well. It decides whether a save here also writes LSP3Profile. */
  const [isOnchainProfile, setIsOnchainProfile] = useState(false)
  const isUniversal = profile.source === 'universal_profile' || isOnchainProfile

  useEffect(() => {
    sheetRef.current.open()
    if (startAt) formRef.current.elements[startAt]?.focus()
  }, [startAt])

  useEffect(() => {
    if (!owner || !luksoClient) return undefined
    let cancelled = false
    isUniversalProfile(luksoClient, owner).then((confirmed) => {
      if (!cancelled) setIsOnchainProfile(confirmed)
    })
    return () => {
      cancelled = true
    }
  }, [owner, luksoClient])

  const takeFromChain = useEffectEvent((doc) => {
    const filled = fieldsFromChain(doc, form, start)
    if (!filled) return
    fill(filled)
    setStart((now) => ({ ...now, ...filled }))
    setIsFilled(true)
  })

  useEffect(() => {
    if (!isUniversal || !owner || !luksoClient) return undefined
    let cancelled = false
    readLsp3Profile(luksoClient, owner)
      .then((doc) => {
        if (doc && !cancelled) takeFromChain(doc)
      })
      .catch((error) => console.warn('Could not read the Universal Profile for the editor:', error.message))
    return () => {
      cancelled = true
    }
  }, [isUniversal, owner, luksoClient])

  // --- Closing ---

  // Once it is on its way to Hup there is nothing left to throw away
  const isUnsaved = stage !== 'saving' && (isChanged || unclaimed !== '')

  const close = () => sheetRef.current?.close()

  const requestClose = () => {
    if (isUnsaved) discardRef.current.open()
    else close()
  }

  // --- Saving ---

  /** Why the wallet that is connected can't write this profile, or ''. It can be switched while this is open. */
  const wrongWallet = () => {
    if (!isConnected) return 'Your wallet is not connected. Connect it and try again.'
    return sameAddress(address, owner) ? '' : `This is the profile of ${shortAddress(owner)}. Switch your wallet back to it and try again.`
  }

  const showProblem = (found) => {
    // A field in a folded part can't take the keyboard
    if (found.readableNumber || found.tunnelAddress) foldedRef.current.open = true
    showProblems(formRef.current, found)
  }

  const save = async (event) => {
    event.preventDefault()
    if (stage) return undefined
    const refusal = wrongWallet()
    setFailure(refusal)
    if (refusal) return undefined

    if (unclaimed) {
      formRef.current.elements.handle.focus()
      return setFailure(`@${unclaimed} is not yours yet. Claim it first, or put back what was there.`)
    }
    // Half a date reads as none, and would be left out without a word
    if (formRef.current.elements.birthday.validity.badInput) {
      setIsDateUnfinished(true)
      return formRef.current.elements.birthday.focus()
    }
    if (problems) return showProblem(problems)

    const running = new AbortController()
    const { signal } = running
    saveRef.current = running
    setStage('checking')

    try {
      /* Only what was edited is looked up and sent for the fields that something else has to confirm: a
         registry that is down, or a community that was just left, must not stand in the way of a new bio. */
      const confirmed = {
        origin: () => values.origin,
        accent: () => values.accent,
        badge: () => form.badge && JSON.stringify({ networkId: form.badge.networkId, contractAddress: form.badge.contractAddress, communityId: form.badge.communityId }),
        readableNumber: () => resolveReadableNumber(values.readableNumber),
        tunnelAddress: () => resolveTunnelAddress(values.tunnelAddress),
      }
      const body = new FormData()
      for (const name of Object.keys(confirmed)) {
        if (changed.includes(name)) body.set(name, (await confirmed[name]()) ?? '')
      }
      signal.throwIfAborted()

      setUploaded(0)
      const picked = await pictures.upload({
        signal,
        onProgress: (share) => {
          setStage('uploading')
          setUploaded(share)
        },
      })
      signal.throwIfAborted()
      setStage('checking')

      body.set('name', values.name)
      body.set('description', values.description)
      // Empty leaves the stored one as it is, so removing it has to be said
      body.set('birthday', values.birthday)
      body.set('removeBirthday', values.removeBirthday ? '1' : '')
      body.set('tags', JSON.stringify(values.tags))
      body.set('interests', JSON.stringify(values.interests))
      body.set('links', JSON.stringify(values.links))
      // Nothing here keeps the picture and the cover as they are, so removing the cover has to be said
      body.set('profileImage', picked.avatar?.uri ?? '')
      body.set('profileHeader', picked.cover?.uri ?? '')
      body.set('removeProfileHeader', pictures.isCoverRemoved ? '1' : '')
      body.set('profileHeaderPosition', pictures.hasCover ? String(pictures.position) : '')

      /* Asked here too, so a save right after opening still syncs. */
      const writesOnchain = isUniversal || (await isUniversalProfile(luksoClient, address))
      /* The indexer state this row now overtakes, so the profile reads back as what was just typed and not
         as what LUKSO still says (cidex/scripts/add-profile-sync-stamp.sql). */
      if (writesOnchain) body.set('syncStamp', String(profile.lastMetadataUpdate ?? ''))
      signal.throwIfAborted()

      const sign = async (message) => {
        setStage('signing')
        const signature = await signMessageAsync({ account: address, message })
        // Closed while the wallet was asking: what it signed is not sent
        signal.throwIfAborted()
        setStage('saving')
        return signature
      }
      // The chain matters for a smart account: a Universal Profile can only confirm its signature on its own
      const saved = await updateProfile(body, address, sign, getActiveChain()?.[0]?.id)
      if (!saved.success) throw new Error(saved.error || 'Your profile could not be saved. Try again.')

      mutate()
      close()

      if (!writesOnchain) return toast('Your profile has been updated', 'success')
      // Has a toast of its own from here on, and what was saved above stands whatever the chain decides
      return syncProfileToUniversalProfile({
        address,
        fields: {
          name: values.name,
          description: values.description,
          tags: values.tags,
          links: values.links,
          imageUri: picked.avatar?.uri ?? null,
          imageSize: picked.avatar?.size,
          backgroundUri: picked.cover?.uri ?? null,
          backgroundSize: picked.cover?.size,
          removeBackground: pictures.isCoverRemoved,
        },
        mutate,
      })
    } catch (error) {
      if (signal.aborted) return undefined
      // On the page before a problem is shown: a field that is still locked can't take the keyboard
      flushSync(() => setStage(null))
      // Closed while it was being saved, so there is no form left to say it in
      if (!sheetRef.current?.isOpen()) return toast(error.message, 'error')
      return error.field ? showProblem({ [error.field]: error.message }) : setFailure(error.message)
    }
  }

  /** Writes what Hup already holds to the Universal Profile: an earlier save got no further than Hup. */
  const syncOnchain = () => {
    const refusal = wrongWallet()
    if (refusal) return setFailure(refusal)
    close()
    return syncProfileToUniversalProfile({
      address,
      fields: {
        name: String(profile.name ?? '').trim(),
        description: String(profile.description ?? '').trim(),
        tags: readTags(profile.tags),
        links: linksToRows(profile.links),
        imageUri: profile.profileImageRef ?? null,
        // A cover that was removed here and never onchain: having none is what there is to write
        backgroundUri: profile.profileHeaderRef ?? null,
        removeBackground: Boolean(profile.coverRemoved),
      },
      mutate,
    })
  }

  /* A select can only hold a value it has an option for. Until the countries are there, and if they never
     come, the saved one needs an option of its own or the field would show "Not shown". */
  const isCountryMissing = isCountryCode(profile.origin?.code) && !countries.some(({ iso_code: code }) => code === profile.origin.code)

  const birthday = field('birthday')
  const birthdayError = isDateUnfinished ? UNFINISHED_DATE : birthday.error
  const savedBirthday = formatBirthday(profile.birthday)
  const buttonText = {
    uploading: `Uploading ${percent.format(uploaded)}`,
    signing: 'Sign in your wallet…',
    checking: 'Saving…',
    saving: 'Saving…',
  }

  return (
    <>
      <DialogSheet
        ref={sheetRef}
        className={styles.sheet}
        aria-labelledby={titleId}
        lightDismiss={requestClose}
        swipeDismiss={!isUnsaved && !stage}
        onHistoryBack={requestClose}
        onCancel={(event) => {
          event.stopPropagation()
          // A file window that is closed without a choice says `cancel` as well, from the field it belongs to
          if (event.target !== event.currentTarget || !isUnsaved) return
          event.preventDefault()
          discardRef.current.open()
        }}
        onClose={(event) => {
          event.stopPropagation()
          if (stage !== 'saving') saveRef.current?.abort()
        }}
        onExited={onExited}
      >
        <DialogSheet.Header title={<span id={titleId}>Edit profile</span>} onClose={requestClose} bordered />

        <DialogSheet.Body className={styles.sheet__body}>
          <form
            id={formId}
            ref={formRef}
            className={styles.editor}
            onSubmit={save}
            // The username's field keeps what is typed in it to itself
            onInput={({ target }) => target.name === 'handle' && setTypedUsername(usernameKey(target.value))}
            noValidate
          >
            {/* Inert and not disabled: the cover can be moved too, and is no field */}
            <div className={styles.editor__fields} inert={Boolean(stage)}>
              {/* An earlier save that never reached the chain: Hup is right, the Universal Profile is still the old one */}
              {profile.syncPending && (
                <div className={styles.editor__notice}>
                  <p>{isChanged ? 'Saving also brings your Universal Profile up to date.' : 'Your last changes are on Hup, not on your Universal Profile yet.'}</p>
                  <button type="button" className={styles.editor__sync} disabled={isChanged} onClick={syncOnchain}>
                    Sync
                  </button>
                </div>
              )}

              {/* The name and the handle, as on the page. The bio is right below, and would push it down as it grows */}
              <BannerEditor
                title={values.name}
                subtitle={profile.username ? `@${profile.username}` : shortAddress(owner)}
                titlePlaceholder="Your name"
                coverSrc={pictures.coverSrc}
                avatarSrc={pictures.avatarSrc}
                coverPosition={pictures.position}
                onCoverPositionChange={pictures.setPosition}
                onCoverPick={(file) => setFailure(pictures.pick('cover', file))}
                onAvatarPick={(file) => setFailure(pictures.pick('avatar', file))}
                onCoverRemove={pictures.removeCover}
                onCoverError={pictures.markCoverBroken}
                onAvatarError={handleBrokenAvatar}
                avatarShape="circle"
                avatarSide="end"
                labels={{ addCover: 'Add a cover', addCoverHint: 'Runs across the top of your profile' }}
              />

              <PfpPicker picked={pictures.pickedPfp} onPick={async (id) => setFailure(await pictures.pickPfp(id))} />

              <div className={styles.editor__basics}>
                <TextField {...field('name')} label="Name" placeholder="Your name" autoComplete="name" dir="auto" />
                {/* Saves itself, with its own button and signature */}
                <UsernameField key={owner} address={owner} username={profile.username} onClaimed={() => mutate()} />
                <TextField
                  {...field('description')}
                  multiline
                  rows={3}
                  label="Bio"
                  placeholder="Who you are and what you’re into"
                  className={styles.editor__wide}
                  inputClassName={styles.editor__bio}
                  dir="auto"
                />
                <TextField
                  {...birthday}
                  type="date"
                  label="Birthday"
                  inputClassName={styles.editor__date}
                  min={BIRTHDAY_MIN}
                  max={localToday()}
                  error={birthdayError}
                  hint={
                    !birthdayError &&
                    (savedBirthday && !form.birthday ? (
                      <>
                        {form.removeBirthday ? 'Removed when you save.' : `${savedBirthday} is saved. The year stays private.`}{' '}
                        <button type="button" className={styles.editor__undo} onClick={() => set('removeBirthday', !form.removeBirthday)}>
                          {form.removeBirthday ? 'Keep it' : 'Remove'}
                        </button>
                      </>
                    ) : (
                      'Only the day and month are shown.'
                    ))
                  }
                  onChange={(event) => {
                    setIsDateUnfinished(false)
                    birthday.onChange(event)
                  }}
                  onBlur={(event) => {
                    setIsDateUnfinished(event.target.validity.badInput)
                    birthday.onBlur()
                  }}
                />
                <SelectField label="From" name="origin" value={form.origin} onChange={(event) => set('origin', event.target.value)}>
                  <option value="">Not shown</option>
                  <optgroup label="Onchain">
                    {ORIGIN_OPTIONS.map(({ slug, emoji, label }) => (
                      <option key={slug} value={slug}>
                        {`${emoji} ${label}`}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Countries">
                    {isCountryMissing && <option value={profile.origin.code}>{profile.origin.label}</option>}
                    {countries.map(({ iso_code: code, name }) => (
                      <option key={code} value={code}>
                        {name}
                      </option>
                    ))}
                  </optgroup>
                </SelectField>
              </div>

              <LinksField links={form.links} onChange={(links) => set('links', links)} problemOf={(id) => errorOf(`link-${id}`)} onLeave={(id) => leave(`link-${id}`)} />
              <InterestsField picked={form.interests} onChange={(interests) => set('interests', interests)} />
              <TagsField tags={form.tags} onChange={(tags) => set('tags', tags)} typed={form.tag} onType={(text) => set('tag', text)} />
              <LookFields address={owner} accent={form.accent} onAccent={(accent) => set('accent', accent)} badge={form.badge} onBadge={(badge) => set('badge', badge)} />
              <ReadableFields ref={foldedRef} field={field} changed={changed} />
            </div>
          </form>
        </DialogSheet.Body>

        <DialogSheet.Footer className={styles.sheet__foot}>
          {/* Beside the button and not up in the form, where a save that failed would look like one that did nothing */}
          {failure && (
            <p className={styles.sheet__failure} role="alert">
              {failure}
            </p>
          )}
          {isUniversal && (
            <div className={styles.sheet__note}>
              Also updates your Universal Profile
              <HelpButton title="Your Universal Profile">
                <p>Your changes are saved on Hup right away.</p>
                <p>Your name, bio, picture, cover, tags and links are then written to your Universal Profile as well. If one of them changed, your wallet asks you a second time.</p>
                <p>Everything else stays on Hup.</p>
                <p>
                  <a href={`https://universaleverything.io/${owner}`} target="_blank" rel="noopener noreferrer">
                    See your Universal Profile
                  </a>
                </p>
              </HelpButton>
            </div>
          )}
          {/* Not disabled while it works: a button that goes away under the finger loses the keyboard's place */}
          <button type="submit" form={formId} className={styles.sheet__save} disabled={!stage && !isChanged && !isFilled} aria-disabled={Boolean(stage) || undefined}>
            {stage && <Spinner size={18} label="Saving" />}
            {stage ? buttonText[stage] : 'Save'}
          </button>
        </DialogSheet.Footer>
      </DialogSheet>

      <DiscardDialog ref={discardRef} onDiscard={close}>
        What you changed on your profile will be lost.
      </DiscardDialog>
    </>
  )
}
