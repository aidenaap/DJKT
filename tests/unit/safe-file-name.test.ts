import { describe, expect, it } from 'vitest';
import { safeFileName } from '../../src/core/downloads/yt-dlp';

describe('safeFileName', () => {
  it('turns project names into Windows-safe folder names', () => {
    expect(safeFileName('Road <Trip>: "Mix" a/b\\c|d?e*')).toBe('Road Trip Mix abcde');
    expect(safeFileName('Summer...  ')).toBe('Summer');
    expect(safeFileName('???')).toBe('Untitled');
  });

  it('replaces reserved device names, with or without an extension', () => {
    expect(safeFileName('CON')).toBe('Untitled');
    expect(safeFileName('aux.mix')).toBe('Untitled');
    expect(safeFileName('Concert')).toBe('Concert');
  });
});
