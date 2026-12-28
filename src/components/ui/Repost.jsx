'use client'

import { useCallback, useEffect, useRef } from 'react'
import { ArrowCounterClockwiseIcon, ArrowsClockwiseIcon, QuotesIcon } from '@phosphor-icons/react'
import { useConnection, usePublicClient, useSignTypedData, useWaitForTransactionReceipt, useWriteContract } from 'wagmi'
import { getPublicClient } from 'wagmi/actions'
import { useClientMounted } from '@/hooks/useClientMount'
import { usePostStats } from '@/hooks/usePostStats'
import { toast } from '@/components/NextToast'
import { CONTRACTS, config } from '@/config/wagmi'
import { isSessionActive } from '@/lib/burnerSession'
import { gaslessCooldown, isGaslessEnabled, relayHupAction } from '@/lib/relayGasless'
import { ContentType, ZERO_ADDRESS } from '@/lib/content'
import { HUP_SOLANA_KIND, isSolanaNetworkId } from '@/config/solana'
import { useSolanaWallet } from '@/hooks/useSolanaWallet'
import { hupInstruction, readHupConfig } from '@/lib/solana/hup'
import { sendHupAction } from '@/lib/solana/relay'
import abi from '@/abi/post.json'
import { openConnect } from '@/lib/connectDialog'
import Counter from './Counter'
import { Menu, MenuItem, MenuPopover } from './Menu'
import Tooltip from './Tooltip'
import postStyles from '../Post.module.scss'

/**
 * Repost Interaction Component
 * @param {Object} props
 * @param {Object} props.post Core content model with network metadata and repost metrics.
 * @param {Function} [props.onQuote] Opens the quote composer for this post.
 */
