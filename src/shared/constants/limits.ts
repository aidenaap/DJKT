/** Largest playlist file accepted, in characters (about 20 MB). Exports of thousands of tracks stay well below this. */
export const MAX_IMPORT_CHARS = 20_000_000;

/** Best candidates kept per track for review. */
export const MAX_CANDIDATES_PER_TRACK = 5;

/** A run stops after this many tracks in a row fail to reach the source (offline, source down). */
export const MAX_CONSECUTIVE_FAILURES = 3;

/** Step 06 builds a DJ set only from at least this many downloaded, analyzed tracks. */
export const MIN_SET_TRACKS = 4;
