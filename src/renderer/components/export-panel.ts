import type { ExportTarget, Track } from '../../shared/types/api';
import { el, errorMessage } from './dom';
import type { RunLock } from './run-lock';

interface Options {
  projectId: number;
  tracks: () => Track[];
  /** Shared by the project's steps: one run at a time. */
  lock: RunLock;
}

const downloaded = (t: Track) => t.download?.status === 'done';
const plural = (n: number) => `${n.toLocaleString()} track${n === 1 ? '' : 's'}`;

/** One collapsible how-to: the app, what it reads, and numbered steps. */
function guide(app: string, reads: string, steps: string[]): HTMLDetailsElement {
  return el(
    'details',
    { class: 'guide' },
    el('summary', {}, el('span', { class: 'guide-title' }, el('span', { class: 'font-semibold text-ink' }, app), el('span', { class: 'guide-reads' }, reads))),
    el('ol', { class: 'mt-2 flex list-decimal flex-col gap-1 pl-5' }, ...steps.map((step) => el('li', {}, step))),
  );
}

const TARGETS: { value: ExportTarget; label: string }[] = [
  { value: 'rekordbox', label: 'rekordbox' },
  { value: 'serato', label: 'Serato DJ' },
  { value: 'traktor', label: 'Traktor' },
];

/** What each target writes, shown under the picker. */
const TARGET_HELP: Record<ExportTarget, string> = {
  rekordbox: 'Writes a rekordbox.xml with BPM, key, beat grid, hot cues and memory cues.',
  serato: 'Writes hot cues A to H and the beat grid into each MP3’s tags, where Serato reads them. Memory-only cues have no Serato equivalent.',
  traktor: 'Writes a Traktor .nml with BPM, key, beat grid, hot cues and stored cues.',
};

/** How to open the export in the chosen app. */
const GUIDES: Record<ExportTarget, [title: string, reads: string, steps: string[]]> = {
  rekordbox: [
    'Import into rekordbox',
    'rekordbox.xml',
    [
      'In rekordbox, open Preferences, then Advanced, then Database.',
      'Under rekordbox xml, set Imported Library to the exported rekordbox.xml.',
      'In Preferences, then View, then Layout, turn on rekordbox xml.',
      'In the sidebar, open rekordbox xml, then Playlists. Right-click the playlist and choose Import Playlist.',
    ],
  ],
  serato: [
    'Import into Serato DJ',
    'cues in the MP3 tags, playlist in the .m3u8',
    [
      'Open the export folder in File Explorer.',
      'Drag the .m3u8 file onto Crates in Serato’s library. It becomes a crate, and Serato reads the cues as it adds each track.',
      'For tracks already in Serato, select them and choose Rescan ID3 Tags in the Files panel so the new cues load.',
    ],
  ],
  traktor: [
    'Import into Traktor',
    'Traktor .nml',
    [
      'In Traktor’s browser tree, right-click Playlists and choose Import Playlist.',
      'Choose the exported .nml file. The playlist appears with each track’s grid, key and cues.',
      'If a track is already in your collection, Traktor may keep its old cues. Remove it from the collection first to load the new ones.',
    ],
  ],
};

