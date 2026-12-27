/**
 * @file lib/music/error.js
 * @description A refusal whose message can be shown to the person who asked. Anything else that goes
 * wrong is logged and kept vague.
 */

export class MusicError extends Error {
  constructor(message, status = 400, problems = null) {
    super(message)
    this.status = status
    // For a form: what is wrong with which field (lib/music/rules.js)
    this.problems = problems
  }
}
