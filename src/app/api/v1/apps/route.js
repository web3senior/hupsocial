import { NextResponse } from 'next/server'
import { checkListing } from '@/lib/apps'
import { hupHosts, listApp, readChoices, readDirectory } from '@/lib/appsServer'
import { fail, failFrom, ok, walletOf } from '@/lib/stocks/http'

export const runtime = 'nodejs'

/** The Apps directory, best first, and the choices its filters and listing form offer. */
export async function GET() {
  try {
    const { apps, categories, networks } = await readDirectory()
    return NextResponse.json({ success: true, data: apps, meta: { total: apps.length, categories, networks } })
  } catch (error) {
    return failFrom(error, 'apps list')
  }
}

/** Lists an app for the signed-in wallet. */
export async function POST(request) {
  const wallet = walletOf(request)
  if (!wallet) return fail('Sign in to list an app.', 401)

  const body = await request.json().catch(() => null)
  if (!body) return fail('Fill in the form first.')

  try {
    const { categories, networks } = await readChoices()
    const { values, problems } = checkListing(body, {
      categories: categories.map(({ id }) => id),
      networks: networks.filter(({ listable }) => listable).map(({ id }) => id),
      hosts: hupHosts(request),
    })
    if (problems) return fail(Object.values(problems)[0], 400, { problems })

    return ok({ id: await listApp(wallet, values) }, { status: 201 })
  } catch (error) {
    return failFrom(error, 'app listing')
  }
}
