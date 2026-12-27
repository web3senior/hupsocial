import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { resolveIPFSImageUrl } from '@/lib/storageHelper'
import { splitBareLinks, withProtocol } from '@/lib/bareLinks'
import { MENTION_HREF_PATTERN } from '@/lib/mentions'
import { validateUsername } from '@/lib/username'

const isMentionLink = (token) => MENTION_HREF_PATTERN.test(String(token?.href || '')) && String(token?.text || '').startsWith('@')

const mentionAttrs = (token) => (isMentionLink(token) ? ` class="mention" data-mention="${escapeAttr(token.href.slice(1))}"` : '')

function escapeAttr(value) {
  return String(value || '')
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

// A cashtag must start with a letter — `$0.025` and `$25` are prices, not tickers.
// Exported so the cashtag cards detect exactly what the renderer turns blue — two regexes
// would drift, and a card for a token the text never linked reads as a bug.
export const CASHTAG_PATTERN = /(^|[^A-Za-z0-9_$])\$([A-Za-z][A-Za-z0-9]{0,9})\b/g

// A typed `@alice` (not one picked from the mention list, which carries its address) links to the
// handle's profile path. Not after a word, dot or slash, so emails and `site.com/@user` stay text.
const HANDLE_PATTERN = /(^|[^A-Za-z0-9_@./:&])@([A-Za-z][A-Za-z0-9_]{2,19})(?![A-Za-z0-9_])/g

const linkHandles = (html) =>
  html.replace(HANDLE_PATTERN, (match, prefix, handle) =>
    validateUsername(handle).ok ? `${prefix}<a href="/@${handle.toLowerCase()}" class="mention">@${handle}</a>` : match,
  )

// Hosts that count as "inside Hup" no matter which deployment renders the post.
const HUP_HOSTS = ['hup.social']

function getSelfHost() {
  if (typeof window !== 'undefined') return window.location.host.toLowerCase()

  try {
    return new URL(process.env.NEXT_PUBLIC_BASE_URL).host.toLowerCase()
  } catch {
    return ''
  }
}

// Links that stay in the app open in the same window; only offsite links get a new tab.
function isInternalHref(href) {
  const value = String(href || '').trim()
  if (!value) return true

  // Relative paths, in-page anchors and query-only links never leave the deployment.
  if (value.startsWith('#') || value.startsWith('?')) return true
  if (value.startsWith('/') && !value.startsWith('//')) return true

  const base = typeof window !== 'undefined' ? window.location.href : process.env.NEXT_PUBLIC_BASE_URL || 'https://hup.social'

  let parsed
  try {
    parsed = new URL(value, base)
  } catch {
    return false
  }

  // mailto:, tel:, ipfs: and friends are handed to the OS — a target would do nothing useful.
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return true

  const selfHost = getSelfHost()
  const hosts = selfHost ? [...HUP_HOSTS, selfHost] : HUP_HOSTS
  const host = parsed.host.toLowerCase()
  const hostname = parsed.hostname.toLowerCase()

  return hosts.some((candidate) => host === candidate || hostname === candidate || hostname.endsWith(`.${candidate}`))
}

/**
 * The in-app path a link points at, or null when it leaves Hup. An absolute link to any Hup
 * host (https://www.hup.social/proposals) resolves to its path, so the client router can open
 * it on the current deployment instead of reloading the page.
 * @param {string} href
 * @returns {string|null}
 */
export function internalPathOf(href) {
  const value = String(href || '').trim()
  if (!value || !isInternalHref(value)) return null

  let parsed
  try {
    parsed = new URL(value, typeof window !== 'undefined' ? window.location.href : 'https://hup.social')
  } catch {
    return null
  }

  // mailto:, tel: and ipfs: count as "internal" for the target rule but are not routes
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null

  return `${parsed.pathname}${parsed.search}${parsed.hash}`
}

/**
 * Render a post body. One renderer on both sides, so the post page (rendered on the server,
 * where DOMPurify cannot run) and the feed (rendered in the browser) show a post identically;
 * the browser pass keeps DOMPurify as a second line of defence over output that is already safe
 * by construction.
 * @param {string} markdown
 * @returns {string} Sanitized HTML.
 */
export function renderMarkdown(markdown, { linkPostPaths = false } = {}) {
  const html = renderSafeMarkdown(markdown, { breaks: true, linkPostPaths, flatHeadings: true })
  if (typeof window === 'undefined') return html

  return DOMPurify.sanitize(html, {
    ADD_TAGS: ['span'],
    ADD_ATTR: ['target', 'rel', 'data-symbol', 'data-chain', 'data-address', 'data-mention'],
  }).trim()
}

/* ─── Safe renderer ────────────────────────────────────────────────────────────────────────
   DOMPurify is a browser library: without a window its default export has no `sanitize` at all,
   so nothing rendered on the server can lean on it. Post bodies (the post page renders them on
   the server) and article bodies (a crawler must be able to read one) take a renderer that is
   safe by construction rather than safe by post-processing.

   Three rules make it safe without a DOM, each covering a hole the others leave:
     1. Raw HTML never reaches the output — marked routes both block and inline html through
        renderer.html, so returning '' there drops `<script>` and `<img onerror=…>` alike.
     2. Text is escaped on the way out, so a `<` an author typed in prose stays prose.
     3. Every URL passes a protocol allowlist. Escaping an href stops attribute-breakout but not
        `javascript:`, which marked emits untouched.                                            */

/* Anything not on this list is dropped rather than rendered. Relative paths, fragments and
   query-only links are handled separately (they carry no protocol at all). */
const SAFE_URL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'ipfs:'])

