/**
 * @file lib/globeLooks.js
 * @description The looks decor can give a whole globe rather than a spot on its sand: the room
 * behind it (backdrops), the glass itself (finishes) and the weather inside it. Plain data, shared by the scene that
 * draws them and the shop that shows their swatches. A globe wears at most one of each; with
 * none it keeps the room and glass its light rolled.
 */

/** Room colours: the wall's gradient top to bottom, the table's, and a CSS swatch for the shop. */
export const BACKDROPS = {
  sunset: { name: 'Sunset', wall: ['#ffd8b8', '#ff9fae'], table: ['#ffd2bf', '#ffb9b0'], swatch: 'linear-gradient(180deg, #ffd8b8, #ff9fae)' },
  mint: { name: 'Mint', wall: ['#e2fbef', '#b5ecd5'], table: ['#d8f5e8', '#c2ecda'], swatch: 'linear-gradient(180deg, #e2fbef, #b5ecd5)' },
  lavender: { name: 'Lavender', wall: ['#efe6ff', '#cdb8f5'], table: ['#e8defb', '#d9cbf6'], swatch: 'linear-gradient(180deg, #efe6ff, #cdb8f5)' },
  midnight: { name: 'Midnight', wall: ['#2d3270', '#141738'], table: ['#262a5e', '#1c1f4a'], swatch: 'linear-gradient(180deg, #2d3270, #141738)', dark: true },
}

/**
 * Glass finishes: a tint and rim colour for the shader, `fill` (how much of the tint covers the
 * whole glass, not just its edges) and `frost` from 0 (clear) to 1 (iced over at the edges with
 * a clear window in the middle).
 */
export const GLASS_FINISHES = {
  frosted: { name: 'Frosted Glass', tint: '#f4f8ff', rim: '#b8c8e6', fill: 0, frost: 1, swatch: 'radial-gradient(circle at 50% 45%, rgb(255 255 255 / 15%) 30%, rgb(235 243 255 / 95%) 75%)' },
  rose: { name: 'Rose Glass', tint: '#ffb3c8', rim: '#e0789a', fill: 0.14, frost: 0, swatch: 'radial-gradient(circle at 35% 30%, #ffffff 0 8%, rgb(255 179 200 / 55%) 40%, rgb(224 120 154 / 85%) 100%)' },
  amber: { name: 'Amber Glass', tint: '#ffd27a', rim: '#d99a2b', fill: 0.14, frost: 0, swatch: 'radial-gradient(circle at 35% 30%, #ffffff 0 8%, rgb(255 210 122 / 55%) 40%, rgb(217 154 43 / 85%) 100%)' },
}

/**
 * Weather inside the glass. `rain` falls from a soft cloud; `lightning` adds a storm cloud and a
 * bolt every few seconds that lights the globe up; `pinkElectric` is a plasma ball: a glowing
 * pink orb with arcs crackling out to the glass.
 */
export const WEATHERS = {
  rain: { name: 'Rain' },
  lightning: { name: 'Lightning' },
  pinkElectric: { name: 'Pink Electricity' },
}
