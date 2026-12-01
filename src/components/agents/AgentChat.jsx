'use client'

import Link from 'next/link'

import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import { useConnection } from 'wagmi'
import { ArrowRightIcon, ArrowUpIcon, ChatCircleDotsIcon, CheckIcon, GifIcon, ListChecksIcon, PaperclipIcon, PencilSimpleIcon, PlusIcon, TrashIcon, XIcon } from '@phosphor-icons/react'
import { AgentContentSpinner, ContentSpinner, ThinkingOrb } from '@/components/Loading'
import { toast } from '@/components/NextToast'
import NativeDialog from '@/components/ui/NativeDialog'
import { config } from '@/config/wagmi'
import { onboardingChainId } from '@/config/gasless'
import { renderMarkdown } from '@/lib/markdown'
import { carryOutProposal, deleteAgentSession, fetchAgent, resolveAgentProposal, streamAgentChat } from '@/lib/agentWallet'
import { findStarter } from '@/config/islandDecor'
import { PLOT_RADIUS } from '@/config/islandPlots'
import { AGENT_POST_MAX } from '@/lib/hostedAgentMessages'
import useSWR from 'swr'
import { formatEther, parseEther } from 'viem'
import { EDITABLE_PROPOSAL_KINDS, PROPOSAL_FILE_MAX, PROPOSAL_FILE_MAX_BYTES, proposalFileType, readBridge, readLaunch, readTrade, withLaunchImage } from '@/lib/agentProposalContent'
import PicturePicker from '@/app/launchpad/launch/_components/PicturePicker'
import { LAUNCH_CHAINS, launchChainById } from '@/config/launchpadChains'
import { quoteCcipFee, quoteSwap } from '@/lib/launchpad/market'
import { chainsOf, CREATOR_SHARE_LABEL, deserializeParams, launchWindowOf, poolKey, SUPPLY_LABEL } from '@/lib/launchpad/protocol'
import { uploadFileToIPFS } from '@/lib/ipfs'
import { resolveIPFSUrl } from '@/lib/storageHelper'
import MediaGallery from '@/components/Gallery'
import GifPicker from '@/components/GifPicker'
import styles from './AgentChat.module.scss'

const isCancel = (error) => error?.code === 4001 || error?.name === 'UserRejectedRequestError'

const now = () => new Date().toISOString()

const sessionDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const sessionTime = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' })
const sessionDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })

// The history list's short stamp: the time for today's chats, the day for older ones
const sessionStamp = (value) => {
  const date = new Date(value)
  return date.toDateString() === new Date().toDateString() ? sessionTime.format(date) : sessionDay.format(date)
}

// Starters for an empty chat. A tap puts the words in the box rather than sending them, so the
// owner can change them first and nothing spends credits by accident
const STARTERS = ['Draft a short post introducing yourself', 'What can you do for me?', 'What is in your wallet right now?', 'Suggest a daily task for yourself']

// How close to the end of the log still counts as reading the latest message
const STICK_DISTANCE = 96

// The chat route's own limit on one message (api/v1/agents/hosted/[address]/chat)
const MESSAGE_MAX = 2000

const uploadPercent = new Intl.NumberFormat(undefined, { style: 'percent' })

/**
 * A conversation with one hosted agent. The agent answers from the server; when it wants to post,
 * edit or remove one of its posts it drafts that, shown here as a card in the conversation. Drafts
 * are stored with the agent, so a reload keeps them and the agent knows which are still waiting.
 * Approving signs with the agent's key in this tab (opening Key Vault v2 if needed). New posts go
 * to Hup's onboarding chain (LUKSO while it is sponsored) — the agent signs for itself, so the
 * owner's wallet network plays no part — and edits and removals go to the post's own network.
 */
const CARD_COPY = {
  post: { label: 'Proposed post · labeled as AI', approve: 'Approve and post', done: 'Posted', success: 'posted' },
  edit: { label: 'Edit to one of its posts', approve: 'Approve edit', done: 'Edited', success: 'edited its post' },
  delete: { label: 'Remove one of its posts', approve: 'Approve removal', done: 'Removed', success: 'removed its post' },
  reply: { label: 'Reply · labeled as AI', approve: 'Approve reply', done: 'Replied', success: 'replied' },
  like: { label: 'Like a post', approve: 'Approve like', done: 'Liked', success: 'liked the post' },
  tip: { label: 'Tip from its wallet', approve: 'Approve tip', done: 'Tipped', success: 'sent the tip' },
  transfer: { label: 'Send from its wallet', approve: 'Approve transfer', done: 'Sent', success: 'sent the transfer' },
  profile: { label: 'Change its profile', approve: 'Approve change', done: 'Updated', success: 'updated its profile' },
  trade: { label: 'Trade from its wallet', approve: 'Approve trade', done: 'Traded', success: 'made the trade' },
  bridge: { label: 'Bridge between its wallets', approve: 'Approve bridge', done: 'Sent over CCIP', success: 'sent the coins over CCIP' },
  launch: { label: 'Launch a coin from its wallet', approve: 'Approve launch', done: 'Launched', success: 'launched the coin' },
  island: { label: 'Decorate your mini island on Hup Island', approve: 'Approve and sign', done: 'Saved', success: 'decorated your island' },
}

