/* @file app/admin/launchpad/page.jsx */
'use client'

import { useCallback, useEffect, useState } from 'react'
import { useConnection } from 'wagmi'
import { getAddress, isAddress } from 'viem'
import clsx from 'clsx'
import PageTitle from '@/components/PageTitle'
import { ContentSpinner } from '@/components/Loading'
import { FACTORY_DEPLOYER, LAUNCH_CHAIN_KEYS, LAUNCH_CHAINS, SHARED } from '@/config/launchpadChains'
import { useSendTx } from '@/hooks/launchpad/useSendTx'
import { addChainRequest, create2Request, factoryRequest, readFactoryChains, readStackStatus, stackPlan, verifyChain } from '@/lib/launchpad/deploy'
import { shortAddress } from '@/lib/launchpad/format'
import { PROTOCOL_SHARE_LABEL } from '@/lib/launchpad/protocol'
import { unresolved } from '@/lib/launchpad/txJournal'
import ProtocolFeesSection from './ProtocolFeesSection'
import StockPairsSection from './StockPairsSection'
import styles from './page.module.scss'

// Placing the launch stack costs the caller their own gas and grants no authority: the library and
// the code stores holding Chainlink's token and pool can be placed by anyone. So the page shows
// every chain's status to anyone, placing needs only a connected wallet, like deploy-lsp7, and only
// the factory step needs the deployer wallet, since its CreateX address is derived from it. The
// factory's admin can only add chains for new coins; adding one is the only admin action here.
// Nothing is sent on page load.

const sameAddress = (a, b) => Boolean(a && b) && a.toLowerCase() === b.toLowerCase()

