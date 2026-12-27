import { serveHostedFile } from '@/lib/hostedFile'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request, context) {
  return serveHostedFile(request, (await context.params).key)
}