// An `&` that already begins an entity is left alone, as marked's own escape does: `&amp;` typed
// by a client that pre-encodes must render as `&`, not as the literal entity
const BARE_AMPERSAND = /&(?!(#\d{1,7}|#[Xx][a-fA-F0-9]{1,6}|\w+);)/g

function escapeHtml(value) {
  return String(value ?? '')
    .replace(BARE_AMPERSAND, '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/**
 * A link target that is safe to put in an href, or null when it is not.
 * @param {string} href
 * @returns {string|null}
 */
function safeUrl(href) {
  const value = String(href || '').trim()
  if (!value) return null

  /* No protocol to check — these cannot execute anything */
  if (value.startsWith('#') || value.startsWith('?') || (value.startsWith('/') && !value.startsWith('//'))) {
    return value
  }

  try {
    const parsed = new URL(value, process.env.NEXT_PUBLIC_BASE_URL || 'https://hup.social')
    return SAFE_URL_PROTOCOLS.has(parsed.protocol) ? value : null
  } catch {
    return null
  }
}

/**
 * Render an article body to HTML that is safe to inject without DOMPurify.
 *
 * Used by the reader (a server component) and by the editor's preview, so what an author proofs
 * is exactly what a reader gets — a preview rendered through a more permissive path would show
 * markup the published article strips.
 *
 * @param {string} markdown
 * @returns {string} Sanitized HTML.
 */
export const renderArticleMarkdown = (markdown) => renderSafeMarkdown(markdown, { breaks: false })

/**
 * The DOM-free renderer behind both article bodies and the server pass of post bodies.
 * @param {string} markdown
 * @param {Object} [options]
 * @param {boolean} [options.breaks] Whether a single newline becomes a <br>: true for a post,
 *   where every newline is deliberate; false for an article, where it is a wrapped editor line.
 * @param {boolean} [options.flatHeadings] Whether headings render as a bold line at body size:
 *   true for a post, which has no big headings; false for an article, which is structured by them.
 * @returns {string} Sanitized HTML.
 */
function renderSafeMarkdown(markdown, { breaks = false, linkPostPaths = false, flatHeadings = false } = {}) {
  const source = typeof markdown === 'string' ? markdown.trim() : ''
  if (!source) return ''

  const renderer = new marked.Renderer()
  let linkDepth = 0

  /* A `text` token in a list item or heading is a CONTAINER: its own `.text` is the raw source
     ("**No feed cost.** A card…") and the formatting lives in `.tokens`. Reading `.text` on one of
     those and escaping it prints the asterisks instead of bolding the words, so containers are
     handed back to the parser and only leaf text is escaped here.
     A regular function, not an arrow: marked binds the renderer as `this` and that is where
     `parser` lives. Cashtags still resolve — the leaves come back through this same method. */
  renderer.text = function (token) {
    if (token?.tokens?.length) return this.parser.parseInline(token.tokens)

    const rawText = typeof token === 'string' ? token : token?.text || ''
    if (linkDepth > 0) return renderText(rawText)

    // marked links https:// and www. on its own; "hup.social/apps" arrives here as plain text
    return splitBareLinks(rawText)
      .map((part) => (part.type === 'link' ? renderBareLink(part.value) : renderText(part.value)))
      .join('')
  }

  const renderBareLink = (value) => {
    const href = withProtocol(value)
    const target = isInternalHref(href) ? '' : ' rel="noopener noreferrer" target="_blank"'
    return `<a href="${escapeAttr(href)}"${target}>${escapeHtml(value)}</a>`
  }

  const renderText = (rawText) => {
    /* Escaped rather than trusted, because the cashtag pass injects real markup and everything
       around it has to be inert. */
    let text = escapeHtml(rawText).replace(CASHTAG_PATTERN, (match, prefix, symbol) => {
      return `${prefix}<span class="ticker-trigger" data-symbol="${symbol.toUpperCase()}">$${symbol}</span>`
    })
    // Never inside a link's label: a link cannot hold another link
    if (linkDepth === 0) text = linkHandles(text)
    if (!linkPostPaths || linkDepth > 0) return text

    return text.replace(/(^|[\s(])(\/networks\/\d+\/\d+\/?)(?=$|[\s).,!?:;])/g, (_match, prefix, path) => {
      return `${prefix}<a href="${path}">View post</a>`
    })
  }

  /* A regular function for the same reason renderer.text is one: the label is a CONTAINER whose
     `.text` is raw source, so it goes back through the parser — which escapes — and only the
     no-tokens fallback is escaped here. Reading `.text` straight into the output let a label like
     `[<img src=x onerror=…>](https://example.com)` publish live markup into every reader's page. */
  renderer.link = function (token) {
    // `[Hup](hup.social)` means the site, not a path under the current page
    const href = safeUrl(withProtocol(token?.href))
    linkDepth += 1
    const text = token?.tokens?.length ? this.parser.parseInline(token.tokens) : escapeHtml(token?.text || '')
    linkDepth -= 1
    /* A link that fails the allowlist keeps its words and loses its destination */
    if (!href) return text

    const title = token?.title ? ` title="${escapeAttr(token.title)}"` : ''
    const target = isInternalHref(href) ? '' : ' rel="noopener noreferrer" target="_blank"'

    return `<a href="${escapeAttr(href)}"${mentionAttrs(token)}${title}${target}>${text}</a>`
  }

  if (flatHeadings) {
    renderer.heading = function (token) {
      return `<p><strong>${this.parser.parseInline(token.tokens)}</strong></p>\n`
    }
  }

  renderer.image = (token) => {
    const src = safeUrl(token?.href)
    if (!src) return ''

    /* Body images are usually the author's own ipfs:// uploads; routing them through the proxy
       gets the gateway fallback chain and a sane width instead of a raw gateway hotlink. */
    const resolved = src.startsWith('ipfs://') ? resolveIPFSImageUrl(src, { width: 1200 }) : src
    const alt = escapeAttr(token?.text || '')
    const title = token?.title ? ` title="${escapeAttr(token.title)}"` : ''

    return `<img src="${escapeAttr(resolved)}" alt="${alt}"${title} loading="lazy" />`
  }

  /* Raw HTML, block and inline alike, is dropped rather than escaped: an article that renders
     someone's markup is an article that can run their script, and no author needs it here. */
  renderer.html = () => ''

  return marked.parse(source, { renderer, gfm: true, breaks }).trim()
}
