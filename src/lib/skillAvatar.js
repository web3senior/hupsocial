/**
 * @file lib/skillAvatar.js
 * @description The skill bot: Hup's robot with a glass dome holding a glowing brain, the mark of
 * an agent that sells skills. Kept apart from lib/botAvatar.js on purpose — this dome is a badge,
 * not a trait anyone can pick. Pure and isomorphic; the SVG is built only from the fixed fragments
 * below and numbers, never from free text, so it is safe as a data URI.
 */

// --- Palette ---

const clampHue = (hue) => ((Math.round(Number(hue) || 0) % 360) + 360) % 360

const paletteFor = (hue) => ({
  bgTop: `hsl(${hue} 70% 97%)`,
  bgBottom: `hsl(${hue} 55% 90%)`,
  shellBottom: `hsl(${hue} 30% 90%)`,
  stroke: `hsl(${hue} 28% 82%)`,
  pod: `hsl(${hue} 55% 80%)`,
  glass: `hsl(${hue} 60% 92%)`,
  rim: `hsl(${hue} 45% 86%)`,
  brainCore: `hsl(${hue} 85% 84%)`,
  brainEdge: `hsl(${hue} 72% 67%)`,
  brainDeep: `hsl(${hue} 58% 44%)`,
  fold: `hsl(${hue} 100% 96%)`,
  halo: `hsl(${hue} 100% 66%)`,
  line: `hsl(${hue} 60% 60%)`,
})

const EYE = '#2e2a3d'

// --- Fragments ---

// One hemisphere, drawn on the left; the right is its mirror across x = 256
const HEMISPHERE = 'M250 126C246 113 226 110 216 121C200 117 186 127 185 141C171 146 166 160 173 172C166 188 179 201 193 201C201 214 219 215 229 207C240 211 250 203 250 191Z'
const FOLDS = [
  'M216 122c-8 10-5 22 6 26',
  'M186 142c14-3 25 7 22 19',
  'M174 172c6-8 19-8 26 0s6 18-1 24',
  'M239 133c-10 1-15 11-11 20s15 12 13 24',
  'M218 171c-7 6-5 17 4 20s14-1 16-7',
].join('')

const BRAIN_PLACEMENT = 'translate(0 -4)'

const hemisphere = (fill, extra = '') => `<path d="${HEMISPHERE}" fill="${fill}"${extra}/><path d="${HEMISPHERE}" fill="${fill}" transform="matrix(-1 0 0 1 512 0)"${extra}/>`
const folds = (p) =>
  `<g fill="none" stroke="${p.brainDeep}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round" stroke-opacity=".55"><path d="${FOLDS}"/><path d="${FOLDS}" transform="matrix(-1 0 0 1 512 0)"/></g>`

const pill = (x) => `<rect x="${x}" y="250" width="30" height="62" rx="15" fill="${EYE}"/><circle cx="${x + 12}" cy="264" r="5" fill="#fff" fill-opacity=".8"/>`

// --- Logic ---

/**
 * The skill bot as an SVG string.
 * @param {{hue?: number, activity?: number, background?: boolean}} [options] `hue` tints the brain
 *   (a skill category's hue); `activity` 0–1 brightens the glow, so a busy skill shines; the glow
 *   breathes unless the viewer prefers reduced motion.
 * @returns {string}
 */
export const skillAvatarSvg = ({ hue = 286, activity = 0.4, background = true } = {}) => {
  const p = paletteFor(clampHue(hue))
  const glow = Math.round((0.35 + 0.55 * Math.max(0, Math.min(1, Number(activity) || 0))) * 100) / 100

  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="48 72 416 432">',
    '<defs>',
    `<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.bgTop}"/><stop offset="1" stop-color="${p.bgBottom}"/></linearGradient>`,
    `<linearGradient id="shell" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="${p.shellBottom}"/></linearGradient>`,
    `<linearGradient id="glass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.glass}" stop-opacity=".28"/><stop offset=".55" stop-color="${p.glass}" stop-opacity=".08"/><stop offset="1" stop-color="${p.glass}" stop-opacity=".2"/></linearGradient>`,
    `<radialGradient id="brain" cx="50%" cy="42%" r="62%"><stop offset="0" stop-color="${p.brainCore}"/><stop offset=".6" stop-color="${p.brainEdge}"/><stop offset="1" stop-color="${p.brainDeep}"/></radialGradient>`,
    '<filter id="halo" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="12"/></filter>',
    '<clipPath id="dome"><path d="M130 226v-18a126 120 0 0 1 252 0v18z"/></clipPath>',
    '</defs>',
    `<style>.halo{animation:breathe 3.6s ease-in-out infinite}@keyframes breathe{50%{opacity:${Math.round(glow * 55) / 100}}}@media (prefers-reduced-motion:reduce){.halo{animation:none}}</style>`,
    background ? '<rect x="48" y="72" width="416" height="432" fill="url(#bg)"/>' : '',
    // Torso and chest line
    `<rect x="166" y="372" width="180" height="160" rx="80" fill="url(#shell)" stroke="${p.stroke}" stroke-width="6"/>`,
    `<path d="M206 452h40l10 12h40" fill="none" stroke="${p.line}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`,
    // Dome: glass back, the glowing brain, then the glass front with its shine
    `<path d="M130 226v-18a126 120 0 0 1 252 0v18z" fill="url(#glass)"/>`,
    '<g clip-path="url(#dome)">',
    // Inset brain leaves a clear air gap inside the glass shell
    `<g transform="${BRAIN_PLACEMENT}">`,
    `<g class="halo" opacity="${glow}" filter="url(#halo)">${hemisphere(p.halo)}</g>`,
    hemisphere('url(#brain)'),
    folds(p),
    '</g>',
    '</g>',
    `<path d="M130 226v-18a126 120 0 0 1 252 0v18" fill="none" stroke="${p.rim}" stroke-width="4" stroke-opacity=".8"/>`,
    '<path d="M146 184c6-32 25-57 52-70" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-opacity=".65"/>',
    '<path d="M212 108l10-3" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-opacity=".55"/>',
    `<rect x="134" y="216" width="244" height="18" rx="9" fill="${p.pod}"/>`,
    '<path d="M150 221h212" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-opacity=".65"/>',
    // Head, ears and face, in front of the dome's base
    `<rect x="116" y="228" width="280" height="144" rx="62" fill="url(#shell)" stroke="${p.stroke}" stroke-width="6"/>`,
    `<rect x="86" y="236" width="40" height="96" rx="20" fill="${p.pod}"/><rect x="386" y="236" width="40" height="96" rx="20" fill="${p.pod}"/>`,
    pill(198),
    pill(284),
    '</svg>',
  ].join('')
}

/** The skill bot as a data URI, for an <img src>. */
export const skillAvatarDataUri = (options) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(skillAvatarSvg(options))}`
