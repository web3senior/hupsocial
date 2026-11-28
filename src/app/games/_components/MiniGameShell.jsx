'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import useSWR from 'swr'
import clsx from 'clsx'
import { useChainId, useConnection, useSignMessage } from 'wagmi'
import { Rise } from 'cube-motion/react'
import { ArrowCounterClockwiseIcon, PlayIcon, TrophyIcon } from '@phosphor-icons/react'
import PageTitle from '@/components/PageTitle'
import Profile from '@/components/Profile'
import { ContentSpinner, Spinner } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import { useChatToken } from '@/hooks/useChatToken'
import { ensureChatSession } from '@/lib/chatApi'
import { openConnect } from '@/lib/connectDialog'
import styles from './MiniGameShell.module.scss'

const number = new Intl.NumberFormat()
const isCancel = (error) => error?.code === 4001 || error?.name === 'UserRejectedRequestError'

const request = async (url, { token, body } = {}) => {
  const response = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok || !data.success) throw new Error(data.error || 'Something went wrong')
  return data
}

/** A time bar that drains left to right; `fraction` is 0 to 1. */
export const TimeBar = ({ fraction, warn = 0.2 }) => (
  <div className={clsx(styles.timebar, fraction <= warn && styles['timebar--warn'])} role="progressbar" aria-label="Time left" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction * 100)}>
    <span className={styles.timebar__fill} style={{ '--fill': Math.max(0, Math.min(1, fraction)) }} />
  </div>
)

/** The top of a mini game's board, with the reader's own place under it. */
const Board = ({ board, address }) => {
  if (!board) return <ContentSpinner />
  if (board.top.length === 0) return <p className={styles.board__empty}>No scores yet. Be the first on the board.</p>
  return (
    <>
      <ol className={styles.board__list}>
        {board.top.map((row, index) => (
          <li key={row.address} className={clsx(styles.board__row, address && row.address === address.toLowerCase() && styles['board__row--me'])}>
            <span className={styles.board__rank}>{index + 1}</span>
            <Profile creator={row.address} variant="fullWithoutTime" size={28} className={styles.board__profile} />
            <span className={styles.board__score}>{number.format(row.best)}</span>
          </li>
        ))}
      </ol>
      {board.me && board.me.rank > board.top.length ? (
        <p className={styles.board__me}>
          You are #{number.format(board.me.rank)} with {number.format(board.me.best)}
        </p>
      ) : null}
    </>
  )
}

/**
 * Everything a mini game shares: the intro, a timed run the server can check, the score screen,
 * saving to the board (sign in after the run is fine) and the leaderboard. The game itself is the
 * `Board` component: it gets `onEnd(score)` and calls it once when the run is over.
 *
 * @param {{game: {id: string, name: string, tagline: string}, rules: import('react').ReactNode, unit?: string, Board: import('react').ComponentType<{onEnd: (score: number) => void}>}} props
 */