const tradeAmount = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 6 })
const formatTradeAmount = (value) => tradeAmount.format(Number(value))

// A profile card stores the change and the profile before it as JSON: { name?, description? }
const readProfile = (value) => {
  try {
    return JSON.parse(value) ?? {}
  } catch {
    return {}
  }
}

// Cards whose words the owner may change before approving; the rest act on fixed targets
const EDITABLE_KINDS = EDITABLE_PROPOSAL_KINDS

// A tip or transfer names its network by id; the card shows its coin and name
const chainOf = (networkId) => config.chains.find((item) => item.id === Number(networkId)) ?? null

export default function AgentChat({ token, agent, initialSession = null }) {
  // The owner: a new post goes out as their Universal Profile when the agent controls it (lib/lsp6.js)
  const { address: owner } = useConnection()
  const chainId = onboardingChainId()
  const chain = config.chains.find((item) => item.id === chainId)

  const [messages, setMessages] = useState(null)
  const [proposals, setProposals] = useState([])
  const [draft, setDraft] = useState('')
  const [status, setStatus] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  const logRef = useRef(null)
  const inputRef = useRef(null)
  // Whether the log follows new messages: true until the owner scrolls up to read back
  const stickRef = useRef(true)

  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    input.style.height = 'auto'
    input.style.height = `${input.scrollHeight}px`
  }, [draft])

  // Which session to open: a number, null for the latest chat, or 'new' for a fresh one
  const [requested, setRequested] = useState(initialSession)
  // The open session (null until a fresh chat's first message creates it) and the recent ones
  const [session, setSession] = useState(null)
  const [sessions, setSessions] = useState([])

  useEffect(() => {
    // A fresh chat is set up by newChat itself; there is nothing to load
    if (requested === 'new') return
    let live = true
    fetchAgent(token, agent.address, requested)
      .then((data) => {
        if (!live) return
        stickRef.current = true
        setMessages(data.messages)
        setProposals(data.proposals ?? [])
        setSession(data.session)
        setSessions(data.sessions ?? [])
      })
      .catch((error) => {
        if (!live) return
        setMessages([])
        toast(error.message, 'error')
      })
    return () => {
      live = false
    }
  }, [token, agent.address, requested])

  const newChat = () => {
    setRequested('new')
    setSession(null)
    setMessages([])
    setProposals([])
    setDraft('')
  }

  const pickSession = (value) => {
    if (value === 'new') newChat()
    else setRequested(Number(value))
  }

  const deleteRef = useRef(null)
  const [isDeleting, setIsDeleting] = useState(false)
  // The chat the delete dialog is about: the open one, or any row in the history list
  const [deleteTarget, setDeleteTarget] = useState(null)

  const askDelete = (target) => {
    setDeleteTarget(target)
    deleteRef.current?.open()
  }

  // The chat goes; when it was the open one, the next most recent opens in its place, or a fresh chat
  const deleteSession = async () => {
    if (!deleteTarget) return
    setIsDeleting(true)
    try {
      await deleteAgentSession(token, agent.address, deleteTarget.id)
      const remaining = sessions.filter((item) => item.id !== deleteTarget.id)
      setSessions(remaining)
      if (session?.id === deleteTarget.id) {
        if (remaining.length) setRequested(remaining[0].id)
        else newChat()
      }
      deleteRef.current?.close()
      toast('Chat deleted', 'success')
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setIsDeleting(false)
    }
  }

  // Scrolls the log alone. scrollIntoView would also scroll the page around it, pulling the
  // phone's screen along with every streamed word
  useEffect(() => {
    const log = logRef.current
    if (log && stickRef.current) log.scrollTop = log.scrollHeight
  }, [messages, proposals, isBusy, status])

  const onLogScroll = () => {
    const log = logRef.current
    if (log) stickRef.current = log.scrollHeight - log.scrollTop - log.clientHeight < STICK_DISTANCE
  }

  // As in the chat room: Enter sends and Shift+Enter breaks the line. A touch keyboard's Enter
  // stays a new line, since the send button is right there and there is no Shift to reach for
  const onInputKeyDown = (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    if (window.matchMedia('(pointer: coarse)').matches) return
    event.preventDefault()
    event.currentTarget.form?.requestSubmit()
  }

  const pickStarter = (text) => {
    setDraft(text)
    inputRef.current?.focus()
  }

  // The agent reads words only, so every tool adds words: a file or a GIF becomes its link. Each piece starts on its own word and the draft keeps the route's limit
  const appendToDraft = (piece, separator = ' ') => {
    setDraft((current) => (current && !/\s$/.test(current) ? `${current}${separator}${piece}` : `${current}${piece}`).slice(0, MESSAGE_MAX))
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  const gifPickerRef = useRef(null)
  const fileInputRef = useRef(null)
  const uploadRef = useRef(null)
  // null while idle; the upload's progress, 0 to 1, while a file goes to IPFS
  const [uploadProgress, setUploadProgress] = useState(null)
  const isUploading = uploadProgress !== null
  useEffect(() => () => uploadRef.current?.abort(), [])

  const attachFiles = async (event) => {
    const files = Array.from(event.target.files ?? [])
    // The same file picked twice in a row still has to fire a change
    event.target.value = ''
    if (!files.length || isUploading) return
    if (files.some((file) => !file.size || file.size > PROPOSAL_FILE_MAX_BYTES)) {
      toast('Choose non-empty files up to 10 MB', 'error')
      return
    }
    const controller = new AbortController()
    uploadRef.current = controller
    try {
      for (const [index, file] of files.entries()) {
        setUploadProgress(index / files.length)
        const cid = await uploadFileToIPFS(file, {
          address: owner,
          signal: controller.signal,
          onProgress: (fraction) => setUploadProgress((index + fraction) / files.length),
        })
        if (controller.signal.aborted) return
        appendToDraft(`${file.name}: ${resolveIPFSUrl(cid) ?? cid}`, '\n')
      }
    } catch (error) {
      if (!controller.signal.aborted) toast(error.message || 'The file could not be uploaded', 'error')
    } finally {
      if (!controller.signal.aborted) setUploadProgress(null)
      uploadRef.current = null
    }
  }

  const send = async (event) => {
    event.preventDefault()
    const text = draft.trim()
    if (!text || isBusy || isUploading) return

    setDraft('')
    setIsBusy(true)
    setStatus('')
    stickRef.current = true
    const sentAt = now()
    setMessages((current) => [...(current ?? []), { role: 'user', content: text, createdAt: sentAt }, { role: 'assistant', content: '', createdAt: sentAt }])

    const appendToReply = (piece) =>
      setMessages((current) => {
        const next = [...current]
        next[next.length - 1] = { ...next.at(-1), content: next.at(-1).content + piece }
        return next
      })

    try {
      await streamAgentChat(token, agent.address, text, {
        sessionId: session?.id ?? null,
        // A fresh chat learns its id from the first event and joins the list
        onSession: (id) => {
          if (session?.id === id) return
          const opened = { id, kind: 'chat', title: text.replace(/\s+/g, ' ').slice(0, 80), updatedAt: now() }
          setSession(opened)
          setSessions((current) => [opened, ...current.filter((item) => item.id !== id)])
        },
        onDelta: (piece) => {
          setStatus('')
          appendToReply(piece)
        },
        onStatus: setStatus,
        // Stamped with this tab's clock so it lands after the reply it came with, whatever the server's says
        onProposal: (proposal) => setProposals((current) => [...current, { ...proposal, createdAt: now() }]),
      })
    } catch (error) {
      // An empty reply bubble says nothing; replace it with what went wrong
      setMessages((current) => (current.at(-1)?.content ? current : current.slice(0, -1)))
      toast(error.message, 'error')
    } finally {
      setIsBusy(false)
      setStatus('')
    }
  }

  const setProposalStatus = (id, nextStatus, extra = {}) =>
    setProposals((current) => current.map((proposal) => (proposal.id === id ? { ...proposal, status: nextStatus, ...extra } : proposal)))

  const discard = async (proposal) => {
    setProposalStatus(proposal.id, 'discarded')
    try {
      await resolveAgentProposal(token, agent.address, proposal.id, { status: 'discarded' })
    } catch (error) {
      setProposalStatus(proposal.id, 'pending')
      toast(error.message, 'error')
    }
  }

  const saveProposal = async (proposal, changes) => {
    await resolveAgentProposal(token, agent.address, proposal.id, { status: 'pending', ...changes })
    setProposalStatus(proposal.id, 'pending', changes)
    toast('Draft updated', 'success')
  }

  // A launch card's picture: the owner sets, replaces or removes it before approving. Saved at
  // once, so the card that gets approved is the card on screen
  const saveLaunchImage = async (proposal, imageUrl) => {
    const text = withLaunchImage(proposal.text, imageUrl || null)
    if (!text) {
      toast('That picture cannot be used', 'error')
      return
    }
    try {
      await resolveAgentProposal(token, agent.address, proposal.id, { status: 'pending', image: imageUrl || null })
      setProposalStatus(proposal.id, 'pending', { text })
    } catch (error) {
      toast(error.message || 'The picture could not be saved', 'error')
    }
  }

  const approve = async (proposal, changes = null) => {
    if (!chain) {
      toast('Agent posting is not set up on this deployment', 'error')
      return
    }
    const toCarryOut = changes ? { ...proposal, ...changes } : proposal
    setProposalStatus(proposal.id, 'publishing')
    let result
    try {
      if (changes) {
        await resolveAgentProposal(token, agent.address, proposal.id, { status: 'pending', ...changes })
        setProposalStatus(proposal.id, 'publishing', changes)
      }
      result = await carryOutProposal({ agent, proposal: toCarryOut, chain, owner })
    } catch (error) {
      setProposalStatus(proposal.id, 'pending')
      if (!isCancel(error)) toast(error.message, 'error')
      return
    }

    setProposalStatus(proposal.id, 'published', { txHash: result.txHash, text: toCarryOut.text, attachments: toCarryOut.attachments ?? [] })
    toast(`${agent.name} ${CARD_COPY[proposal.kind ?? 'post'].success}`, 'success')
    // Done onchain either way; a failed record only means the card may show as pending after a reload
    resolveAgentProposal(token, agent.address, proposal.id, { status: 'published', ...result, ...(changes ?? {}) }).catch(() => {})
  }

  // Messages and drafts in the order they happened. Sort is stable, so a reply and the draft it
  // made keep their order when their times tie.
  const timeline = [
    ...(messages ?? []).map((message, index) => ({ kind: 'message', key: `m${index}`, at: message.createdAt ?? '', ...message })),
    ...proposals.map((proposal) => ({ kind: 'proposal', key: `p${proposal.id}`, at: proposal.createdAt ?? '', proposal })),
  ].sort((left, right) => left.at.localeCompare(right.at))

  return (
    <div className={styles.chat}>
      {/* Wide screens: every recent chat in a column on the left. Phones use the picker row instead */}
      <aside className={styles.chat__history} aria-label={`${agent.name} chats`}>
        <button type="button" className={styles.chat__historyNew} onClick={newChat} disabled={isBusy || !session}>
          <PlusIcon size={16} aria-hidden="true" /> New chat
        </button>
        <ul className={styles.chat__historyList}>
          {!session && (
            <li>
              <span className={clsx(styles.chat__historyItem, styles['chat__historyItem--active'])} aria-current="true">
                <span className={styles.chat__historyTitle}>New conversation</span>
              </span>
            </li>
          )}
          {sessions.map((item) => {
            const isActive = session?.id === item.id
            return (
              <li key={item.id} className={styles.chat__historyRow}>
                <button
                  type="button"
                  className={clsx(styles.chat__historyItem, isActive && styles['chat__historyItem--active'])}
                  onClick={() => pickSession(item.id)}
                  disabled={isBusy}
                  aria-current={isActive ? 'true' : undefined}
                  title={`${item.title || 'Untitled chat'} · ${sessionDate.format(new Date(item.updatedAt))}`}
                >
                  {item.kind === 'task' && <ListChecksIcon size={14} className={styles.chat__historyKind} aria-label="Task run" />}
                  <span className={styles.chat__historyTitle}>{item.title || 'Untitled chat'}</span>
                  <span className={styles.chat__historyTime}>{sessionStamp(item.updatedAt)}</span>
                </button>
                <button
                  type="button"
                  className={styles.chat__historyDelete}
                  onClick={() => askDelete(item)}
                  disabled={isBusy}
                  aria-label={`Delete ${item.title || 'Untitled chat'}`}
                  title="Delete this chat"
                >
                  <TrashIcon size={14} />
                </button>
              </li>
            )
          })}
        </ul>
      </aside>

      <div className={styles.chat__main}>
        <div className={styles.chat__sessions}>
          <select
            className={styles.chat__sessionPicker}
            value={session?.id ?? 'new'}
            onChange={(e) => pickSession(e.target.value)}
            disabled={isBusy}
            aria-label="Conversation"
          >
            {!session && <option value="new">New conversation</option>}
            {sessions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.kind === 'task' ? '▶ ' : ''}
                {item.title || 'Untitled chat'} · {sessionDate.format(new Date(item.updatedAt))}
              </option>
            ))}
          </select>
          <button type="button" className={styles.chat__tool} onClick={newChat} disabled={isBusy || !session} aria-label="New chat" title="New chat">
            <PlusIcon size={16} />
            <span className={styles.chat__toolLabel}>New chat</span>
          </button>
          <button
            type="button"
            className={clsx(styles.chat__tool, styles['chat__tool--danger'])}
            onClick={() => askDelete(session)}
            disabled={isBusy || !session}
            aria-label="Delete this chat"
            title="Delete this chat"
          >
            <TrashIcon size={16} />
          </button>
        </div>

        <NativeDialog ref={deleteRef} className={styles.dialog} aria-label="Delete this chat" onCancel={(event) => isDeleting && event.preventDefault()}>
          <h3 className={styles.dialog__title}>Delete this chat?</h3>
          <p className={styles.dialog__text}>
            {deleteTarget?.title || 'Untitled chat'} and its drafts are removed from Hup. Posts {agent.name} already made stay onchain, and
            what it remembers or keeps in its workspace stays too.
          </p>
          <div className={styles.dialog__actions}>
            <button type="button" className={styles.dialog__cancel} onClick={() => deleteRef.current?.close()} disabled={isDeleting}>
              Keep it
            </button>
            <button type="button" className={styles.dialog__delete} onClick={deleteSession} disabled={isDeleting}>
              {isDeleting ? 'Deleting…' : 'Delete chat'}
            </button>
          </div>
        </NativeDialog>

        <div ref={logRef} className={styles.chat__log} onScroll={onLogScroll} aria-busy={isBusy}>
          {messages === null && <ContentSpinner />}
          {messages?.length === 0 && (
            <div className={styles.chat__empty}>
              <span className={styles.chat__emptyIcon}>
                <ChatCircleDotsIcon size={22} weight="duotone" aria-hidden="true" />
              </span>
              <strong className={styles.chat__emptyTitle}>Say hello to {agent.name}</strong>
              <p className={styles.chat__emptyText}>Ask it to draft a post, check its wallet or plan a task. Nothing goes live until you approve it.</p>
              <div className={styles.chat__starters}>
                {STARTERS.map((text) => (
                  <button key={text} type="button" className={styles.chat__starter} onClick={() => pickStarter(text)}>
                    {text}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages !== null &&
            timeline.map((item) =>
              item.kind === 'proposal' ? (
                <ProposalCard key={item.key} proposal={item.proposal} onApprove={approve} onDiscard={discard} onSave={saveProposal} onImage={saveLaunchImage} uploadAddress={owner} />
              ) : item.content ? (
                <div key={item.key} className={clsx(styles.chat__message, styles[`chat__message--${item.role}`])}>
                  {item.role === 'assistant' ? (
                    <div className={styles.chat__markdown} dangerouslySetInnerHTML={{ __html: renderMarkdown(item.content, { linkPostPaths: true }) }} />
                  ) : (
                    item.content
                  )}
                </div>
              ) : null,
            )}

          {isBusy && (
            <div className={styles.chat__status} role="status">
              <ThinkingOrb size={18} /> {status || `${agent.name} is thinking…`}
            </div>
          )}
        </div>

        {/* Laid out as the chat room's composer: the words on top, the tools and Send under them.
            The bottom nav steps aside while the box has focus (Footer.module.scss), so nothing
            covers the tools row with the keyboard up */}
        <form className={styles.chat__composer} onSubmit={send} data-hide-bottom-nav="">
          <div className={styles.chat__field}>
            <textarea
              ref={inputRef}
              className={styles.chat__input}
              rows={1}
              aria-label={`Message ${agent.name}`}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onInputKeyDown}
              placeholder={session?.kind === 'task' ? `Reply to ${agent.name} about this task run` : `Message ${agent.name}…`}
              maxLength={MESSAGE_MAX}
            />
            <div className={styles.chat__tools}>
              <button
                type="button"
                className={styles.chat__tool}
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                title="Attach"
                aria-label="Attach a file as a link"
              >
                <PaperclipIcon size={20} />
              </button>
              <input ref={fileInputRef} type="file" multiple hidden onChange={attachFiles} />
              <button type="button" className={styles.chat__tool} onClick={() => gifPickerRef.current?.open()} title="GIF" aria-label="Add a GIF">
                <GifIcon size={20} />
              </button>
              {isUploading && (
                <span className={styles.chat__upload} role="status">
                  <AgentContentSpinner size={14} /> Uploading {uploadPercent.format(uploadProgress)}
                </span>
              )}
              <button
                type="submit"
                className={clsx(styles.chat__send, draft.trim() && !isBusy && styles['chat__send--ready'])}
                disabled={isBusy || isUploading || !draft.trim()}
                aria-label="Send message"
                title="Send"
              >
                <ArrowUpIcon size={18} weight="bold" />
              </button>
            </div>
          </div>
        </form>
      </div>

      <GifPicker ref={gifPickerRef} onSelect={(gif) => gif?.full?.url && appendToDraft(gif.full.url)} />
    </div>
  )
}

/**
 * What a trade card will do, with the coin's address so the owner checks what is being traded, and
 * while the card waits, what it would give at the price right now. The trade reads the price again
 * when it is approved.
 */
function TradeDetails({ proposal, live }) {
  const trade = readTrade(proposal.text)
  const network = launchChainById(proposal.networkId)
  const ready = Boolean(trade && network && proposal.recipient && proposal.amount)
  const { data: estimate } = useSWR(
    ready && live ? ['agent-trade-quote', proposal.id] : null,
    async () => (await quoteSwap(network.key, proposal.recipient, trade.side === 'buy', parseEther(proposal.amount), poolKey(proposal.recipient))).amountOut,
    { refreshInterval: 20_000, shouldRetryOnError: false },
  )
  if (!ready) return <p className={styles.proposal__amount}>This trade could not be read.</p>

  const buy = trade.side === 'buy'
  const coinSymbol = network.chain.nativeCurrency.symbol
  const [spends, gets] = buy ? [coinSymbol, trade.symbol] : [trade.symbol, coinSymbol]
  return (
    <p className={styles.proposal__amount}>
      {buy ? 'Buy' : 'Sell'} <strong>{trade.name} ({trade.symbol})</strong> on {network.name}: spends{' '}
      <strong>
        {formatTradeAmount(proposal.amount)} {spends}
      </strong>
      {estimate !== undefined && ` for about ${formatTradeAmount(formatEther(estimate))} ${gets} at the price right now`}
      <code className={styles.proposal__address}>{proposal.recipient}</code>
    </p>
  )
}

/**
 * What a bridge card will do: which coin, how much, from where to where and how long it takes,
 * with the coin's address and, while the card waits, what CCIP charges right now. The coins go to
 * the agent's own wallet on the other network; the fee is read again at approval.
 */
function BridgeDetails({ proposal, live }) {
  const bridge = readBridge(proposal.text)
  const from = launchChainById(proposal.networkId)
  const to = bridge ? launchChainById(bridge.to) : null
  const ready = Boolean(bridge && from && to && proposal.recipient && proposal.amount)
  const { data: fee } = useSWR(
    ready && live ? ['agent-bridge-fee', proposal.id] : null,
    // The fee does not depend on who receives; the coin's own address stands in for the estimate
    async () => (await quoteCcipFee(from.key, to.key, proposal.recipient, proposal.recipient, parseEther(proposal.amount), { fast: bridge.fast })).fee,
    { refreshInterval: 60_000, shouldRetryOnError: false },
  )
  if (!ready) return <p className={styles.proposal__amount}>This bridge could not be read.</p>

  const minutes = bridge.fast ? from.transferMinutes?.fast : from.transferMinutes?.finality
  return (
    <p className={styles.proposal__amount}>
      Move{' '}
      <strong>
        {formatTradeAmount(proposal.amount)} {bridge.symbol}
      </strong>{' '}
      ({bridge.name}) from {from.name} to its own wallet on <strong>{to.name}</strong>, over Chainlink CCIP
      {minutes && `, about ${minutes} minutes${bridge.fast ? ' (fast)' : ''}`}
      {fee !== undefined && `. CCIP fee right now: about ${formatTradeAmount(formatEther(fee))} ${from.chain.nativeCurrency.symbol}`}
      <code className={styles.proposal__address}>{proposal.recipient}</code>
    </p>
  )
}

/**
 * What a launch card will do: the coin's name and ticker, the networks it launches on, what its
 * wallet buys as each market opens, who earns the creator's fees and how long the draft stays
 * launchable, with the address the coin will have. Once launched it links to the coin's page.
 */
function LaunchDetails({ proposal, onImage }) {
  const launch = readLaunch(proposal.text)
  let params = null
  try {
    params = launch && deserializeParams(launch.params)
  } catch {
    params = null
  }
  const keys = params ? chainsOf(params) : []
  if (!params || keys.length === 0 || !proposal.recipient) return <p className={styles.proposal__amount}>This launch could not be read.</p>

  const names = new Intl.ListFormat(undefined, { type: 'conjunction' }).format(keys.map((key) => LAUNCH_CHAINS[key].name))
  const buys = keys
    .filter((key) => BigInt(launch.buys[key] ?? 0) > 0n)
    .map((key) => `${formatTradeAmount(formatEther(BigInt(launch.buys[key])))} ${LAUNCH_CHAINS[key].chain.nativeCurrency.symbol} on ${LAUNCH_CHAINS[key].name}`)
  const isPending = proposal.status === 'pending' || proposal.status === 'publishing'
  return (
    <>
      <p className={styles.proposal__amount}>
        Launch{' '}
        <strong>
          {params.name} ({params.symbol})
        </strong>{' '}
        on <strong>{names}</strong>: a new coin with a supply of {SUPPLY_LABEL}
        {keys.length > 1 && ', shared equally between them'}, created by its own wallet.{' '}
        {buys.length > 0 ? `Its wallet buys as each market opens: ${buys.join(', ')}, plus gas.` : 'Its wallet pays only gas.'} {CREATOR_SHARE_LABEL} of every trading fee
        goes to {launch.feeRecipient ? 'this wallet:' : 'its own wallet.'}
        {launch.feeRecipient && <code className={styles.proposal__address}>{launch.feeRecipient}</code>}
      </p>
      {launch.description && <p className={styles.proposal__text}>{launch.description}</p>}
      {/* The coin's picture: the owner's to set or change until the launch is approved */}
      {proposal.status === 'pending' && onImage ? (
        <PicturePicker value={launch.imageUrl ?? ''} onChange={(imageUrl) => onImage(proposal, imageUrl)} />
      ) : (
        launch.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img className={styles.proposal__picture} src={launch.imageUrl} alt={`${params.symbol} picture`} width={64} height={64} />
        )
      )}
      <p className={styles.proposal__amount}>
        {isPending && `A launch cannot be undone or renamed. Approve by ${sessionDate.format(new Date(launchWindowOf(params).closesAt * 1000))}. `}
        {proposal.status === 'published' ? <a href={`/launchpad/${proposal.recipient}`}>See the coin</a> : isPending ? 'The coin’s address will be:' : 'Its address would have been:'}
        <code className={styles.proposal__address}>{proposal.recipient}</code>
      </p>
    </>
  )
}

