/**
 * @file lib/launchpad/images.js
 * @description Coin pictures on IPFS, after arco's lib/ipfsUpload.js: Filebase's IPFS RPC first,
 * Pinata as the fallback, both over plain fetch. The gateway is also the only image host a launch
 * may point at (api/v1/launchpad), so a browser cannot attach an arbitrary URL to a coin.
 */

// Pins land on Filebase, so its gateway (Hup's primary) serves them first
export const IPFS_GATEWAY = process.env.NEXT_PUBLIC_IPFS_GATEWAY_URL_PRIMARY || process.env.NEXT_PUBLIC_IPFS_GATEWAY_URL || 'https://ipfs.filebase.io/ipfs/'

export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024

const CID = /^[a-zA-Z0-9]{46,100}$/

export const ipfsUrl = (cid) => `${IPFS_GATEWAY}${cid}`

/** True for a picture on our own gateway: the gateway prefix, then a bare CID. */
export const isOwnImageUrl = (url) => typeof url === 'string' && url.startsWith(IPFS_GATEWAY) && CID.test(url.slice(IPFS_GATEWAY.length))

export const uploadsEnabled = () => Boolean(process.env.FILEBASE_IPFS_RPC_TOKEN || process.env.PINATA_JWT)

async function uploadToFilebase(file) {
  const form = new FormData()
  form.append('file', file, file.name)
  const response = await fetch('https://rpc.filebase.io/api/v0/add?cid-version=1', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.FILEBASE_IPFS_RPC_TOKEN}` },
    body: form,
  })
  if (!response.ok) throw new Error(`Filebase ${response.status}`)
  return (await response.json()).Hash
}

async function uploadToPinata(file) {
  const form = new FormData()
  form.append('file', file, file.name)
  form.append('network', 'public')
  const response = await fetch('https://uploads.pinata.cloud/v3/files', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.PINATA_JWT}` },
    body: form,
  })
  if (!response.ok) throw new Error(`Pinata ${response.status}`)
  return (await response.json()).data?.cid
}

/** Pins a file and answers with its CID. */
export async function uploadFileToIPFS(file) {
  if (process.env.FILEBASE_IPFS_RPC_TOKEN) {
    try {
      const cid = await uploadToFilebase(file)
      if (cid) return cid
    } catch (error) {
      if (!process.env.PINATA_JWT) throw error
      console.warn('[ipfs] Filebase failed, falling back to Pinata:', error.message)
    }
  }
  const cid = await uploadToPinata(file)
  if (!cid) throw new Error('Pinata returned no CID')
  return cid
}
