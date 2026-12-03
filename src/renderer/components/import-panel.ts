import type { ColumnMapping, ImportFile, ImportPreview, SourceType, Track } from '../../shared/types/api';
import { MAX_IMPORT_CHARS } from '../../shared/constants/limits';
import { el, errorMessage } from './dom';

const SOURCE_LABELS: Record<SourceType, string> = {
  'spotify-account-export': 'Spotify account data export',
  csv: 'CSV export',
  json: 'JSON export',
};

const MAPPING_FIELDS: { key: keyof ColumnMapping; label: string; required: boolean }[] = [
  { key: 'title', label: 'Track title', required: true },
  { key: 'artist', label: 'Artist', required: true },
  { key: 'album', label: 'Album', required: false },
  { key: 'duration', label: 'Duration', required: false },
  { key: 'isrc', label: 'ISRC', required: false },
];

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

interface Options {
  projectId: number;
  /** Tracks currently in the project, so a re-import can confirm before replacing them. */
  currentCount: () => number;
  onImported: (tracks: Track[]) => void;
}

/** Drag-and-drop or browse import: preview, choose a playlist or map CSV columns, then commit. */
export function createImportPanel({ projectId, currentCount, onImported }: Options): HTMLElement {
  const status = el('p', { role: 'status', 'aria-live': 'polite', class: 'font-semibold' });
  const step = el('div', { class: 'flex max-w-4xl flex-col gap-6' });
  const fileInput = el('input', { type: 'file', accept: '.csv,.tsv,.json', class: 'sr-only', tabindex: '-1', 'aria-hidden': 'true' });
  const browse = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Browse files');
  const zoneText = el('p', { class: 'font-condensed text-xl font-semibold' }, 'Drag a .csv or .json playlist export here');
  const zone = el('div', { class: 'drop-zone' }, zoneText, browse, fileInput);

  browse.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    fileInput.value = ''; // allow choosing the same file again
    if (file) void load(file);
  });
  const setActive = (active: boolean) => {
    zone.dataset['active'] = String(active);
    zoneText.textContent = active ? 'Drop to import' : 'Drag a .csv or .json playlist export here';
  };
  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    setActive(true);
  });
  zone.addEventListener('dragleave', (e) => {
    if (!zone.contains(e.relatedTarget as Node | null)) setActive(false);
  });
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    setActive(false);
    const files = e.dataTransfer?.files;
    if (files && files.length > 1) status.textContent = 'Drop one file at a time. Importing the first one.';
    const file = files?.[0];
    if (file) void load(file);
  });

  async function load(file: File): Promise<void> {
    step.replaceChildren();
    if (file.size > MAX_IMPORT_CHARS) {
      status.textContent = 'This file is larger than 20 MB. Split the playlist and import it in parts.';
      return;
    }
    status.textContent = `Reading “${file.name}”…`;
    const imported: ImportFile = { fileName: file.name, text: await file.text() };
    try {
      const preview = await window.api.imports.preview(imported);
      status.textContent = '';
      step.replaceChildren(preview.status === 'ready' ? readyStep(imported, preview) : mappingStep(imported, preview));
    } catch (e) {
      status.textContent = `Could not import “${file.name}”. ${errorMessage(e)}`;
    }
  }

  async function commit(file: ImportFile, playlistIndex: number, mapping: ColumnMapping | null): Promise<void> {
    const existing = currentCount();
    if (existing > 0 && !confirm(`Replace the ${plural(existing, 'track')} in this project with the new playlist?`)) return;
    try {
      const tracks = await window.api.imports.commit({ projectId, file, playlistIndex, mapping });
      step.replaceChildren();
      status.textContent = `Imported ${plural(tracks.length, 'track')}.`;
      onImported(tracks);
    } catch (e) {
      status.textContent = `Import failed. ${errorMessage(e)}`;
    }
  }

  function readyStep(file: ImportFile, preview: Extract<ImportPreview, { status: 'ready' }>): HTMLElement {
    const describe = (p: (typeof preview.playlists)[number]) =>
      `${plural(p.trackCount, 'track')}${p.skipped ? `, ${p.skipped} skipped (podcast episodes, local files or rows without a title)` : ''}`;
    const form = el('form', { class: 'flex flex-col gap-4', novalidate: '' });
    form.append(el('p', {}, `Recognized as a ${SOURCE_LABELS[preview.sourceType]}.`));

    if (preview.playlists.length === 1) {
      const only = preview.playlists[0]!;
      form.append(el('p', {}, el('strong', {}, only.name), `: ${describe(only)}.`));
    } else {
      const radios = preview.playlists.map((p, i) => {
        const radio = el('input', { type: 'radio', name: 'playlist', id: `playlist-${i}`, value: String(i) });
        radio.checked = i === 0;
        return el('div', { class: 'flex items-start gap-2' }, radio, el('label', { for: `playlist-${i}` }, el('strong', {}, p.name), ` (${describe(p)})`));
      });
      form.append(
        el(
          'fieldset',
          { class: 'scrollbar-slim flex max-h-96 flex-col gap-2 overflow-y-auto' },
          el('legend', { class: 'mb-2 font-condensed text-xl font-semibold' }, `This file has ${preview.playlists.length} playlists. Choose one.`),
          ...radios,
        ),
      );
    }
    form.append(el('div', {}, el('button', { type: 'submit', class: 'btn btn-primary' }, 'Import playlist')));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const checked = form.querySelector<HTMLInputElement>('input[name="playlist"]:checked');
      void commit(file, checked ? Number(checked.value) : 0, null);
    });
    return form;
  }

  function mappingStep(file: ImportFile, preview: Extract<ImportPreview, { status: 'needs-mapping' }>): HTMLElement {
    const selects = MAPPING_FIELDS.map((field) => {
      const id = `map-${field.key}`;
      const select = el(
        'select',
        { id, name: field.key, class: 'field-input w-80 bg-paper', 'aria-describedby': `${id}-error` },
        el('option', { value: '' }, field.required ? 'Choose a column' : 'Not in this file'),
        ...preview.headers.map((h, i) => el('option', { value: String(i) }, h || `Column ${i + 1}`)),
      );
      const error = el('p', { id: `${id}-error`, class: 'field-error' });
      const wrapper = el(
        'div',
        { class: 'flex flex-col gap-1' },
        el('label', { for: id, class: 'font-condensed font-semibold' }, field.required ? `${field.label} (required)` : field.label),
        select,
        error,
      );
      return { field, select, error, wrapper };
    });

    const sample = el(
      'table',
      { class: 'data-table' },
      el('caption', { class: 'p-3 text-left font-condensed text-xl font-semibold' }, 'First rows of your file'),
      el('thead', {}, el('tr', {}, ...preview.headers.map((h, i) => el('th', { scope: 'col' }, h || `Column ${i + 1}`)))),
      el('tbody', {}, ...preview.sampleRows.map((row) => el('tr', {}, ...preview.headers.map((_h, i) => el('td', {}, row[i] ?? ''))))),
    );

    const form = el(
      'form',
      { class: 'flex flex-col gap-6', novalidate: '' },
      el('p', { class: 'max-w-[68ch]' }, 'The columns in this file were not recognized. Choose which column holds each field.'),
      el('div', { class: 'table-shell scrollbar-slim' }, sample),
      ...selects.map((s) => s.wrapper),
      el('div', {}, el('button', { type: 'submit', class: 'btn btn-primary' }, 'Import playlist')),
    );

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      let firstInvalid: HTMLSelectElement | null = null;
      for (const { field, select, error } of selects) {
        const message = field.required && select.value === '' ? `Choose the ${field.label.toLowerCase()} column.` : '';
        error.textContent = message;
        if (message) select.setAttribute('aria-invalid', 'true');
        else select.removeAttribute('aria-invalid');
        if (message) firstInvalid ??= select;
      }
      const value = (key: keyof ColumnMapping) => {
        const v = selects.find((s) => s.field.key === key)!.select.value;
        return v === '' ? null : Number(v);
      };
      const mapping = { title: value('title'), artist: value('artist'), album: value('album'), duration: value('duration'), isrc: value('isrc') };
      if (!firstInvalid && mapping.title === mapping.artist) {
        const artist = selects[1]!;
        artist.error.textContent = 'Choose different columns for title and artist.';
        artist.select.setAttribute('aria-invalid', 'true');
        firstInvalid = artist.select;
      }
      if (firstInvalid) return firstInvalid.focus();
      void commit(file, 0, mapping as ColumnMapping);
    });
    return form;
  }

  return el(
    'section',
    { 'aria-labelledby': 'import-heading', class: 'flex flex-col gap-4' },
    el('h2', { id: 'import-heading' }, 'Import a playlist'),
    el(
      'p',
      { class: 'max-w-[68ch] text-ink-soft' },
      'Use a Spotify account data export (Playlist1.json from “Download your data”) or a CSV or JSON export from another playlist tool, such as Exportify. No Spotify login or developer account is needed.',
    ),
    el(
      'p',
      { class: 'max-w-[68ch] text-base' },
      'Need a file? The ',
      el('a', { href: '#/tutorial', class: 'text-link' }, 'tutorial'),
      ' shows how to export a Spotify playlist as a CSV in a few minutes.',
    ),
    zone,
    status,
    step,
  );
}