function ProposalCard({ proposal, onApprove, onDiscard, onSave, onImage, uploadAddress }) {
  const isPublishing = proposal.status === 'publishing'
  const kind = proposal.kind ?? 'post'
  const copy = CARD_COPY[kind]
  const isPending = proposal.status === 'pending' || isPublishing
  const canEdit = EDITABLE_KINDS.has(kind) && isPending
  // null while the card shows the draft as written; the owner's wording while editing
  const [editText, setEditText] = useState(null)
  const [editAttachments, setEditAttachments] = useState(null)
  const [isSaving, setIsSaving] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState('')
  const fileRef = useRef(null)
  const uploadRef = useRef(null)
  useEffect(() => () => uploadRef.current?.abort(), [])
  const isEditing = canEdit && editText !== null
  const attachments = isEditing ? (editAttachments ?? proposal.attachments ?? []) : (proposal.attachments ?? [])
  const isWorking = isPublishing || isSaving || isUploading
  const trimmed = editText?.trim() ?? ''
  const isEditValid = !isEditing || (trimmed.length > 0 && trimmed.length <= AGENT_POST_MAX)
  const changes = { text: trimmed, attachments }

  const startEdit = () => {
    setEditText(proposal.text ?? '')
    setEditAttachments(proposal.attachments ?? [])
  }
  const cancelEdit = () => {
    setEditText(null)
    setEditAttachments(null)
  }
  const save = async () => {
    if (isWorking || !isEditValid) return
    setIsSaving(true)
    try {
      await onSave(proposal, changes)
      cancelEdit()
    } catch (error) {
      toast(error.message, 'error')
    } finally {
      setIsSaving(false)
    }
  }
  const attach = async (event) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (!files.length || isWorking) return
    if (files.length + attachments.length > PROPOSAL_FILE_MAX) {
      toast(`Attach up to ${PROPOSAL_FILE_MAX} files`, 'error')
      return
    }
    if (files.some((file) => !file.size || file.size > PROPOSAL_FILE_MAX_BYTES || file.name.length > 255)) {
      toast('Choose non-empty files up to 10 MB, with names under 256 characters', 'error')
      return
    }
    if (!isEditing) startEdit()
    const controller = new AbortController()
    uploadRef.current = controller
    setIsUploading(true)
    try {
      for (const [index, file] of files.entries()) {
        setUploadProgress(`Uploading ${index + 1}/${files.length}…`)
        const cid = await uploadFileToIPFS(file, {
          address: uploadAddress,
          signal: controller.signal,
          onProgress: (fraction) => setUploadProgress(`Uploading ${index + 1}/${files.length} · ${Math.floor(fraction * 100)}%`),
        })
        if (controller.signal.aborted) return
        const attachment = { cid, type: proposalFileType(file), name: file.name, mimeType: file.type, size: file.size, storage: 'IPFS' }
        setEditAttachments((current) => [...(current ?? proposal.attachments ?? []), attachment])
      }
    } catch (error) {
      if (!controller.signal.aborted) toast(error.message || 'The file could not be uploaded', 'error')
    } finally {
      if (!controller.signal.aborted) {
        setIsUploading(false)
        setUploadProgress('')
      }
      uploadRef.current = null
    }
  }

  return (
    <div className={clsx(styles.proposal, styles[`proposal--${proposal.status}`], styles[`proposal--${kind}`])}>
      <span className={styles.proposal__label}>{copy.label}</span>
      {(kind === 'edit' || kind === 'reply') && (
        <>
          <p className={clsx(styles.proposal__text, styles['proposal__text--before'])}>{proposal.originalText}</p>
          <ArrowRightIcon size={14} className={styles.proposal__arrow} aria-label={kind === 'reply' ? 'reply' : 'becomes'} />
        </>
      )}
      {(kind === 'tip' || kind === 'transfer') && (
        <p className={styles.proposal__amount}>
          <strong>
            {proposal.amount} {chainOf(proposal.networkId)?.nativeCurrency.symbol ?? ''}
          </strong>{' '}
          on {chainOf(proposal.networkId)?.name ?? 'an unknown network'} to {proposal.text || 'the author'}
          {/* The address itself, so the owner checks where money goes before approving */}
          {proposal.recipient && <code className={styles.proposal__address}>{proposal.recipient}</code>}
        </p>
      )}
      {kind === 'trade' && <TradeDetails proposal={proposal} live={proposal.status === 'pending'} />}
      {kind === 'bridge' && <BridgeDetails proposal={proposal} live={proposal.status === 'pending'} />}
      {kind === 'launch' && <LaunchDetails proposal={proposal} onImage={onImage} />}
      {kind === 'profile' && <ProfileChange before={readProfile(proposal.originalText)} after={readProfile(proposal.text)} />}
      {kind === 'island' && <IslandLayoutCard proposal={proposal} />}
      {isEditing ? (
        <div className={styles.proposal__editor}>
          <textarea
            className={styles.proposal__input}
            value={editText}
            onChange={(e) => setEditText(e.target.value)}
            maxLength={AGENT_POST_MAX}
            rows={Math.min(12, Math.max(3, editText.split('\n').length + 1))}
            aria-label="Edit the draft"
            disabled={isWorking}
            autoFocus
          />
          <span className={clsx(styles.proposal__count, trimmed.length > AGENT_POST_MAX && styles['proposal__count--over'])}>
            {trimmed.length}/{AGENT_POST_MAX}
          </span>
        </div>
      ) : (
        kind !== 'transfer' &&
        kind !== 'trade' &&
        kind !== 'bridge' &&
        kind !== 'launch' &&
        kind !== 'profile' &&
        kind !== 'island' && (
          <p className={clsx(styles.proposal__text, kind === 'delete' && styles['proposal__text--removed'])}>
            {kind === 'delete' || kind === 'like' || kind === 'tip' ? proposal.originalText : proposal.text}
          </p>
        )
      )}
      {attachments.length > 0 && (
        <div className={styles.proposal__attachments}>
          <MediaGallery data={attachments.filter((item) => item.type !== 'file')} />
          {attachments.map((item, index) => (
            <div key={`${item.cid}-${index}`} className={styles.proposal__attachment}>
              <a href={resolveIPFSUrl(item.cid)} target="_blank" rel="noopener noreferrer">{item.name}</a>
              {canEdit && (
                <button type="button" className={styles.proposal__remove} disabled={isWorking} aria-label={`Remove ${item.name}`} onClick={() => {
                  if (!isEditing) startEdit()
                  setEditAttachments(attachments.filter((_, position) => position !== index))
                }}>
                  <XIcon size={14} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {canEdit && (
        <>
          <input ref={fileRef} className={styles.proposal__fileInput} type="file" multiple onChange={attach} disabled={isWorking} aria-label="Attach files to draft" />
          <span className={styles.proposal__hint}>Up to {PROPOSAL_FILE_MAX} files · 10 MB each</span>
          {isUploading && <span className={styles.proposal__upload} role="status"><AgentContentSpinner size={14} /> {uploadProgress}</span>}
        </>
      )}
      {proposal.status === 'published' ? (
        <span className={styles.proposal__done}>
          <CheckIcon size={14} /> {copy.done}
        </span>
      ) : proposal.status === 'discarded' ? (
        <span className={styles.proposal__done}>Discarded</span>
      ) : (
        <div className={styles.proposal__actions}>
          {isEditing ? (
            <button type="button" className={styles.proposal__discard} onClick={cancelEdit} disabled={isWorking}>
              Cancel edit
            </button>
          ) : (
            <>
              <button type="button" className={styles.proposal__discard} onClick={() => onDiscard(proposal)} disabled={isWorking}>
                <XIcon size={14} /> Discard
              </button>
              {canEdit && (
                <button type="button" className={styles.proposal__discard} onClick={startEdit} disabled={isWorking}>
                  <PencilSimpleIcon size={14} /> Edit
                </button>
              )}
            </>
          )}
          {canEdit && (
            <button type="button" className={styles.proposal__discard} onClick={() => fileRef.current?.click()} disabled={isWorking || attachments.length >= PROPOSAL_FILE_MAX}>
              <PaperclipIcon size={14} /> Attach files
            </button>
          )}
          {isEditing && (
            <button type="button" className={styles.proposal__discard} onClick={save} disabled={isWorking || !isEditValid}>
              {isSaving ? <AgentContentSpinner size={14} /> : <CheckIcon size={14} />} Save changes
            </button>
          )}
          <button
            type="button"
            className={styles.proposal__approve}
            onClick={() => onApprove(proposal, isEditing ? changes : null)}
            disabled={isWorking || !isEditValid}
          >
            {isPublishing ? <AgentContentSpinner size={14} /> : <CheckIcon size={14} />} {copy.approve}
          </button>
        </div>
      )}
    </div>
  )
}

/** A profile card's body: each field that changes, its current value struck through above the new one. */
/** A drafted plot layout: the plot seen from above with each object where it would stand. */
function IslandLayoutCard({ proposal }) {
  let layout = null
  try {
    layout = JSON.parse(proposal.text)
  } catch {
    return <p className={styles.proposal__text}>This layout could not be read.</p>
  }
  const radius = PLOT_RADIUS
  return (
    <div className={styles.proposal__island}>
      <svg viewBox={`${-radius - 0.4} ${-radius - 0.4} ${radius * 2 + 0.8} ${radius * 2 + 0.8}`} className={styles['proposal__island-map']} role="img" aria-label={`Island ${layout.plot} from above`}>
        <circle r={radius} className={styles['proposal__island-plot']} />
        {layout.objects.map((object, index) => (
          <text key={index} x={object.x} y={object.z} fontSize={0.9} textAnchor="middle" dominantBaseline="central">
            {findStarter(object.item)?.emoji ?? '✨'}
          </text>
        ))}
      </svg>
      <div className={styles['proposal__island-info']}>
        <strong>
          Island #{layout.plot}
          {layout.name ? ` · ${layout.name}` : ''}
        </strong>
        <span>
          {layout.objects.length} object{layout.objects.length === 1 ? '' : 's'}: {proposal.originalText}
        </span>
        <Link href={`/islands?island=${layout.plot}`} className={styles['proposal__island-link']}>Visit the island</Link>
      </div>
    </div>
  )
}

function ProfileChange({ before, after }) {
  return (
    <dl className={styles.proposal__profile}>
      {['name', 'description'].filter((field) => after[field] !== undefined).map((field) => (
        <div key={field}>
          <dt>{field === 'name' ? 'Name' : 'Bio'}</dt>
          <dd className={clsx(styles.proposal__text, styles['proposal__text--before'])}>{before[field] || 'Empty'}</dd>
          <dd className={styles.proposal__text}>{after[field] || 'Empty'}</dd>
        </div>
      ))}
    </dl>
  )
}
