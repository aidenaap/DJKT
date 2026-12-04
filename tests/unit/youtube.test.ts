import { describe, expect, it } from 'vitest';
import { parseVideoTitle, readSearchOutput, toCandidate } from '../../src/core/providers/search/youtube';
import { safeFileName } from '../../src/core/downloads/yt-dlp';
import { scoreCandidate } from '../../src/core/matching/scoring';

const query = { title: 'Midnight City', artist: 'M83', album: 'Hurry Up, We’re Dreaming', durationMs: 243_000, isrc: null };

describe('parseVideoTitle', () => {
  it('splits "Artist - Title" and drops upload noise', () => {
    expect(parseVideoTitle('M83 - Midnight City (Official Audio)', 'M83VEVO')).toEqual({ artist: 'M83', title: 'Midnight City' });
    expect(parseVideoTitle('M83 – Midnight City [Lyric Video]', 'Lyrics Hub')).toEqual({ artist: 'M83', title: 'Midnight City' });
  });

  it('keeps version parts so scoring can see them', () => {
    expect(parseVideoTitle('M83 - Midnight City (Official Video)', 'M83VEVO').title).toBe('Midnight City (Official Video)');
  });

  it('uses the channel as the artist for Topic channels, even with a dash in the title', () => {
    expect(parseVideoTitle('Midnight City - Remastered 2011', 'M83 - Topic')).toEqual({ artist: 'M83', title: 'Midnight City - Remastered 2011' });
  });
});

describe('YouTube candidates', () => {
  it('reads flat search output and skips non-videos', () => {
    const json = JSON.stringify({
      entries: [
        { id: 'dX3k_QDnzHE', title: 'Midnight City', channel: 'M83 - Topic', duration: 243.4 },
        { id: 'UCxxxxxxxxxxxxxxxx', title: 'A channel', channel: 'X' },
        { id: 'abcdefghijk', title: 'No duration', uploader: 'Someone' },
      ],
    });
    expect(readSearchOutput(json)).toEqual([
      { id: 'dX3k_QDnzHE', title: 'Midnight City', channel: 'M83 - Topic', durationMs: 243_400 },
      { id: 'abcdefghijk', title: 'No duration', channel: 'Someone', durationMs: null },
    ]);
  });

  it('scores a Topic upload high and a music video lower', () => {
    const topic = scoreCandidate(query, toCandidate({ id: 'dX3k_QDnzHE', title: 'Midnight City', channel: 'M83 - Topic', durationMs: 243_000 }));
    const video = scoreCandidate(query, toCandidate({ id: 'abcdefghijk', title: 'M83 - Midnight City (Official Video)', channel: 'M83VEVO', durationMs: 252_000 }));
    expect(topic.score).toBeGreaterThanOrEqual(90);
    expect(video.versionTags).toContain('music-video');
    expect(video.score).toBeLessThan(70);
  });
});

describe('safeFileName', () => {
  it('removes characters Windows rejects and reserved names', () => {
    expect(safeFileName('AC/DC - What? "Live": <1979>.')).toBe('ACDC - What Live 1979');
    expect(safeFileName('CON')).toBe('Untitled');
  });
});