export default function LaunchpadDeployPage() {
  const { address, isConnected } = useConnection()
  const { send, pending } = useSendTx()
  // Hup reads its factory from NEXT_PUBLIC_LAUNCHPAD_FACTORY_DEPLOYER; unset, the connected wallet stands in
  const deployer = FACTORY_DEPLOYER || address || ''
  const isDeployer = sameAddress(deployer, address)
  const [recipient, setRecipient] = useState('')
  const [adminInput, setAdminInput] = useState('')
  const [status, setStatus] = useState({})
  const [factoryChains, setFactoryChains] = useState({})
  const [errors, setErrors] = useState({})
  const [loading, setLoading] = useState(false)
  const [stuck, setStuck] = useState([])

  // Both default to the deployer when left empty
  const protocolRecipient = recipient.trim() || deployer
  const recipientValid = isAddress(protocolRecipient)
  const factoryAdmin = adminInput.trim() || deployer
  const adminValid = isAddress(factoryAdmin)
  const steps = stackPlan(deployer || null)
  const factoryAt = steps.find((step) => step.id === 'factory').address

  const refresh = useCallback(async () => {
    setLoading(true)
    setStuck(unresolved())
    const results = await Promise.all(
      LAUNCH_CHAIN_KEYS.map(async (key) => {
        try {
          const placed = await readStackStatus(key, deployer || null)
          const chains = placed.factory ? await readFactoryChains(key, factoryAt) : null
          return [key, placed, chains, null]
        } catch (error) {
          return [key, null, null, error.shortMessage || error.message]
        }
      }),
    )
    setStatus(Object.fromEntries(results.map(([key, value]) => [key, value])))
    setFactoryChains(Object.fromEntries(results.map(([key, , chains]) => [key, chains])))
    setErrors(Object.fromEntries(results.map(([key, , , error]) => [key, error])))
    setLoading(false)
  }, [deployer, factoryAt])

  useEffect(() => {
    refresh()
  }, [refresh])

  const placeMissing = async (key) => {
    const network = LAUNCH_CHAINS[key]
    const chainId = network.chain.id
    setErrors((current) => ({ ...current, [key]: null }))
    try {
      await verifyChain(key)
      const placed = await readStackStatus(key, deployer)
      for (const step of steps) {
        if (placed[step.id] || step.byFactory) continue
        if (step.byDeployer && !isDeployer) throw new Error(`Only the deployer wallet can place ${step.label}. Connect it, then try again.`)
        if (step.id === 'factory') {
          if (!recipientValid) throw new Error('Enter a valid protocol fee recipient')
          if (!adminValid) throw new Error('Enter a valid factory admin')
          await send({ chainId, label: `Deploy the launch factory on ${network.name}`, ...factoryRequest(key, deployer, protocolRecipient, factoryAdmin) })
        } else {
          await send({ chainId, label: `Place ${step.label} on ${network.name}`, ...create2Request(step.initCode) })
        }
      }
    } catch (error) {
      setErrors((current) => ({ ...current, [key]: error.shortMessage || error.message }))
    }
    await refresh()
  }

  // The admin lists a launch chain the factory on `key` was placed without
  const addChain = async (key, other) => {
    const network = LAUNCH_CHAINS[key]
    setErrors((current) => ({ ...current, [key]: null }))
    try {
      await send({ chainId: network.chain.id, label: `List ${LAUNCH_CHAINS[other].name} on ${network.name}`, ...addChainRequest(factoryAt, other) })
    } catch (error) {
      setErrors((current) => ({ ...current, [key]: error.shortMessage || error.message }))
    }
    await refresh()
  }

  const busy = Boolean(pending)

  return (
    <div className={styles['launchpad-deploy']}>
      <PageTitle name="Deploy the launchpad" />
      <div className={clsx('__container', styles['launchpad-deploy__container'])} data-width="xxlarge">
        <header className={styles['launchpad-deploy__header']}>
          <div className={styles['launchpad-deploy__toolbar']}>
            <h1 className={styles['launchpad-deploy__title']}>Launch stack</h1>
            <button type="button" className={clsx(styles['launchpad-deploy__button'], styles['launchpad-deploy__button--secondary'])} disabled={busy || loading} onClick={refresh}>
              Refresh
            </button>
          </div>
          <p className={styles['launchpad-deploy__subtitle']}>
            Every contract lands at the same address on each launch chain. Place whatever is missing, one chain at a time, from the deployer wallet. Nothing the factory fixes at construction
            can change afterwards, except that its admin can add chains for new coins.
          </p>
          <dl className={styles['launchpad-deploy__facts']}>
            <div className={styles['launchpad-deploy__fact']}>
              <dt>Factory label</dt>
              <dd>
                <code>{SHARED.factoryLabel}</code>
              </dd>
            </div>
            <div className={styles['launchpad-deploy__fact']}>
              <dt>Factory</dt>
              <dd>
                <code>{deployer ? shortAddress(getAddress(steps.find((step) => step.id === 'factory').address), 6) : '—'}</code>
              </dd>
            </div>
            <div className={styles['launchpad-deploy__fact']}>
              <dt>Deployer</dt>
              <dd>
                <code>{deployer ? shortAddress(deployer) : '—'}</code>
                {!FACTORY_DEPLOYER && ' · connected wallet: set NEXT_PUBLIC_LAUNCHPAD_FACTORY_DEPLOYER to it afterwards'}
              </dd>
            </div>
            <div className={styles['launchpad-deploy__fact']}>
              <dt>You</dt>
              <dd>
                {isConnected ? (
                  <>
                    <code>{shortAddress(address)}</code>
                    {isDeployer ? ' · deployer' : ' · not the deployer: you can place everything but the factory'}
                  </>
                ) : (
                  'not connected: connect a wallet to place anything'
                )}
              </dd>
            </div>
          </dl>
          {stuck.length > 0 && (
            <p className={clsx(styles['launchpad-deploy__note'], styles['launchpad-deploy__note--warning'])}>
              {stuck.length} earlier request{stuck.length === 1 ? ' is' : 's are'} unresolved in this browser&apos;s journal ({stuck.map((entry) => entry.label).join(', ')}). Check the explorer
              before placing anything again.
            </p>
          )}
        </header>

        <div className={styles['launchpad-deploy__chains']}>
          {LAUNCH_CHAIN_KEYS.map((key) => {
            const network = LAUNCH_CHAINS[key]
            const placed = status[key]
            const missing = placed ? steps.filter((step) => !placed[step.id] && !step.byFactory) : []
            return (
              <section key={key} className={styles['launchpad-deploy__card']} style={{ '--chain-color': network.primaryColor }}>
                <div className={styles['launchpad-deploy__card-header']}>
                  <h2 className={styles['launchpad-deploy__card-title']}>
                    <img src={network.iconUrl} alt="" width={22} height={22} />
                    {network.name}
                  </h2>
                  {loading && !placed ? (
                    <ContentSpinner size={18} />
                  ) : (
                    placed && <span className={clsx(styles['launchpad-deploy__badge'], missing.length && styles['launchpad-deploy__badge--missing'])}>{missing.length ? `${missing.length} missing` : 'complete'}</span>
                  )}
                </div>

                <ul className={styles['launchpad-deploy__steps']}>
                  {steps.map((step) => (
                    <li key={step.id} className={styles['launchpad-deploy__step']}>
                      <span className={clsx(styles['launchpad-deploy__dot'], placed?.[step.id] && styles['launchpad-deploy__dot--placed'])} aria-hidden="true" />
                      <span className={styles['launchpad-deploy__step-name']}>{step.label}</span>
                      {step.address ? (
                        <a className={styles['launchpad-deploy__step-address']} href={`${network.explorer}/address/${step.address}`} target="_blank" rel="noopener noreferrer">
                          {shortAddress(step.address, 6)}
                        </a>
                      ) : (
                        <span className={styles['launchpad-deploy__step-address']}>needs a deployer</span>
                      )}
                      <span className={styles['launchpad-deploy__step-state']}>
                        {!placed ? '…' : placed[step.id] ? 'placed' : step.byFactory ? 'with the factory' : 'missing'}
                      </span>
                    </li>
                  ))}
                </ul>

                {factoryChains[key] && (
                  <div className={styles['launchpad-deploy__listing']}>
                    <p className={styles['launchpad-deploy__note']}>
                      Admin <code>{Number(factoryChains[key].admin) ? shortAddress(factoryChains[key].admin) : 'none (chains fixed)'}</code>
                      {factoryChains[key].missing.length
                        ? ` · not listing ${factoryChains[key].missing.length} launch chain${factoryChains[key].missing.length === 1 ? '' : 's'}`
                        : ' · lists every launch chain'}
                    </p>
                    {factoryChains[key].missing.map((other) => (
                      <button
                        key={other}
                        type="button"
                        className={clsx(styles['launchpad-deploy__button'], styles['launchpad-deploy__button--secondary'])}
                        disabled={busy || !sameAddress(address, factoryChains[key].admin)}
                        onClick={() => addChain(key, other)}
                      >
                        List {LAUNCH_CHAINS[other].shortName}
                      </button>
                    ))}
                  </div>
                )}

                {errors[key] && <p className={clsx(styles['launchpad-deploy__note'], styles['launchpad-deploy__note--error'])}>{errors[key]}</p>}

                <div className={clsx(styles['launchpad-deploy__actions'], styles['launchpad-deploy__actions--end'])}>
                  <button type="button" className={styles['launchpad-deploy__button']} disabled={busy || !isConnected || !placed || !missing.length || !deployer} onClick={() => placeMissing(key)}>
                    {pending?.endsWith(network.name) ? pending : `Place missing on ${network.name}`}
                  </button>
                </div>
              </section>
            )
          })}
        </div>

        {deployer && <ProtocolFeesSection factory={factoryAt} placed={status} />}

        <div className={styles['launchpad-deploy__settings']}>
          <section className={styles['launchpad-deploy__card']}>
            <div className={styles['launchpad-deploy__card-header']}>
              <h2 className={styles['launchpad-deploy__card-title']}>Factory settings</h2>
            </div>
            <label className={styles['launchpad-deploy__field']}>
              <span className={styles['launchpad-deploy__label']}>Protocol fee recipient · empty = the deployer</span>
              <input
                className={clsx(styles['launchpad-deploy__input'], !recipientValid && styles['launchpad-deploy__input--invalid'])}
                value={recipient}
                onChange={(event) => setRecipient(event.target.value)}
                placeholder={deployer || '0x…'}
                spellCheck={false}
                autoComplete="off"
              />
            </label>
            <label className={styles['launchpad-deploy__field']}>
              <span className={styles['launchpad-deploy__label']}>Factory admin · empty = the deployer</span>
              <input
                className={clsx(styles['launchpad-deploy__input'], !adminValid && styles['launchpad-deploy__input--invalid'])}
                value={adminInput}
                onChange={(event) => setAdminInput(event.target.value)}
                placeholder={deployer || '0x…'}
                spellCheck={false}
                autoComplete="off"
              />
            </label>
            <p className={styles['launchpad-deploy__note']}>
              The admin can add chains new coins may list, and nothing else: coins already launched keep their chains. It hands the role on in two steps, and can renounce it to fix the
              chain list for good. Use a multisig on a mainnet.
            </p>
            <p className={styles['launchpad-deploy__note']}>
              Claims the protocol&apos;s {PROTOCOL_SHARE_LABEL} of every trading fee from each chain&apos;s locker. Only the current recipient can hand it on later (the locker&apos;s transferProtocolRecipient, once
              per chain), so a lost key strands it: use a multisig on a mainnet. The recipient does not change the factory&apos;s address.
            </p>
            <p className={styles['launchpad-deploy__note']}>
              Before anything is placed, the chain&apos;s configuration is checked onchain: code at every Chainlink and Uniswap address, the v4 periphery bound to its PoolManager, and a CCIP lane to every
              other launch chain.
            </p>
          </section>

          <StockPairsSection />
        </div>
      </div>
    </div>
  )
}
