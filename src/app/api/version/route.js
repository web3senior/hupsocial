import { getDeploymentId } from '@/config/deployment.mjs'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * The release the server is running right now. Open tabs compare it with the build they loaded
 * (components/AppUpdate.jsx) to offer a reload once a newer one is live. `null` where no id
 * exists, such as local dev, which turns that check off.
 */
export async function GET() {
  return Response.json(
    { deploymentId: getDeploymentId() ?? null },
    { headers: { 'Cache-Control': 'no-store' } }
  )
}
