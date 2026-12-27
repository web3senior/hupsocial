/**
 * @file lib/music/cover.js
 * @description Which picture stands for a song: the server gives its own or its album's as `cover`, and
 * without either it is the face of its artist. An artist alone is given as `{ artist }`.
 */

export const coverOf = ({ cover, artist }) => cover ?? artist.picture

/** Whether that picture was made for it, rather than borrowed from its artist. */
export const hasOwnCover = ({ cover, artist }) => Boolean(cover) && cover !== artist.picture
