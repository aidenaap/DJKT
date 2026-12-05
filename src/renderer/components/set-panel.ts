import { MIN_SET_TRACKS } from '../../shared/constants/limits';
import type { ExportTarget, SetItem, SetView } from '../../shared/types/api';
import type { SetEdit, SetSettings } from '../../shared/validation/schemas';
import { el, errorMessage } from './dom';
import { icon } from './icons';
import type { RunLock } from './run-lock';

interface Options {
  projectId: number;
  lock: RunLock;
}

type Choice<K extends keyof SetSettings> = { value: SetSettings[K]; label: string }[];

const DURATIONS: Choice<'duration'> = [
  { value: '30', label: '30' },
  { value: '45', label: '45' },
  { value: '60', label: '60' },
  { value: '90', label: '90' },
  { value: '120', label: '120' },
  { value: 'all', label: 'All available' },
];
const ENERGY: Choice<'energy'> = [
  { value: 'build', label: 'Gradual build' },
  { value: 'waves', label: 'Peaks and valleys' },
  { value: 'high', label: 'High energy' },
];
const HARMONIC: Choice<'harmonic'> = [
  { value: 'strict', label: 'Strict' },
  { value: 'flexible', label: 'Flexible' },
  { value: 'relaxed', label: 'Relaxed' },
];
const BPM: Choice<'bpm'> = [
  { value: 'conservative', label: 'Conservative' },
  { value: 'adventurous', label: 'Adventurous' },
];
const HELP: { [K in 'duration' | 'energy' | 'harmonic' | 'bpm']: string } = {
  duration: 'A target, not a rule. All available uses every track that fits; a shorter set with clean transitions beats a longer one with awkward ones.',
  energy: 'How intensity moves through the set: a slow climb to one peak, waves of build and release, or strong all the way.',
  harmonic: 'How closely keys must match. Flexible allows a key change when tempo and rhythm make it work.',
  bpm: 'Conservative keeps tempo changes small. Adventurous allows bigger jumps for a change of direction.',
};
const TARGETS: { value: ExportTarget; label: string }[] = [
  { value: 'rekordbox', label: 'rekordbox' },
  { value: 'serato', label: 'Serato DJ' },
  { value: 'traktor', label: 'Traktor' },
];
const QUALITY_LABEL = { smooth: 'Smooth', good: 'Good', bold: 'Bold', rough: 'Rough' } as const;
const QUALITY_STATUS = { smooth: 'done', good: 'high', bold: 'needs-review', rough: 'failed' } as const;
const minutes = (sec: number) => `${Math.round(sec / 60)} min`;

/** One labelled row of segmented radios. */
function segmented<K extends 'duration' | 'energy' | 'harmonic' | 'bpm'>(key: K, legend: string, choices: Choice<K>, onChange: (value: SetSettings[K]) => void) {
  const helpId = `set-${key}-help`;
  const inputs = choices.map(({ value, label }) => {
    const input = el('input', { type: 'radio', name: `set-${key}`, id: `set-${key}-${value}`, value: String(value), class: 'segmented-input', 'aria-describedby': helpId });
    input.addEventListener('change', () => onChange(value));
    return [input, el('label', { for: `set-${key}-${value}`, class: 'segmented-option' }, label)] as const;
  });
  const element = el(
    'fieldset',
    { class: 'flex flex-col gap-2' },
    el('legend', { class: 'mb-2 font-semibold' }, legend),
    el('div', { class: choices.length > 4 ? 'segmented segmented-compact' : 'segmented' }, ...inputs.flat()),
    el('p', { id: helpId, class: 'text-sm text-ink-soft' }, HELP[key]),
  );
  const set = (value: SetSettings[K]) => inputs.forEach(([input]) => (input.checked = input.value === String(value)));
  const disable = (off: boolean) => inputs.forEach(([input]) => (input.disabled = off));
  return { element, set, disable };
}

/**
 * Optional step 06: builds a DJ set from the analyzed tracks, explains every transition, and lets the user move, lock
 * or remove tracks. Regenerate rebuilds the best set around those edits; the set exports as its own playlist.
 */
