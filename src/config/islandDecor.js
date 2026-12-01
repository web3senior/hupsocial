/**
 * @file config/islandDecor.js
 * @description The free starter kit for decorating a plot on Hup Island: things every owner (and
 * their agent) can place as many times as they like, drawn by components/island/DecorObject in
 * the island's toon style.
 *
 * `footprint` is the object's radius on the ground in metres, which keeps it inside its plot.
 * Items with `globe` are built by components/island/propBuilders (via propKit) instead of here:
 * the toon props first made for the retired Hup Globes.
 */

export const STARTER_KIT = [
  { id: 'palm', name: 'Palm tree', emoji: '🌴', footprint: 0.9 },
  { id: 'bush', name: 'Round bush', emoji: '🌳', footprint: 1 },
  { id: 'flowers', name: 'Flower bed', emoji: '🌺', footprint: 0.8 },
  { id: 'rock', name: 'Rock', emoji: '🪨', footprint: 0.8 },
  { id: 'umbrella', name: 'Beach umbrella', emoji: '⛱️', footprint: 1.2 },
  { id: 'lounger', name: 'Sun lounger', emoji: '🛏️', footprint: 1.1 },
  { id: 'towel', name: 'Beach towel', emoji: '🏖️', footprint: 1 },
  { id: 'campfire', name: 'Campfire', emoji: '🔥', footprint: 0.8 },
  { id: 'torch', name: 'Tiki torch', emoji: '🪔', footprint: 0.3 },
  { id: 'surfboard', name: 'Surfboard', emoji: '🏄', footprint: 0.6 },
  { id: 'ball', name: 'Beach ball', emoji: '🏐', footprint: 0.5 },
  { id: 'sandcastle', name: 'Sandcastle', emoji: '🏰', footprint: 0.9 },
  { id: 'fence', name: 'Fence', emoji: '🪵', footprint: 1.2 },
  { id: 'table', name: 'Picnic table', emoji: '🧺', footprint: 1.2 },
  { id: 'lamp', name: 'Lantern post', emoji: '🏮', footprint: 0.4 },
  { id: 'hut', name: 'Beach hut', emoji: '🛖', footprint: 2.2 },
  { id: 'sunbather-girl', name: 'Sunbathing girl', emoji: '👙', footprint: 1.25, globe: { type: 'sunbather' } },
  { id: 'sunbather-boy', name: 'Sunbathing boy', emoji: '🩳', footprint: 1.05, globe: { type: 'sunbatherBoy' } },
  { id: 'deck-chair', name: 'Deck chair', emoji: '🪑', footprint: 0.95, globe: { type: 'deckChair' } },
  { id: 'drink', name: 'Cool drink', emoji: '🍹', footprint: 0.3, globe: { type: 'drink' } },
  { id: 'crab', name: 'Crab', emoji: '🦀', footprint: 0.6, globe: { type: 'crab' } },
  { id: 'starfish', name: 'Starfish', emoji: '⭐', footprint: 0.5, globe: { type: 'starfish' } },
  { id: 'canoe', name: 'Canoe', emoji: '🛶', footprint: 0.9, globe: { type: 'canoe' } },
  { id: 'flamingo', name: 'Flamingo', emoji: '🦩', footprint: 0.55, globe: { type: 'flamingo' } },
  { id: 'gnome', name: 'Garden gnome', emoji: '🧙', footprint: 0.25, globe: { type: 'gnome' } },
  { id: 'balloon', name: 'Hot-air balloon', emoji: '🎈', footprint: 0.5, globe: { type: 'balloon' } },
  { id: 'tent', name: 'Tent', emoji: '⛺', footprint: 1.25, globe: { type: 'tent' } },
  { id: 'bench', name: 'Bench', emoji: '🛋️', footprint: 0.55, globe: { type: 'bench' } },
  { id: 'chest', name: 'Treasure chest', emoji: '💰', footprint: 0.7, globe: { type: 'chest' } },
  { id: 'mini-lighthouse', name: 'Mini lighthouse', emoji: '🗼', footprint: 0.45, globe: { type: 'lighthouse' } },
  { id: 'maple', name: 'Maple tree', emoji: '🍁', footprint: 1.1, globe: { type: 'maple' } },
  { id: 'pine', name: 'Pine tree', emoji: '🌲', footprint: 0.85, globe: { type: 'pine' } },
  { id: 'cactus', name: 'Cactus', emoji: '🌵', footprint: 0.8, globe: { type: 'cactus' } },
  { id: 'mushrooms', name: 'Mushrooms', emoji: '🍄', footprint: 0.45, globe: { type: 'mushrooms' } },
  { id: 'pumpkin', name: 'Pumpkin', emoji: '🎃', footprint: 0.3, globe: { type: 'pumpkin' } },
  { id: 'snowman', name: 'Snowman', emoji: '⛄', footprint: 0.4, globe: { type: 'snowman' } },
  { id: 'igloo', name: 'Igloo', emoji: '🧊', footprint: 1, globe: { type: 'igloo' } },
  { id: 'present', name: 'Present', emoji: '🎁', footprint: 0.25, globe: { type: 'present' } },
  { id: 'jar', name: 'Jar', emoji: '🫙', footprint: 0.3, globe: { type: 'jar' } },
  { id: 'cupcake', name: 'Cupcake', emoji: '🧁', footprint: 0.4, globe: { type: 'cupcake' } },
  { id: 'candy-cane', name: 'Candy cane', emoji: '🍬', footprint: 0.3, globe: { type: 'candyCane' } },
  { id: 'gumdrops', name: 'Gumdrops', emoji: '🟣', footprint: 0.5, globe: { type: 'gumdrops' } },
  { id: 'lollipop', name: 'Lollipop tree', emoji: '🍭', footprint: 0.6, globe: { type: 'lollipop' } },
  { id: 'up-logo', name: 'UP logo', emoji: '🆙', footprint: 0.7, globe: { type: 'upLogo' } },
  { id: 'lukso-logo', name: 'LUKSO logo', emoji: '🔷', footprint: 0.7, globe: { type: 'luksoLogo' } },
]

export const STARTER_IDS = new Set(STARTER_KIT.map((item) => item.id))

/** A starter kit item by id, or null. */
export const findStarter = (id) => STARTER_KIT.find((item) => item.id === id) ?? null
