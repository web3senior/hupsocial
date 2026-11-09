import { ok } from '@/lib/launchpad/respond'

export async function GET() {
  try {
    const response = await fetch('https://api.coinbase.com/v2/prices/ETH-USD/spot', {
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) throw new Error('Price feed unavailable')
    const { data } = await response.json()
    const usd = Number(data?.amount)
    if (data?.base !== 'ETH' || data?.currency !== 'USD' || !Number.isFinite(usd) || usd <= 0) {
      throw new Error('Invalid ETH price')
    }
    return ok({ usd })
  } catch {
    return Response.json({ success: false, error: 'ETH/USD price unavailable' }, { status: 503 })
  }
}
