import { sameAddress } from '@/lib/address'
import { checkListing, isHupLink } from '@/lib/apps'
import { editApp, hupHosts, readApp, readChoices, readId, readRunnableApp, removeApp } from '@/lib/appsServer'
import { fail, failFrom, ok, walletOf } from '@/lib/stocks/http'

export const runtime = 'nodejs'

/**
 * The app a post embeds, by listing id (/apps/12). Posts made while apps were registered onchain
 * name a chain and the contract's id instead (/apps/42/4), and both keep working.
 *
 * This is the only thing between a post and an iframe that can ask its viewers to sign, so
 * anything that is not up and reviewed is a 404 here, whatever the client believed.
 */
export async function GET(request, { params }) {
  const { ref } = await params
  const ids = ref.map(readId)
  if (ids.length > 2 || ids.includes(null)) return fail('No app has that address.', 404)

  try {
    const app = await readRunnableApp(ids.length === 2 ? { legacyRef: ids.join(':') } : { id: ids[0] })
    // The frame may use its own storage, which is only safe while it is not Hup's own
    if (!app || isHupLink(app.url, hupHosts(request))) return fail('This app is not available here.', 404)

    return ok({
      appId: app.id,
      chainId: app.network.id,
      name: app.name,
      description: app.description,
      frameUrl: app.url,
      // What the bridge checks every message from the frame against
      origin: new URL(app.url).origin,
      aspectRatio: app.aspectRatio,
      logo: app.logo,
      owner: app.owner,
      reviewedAt: app.reviewedAt,
      category: app.category.name,
      network: app.network.name,
    })
  } catch (error) {
    return failFrom(error, 'app lookup')
  }
}

/** The listing at this address when the signed-in wallet owns it. */
const ownListing = async (request, params) => {
  const { ref } = await params
  const wallet = walletOf(request)
  if (!wallet) return { error: fail('Sign in to manage your apps.', 401) }

  const id = ref.length === 1 ? readId(ref[0]) : null
  const app = id && (await readApp(id))
  if (!app) return { error: fail('This app is not listed any more.', 404) }
  if (!sameAddress(app.owner, wallet)) return { error: fail('Only the wallet that listed this app can change it.', 403) }
  return { app }
}

/** Saves the owner's edit. */
export async function PATCH(request, { params }) {
  try {
    const { app, error } = await ownListing(request, params)
    if (error) return error

    const body = await request.json().catch(() => null)
    if (!body) return fail('Fill in the form first.')

    const { categories, networks } = await readChoices()
    const { values, problems } = checkListing(body, {
      categories: categories.map(({ id }) => id),
      networks: networks.filter(({ listable }) => listable).map(({ id }) => id),
      hosts: hupHosts(request),
      current: app,
    })
    if (problems) return fail(Object.values(problems)[0], 400, { problems })

    return ok(await editApp(app, values))
  } catch (error) {
    return failFrom(error, 'app edit')
  }
}

/** Takes the owner's listing down. */
export async function DELETE(request, { params }) {
  try {
    const { app, error } = await ownListing(request, params)
    if (error) return error

    await removeApp(app.id)
    return ok({ removed: true })
  } catch (error) {
    return failFrom(error, 'app removal')
  }
}
