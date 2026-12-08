/**
 * @file config/islandLore.js
 * @description The Book of Hup: Hup Island's story, as the magical book on the lectern by the
 * waterfall tells it (components/island/LoreBook.jsx), and the eight runes carved round the sealed
 * door behind the waterfall (components/island/HupLore.jsx). Edit the story here: each chapter is
 * a numeral, a title and its paragraphs. The book's last chapter is left blank; it fills in as the
 * island's story happens.
 *
 * Each rune's `glyph` is an SVG path in a 24 by 24 box, drawn as a line (never filled): the book
 * draws it as SVG and the door carves it with Path2D, so the two always match.
 */

export const LORE_TITLE = 'The Book of Hup'
export const LORE_SUBTITLE = 'As the island remembers it'

/**
 * The treasure behind the door, shown on the book's cover and on the notice board by the lectern.
 * `live` stays false until the rune hunt opens: until then both say it hasn't begun.
 */
export const LORE_TREASURE = {
  lyx: 1000,
  live: false,
  soon: 'The hunt for the eight runes begins soon.',
}

export const LORE_CHAPTERS = [
  {
    numeral: 'I',
    title: 'The Mountain Says Hup',
    text: [
      'Long ago there was only sea. Then, one night, the water boiled and a mountain pushed up out of the deep, shouting a single word as it broke the surface: HUP!',
      'Fire ran down its sides and cooled into black rock. Sparks flew out across the water and became thirty-six little islands, ringed around their mother like children around a fire.',
    ],
  },
  {
    numeral: 'II',
    title: 'The Green Years',
    text: [
      'Birds carried seeds from far shores. Palms took root, grass crept up the slopes, and a spring burst from the mountain’s heart and fell as a waterfall into a clear pool.',
      'Fishers came and built a lighthouse so no ship would be lost on the reef. For a hundred years, Hup was the quietest place in the world.',
    ],
  },
  {
    numeral: 'III',
    title: 'The War of the Grey Waters',
    text: [
      'Then the great fleets came to fight over the open sea. Caught between them was the Night Gull, a pirate ship under Captain Ignatius Blackwater.',
      'Her hold was so full of gold she sat low in the water and slow as a turtle. The Admiral’s ships were closing in. To escape, the Night Gull had to get lighter.',
    ],
  },
  {
    numeral: 'IV',
    title: 'The Night of the Storm',
    text: [
      'In a howling storm they reached Hup Island. Behind the waterfall the crew found a cave, carried in every chest, and sealed it with a great stone door.',
      'The captain locked it twice. The first lock was iron, and only his Great Key could turn it. He wore that key around his neck.',
      'The second was a seal of eight runes. He carved each rune on a stone and gave one to each of his eight mates, so no single pirate could ever open the door alone.',
    ],
  },
  {
    numeral: 'V',
    title: 'The Lost Runes',
    text: [
      'At dawn the Night Gull fled, light and fast, and escaped the Admiral. But the storm took its price.',
      'Waves swept the eight mates overboard as they left, and their rune stones sank into the sands of Hup, scattered and buried. The captain still had his key, but without the runes the door would never open.',
    ],
  },
  {
    numeral: 'VI',
    title: 'The Ship That Never Lands',
    text: [
      'The war ended long ago, but the Night Gull never left. She still circles the island, and her captain still watches through his spyglass, the Great Key hanging at his chest.',
      'Trader Pete swears that on foggy nights he hears oars. Some say the pirates row ashore in the fog to dig for their lost runes.',
      'Whoever finds them first will hold half the secret of Hup. The other half hangs around the captain’s neck.',
    ],
  },
]

/** The book's last chapter: its pages are still blank, and write themselves as the story happens. */
export const LORE_BLANK = {
  numeral: 'VII',
  text: 'The rest of the pages are blank. The book is writing them as it happens…',
}

/** The eight runes of the door's seal, in the order they sit round it (left side bottom up, then right). */
export const LORE_RUNES = [
  { id: 'tide', name: 'Rune of the Tide', glyph: 'M3 10 Q6.5 6 10 10 T17 10 T21 9 M3 16 Q6.5 12 10 16 T17 16 T21 15' },
  { id: 'ember', name: 'Rune of the Ember', glyph: 'M12 3 C15 8 18 10 18 14 A6 6 0 0 1 6 14 C6 10 9 9 12 3 Z M12 11 C13.5 13 14.5 14 14.5 15.5 A2.5 2.5 0 0 1 9.5 15.5 C9.5 14 10.5 13 12 11 Z' },
  { id: 'gull', name: 'Rune of the Gull', glyph: 'M3 11 Q7.5 6 12 12 Q16.5 6 21 11 M9 17 Q10.5 15.5 12 17.5 Q13.5 15.5 15 17' },
  { id: 'storm', name: 'Rune of the Storm', glyph: 'M14 2 L6 13 H11 L9 22 L18 10 H13 L14 2 Z' },
  { id: 'moon', name: 'Rune of the Moon', glyph: 'M15 4 A8.5 8.5 0 1 0 20 17 A7 7 0 1 1 15 4 Z' },
  { id: 'palm', name: 'Rune of the Palm', glyph: 'M12 21 Q13 15 12 9 M12 9 Q8 6 4 8 M12 9 Q16 6 20 8 M12 9 Q10 4 7 3 M12 9 Q14 4 17 3' },
  { id: 'reef', name: 'Rune of the Reef', glyph: 'M12 21 V12 M12 15 L8 11 V7 M12 13 L16 9 V5 M8 9 L5 7 M16 7 L19 5' },
  { id: 'star', name: 'Rune of the Star', glyph: 'M12 3 L14.6 9.2 L21 9.6 L16 13.8 L17.6 20.2 L12 16.6 L6.4 20.2 L8 13.8 L3 9.6 L9.4 9.2 Z' },
]