export const Repost = ({ post, onQuote }) => {
  const isMounted = useClientMounted()
  const { address, isConnected } = useConnection()
  // A Solana post is reposted by the Solana wallet
  const solanaWallet = useSolanaWallet()
  const isSolanaPost = isSolanaNetworkId(post.network_id)
  const actorConnected = isSolanaPost ? Boolean(solanaWallet.address) : isConnected
  const publicClient = usePublicClient()
  const { signTypedDataAsync } = useSignTypedData()
  const { stats, mutate } = usePostStats(post)
  const lastActionRef = useRef(null)
  const { data: hash, isPending, mutateAsync: writeContractAsync } = useWriteContract()
  const { isLoading: isConfirming, isSuccess: isConfirmed } = useWaitForTransactionReceipt({
    hash,
  })

  const repostCount = Number(stats?.total_reposts ?? stats?.repost_count) || 0
  const isReposted = stats?.has_reposted === 1 || stats?.has_reposted === true

  useEffect(() => {
    if (isConfirmed) {
      // No revalidation here: the click-time optimistic mutate already holds the right
      // numbers, and the indexer lags the receipt — an immediate refetch would return
      // the stale pre-repost row and wipe them.
      toast(lastActionRef.current === 'undo' ? 'Repost removed onchain!' : 'Repost saved onchain!', 'success')
    }
  }, [isConfirmed])

  const resolveHupAddress = () => {
    const targetChain = CONTRACTS[`chain${post.network_id}`]

    if (!targetChain?.hup) {
      toast('Contract configuration missing for network', 'error')
      return null
    }

    return targetChain.hup
  }

  /**
   * Relays a repost or its undo through the forwarder so the tap costs the user nothing. The
   * route buckets the repost as a repost, not a post, by decoding the ContentType argument,
   * and the undo as a delete by its own selector. Returns false whenever the relay is
   * unavailable — cooldown included — leaving the tap on the usual wallet path, where the
   * prompt is the consent to pay.
   * @param {string} functionName 'create' for the repost, 'deleteContent' to undo it.
   * @param {Array} args Owner-first args for that function.
   * @param {string} label Names the spent allowance in the cooldown toast.
   * @returns {Promise<boolean>} Whether the action went out sponsored.
   */
  const tryGaslessRepostAction = async (functionName, args, label) => {
    const chainId = Number(post.network_id)
    if (!isGaslessEnabled(chainId)) return false
    if (gaslessCooldown(functionName, chainId, address, args) > 0) return false

    const chainDefinition = config.chains.find((item) => item.id === chainId)
    if (!chainDefinition) return false

    // Pinned to the post's own chain: the relay reads nonce and forwarder trust there,
    // regardless of which network the wallet is connected to
    const targetPublicClient = getPublicClient(config, { chainId }) ?? publicClient

    try {
      const session = await isSessionActive({ userAddress: address, publicClient: targetPublicClient })

      await relayHupAction({
        chain: chainDefinition,
        publicClient: targetPublicClient,
        owner: address,
        functionName,
        args,
        signTypedDataAsync,
        useSessionKey: session.active,
      })

      return true
    } catch (err) {
      if (err.code === 'RELAY_COOLDOWN') {
        toast(`Free-${label} allowance is used up for now — using your wallet instead.`, 'info')
      } else {
        console.warn(`Gasless ${label} unavailable:`, err.message)
      }
      return false
    }
  }

  // Solana: the repost is create(kind = 2, parent), sponsored as a repost by the relay; undoing
  // it deletes the viewer's own repost row, sponsored as a delete. Both confirm before toasting,
  // so there is no receipt effect to wait on.
  const repostSolana = async (id) => {
    const signer = solanaWallet.getSigner()
    if (!signer) {
      toast('Connect your Solana wallet first', 'error')
      return
    }

    const networkId = Number(post.network_id)
    const previousData = stats

    try {
      lastActionRef.current = 'repost'
      mutate(
        (prev) => ({
          ...prev,
          total_reposts: (Number(prev?.total_reposts) || 0) + 1,
          has_reposted: 1,
        }),
        { revalidate: false },
      )

      const { treasury } = await readHupConfig(networkId)
      const { sponsored } = await sendHupAction({
        networkId,
        signer,
        instructions: [
          hupInstruction.create({
            networkId,
            creator: signer.account.address,
            treasury,
            kind: HUP_SOLANA_KIND.REPOST,
            parentId: id,
            metadata: '',
            allowComments: false,
          }),
        ],
      })

      toast(sponsored ? 'Reposted!' : 'Repost saved onchain!', 'success')
    } catch (err) {
      console.error('Repost failed:', err)
      toast(err.shortMessage || err.message || 'Transaction rejected or encountered an error.', 'error')
      mutate(previousData, { revalidate: false })
    }
  }

  const removeRepostSolana = async () => {
    const signer = solanaWallet.getSigner()
    if (!signer) {
      toast('Connect your Solana wallet first', 'error')
      return
    }

    const repostRowId = stats?.viewer_repost_id
    if (!repostRowId) {
      toast('Repost is still confirming — try again shortly', 'error')
      return
    }

    const networkId = Number(post.network_id)
    const previousData = stats

    try {
      lastActionRef.current = 'undo'
      mutate(
        (prev) => ({
          ...prev,
          total_reposts: Math.max(0, (Number(prev?.total_reposts) || 0) - 1),
          has_reposted: 0,
          viewer_repost_id: null,
        }),
        { revalidate: false },
      )

      await sendHupAction({
        networkId,
        signer,
        instructions: [hupInstruction.delete({ networkId, actor: signer.account.address, id: repostRowId })],
      })

      toast('Repost removed onchain!', 'success')
    } catch (err) {
      console.error('Undo repost failed:', err)
      toast(err.shortMessage || err.message || 'Transaction rejected or encountered an error.', 'error')
      mutate(previousData, { revalidate: false })
    }
  }

  const repost = async (id) => {
    if (isSolanaPost) {
      await repostSolana(id)
      return
    }

    const hupAddress = resolveHupAddress()
    if (!hupAddress) return

    const previousData = stats

    try {
      lastActionRef.current = 'repost'
      mutate(
        (prev) => ({
          ...prev,
          total_reposts: (Number(prev?.total_reposts) || 0) + 1,
          has_reposted: 1,
        }),
        { revalidate: false },
      )

      // Owner-first for the relay — attribution flows through _resolveActor both for a
      // session key and for a wallet signing for itself. The wallet fallback below keeps
      // its ZERO_ADDRESS direct-call form.
      if (await tryGaslessRepostAction('create', [address, ContentType.Repost, '', BigInt(id), false], 'repost')) {
        toast('Reposted!', 'success')
        return
      }

      await writeContractAsync({
        abi,
        address: hupAddress,
        functionName: 'create',
        args: [
          ZERO_ADDRESS, // direct wallet call, not session owner
          ContentType.Repost,
          '', // reposts carry no metadata
          BigInt(id), // parent post id
          false, // reposts never allow comments
        ],
      })

      toast('Confirming block execution...', 'success')
    } catch (err) {
      console.error('Repost failed:', err)
      toast(err.shortMessage || err.message || 'Transaction rejected or encountered an error.', 'error')
      mutate(previousData, { revalidate: false })
    }
  }

  const removeRepost = async () => {
    if (isSolanaPost) {
      await removeRepostSolana()
      return
    }

    const hupAddress = resolveHupAddress()
    if (!hupAddress) return

    // Undoing means deleting the viewer's own repost row onchain, so its content id
    // must already be resolvable through the indexer.
    const repostRowId = stats?.viewer_repost_id
    if (!repostRowId) {
      toast('Repost is still confirming — try again shortly', 'error')
      return
    }

    const previousData = stats

    try {
      lastActionRef.current = 'undo'
      mutate(
        (prev) => ({
          ...prev,
          total_reposts: Math.max(0, (Number(prev?.total_reposts) || 0) - 1),
          has_reposted: 0,
          viewer_repost_id: null,
        }),
        { revalidate: false },
      )

      // Owner-first for the relay, as the repost above: _resolveActor maps a session key back
      // to the owner, and a wallet signing for itself resolves to itself
      if (await tryGaslessRepostAction('deleteContent', [address, BigInt(repostRowId)], 'undo')) {
        toast('Repost removed!', 'success')
        return
      }

      await writeContractAsync({
        abi,
        address: hupAddress,
        functionName: 'deleteContent',
        args: [
          ZERO_ADDRESS, // direct wallet call, not session owner
          BigInt(repostRowId),
        ],
      })

      toast('Confirming block execution...', 'success')
    } catch (err) {
      console.error('Undo repost failed:', err)
      toast(err.shortMessage || err.message || 'Transaction rejected or encountered an error.', 'error')
      mutate(previousData, { revalidate: false })
    }
  }

  // Both rows need a wallet, and of the post's own kind
  const withWallet = (action) => {
    if (actorConnected) action()
    else if (!openConnect({ chooser: isSolanaPost })) toast(isSolanaPost ? 'Connect your Solana wallet' : 'Please connect wallet', 'error')
  }

  // Shut while the last repost confirms. The button is not `disabled` then, which would drop the
  // focus the menu has just handed back to it.
  const isBusy = isPending || isConfirming
  const handleBeforeToggle = useCallback(
    (event) => {
      if (event.newState === 'open' && isBusy) event.preventDefault()
    },
    [isBusy]
  )

  if (!isMounted) return null

  return (
    <MenuPopover
      placement="bottom-start"
      className={postStyles.post__repostMenu}
      onBeforeToggle={handleBeforeToggle}
      trigger={
        <Tooltip content={isReposted ? 'Reposted' : 'Repost'} placement="bottom" size="compact" hoverOnly>
          <button data-action="repost" aria-label="Repost" aria-disabled={isBusy || undefined}>
            <ArrowsClockwiseIcon width={20} height={20} />
            {repostCount > 0 && <Counter value={repostCount} />}
          </button>
        </Tooltip>
      }
    >
      {({ close }) => (
        <Menu label="Repost" onClose={close}>
          <MenuItem
            icon={isReposted ? ArrowCounterClockwiseIcon : ArrowsClockwiseIcon}
            danger={isReposted}
            onClick={() => {
              close()
              withWallet(() => (isReposted ? removeRepost() : repost(post.id)))
            }}
          >
            {isReposted ? 'Undo repost' : 'Repost'}
          </MenuItem>
          <MenuItem
            icon={QuotesIcon}
            onClick={() => {
              close()
              withWallet(() => onQuote?.())
            }}
          >
            Quote
          </MenuItem>
        </Menu>
      )}
    </MenuPopover>
  )
}

export default Repost
