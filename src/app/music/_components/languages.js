import { languageById, SONG_LANGUAGES } from '@/config/music'

/** The languages of songs for a select, each by its own name first. */
export const LANGUAGE_CHOICES = SONG_LANGUAGES.map(({ id, label, name }) => ({ value: id, label: label === name ? label : `${label} (${name})` }))

/** The language of the browser, when it is one of them. */
export const ownLanguage = () => languageById(navigator.language?.slice(0, 2)).id
