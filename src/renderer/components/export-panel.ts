import type { Track } from '../../shared/types/api';
import { el, errorMessage } from './dom';

interface Options {
  projectId: number;
  tracks: () => Track[];
}

const downloaded = (t: Track) => t.download?.status === 'done';
const plural = (n: number) => `${n.toLocaleString()} track${n === 1 ? '' : 's'}`;

/** Processing step 05: rekordbox.xml and .m3u8 for DJ software, and an optional zip with the audio. */
export function createExportPanel({ projectId, tracks }: Options) {
  const start = el('button', { type: 'button', class: 'btn' });
  const reveal = el('button', { type: 'button', class: 'btn btn-secondary', hidden: '' }, 'Show in folder');
  const chip = el('span', { class: 'status-badge', 'data-status': 'pending' }, 'Not started');
  const bar = el('progress', { class: 'match-progress', max: '1', value: '0', 'aria-label': 'Tracks ready to export', 'data-state': 'idle' });
  const status = el('p', { role: 'status', 'aria-live': 'polite', class: 'text-sm font-semibold' });
  const count = el('p', { class: 'text-sm tabular-nums' });
  const zip = el('input', { type: 'checkbox', id: 'export-zip' });

  const element = el(
    'section',
    { 'aria-labelledby': 'export-heading', class: 'panel' },
    el('div', { class: 'panel-head' }, el('span', { class: 'step', 'aria-hidden': 'true' }, '05'), el('h2', { id: 'export-heading' }, 'Export')),
    el(
      'div',
      { class: 'panel-body' },
      el(
        'p',
        { class: 'panel-text' },
        'Writes a rekordbox.xml with BPM, key and beat grid, and an .m3u8 playlist for Mixxx, VirtualDJ and similar apps, to this project’s folder. MP3 files also carry BPM and key in their tags from step 04.',
      ),
      el('div', { class: 'panel-text flex items-center gap-2' }, zip, el('label', { for: 'export-zip' }, 'Also make a zip with the audio and the .m3u8, to copy to another PC')),
      el(
        'details',
        { class: 'panel-text' },
        el('summary', { class: 'font-semibold text-ink' }, 'Import into rekordbox'),
        el(
          'ol',
          { class: 'mt-2 flex list-decimal flex-col gap-1 pl-5' },
          el('li', {}, 'In rekordbox, open Preferences, then Advanced, then Database.'),
          el('li', {}, 'Under rekordbox xml, set Imported Library to the exported rekordbox.xml.'),
          el('li', {}, 'In Preferences, then View, then Layout, turn on rekordbox xml.'),
          el('li', {}, 'In the sidebar, open rekordbox xml, then Playlists. Right-click the playlist and choose Import Playlist.'),
        ),
        el('p', { class: 'mt-2' }, 'In Mixxx or VirtualDJ, add the .m3u8 file as a playlist.'),
      ),
    ),
    el('div', { class: 'panel-controls' }, el('div', { class: 'panel-meter' }, el('div', { class: 'panel-meter-row' }, count, chip), bar), status, el('div', { class: 'panel-actions' }, start, reveal)),
  );

  let busy = false;

  function refresh(): void {
    if (busy) return;
    const all = tracks();
    const ready = all.filter(downloaded).length;
    start.textContent = `Export ${plural(ready)}`;
    start.className = `btn ${ready ? 'btn-primary' : 'btn-secondary'}`;
    start.disabled = ready === 0;
    bar.max = Math.max(all.length, 1);
    bar.value = ready;
    count.textContent = ready ? `${ready.toLocaleString()} of ${all.length.toLocaleString()} tracks downloaded and ready` : 'Download tracks first; only saved audio can be exported.';
  }

  start.addEventListener('click', async () => {
    busy = true;
    start.disabled = true;
    start.textContent = 'Exporting…';
    status.textContent = zip.checked ? 'Exporting and zipping the audio. Large playlists can take a minute.' : 'Exporting…';
    try {
      const r = await window.api.exports.start({ projectId, zip: zip.checked });
      const missing = r.tracks - r.analyzed;
      status.textContent = `Exported ${plural(r.tracks)}${r.zipPath ? ' and made a zip' : ''}.${missing ? ` ${plural(missing)} without BPM and key; run step 04 to add them.` : ''}`;
      [chip.dataset['status'], chip.textContent] = ['done', 'Exported'];
      reveal.hidden = false;
    } catch (e) {
      status.textContent = `Export failed. ${errorMessage(e)}`;
      [chip.dataset['status'], chip.textContent] = ['failed', 'Failed'];
    } finally {
      busy = false;
      refresh();
    }
  });
  reveal.addEventListener('click', () => {
    window.api.exports.reveal(projectId).catch((e: unknown) => (status.textContent = errorMessage(e)));
  });

  refresh();
  return { element, refresh };
}
