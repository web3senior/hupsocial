'use client'

import { forwardRef, useId, useImperativeHandle, useRef, useState } from 'react'
import { useChainId } from 'wagmi'
import { ImageIcon } from '@phosphor-icons/react'
import useImageUpload from '@/app/communities/_components/useImageUpload'
import AppIcon from '@/components/apps/AppIcon'
import { Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import DialogSheet from '@/components/ui/DialogSheet'
import SelectField from '@/components/ui/SelectField'
import TextField from '@/components/ui/TextField'
import { stocksRequest, useStocksSession } from '@/hooks/stocks/useStocksSession'
import { useAppsDirectory, useAppsRefresh } from '@/hooks/useApps'
import { APP_LIMITS, APP_SHAPES, changesReview, checkListing } from '@/lib/apps'
import { networkOption } from '@/components/ui/networkOption'
import { problemText } from './problemText'
import RemoveAppDialog from './RemoveAppDialog'
import styles from './AppFormDialog.module.scss'

// Top to bottom, so a failed save lands on the first field that needs a look
const FIELD_ORDER = ['logo', 'name', 'url', 'description', 'categoryId', 'networkId', 'aspectRatio', 'repo', 'tags']

// Where most Hup apps are listed; a wallet parked on a network apps can't use starts here
const LUKSO_CHAIN_ID = 42

const formFor = (app, networkId) =>
  app
    ? {
        name: app.name,
        url: app.url ?? '',
        description: app.description,
        categoryId: String(app.category.id),
        networkId: String(app.network.id),
        aspectRatio: app.aspectRatio,
        logo: app.logo,
        repo: app.repo ?? '',
        tags: app.tags.join(', '),
      }
    : { name: '', url: '', description: '', categoryId: '', networkId: String(networkId), aspectRatio: '1:1', logo: null, repo: '', tags: '' }

/**
 * App Form Dialog
 * Lists an app, or edits or removes one the connected wallet owns. `ref.open()` starts an empty
 * listing and `ref.open(app)` an edit; each opening starts over.
 * @param {(app: {id: number, isNew: boolean}) => void} [props.onSaved]
 * @param {() => void} [props.onRemoved]
 */
const AppFormDialog = forwardRef(function AppFormDialog({ onSaved, onRemoved }, ref) {
  const sheetRef = useRef(null)
  const removeRef = useRef(null)
  const [opening, setOpening] = useState({ count: 0, app: null })

  useImperativeHandle(ref, () => ({
    open: (app = null) => {
      setOpening(({ count }) => ({ count: count + 1, app }))
      sheetRef.current?.open()
    },
  }))

  const close = () => sheetRef.current?.close()

  return (
    <>
      {/* No swipe or backdrop dismissal: a slip would throw away everything typed */}
      <DialogSheet ref={sheetRef} className={styles.sheet} swipeDismiss={false} aria-label={opening.app ? `Edit ${opening.app.name}` : 'List your app'}>
        {opening.count > 0 && <AppForm key={opening.count} app={opening.app} close={close} onSaved={onSaved} askToRemove={() => removeRef.current?.open(opening.app)} />}
      </DialogSheet>
      <RemoveAppDialog
        ref={removeRef}
        onRemoved={() => {
          close()
          onRemoved?.()
        }}
      />
    </>
  )
})

export default AppFormDialog

function AppForm({ app, close, onSaved, askToRemove }) {
  const formId = useId()
  const chainId = useChainId()
  const { categories, networks } = useAppsDirectory()
  const { session, signIn } = useStocksSession('apps')
  const refresh = useAppsRefresh()

  const choices = networks.filter(({ id, listable }) => listable || id === app?.network.id)
  const [form, setForm] = useState(() => formFor(app, choices.some(({ id }) => id === chainId) ? chainId : LUKSO_CHAIN_ID))
  // A field is only corrected once it has been left with something in it, or the form was sent
  const [touched, setTouched] = useState([])
  const [wasSent, setWasSent] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [failure, setFailure] = useState('')

  const set = (field, value) => setForm((current) => ({ ...current, [field]: value }))
  const { upload, isUploading, uploadError } = useImageUpload((uri) => set('logo', uri))

  const { values, problems } = checkListing(form, {
    categories: categories.map(({ id }) => id),
    networks: choices.map(({ id }) => id),
    hosts: [window.location.host],
    current: app,
  })
  const errorOf = (field) => (wasSent || touched.includes(field) ? problems?.[field] : undefined)
  const goesToReview = Boolean(app && (app.embeddable || app.reviewedAt) && changesReview(app, values))

  const field = (name) => ({
    name,
    value: form[name],
    error: errorOf(name),
    onChange: (event) => set(name, event.target.value),
    onBlur: () => form[name].trim() && setTouched((current) => (current.includes(name) ? current : [...current, name])),
  })

  const save = async (event) => {
    event.preventDefault()
    setWasSent(true)
    setFailure('')

    if (problems) {
      const control = event.currentTarget.elements.namedItem(FIELD_ORDER.find((name) => problems[name]))
      ;(control instanceof RadioNodeList ? control[0] : control)?.focus()
      return
    }

    setIsSaving(true)
    try {
      const token = session ?? (await signIn())
      if (!token) return
      const saved = await stocksRequest(app ? `/api/v1/apps/${app.id}` : '/api/v1/apps', token, { method: app ? 'PATCH' : 'POST', body: JSON.stringify(values) })
      await refresh()
      close()
      toast(app ? (saved.needsReview && app.embeddable ? 'Saved. A reviewer will take another look.' : 'Saved') : `${values.name} is listed`, 'success')
      onSaved?.({ id: app?.id ?? saved.id, isNew: !app })
    } catch (error) {
      setFailure(problemText(error))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <>
      <DialogSheet.Header title={app ? 'Edit app' : 'List your app'} onClose={close} bordered />

      <DialogSheet.Body className={styles.sheet__body}>
        <form id={formId} className={styles.form} onSubmit={save} noValidate>
          <div className={styles.form__identity}>
            <label className={styles.icon} data-busy={isUploading || undefined}>
              <AppIcon name={form.name} logo={form.logo} size={72} />
              <span className={styles.icon__badge} aria-hidden="true">
                {isUploading ? <Spinner size={14} color="currentColor" /> : <ImageIcon size={14} weight="bold" />}
              </span>
              <input
                type="file"
                name="logo"
                aria-label={form.logo ? 'Change the icon' : 'Add an icon'}
                accept="image/*"
                className={styles.icon__input}
                disabled={isUploading}
                onChange={(event) => {
                  const [file] = event.target.files
                  // Picking the same picture again after an error has to count as a new pick
                  event.target.value = ''
                  if (file) upload(file)
                }}
              />
            </label>
            <TextField {...field('name')} label="Name" maxLength={APP_LIMITS.name} autoComplete="off" required className={styles.form__name} />
          </div>
          {(uploadError || errorOf('logo')) && <p className={styles.form__error}>{uploadError || errorOf('logo')}</p>}

          <TextField {...field('url')} label="Link" type="url" inputMode="url" placeholder="https://" autoComplete="url" autoCorrect="off" autoCapitalize="none" spellCheck={false} required />

          <TextField
            {...field('description')}
            label="What it does"
            multiline
            rows={3}
            maxLength={APP_LIMITS.description}
            hint={form.description.length > APP_LIMITS.description * 0.8 ? `${APP_LIMITS.description - form.description.length} characters left` : undefined}
            required
          />

          <div className={styles.form__pair}>
            <SelectField {...field('categoryId')} label="Category" placeholder="Choose one" options={categories.map(({ id, name }) => ({ value: id, label: name }))} required />
            <SelectField {...field('networkId')} label="Network" hint="Where its transactions go." options={choices.map(networkOption)} required />
          </div>

          <fieldset className={styles.shapes}>
            <legend>Shape inside Hup</legend>
            <div className={styles.shapes__row}>
              {APP_SHAPES.map(({ value, label }) => (
                <label key={value} className={styles.shapes__option}>
                  <input type="radio" name="aspectRatio" value={value} checked={form.aspectRatio === value} onChange={() => set('aspectRatio', value)} />
                  <span className={styles.shapes__stage} aria-hidden="true">
                    <span style={{ aspectRatio: value.replace(':', ' / ') }} data-tall={value.startsWith('3:') || value.startsWith('9:') || undefined} />
                  </span>
                  <span>{label}</span>
                </label>
              ))}
            </div>
            {errorOf('aspectRatio') && <p className={styles.form__error}>{errorOf('aspectRatio')}</p>}
          </fieldset>

          <TextField {...field('tags')} label="Tags (optional)" placeholder="game, nft, music" autoComplete="off" autoCapitalize="none" />
          <TextField {...field('repo')} label="Source code (optional)" type="url" inputMode="url" placeholder="https://github.com/…" autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} />

          {app && (
            <button type="button" className={styles.form__remove} onClick={askToRemove}>
              Remove this app from Hup
            </button>
          )}
        </form>
      </DialogSheet.Body>

      <DialogSheet.Footer className={styles.sheet__footer}>
        {failure && (
          <p className={styles.form__error} role="alert">
            {failure}
          </p>
        )}
        <p>
          {!app
            ? 'Free. Your app shows up right away as a link, and runs inside Hup once a reviewer has approved it.'
            : goesToReview
              ? `A new name, icon, link or network needs another review. Until then your app won’t run inside Hup${app.featuredUntil ? ' or show in Featured' : ''}.`
              : 'Your listing updates right away.'}
        </p>
        <button type="submit" form={formId} className={styles.sheet__submit} disabled={isSaving || isUploading}>
          {isSaving && <Spinner size={16} color="currentColor" />}
          {isSaving ? 'Saving' : app ? 'Save' : 'List app'}
        </button>
      </DialogSheet.Footer>
    </>
  )
}