/** Processing step 05: the chosen DJ app's cues (rekordbox.xml, Serato tags or a Traktor .nml), an .m3u8, and an optional portable zip. */
export function createExportPanel({ projectId, tracks, lock }: Options) {
  const start = el('button', { type: 'button', class: 'btn btn-primary' });
  const reveal = el('button', { type: 'button', class: 'btn btn-secondary', hidden: '' }, 'Show in folder');
  const chip = el('span', { class: 'status-badge', 'data-status': 'pending' }, 'Not started');
  const bar = el('progress', { class: 'match-progress', max: '1', value: '0', 'aria-label': 'Tracks ready to export', 'data-state': 'idle' });
  const status = el('p', { role: 'status', 'aria-live': 'polite', class: 'text-sm font-semibold' });
  const count = el('p', { class: 'text-sm tabular-nums' });

  // The DJ app comes first: nothing is exported until one is chosen.
  let target: ExportTarget | null = null;
  const targetHelp = el('p', { id: 'export-target-help', class: 'text-sm text-ink-soft' }, 'Choose the app you will play from. Export unlocks once you pick one.');
  const radios = TARGETS.map(({ value, label }) => {
    const radio = el('input', { type: 'radio', name: `export-app-${projectId}`, id: `export-app-${value}`, value, class: 'segmented-input', 'aria-describedby': 'export-target-help' });
    radio.addEventListener('change', () => {
      target = value;
      showTarget();
      refresh();
    });
    return [radio, el('label', { for: `export-app-${value}`, class: 'segmented-option' }, label)] as const;
  });
  const picker = el(
    'fieldset',
    { class: 'panel-text flex flex-col gap-2' },
    el('legend', { class: 'mb-2 font-semibold' }, 'Export for'),
    el('div', { class: 'segmented' }, ...radios.flat()),
    targetHelp,
  );

  const zip = el('input', { type: 'checkbox', id: 'export-zip', 'aria-controls': 'export-folder-field' });
  const folderKey = `export-target-${projectId}`;
  const folderInput = el('input', {
    id: 'export-folder',
    class: 'field-input w-full',
    value: localStorage.getItem(folderKey) ?? '',
    placeholder: 'C:\\Users\\Name\\Music\\Friday warm-up',
    spellcheck: 'false',
    'aria-describedby': 'export-folder-hint',
  });
  const folderHint = el('p', { id: 'export-folder-hint', class: 'text-sm text-ink-soft' });
  const folderField = el('div', { class: 'flex flex-col gap-1' }, el('label', { for: 'export-folder', class: 'font-semibold' }, 'Folder on the other computer'), folderInput, folderHint);
  const seratoZipNote = el('p', { class: 'text-sm text-ink-soft' }, 'Serato’s cues are inside the MP3s, so the zip works from any folder. Unzip it, then drag the .m3u8 onto Crates.');
  const zipOptions = el('div', { id: 'export-folder-field', class: 'flex max-w-xl flex-col gap-1 pl-7', hidden: '' }, folderField, seratoZipNote);
  zip.addEventListener('change', () => (zipOptions.hidden = !zip.checked));
  folderInput.addEventListener('change', () => localStorage.setItem(folderKey, folderInput.value.trim()));

  const guides = el('div', { class: 'guide-list panel-text', hidden: '' });

  /** Help, zip options and how-tos for the chosen app. */
  function showTarget(): void {
    if (!target) return;
    targetHelp.textContent = TARGET_HELP[target];
    const file = target === 'traktor' ? '.nml' : 'rekordbox.xml';
    folderField.hidden = target === 'serato';
    seratoZipNote.hidden = target !== 'serato';
    folderHint.textContent = `Where you will unzip it, such as C:\\Users\\Name\\Music\\Friday warm-up or /Users/name/Music/Friday warm-up. The ${file} in the zip points there. The .m3u8 works from any folder.`;
    const [title, reads, steps] = GUIDES[target];
    const move = [
      'Turn on Make a portable zip' + (target === 'serato' ? '.' : ' and enter the folder you will unzip it to on the other computer.'),
      'Export, then copy the zip with a USB drive or a cloud folder.',
      target === 'serato' ? 'On the other computer, unzip it anywhere.' : 'On the other computer, unzip it so the audio files sit directly in that folder.',
      'Import it there using the steps above.',
    ];
    const first = guide(title, reads, steps);
    first.open = true;
    guides.replaceChildren(first, guide('Move to another computer', 'copy the zip, not a single file', move));
    guides.hidden = false;
  }

  const element = el(
    'section',
    { 'aria-labelledby': 'export-heading', class: 'panel' },
    el('div', { class: 'panel-head' }, el('span', { class: 'step', 'aria-hidden': 'true' }, '05'), el('h2', { id: 'export-heading' }, 'Export')),
    el(
      'div',
      { class: 'panel-body' },
      el('p', { class: 'panel-text' }, 'Saves the cues for your DJ app and an .m3u8 playlist, which any app can open, to this project’s folder. MP3 files also carry BPM and key in their tags from step 04.'),
      picker,
      el('div', { class: 'panel-text flex items-center gap-2' }, zip, el('label', { for: 'export-zip' }, 'Make a portable zip for another computer')),
      zipOptions,
      guides,
    ),
    el('div', { class: 'panel-controls' }, el('div', { class: 'panel-meter' }, el('div', { class: 'panel-meter-row' }, count, chip), bar), status, el('div', { class: 'panel-actions' }, start, reveal)),
  );

  let busy = false;

  function refresh(): void {
    if (busy) return;
    const all = tracks();
    const ready = all.filter(downloaded).length;
    start.textContent = target ? `Export ${plural(ready)}` : 'Choose an app to export';
    start.disabled = ready === 0 || !target || lock.blocks('Export');
    reveal.disabled = lock.blocks('Export');
    bar.max = Math.max(all.length, 1);
    bar.value = ready;
    count.textContent = ready ? `${ready.toLocaleString()} of ${all.length.toLocaleString()} tracks downloaded and ready` : 'Download tracks first; only saved audio can be exported.';
  }

  start.addEventListener('click', async () => {
    busy = true;
    lock.set('Export', true);
    start.disabled = true;
    start.textContent = 'Exporting…';
    status.textContent = zip.checked ? 'Exporting and zipping the audio. Large playlists can take a minute.' : 'Exporting…';
    try {
      if (!target) return;
      const folder = zip.checked && target !== 'serato' ? folderInput.value.trim() || null : null;
      const r = await window.api.exports.start({ projectId, target, zip: zip.checked, targetFolder: folder });
      const missing = r.tracks - r.analyzed;
      const zipped = r.zipPath ? (folder ? ` and made a portable zip for ${folder}` : ' and made a zip') : '';
      const serato = r.target === 'serato' ? ` Cues written into ${plural(r.tagged)}${r.tagged < r.tracks ? `; ${plural(r.tracks - r.tagged)} are not MP3s or not analyzed, so they have no Serato cues` : ''}.` : '';
      const repaired = r.repaired ? ` Rewrote ${plural(r.repaired)} from YouTube's streaming M4A format to a standard one so DJ apps can import ${r.repaired === 1 ? 'it' : 'them'}.` : '';
      status.textContent = `Exported ${plural(r.tracks)} for ${TARGETS.find((t) => t.value === r.target)!.label}${zipped}.${serato}${repaired}${missing ? ` ${plural(missing)} without BPM and key; run step 04 to add them.` : ''}`;
      [chip.dataset['status'], chip.textContent] = ['done', 'Exported'];
      reveal.hidden = false;
    } catch (e) {
      status.textContent = `Export failed. ${errorMessage(e)}`;
      [chip.dataset['status'], chip.textContent] = ['failed', 'Failed'];
    } finally {
      busy = false;
      lock.set('Export', false);
      refresh();
    }
  });
  reveal.addEventListener('click', () => {
    window.api.exports.reveal(projectId).catch((e: unknown) => (status.textContent = errorMessage(e)));
  });

  refresh();
  return { element, refresh };
}
