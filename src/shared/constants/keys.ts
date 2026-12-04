/** The 24 keys in analyzer spelling (ID3 TKEY form), in Camelot wheel order. Matches analyzer/audio_analyzer/key.py. */
export const KEYS = [
  ['G#m', '1A'], ['B', '1B'], ['Ebm', '2A'], ['F#', '2B'], ['Bbm', '3A'], ['Db', '3B'], ['Fm', '4A'], ['Ab', '4B'],
  ['Cm', '5A'], ['Eb', '5B'], ['Gm', '6A'], ['Bb', '6B'], ['Dm', '7A'], ['F', '7B'], ['Am', '8A'], ['C', '8B'],
  ['Em', '9A'], ['G', '9B'], ['Bm', '10A'], ['D', '10B'], ['F#m', '11A'], ['A', '11B'], ['C#m', '12A'], ['E', '12B'],
] as const;

export type KeyName = (typeof KEYS)[number][0];
export const KEY_NAMES = KEYS.map(([k]) => k) as [KeyName, ...KeyName[]];
export const camelotOf = (key: KeyName): string => KEYS.find(([k]) => k === key)![1];