export default function MiniGameShell({ game, rules, unit = 'points', Board: Game }) {
  const { address } = useConnection()
  const chainId = useChainId()
  const { signMessageAsync } = useSignMessage()
  const token = useChatToken(address)
  const [phase, setPhase] = useState('ready')
  const [round, setRound] = useState(0)
  const [final, setFinal] = useState(null)
  const [result, setResult] = useState(null)
  const [isSaving, setIsSaving] = useState(false)
  const runRef = useRef(null)

  const boardKey = [`/api/v1/games/${game.id}/scores`, token]
  const { data: board, mutate: refreshBoard } = useSWR(boardKey, ([url, bearer]) => request(url, { token: bearer }), { refreshInterval: phase === 'playing' ? 0 : 20000 })

  const play = () => {
    // Started alongside the first frame; a run that failed to start is still played, just not saved
    runRef.current = request(`/api/v1/games/${game.id}/runs`, { body: {} })
      .then((data) => data.runId)
      .catch(() => null)
    setFinal(null)
    setResult(null)
    setRound((value) => value + 1)
    setPhase('playing')
  }

  const submit = useCallback(
    async (score, bearer) => {
      const runId = await runRef.current
      if (!runId) {
        setResult({ error: 'This run could not be timed, so it is not on the board.' })
        return
      }
      try {
        const data = await request(`/api/v1/games/${game.id}/runs/${runId}`, { token: bearer, body: { score } })
        setResult(data)
        if (data.claimed) refreshBoard()
      } catch (error) {
        setResult({ error: error.message })
      }
    },
    [game.id, refreshBoard],
  )

  const onEnd = useCallback(
    (score) => {
      setFinal(score)
      setPhase('over')
      submit(score, token)
    },
    [submit, token],
  )

  // Escape a run in progress the way a player expects: nothing is lost but the run itself
  useEffect(() => {
    if (phase !== 'playing') return
    const leave = (event) => {
      if (event.key === 'Escape') setPhase('ready')
    }
    window.addEventListener('keydown', leave)
    return () => window.removeEventListener('keydown', leave)
  }, [phase])

  const save = async () => {
    if (!address) {
      if (!openConnect()) toast('Connect a wallet to save your score', 'error')
      return
    }
    setIsSaving(true)
    try {
      const bearer = await ensureChatSession(address, signMessageAsync, chainId, 'games')
      await submit(final, bearer)
    } catch (error) {
      if (!isCancel(error)) toast(error?.message || 'Could not sign in', 'error')
    } finally {
      setIsSaving(false)
    }
  }

  const best = board?.me?.best ?? null
  const isNewBest = result?.claimed && result.best === final && final > 0

  return (
    <>
      <PageTitle name={game.name} backHref="/games" backLabel="Games" />
      <div className={clsx('__container', styles.page)} data-width="large">
        <section className={styles.stage} aria-label={game.name}>
          {phase === 'playing' ? (
            <div key={round} className={styles.stage__game}>
              <Game onEnd={onEnd} />
            </div>
          ) : (
            <Rise targets="children" className={styles.card}>
              {phase === 'ready' ? (
                <>
                  <p className={styles.card__eyebrow}>Mini game</p>
                  <h1 className={styles.card__title}>{game.name}</h1>
                  <p className={styles.card__lead}>{game.tagline}</p>
                  <div className={styles.card__rules}>{rules}</div>
                  {best !== null ? <p className={styles.card__best}>Your best: {number.format(best)}</p> : null}
                </>
              ) : (
                <>
                  <p className={styles.card__eyebrow}>{isNewBest ? 'New best' : 'Time’s up'}</p>
                  <p className={styles.card__score}>{number.format(final ?? 0)}</p>
                  <p className={styles.card__unit}>{unit}</p>
                  {!result ? (
                    <Spinner size={20} label="Saving" />
                  ) : result.error ? (
                    <p className={styles.card__note}>{result.error}</p>
                  ) : result.claimed ? (
                    <p className={styles.card__note}>
                      Saved. You are #{number.format(result.rank)} with your best of {number.format(result.best)}.
                    </p>
                  ) : (
                    <button type="button" className={styles.card__save} onClick={save} disabled={isSaving}>
                      {isSaving ? <Spinner size={16} label="Signing in" /> : <TrophyIcon size={16} weight="bold" aria-hidden="true" />}
                      {address ? 'Sign in to save this score' : 'Connect to save this score'}
                    </button>
                  )}
                </>
              )}
              <button type="button" className={styles.card__play} onClick={play} autoFocus={phase === 'over'}>
                {phase === 'over' ? <ArrowCounterClockwiseIcon size={18} weight="bold" aria-hidden="true" /> : <PlayIcon size={18} weight="fill" aria-hidden="true" />}
                {phase === 'over' ? 'Play again' : 'Play'}
              </button>
            </Rise>
          )}
        </section>

        <aside className={styles.board} aria-labelledby={`${game.id}-board`}>
          <h2 id={`${game.id}-board`} className={styles.board__title}>
            <TrophyIcon size={18} weight="bold" aria-hidden="true" />
            Leaderboard
            {board?.players ? <span className={styles.board__count}>{number.format(board.players)} {board.players === 1 ? 'player' : 'players'}</span> : null}
          </h2>
          <Board board={board} address={address} />
        </aside>
      </div>
    </>
  )
}
