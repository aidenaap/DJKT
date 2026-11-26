export type VersionTag =
  | 'live'
  | 'remix'
  | 'acoustic'
  | 'instrumental'
  | 'karaoke'
  | 'cover'
  | 'sped-up'
  | 'slowed'
  | 'music-video'
  | 'edit'
  | 'extended'
  | 'demo'
  | 'clean'
  | 're-recording'
  | 'remaster';

/** strong and medium conflicts are penalized; soft ones (a remaster of the same recording) only cost version points. */
export type Severity = 'strong' | 'medium' | 'soft';

const RULES: { tag: VersionTag; label: string; severity: Severity; pattern: RegExp }[] = [
  { tag: 'live', label: 'Live', severity: 'strong', pattern: /\blive\b|\bunplugged\b|\bin concert\b/ },
  { tag: 'remix', label: 'Remix', severity: 'strong', pattern: /\bremix(ed)?\b|\brmx\b|\brework\b|\bbootleg\b|\bvip\b|\bdub\b|(?<!\b(original|album|radio|extended|single|mono|stereo|main) )\bmix\b/ },
  { tag: 'acoustic', label: 'Acoustic', severity: 'strong', pattern: /\bacoustic\b|\bunplugged\b/ },
  { tag: 'instrumental', label: 'Instrumental', severity: 'strong', pattern: /\binstrumental\b/ },
  { tag: 'karaoke', label: 'Karaoke', severity: 'strong', pattern: /\bkaraoke\b|\bin the style of\b|\bbacking track\b|\boriginally performed by\b/ },
  { tag: 'cover', label: 'Cover', severity: 'strong', pattern: /\bcover\b|\btribute\b/ },
  { tag: 'sped-up', label: 'Sped up', severity: 'strong', pattern: /\bsped up\b|\bspeed up\b|\bnightcore\b/ },
  { tag: 'slowed', label: 'Slowed', severity: 'strong', pattern: /\bslowed\b|\breverb\b/ },
  { tag: 'music-video', label: 'Music video', severity: 'strong', pattern: /\bvideo\b|\bvisuali[sz]er\b/ },
  { tag: 'edit', label: 'Edit', severity: 'medium', pattern: /\bedit\b|\bradio (mix|version)\b/ },
  { tag: 'extended', label: 'Extended', severity: 'medium', pattern: /\bextended\b|\b12 ?(inch|")|\bclub version\b/ },
  { tag: 'demo', label: 'Demo', severity: 'medium', pattern: /\bdemo\b/ },
  { tag: 'clean', label: 'Clean', severity: 'medium', pattern: /\bclean\b|\bcensored\b/ },
  { tag: 're-recording', label: 'Re-recording', severity: 'medium', pattern: /\btaylors version\b|\bre ?record(ed|ing)?\b/ },
  { tag: 'remaster', label: 'Remaster', severity: 'soft', pattern: /\bremaster(ed)?\b/ },
];

export const VERSION_LABELS = Object.fromEntries(RULES.map((r) => [r.tag, r.label])) as Record<VersionTag, string>;
export const VERSION_SEVERITY = Object.fromEntries(RULES.map((r) => [r.tag, r.severity])) as Record<VersionTag, Severity>;

const FEAT = /^(?:feat\.?|ft\.?|featuring|with)\s+(.+)$/i;

/** Lowercase, apostrophes dropped, other punctuation as spaces. Keeps every word, so no version term is lost. */
const plain = (text: string) => text.toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}"]+/gu, ' ');

export function detectTags(text: string): VersionTag[] {
  const p = plain(text);
  return RULES.filter((r) => r.pattern.test(p)).map((r) => r.tag);
}

export interface SplitTitle {
  /** Title without trailing version or "feat." parts. Used for comparison and search, never stored in place of the title. */
  core: string;
  tags: VersionTag[];
  featured: string[];
}

/**
 * Peels trailing "(…)", "[…]" and " - …" parts off a title, but only parts that name a version or a featured
 * artist. "Song (Part 2)" keeps its suffix; "Live Forever" keeps its title because only suffixes are read for tags.
 */
export function splitTitle(title: string, extra: string | null = null): SplitTitle {
  let core = title.trim();
  const segments: string[] = [];
  const featured: string[] = [];
  for (;;) {
    const m = /\s*[([]([^()[\]]*)[)\]]\s*$/.exec(core) ?? /\s+[-–—]\s+([^-–—]+)$/.exec(core);
    if (!m || m.index === 0) break;
    const segment = m[1]!.trim();
    const feat = FEAT.exec(segment);
    if (feat) featured.push(feat[1]!);
    else if (detectTags(segment).length > 0) segments.push(segment);
    else break;
    core = core.slice(0, m.index).trim();
  }
  const inline = /\s+(?:feat\.?|ft\.?|featuring)\s+(.+)$/i.exec(core);
  if (inline && inline.index > 0) {
    featured.push(inline[1]!);
    core = core.slice(0, inline.index).trim();
  }
  const tags = new Set(detectTags([...segments, extra ?? ''].join(' ')));
  return { core, tags: [...tags], featured };
}
