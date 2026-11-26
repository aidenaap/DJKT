import { describe, expect, it } from 'vitest';
import { splitTitle } from '../../src/core/matching/version-detection';
import { splitArtists } from '../../src/core/matching/text';

describe('splitTitle', () => {
  it.each([
    ['Song Title (Remastered 2011)', 'Song Title', ['remaster']],
    ['Song Title - Live', 'Song Title', ['live']],
    ['Song Title - Live at Wembley / 1986', 'Song Title', ['live']],
    ['Song Title (Radio Edit)', 'Song Title', ['edit']],
    ['Song Title [Extended Mix]', 'Song Title', ['extended']],
    ['Song Title (Artist B Remix)', 'Song Title', ['remix']],
    ['Song Title (Acoustic Version)', 'Song Title', ['acoustic']],
    ['Song Title (Instrumental)', 'Song Title', ['instrumental']],
    ['Song Title (Karaoke Version)', 'Song Title', ['karaoke']],
    ['Song Title (Official Music Video)', 'Song Title', ['music-video']],
    ['Song Title (Taylor’s Version)', 'Song Title', ['re-recording']],
    ['Song Title (Original Mix)', 'Song Title (Original Mix)', []],
  ])('%s', (title, core, tags) => {
    const split = splitTitle(title);
    expect(split.core).toBe(core);
    expect(split.tags).toEqual(tags);
  });

  it('keeps words that are part of the real title', () => {
    expect(splitTitle('Live Forever')).toEqual({ core: 'Live Forever', tags: [], featured: [] });
    expect(splitTitle('Song (Part 2)').core).toBe('Song (Part 2)');
  });

  it('pulls featured artists out of the title', () => {
    expect(splitTitle('Song (feat. Artist B) - Radio Edit')).toEqual({ core: 'Song', tags: ['edit'], featured: ['Artist B'] });
    expect(splitTitle('Song feat. Artist B').featured).toEqual(['Artist B']);
  });

  it('reads version hints from source notes', () => {
    expect(splitTitle('Song', 'live, 2004-07-10: Some Venue').tags).toEqual(['live']);
  });
});

describe('splitArtists', () => {
  it('splits common credit separators', () => {
    expect(splitArtists('Artist A, Artist B feat. Artist C')).toEqual(['Artist A', 'Artist B', 'Artist C']);
    expect(splitArtists('Solo')).toEqual(['Solo']);
  });
});
