/*
 * Hard rule 11 for text a player reads: Australian English and no em dash. Shared by the strings
 * table's test and the system files' test, so the two hold copy to the same words.
 */

/** American spellings that Australian English writes another way. */
export const AMERICAN: readonly string[] = Object.freeze([
  'color',
  'center',
  'behavior',
  'favor',
  'gray',
]);

/** An em dash or an en dash. Written as escapes, so no file holds a dash character of its own. */
export const DASH = /[\u2014\u2013]/;

/** Each American word of AMERICAN that `text` holds as a whole word, in any case. */
export function americanWords(text: string): string[] {
  return AMERICAN.filter((word) => new RegExp(`\\b${word}\\b`, 'i').test(text));
}