export function createSetPanel({ projectId, lock }: Options) {
  let view: SetView | null = null;
  let settings: SetSettings | null = null;
  let busy = false;

  const status = el('p', { role: 'status', 'aria-live': 'polite', class: 'text-sm font-semibold' });
  const count = el('p', { class: 'text-sm tabular-nums' });
  const generate = el('button', { type: 'button', class: 'btn btn-primary' }, 'Generate set');
  const change = (patch: Partial<SetSettings>) => {
    if (settings) settings = { ...settings, ...patch };
  };
  const duration = segmented('duration', 'Ideal set length (minutes)', DURATIONS, (duration) => change({ duration }));
  const energy = segmented('energy', 'Energy', ENERGY, (energy) => change({ energy }));
  const harmonic = segmented('harmonic', 'Harmonic mixing', HARMONIC, (harmonic) => change({ harmonic }));
  const bpm = segmented('bpm', 'BPM flexibility', BPM, (bpm) => change({ bpm }));
  const opener = el('select', { id: 'set-opener', class: 'field-input w-full max-w-xl' });
  opener.addEventListener('change', () => change({ openerTrackId: opener.value ? Number(opener.value) : null }));

  const list = el('ol', { class: 'set-list', 'aria-label': 'DJ set tracklist' });
  const summary = el('p', { class: 'font-semibold' });
  const regenerate = el('button', { type: 'button', class: 'btn btn-primary' }, 'Regenerate');
  const restore = el('button', { type: 'button', class: 'btn btn-secondary', hidden: '' });
  let target: ExportTarget | null = null;
  const exportStatus = el('p', { role: 'status', 'aria-live': 'polite', class: 'text-sm' });
  const exportButton = el('button', { type: 'button', class: 'btn btn-primary' }, 'Choose an app to export');
  const reveal = el('button', { type: 'button', class: 'btn btn-secondary', hidden: '' }, 'Show in folder');
  const targetRadios = TARGETS.map(({ value, label }) => {
    const radio = el('input', { type: 'radio', name: 'set-export-app', id: `set-export-${value}`, value, class: 'segmented-input' });
    radio.addEventListener('change', () => {
      target = value;
      refresh();
    });
    return [radio, el('label', { for: `set-export-${value}`, class: 'segmented-option' }, label)] as const;
  });
  const result = el(
    'section',
    { 'aria-labelledby': 'set-result-heading', class: 'flex flex-col gap-4', hidden: '' },
    el('div', { class: 'flex flex-wrap items-end justify-between gap-4' }, el('div', { class: 'flex flex-col gap-1' }, el('h3', { id: 'set-result-heading', class: 'font-condensed text-2xl font-bold' }, 'Your set'), summary), el('div', { class: 'panel-actions' }, restore, regenerate)),
    el('p', { class: 'text-sm text-ink-soft' }, 'Move a track and it locks in its new place. Regenerate rebuilds the rest of the set around locked tracks and leaves removed ones out.'),
    el('div', { class: 'table-shell scrollbar-slim' }, list),
    el(
      'fieldset',
      { class: 'flex flex-col gap-2' },
      el('legend', { class: 'mb-2 font-semibold' }, 'Export this set as its own playlist'),
      el('div', { class: 'segmented' }, ...targetRadios.flat()),
      el('p', { class: 'text-sm text-ink-soft' }, 'Writes the set in this order for the chosen app, plus an .m3u8 any app can open, to the project folder.'),
      el('div', { class: 'panel-actions' }, exportButton, reveal),
      exportStatus,
    ),
  );

  const panel = el(
    'section',
    { 'aria-labelledby': 'set-heading', class: 'panel' },
    el('div', { class: 'panel-head' }, el('span', { class: 'step', 'aria-hidden': 'true' }, '06'), el('h2', { id: 'set-heading' }, 'DJ Set Creator'), el('span', { class: 'text-sm text-ink-soft' }, 'Optional')),
    el(
      'div',
      { class: 'panel-body' },
      el('p', { class: 'panel-text' }, 'Builds a set from your analyzed tracks the way a DJ would: smooth tempo and key changes, an energy story with peaks and cooldowns, and a fitting opener and closer. Tracks that would need awkward transitions are left out.'),
      duration.element,
      energy.element,
      harmonic.element,
      bpm.element,
      el('div', { class: 'flex flex-col gap-1' }, el('label', { for: 'set-opener', class: 'font-semibold' }, 'First track'), opener, el('p', { class: 'text-sm text-ink-soft' }, 'Leave on Auto-pick to let the set creator choose the opener.')),
    ),
    el('div', { class: 'panel-controls' }, count, status, el('div', { class: 'panel-actions' }, generate)),
  );
  const element = el('div', { class: 'flex flex-col gap-8' }, panel, result);

  function edit(entries = view?.items.map((i) => ({ trackId: i.track.id, locked: i.locked })) ?? [], removed = view?.removed.map((t) => t.id) ?? []): SetEdit {
    return { projectId, settings: settings!, entries, removed };
  }

  async function act(run: () => Promise<SetView>, done: string): Promise<void> {
    busy = true;
    refresh();
    try {
      show(await run());
      status.textContent = done;
    } catch (e) {
      status.textContent = errorMessage(e);
    } finally {
      busy = false;
      refresh();
    }
  }

  generate.addEventListener('click', () => void act(() => window.api.sets.generate(edit([], view?.removed.map((t) => t.id) ?? [])), 'Set generated.'));
  regenerate.addEventListener('click', () => void act(() => window.api.sets.generate(edit()), 'Set regenerated around your changes.'));
  restore.addEventListener('click', () => void act(() => window.api.sets.save(edit(undefined, [])), 'Removed tracks are back in the pool. Regenerate to use them.'));

  /** Applies a move, lock or remove locally and saves it; transitions are re-scored by the main process. */
  function editItems(next: { trackId: number; locked: boolean }[], removed: number[], done: string, focusId?: string): void {
    void act(() => window.api.sets.save(edit(next, removed)), done).then(() => focusId && document.getElementById(focusId)?.focus());
  }

  function row(item: SetItem, i: number, items: SetItem[]): HTMLLIElement {
    const t = item.track;
    const entries = items.map((x) => ({ trackId: x.track.id, locked: x.locked }));
    const removedIds = view!.removed.map((x) => x.id);
    const name = `${t.title} by ${t.artist}`;
    const move = (to: number) => {
      const next = [...entries];
      const [moved] = next.splice(i, 1);
      next.splice(to, 0, { ...moved!, locked: true });
      editItems(next, removedIds, `Moved ${t.title} to ${to + 1} and locked it.`, `set-${to < i ? 'up' : 'down'}-${t.id}`);
    };
    const up = el('button', { type: 'button', class: 'btn-icon', id: `set-up-${t.id}`, 'aria-label': `Move ${name} up`, title: 'Move up' }, icon('up', 18));
    const down = el('button', { type: 'button', class: 'btn-icon', id: `set-down-${t.id}`, 'aria-label': `Move ${name} down`, title: 'Move down' }, icon('down', 18));
    const lockButton = el('button', { type: 'button', class: 'btn-icon', id: `set-lock-${t.id}`, 'aria-pressed': String(item.locked), 'aria-label': `Lock ${name} in place`, title: item.locked ? 'Locked: Regenerate keeps it here' : 'Lock in place' }, icon(item.locked ? 'lock' : 'unlock', 18));
    const remove = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', 'aria-label': `Remove ${name} from the set` }, 'Remove');
    up.disabled = i === 0 || busy || lock.blocks();
    down.disabled = i === items.length - 1 || busy || lock.blocks();
    lockButton.disabled = remove.disabled = busy || lock.blocks();
    up.addEventListener('click', () => move(i - 1));
    down.addEventListener('click', () => move(i + 1));
    lockButton.addEventListener('click', () => {
      const next = entries.map((e, j) => (j === i ? { ...e, locked: !e.locked } : e));
      editItems(next, removedIds, item.locked ? `${t.title} unlocked.` : `${t.title} locked in place.`, `set-lock-${t.id}`);
    });
    remove.addEventListener('click', () => {
      editItems(
        entries.filter((_, j) => j !== i),
        [...removedIds, t.id],
        `Removed ${t.title}. Regenerate to fill the gap.`,
      );
    });

    const tr = item.transition;
    return el(
      'li',
      { class: 'set-row', 'data-locked': item.locked ? 'true' : 'false' },
      tr
        ? el(
            'div',
            { class: 'set-transition' },
            el('span', { class: 'status-badge', 'data-status': QUALITY_STATUS[tr.quality] }, QUALITY_LABEL[tr.quality]),
            el('span', {}, tr.notes.join(' · ')),
          )
        : null,
      el(
        'div',
        { class: 'set-track' },
        el('span', { class: 'set-num tabular-nums', 'aria-hidden': 'true' }, String(i + 1).padStart(2, '0')),
        el('div', { class: 'min-w-0' }, el('p', { class: 'set-title' }, t.title), el('p', { class: 'text-sm text-ink-soft' }, t.artist)),
        el('span', { class: 'set-role', 'data-role': item.role.toLowerCase() }, item.role),
        el(
          'dl',
          { class: 'set-facts' },
          el('div', {}, el('dt', {}, 'BPM'), el('dd', {}, String(Math.round(t.bpm)))),
          el('div', {}, el('dt', {}, 'Key'), el('dd', {}, t.key)),
          el('div', {}, el('dt', {}, 'Energy'), el('dd', {}, `${t.energy}/10`)),
          el('div', {}, el('dt', {}, 'Dance'), el('dd', {}, `${t.danceability}/10`)),
        ),
        el('div', { class: 'set-actions' }, up, down, lockButton, remove),
      ),
    );
  }

  function show(next: SetView): void {
    view = next;
    settings ??= next.settings;
    for (const [control, key] of [
      [duration, 'duration'],
      [energy, 'energy'],
      [harmonic, 'harmonic'],
      [bpm, 'bpm'],
    ] as const)
      (control.set as (v: unknown) => void)(settings[key]);
    const options = [...next.usable].sort((a, b) => a.title.localeCompare(b.title));
    opener.replaceChildren(el('option', { value: '' }, 'Auto-pick'), ...options.map((t) => el('option', { value: String(t.id) }, `${t.title} - ${t.artist}`)));
    opener.value = settings.openerTrackId !== null && options.some((t) => t.id === settings!.openerTrackId) ? String(settings.openerTrackId) : '';
    list.replaceChildren(...next.items.map((item, i) => row(item, i, next.items)));
    summary.textContent = next.summary ?? '';
    restore.textContent = `Restore removed (${next.removed.length})`;
    restore.hidden = next.removed.length === 0;
    result.hidden = next.items.length === 0;
  }

  function refresh(): void {
    const usable = view ? view.usable.length - view.removed.length : 0;
    const blocked = lock.blocks();
    generate.disabled = busy || blocked || usable < MIN_SET_TRACKS;
    regenerate.disabled = restore.disabled = busy || blocked || usable < MIN_SET_TRACKS;
    opener.disabled = busy || blocked;
    for (const control of [duration, energy, harmonic, bpm]) control.disable(busy || blocked);
    exportButton.textContent = target ? 'Export set' : 'Choose an app to export';
    exportButton.disabled = busy || blocked || !target || !view?.items.length;
    reveal.disabled = blocked;
    if (!view) return;
    const incomplete = view.incomplete ? ` ${view.incomplete} without downloaded audio or a full analysis ${view.incomplete === 1 ? 'is' : 'are'} not used.` : '';
    count.textContent =
      usable >= MIN_SET_TRACKS
        ? `${usable} tracks ready for a set.${incomplete}`
        : `A set needs at least ${MIN_SET_TRACKS} downloaded, analyzed tracks; ${usable} ${usable === 1 ? 'is' : 'are'} ready. Run steps 03 and 04 first.${incomplete}`;
    if (view.items.length) list.replaceChildren(...view.items.map((item, i) => row(item, i, view!.items)));
  }

  exportButton.addEventListener('click', async () => {
    if (!target) return;
    busy = true;
    lock.set('DJ set export', true);
    exportStatus.textContent = 'Exporting the set…';
    try {
      const r = await window.api.sets.export({ projectId, target });
      const app = TARGETS.find((t) => t.value === r.target)!.label;
      exportStatus.textContent = `Exported ${r.tracks} tracks in set order for ${app}${r.target === 'serato' ? ', with cues written into the MP3s' : ''}, plus an .m3u8.${r.repaired ? ` Rewrote ${r.repaired} M4A files to a standard format so DJ apps can import them.` : ''}`;
      reveal.hidden = false;
    } catch (e) {
      exportStatus.textContent = `Export failed. ${errorMessage(e)}`;
    } finally {
      busy = false;
      lock.set('DJ set export', false);
      refresh();
    }
  });
  reveal.addEventListener('click', () => {
    window.api.sets.reveal(projectId).catch((e: unknown) => (exportStatus.textContent = errorMessage(e)));
  });

  /** Reloads the saved set against the latest analysis, e.g. after step 04 runs. */
  async function reload(): Promise<void> {
    try {
      show(await window.api.sets.get(projectId));
    } catch (e) {
      status.textContent = errorMessage(e);
    }
    refresh();
  }

  void reload();
  return { element, refresh, reload };
}
