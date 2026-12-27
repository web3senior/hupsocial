/**
 * @file lib/music/allowance.js
 * @description What somebody can make and upload, and what it costs, in words. Shared by the pages and the server.
 */

const listOf = new Intl.ListFormat('en')
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', trailingZeroDisplay: 'stripIfInteger' })

/** "$0.25" */
export const inDollars = (usd) => dollars.format(usd)

const songs = (count) => `${count} ${count === 1 ? 'song' : 'songs'}`

/** What an artist is good for with an offer (readMusicOffer): "make songs with it for $0.25 each and upload songs made elsewhere". */
export const offerInWords = ({ priceUsd, uploads }) => listOf.format([priceUsd && `make songs with it for ${inDollars(priceUsd)} each`, uploads > 0 && 'upload songs made elsewhere'].filter(Boolean))

/**
 * Why no song can be made now, or undefined when one can.
 * @param {object} allowance What readAllowance() says.
 */
export const whyNoSong = ({ why, paid }) =>
  ({
    studio: 'Songs can’t be made on this Hup yet.',
    closed: 'Making songs is not open yet.',
    everyone: 'All songs for today have been made. Come back tomorrow.',
    failures: `Too many of your songs failed today. Come back tomorrow.${paid ? ' What you paid stays good.' : ''}`,
  })[why]

/** Whether waiting does not help: the door is shut. */
export const isOver = ({ why }) => why === 'studio' || why === 'closed'

/** Why no song can be uploaded now, or undefined when one can. */
export const whyNoUpload = ({ uploads: { why, each } }) =>
  ({
    studio: 'Songs can’t be uploaded on this Hup yet.',
    closed: 'Uploading songs is not open yet.',
    used: `You have ${songs(each)} from elsewhere here, and that is all there is room for. Delete one to make room.`,
  })[why]

/** What somebody can add, and what it costs: "A song made with AI costs $0.25. You can upload 47 more songs for free." */
export const leftInWords = (allowance) => {
  const { paid, prices, uploads } = allowance
  const price = Math.min(...Object.values(prices))
  const making = whyNoSong(allowance) ?? (paid ? `You have paid for ${songs(paid)} that ${paid === 1 ? 'is' : 'are'} not made yet.` : `A song made with AI costs ${inDollars(price)}.`)
  return uploads.why ? making : `${making} You can upload ${uploads.left} more ${uploads.left === 1 ? 'song' : 'songs'} for free.`
}

/** Whether somebody can bring another song here, made or uploaded. */
export const mayAdd = (allowance) => !isOver(allowance) || !allowance.uploads.why
