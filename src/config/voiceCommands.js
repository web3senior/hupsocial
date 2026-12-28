/**
 * @file config/voiceCommands.js
 * @description What the voice assistant can do and what members are told about it: one list behind
 * the command parser, the model's action tool, the panel's guide and the Help page.
 */

import { ASSISTANT_NAME } from './hupi.js'

/** What members know the voice feature as. The assistant (config/hupi.js) is who answers the questions asked through it. */
export const VOICE_NAME = 'Updraft'

/** Actions with nothing to fill in. The keys are the names the model picks them by. */
export const VOICE_ACTIONS = {
  like: { type: 'like' },
  unlike: { type: 'unlike' },
  read: { type: 'read' },
  reply: { type: 'reply' },
  radio_on: { type: 'radio', on: true },
  radio_off: { type: 'radio', on: false },
  volume_up: { type: 'volume', delta: 0.2 },
  volume_down: { type: 'volume', delta: -0.2 },
  scroll_down: { type: 'scroll', to: 'down' },
  scroll_up: { type: 'scroll', to: 'up' },
  scroll_top: { type: 'scroll', to: 'top' },
  back: { type: 'back' },
  guide: { type: 'guide' },
}

/**
 * The guide, in the order it is shown. Each `say` works exactly as written (pnpm voice:test checks),
 * so the panel can run it on a tap.
 */
export const VOICE_GUIDE = [
  {
    title: 'The post on your screen',
    commands: [
      { say: 'Read this post', does: 'Reads it aloud. Tap the dots to stop.' },
      { say: 'Like this', does: 'Taps its heart for you.' },
      { say: 'Unlike this', does: 'Takes your like back.' },
      { say: 'Reply to this', does: 'Opens the reply box.' },
    ],
  },
  {
    title: 'Get around',
    commands: [
      { say: 'Open notifications', does: 'Opens any page by its name.' },
      { say: 'Search for music', does: 'Searches people and posts.' },
      { say: 'Scroll down', does: 'Also “scroll up” and “back to the top”.' },
      { say: 'Go back', does: 'Returns to the page before.' },
    ],
  },
  {
    title: 'Write',
    commands: [{ say: 'Write a post saying good morning', does: 'Fills in a draft. You check it and post it yourself.' }],
  },
  {
    title: 'Swap',
    commands: [{ say: 'Swap 0.1 ETH to LYX', does: 'Opens the swap form filled in. You check the price and confirm it yourself.' }],
  },
  {
    title: 'Radio',
    commands: [
      { say: 'Play the radio', does: 'Turns Hup Radio on.' },
      { say: 'Volume up', does: 'Also “volume down”.' },
      { say: 'Stop the radio', does: 'Turns it off.' },
    ],
  },
  {
    title: `Ask ${ASSISTANT_NAME}`,
    // These reach the model, which needs a signed-in wallet; everything above works without one
    asksHupi: true,
    commands: [
      { say: 'What did I miss?', does: 'Sums up what happened while you were away.' },
      { say: 'What’s trending right now?', does: 'Tells you which posts people are talking about.' },
      { say: 'Who’s top of the leaderboard?', does: 'Or anything else about Hup, in your own words.' },
    ],
  },
]
