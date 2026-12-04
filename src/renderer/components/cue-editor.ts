import type { AnalysisResult, CuePoint, SectionLabel, Track } from '../../shared/types/api';
import { el, errorMessage } from './dom';
import { icon } from './icons';

const SECTIONS: SectionLabel[] = ['intro', 'main', 'build', 'drop', 'breakdown', 'outro'];
const SECTION_NAMES: Record<SectionLabel, string> = { intro: 'Green (intro)', main: 'Orange (main)', build: 'Yellow (build)', drop: 'Red (drop)', breakdown: 'Blue (breakdown)', outro: 'Purple (outro)' };
const LETTERS = 'ABCDEFGH';
const PEAKS_PER_SEC = 100;
const ZOOMS = [1, 2, 4, 8, 16, 32];

interface Options {
  onChange: (track: Track) => void;
}

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const clock = (sec: number) => `${Math.floor(sec / 60)}:${(sec % 60).toFixed(2).padStart(5, '0')}`;
const same = (a: CuePoint[], b: CuePoint[]) => JSON.stringify(a) === JSON.stringify(b);

/** Max absolute sample per 1/100 s of the decoded audio. */
async function loadPeaks(bytes: Uint8Array<ArrayBuffer>): Promise<Float32Array> {
  // decodeAudioData takes ownership of its buffer, so it gets a copy; the original stays with the <audio> blob.
  const data = bytes.slice().buffer;
  const ctx = new AudioContext();
  try {
    let audio: AudioBuffer;
    try {
      audio = await ctx.decodeAudioData(data);
    } catch (e) {
      throw new Error(`The file was read (${(data.byteLength / 1e6).toFixed(1)} MB) but could not be decoded: ${errorMessage(e)}`);
    }
    const samples = audio.getChannelData(0);
    const size = Math.max(1, Math.round(audio.sampleRate / PEAKS_PER_SEC));
    const peaks = new Float32Array(Math.ceil(samples.length / size));
    for (let i = 0; i < peaks.length; i++) {
      let max = 0;
      for (let j = i * size, end = Math.min(samples.length, j + size); j < end; j++) max = Math.max(max, Math.abs(samples[j]!));
      peaks[i] = max;
    }
    return peaks;
  } finally {
    void ctx.close();
  }
}

/**
 * Cue editor: waveform with the beat grid, cues you can drag or nudge onto beats, add, remove, rename and preview.
 * Saved cues replace the detected ones in the app and the export, and survive re-analysis.
 */
export function openCueEditor(track: Track, { onChange }: Options): void {
  const r = track.analysis?.result as AnalysisResult;
  const detected = r.cues?.points ?? [];
  let points: CuePoint[] = structuredClone(track.userCues ?? detected);
  const initial = structuredClone(points);
  let selected: number | null = points.length ? 0 : null;
  let peaks: Float32Array | null = null;
  let zoom = 1;
  let viewStart = 0;
  // Bar 1: where the user set it, else the analyzer's first downbeat. Saved with the cues.
  let downbeat = track.userDownbeatSec ?? r.grid.firstDownbeatSec;
  let initialDownbeat = downbeat;
  const dirty = () => !same(points, initial) || downbeat !== initialDownbeat;

  const period = 60 / r.bpm;
  const duration = r.durationSec;
  const snap = (t: number) => Math.min(duration, Math.max(0, r.grid.firstBeatSec + Math.round((t - r.grid.firstBeatSec) / period) * period));
  const onBeat = (t: number) => Math.abs(t - snap(t)) < 0.005;
  const barBeat = (t: number) => {
    const k = Math.round((t - downbeat) / period);
    return `${Math.floor(k / r.grid.beatsPerBar) + 1}.${(((k % r.grid.beatsPerBar) + r.grid.beatsPerBar) % r.grid.beatsPerBar) + 1}`;
  };
  const label = (p: CuePoint) => (p.kind === 'hot' && p.slot !== null ? LETTERS[p.slot]! : 'M');

  const dialog = el('dialog', { class: 'cue-dialog', 'aria-labelledby': 'cue-editor-title' });
  const audio = el('audio', { preload: 'auto' });
  let blobUrl: string | null = null;
  const canvas = el('canvas', {
    class: 'cue-wave',
    tabindex: '0',
    'aria-label': 'Waveform. Select a cue in the list, then use the left and right arrow keys to move it one beat, or with Shift one bar. Space plays or pauses.',
  });
  const waveStatus = el('p', { class: 'detail-muted' }, 'Loading waveform…');
  const scroll = el('input', { type: 'range', min: '0', max: '1000', value: '0', class: 'cue-scroll', 'aria-label': 'Scroll the waveform' });
  const time = el('span', { class: 'tabular-nums font-semibold' }, `${clock(0)} · bar ${barBeat(0)}`);
  const play = el('button', { type: 'button', class: 'btn btn-secondary btn-sm' }, 'Play');
  const zoomOut = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', 'aria-label': 'Zoom out' }, '−');
  const zoomIn = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', 'aria-label': 'Zoom in' }, '+');
  const zoomLabel = el('span', { class: 'detail-muted tabular-nums' }, '1×');
  const addHot = el('button', { type: 'button', class: 'btn btn-secondary btn-sm' }, 'Add hot cue');
  const addMemory = el('button', { type: 'button', class: 'btn btn-secondary btn-sm' }, 'Add memory cue');
  const setBar1 = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', title: 'Number bars from the beat nearest the playhead' }, 'Set bar 1 here');
  const rows = el('tbody');
  const status = el('p', { role: 'status', 'aria-live': 'polite', class: 'text-sm font-semibold' });
  const reset = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Reset to detected');
  const cancel = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Cancel');
  const save = el('button', { type: 'button', class: 'btn btn-primary' }, 'Save cues');
  const close = el('button', { type: 'button', class: 'btn-icon', 'aria-label': 'Close cue editor', title: 'Close' }, icon('close', 20));
  reset.hidden = track.userCues === null;

  dialog.append(
    el(
      'div',
      { class: 'flex flex-col gap-4' },
      el('div', { class: 'drawer-bar' }, el('h2', { id: 'cue-editor-title', class: 'text-2xl' }, `Cue editor · ${track.title}`), close),
      el('div', { class: 'cue-toolbar' }, play, time, el('span', { class: 'ml-auto flex items-center gap-2' }, zoomOut, zoomLabel, zoomIn), setBar1, addHot, addMemory),
      el('div', { class: 'flex flex-col gap-1' }, canvas, scroll, waveStatus),
      el('p', { class: 'detail-muted' }, 'Drag a cue on the waveform to move it; it snaps to the nearest beat. Hold Alt while dragging to place it freely. Click the waveform to move the playhead, where new cues are added and where Set bar 1 here starts the bar count.'),
      el(
        'div',
        { class: 'table-shell scrollbar-slim' },
        el(
          'table',
          { class: 'data-table cue-table' },
          el('caption', { class: 'sr-only' }, 'Cues in this track, in time order'),
          el('thead', {}, el('tr', {}, ...['Cue', 'Name', 'Color', 'Memory', 'Position', 'Move', 'Actions'].map((h) => el('th', { scope: 'col' }, h)))),
          rows,
        ),
      ),
      status,
      el('div', { class: 'flex flex-wrap items-center gap-3' }, reset, el('span', { class: 'ml-auto' }), cancel, save),
    ),
    audio,
  );

  // Waveform drawing: a fixed-size canvas showing the window [viewStart, viewStart + duration / zoom].
  const span = () => duration / zoom;
  const toX = (t: number, w: number) => ((t - viewStart) / span()) * w;
  const toTime = (x: number, w: number) => viewStart + (x / w) * span();

  function draw(): void {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const g = canvas.getContext('2d')!;
    g.scale(dpr, dpr);
    g.clearRect(0, 0, w, h);
    const ink = css('--color-ink');
    const soft = css('--color-ink-soft');
    const line = css('--color-line');
    const top = 18;
    const band = 6;
    const mid = top + (h - top - band) / 2;

    // Sections from the analysis, as a color strip along the bottom.
    for (const [i, s] of (r.cues?.sections ?? []).entries()) {
      const end = r.cues!.sections[i + 1]?.startSec ?? duration;
      g.fillStyle = css(`--color-cue-${s.label}`);
      g.globalAlpha = 0.55;
      g.fillRect(toX(s.startSec, w), h - band, toX(end, w) - toX(s.startSec, w), band);
    }
    g.globalAlpha = 1;

    // Beat and bar lines, with bar numbers where there is room.
    const pxBeat = (period / span()) * w;
    const pxBar = pxBeat * r.grid.beatsPerBar;
    const every = [1, 2, 4, 8, 16, 32, 64].find((n) => n * pxBar >= 36) ?? 128;
    const firstK = Math.ceil((viewStart - downbeat) / period);
    g.font = '11px system-ui, sans-serif';
    for (let k = firstK; ; k++) {
      const t = downbeat + k * period;
      if (t > viewStart + span() || t > duration) break;
      const x = Math.round(toX(t, w)) + 0.5;
      const isBar = ((k % r.grid.beatsPerBar) + r.grid.beatsPerBar) % r.grid.beatsPerBar === 0;
      if (!isBar && pxBeat < 6) continue;
      const bar = Math.floor(k / r.grid.beatsPerBar);
      g.strokeStyle = isBar ? soft : line;
      g.globalAlpha = isBar ? (bar % every === 0 ? 0.6 : 0.25) : 1;
      if (isBar && pxBar < 4 && bar % every !== 0) continue;
      g.beginPath();
      g.moveTo(x, top);
      g.lineTo(x, h - band);
      g.stroke();
      if (isBar && bar % every === 0 && bar >= 0) {
        g.globalAlpha = 1;
        g.fillStyle = soft;
        g.fillText(String(bar + 1), x + 3, 12);
      }
    }
    g.globalAlpha = 1;

    // Waveform, mirrored around the middle.
    if (peaks) {
      g.fillStyle = ink;
      g.globalAlpha = 0.55;
      const amp = (h - top - band) / 2 - 2;
      for (let x = 0; x < w; x++) {
        const a = Math.max(0, Math.floor(toTime(x, w) * PEAKS_PER_SEC));
        const b = Math.min(peaks.length, Math.max(a + 1, Math.floor(toTime(x + 1, w) * PEAKS_PER_SEC)));
        let max = 0;
        for (let i = a; i < b; i++) max = Math.max(max, peaks[i]!);
        const y = max * amp;
        g.fillRect(x, mid - y, 1, Math.max(1, y * 2));
      }
      g.globalAlpha = 1;
    }

    // Cues: a line in the cue's color with a flag (hot cue letter) or a triangle (memory cue).
    points.forEach((p, i) => {
      const x = Math.round(toX(p.startSec, w)) + 0.5;
      if (x < -20 || x > w + 20) return;
      const color = css(`--color-cue-${p.section}`);
      g.strokeStyle = color;
      g.fillStyle = color;
      g.lineWidth = i === selected ? 3 : 1.5;
      g.beginPath();
      g.moveTo(x, top);
      g.lineTo(x, h - band);
      g.stroke();
      if (p.kind === 'hot') {
        g.fillRect(x, 0, 16, 16);
        g.fillStyle = '#fff';
        g.font = 'bold 11px system-ui, sans-serif';
        g.fillText(label(p), x + 4, 12);
      } else {
        g.beginPath();
        g.moveTo(x - 6, 0);
        g.lineTo(x + 6, 0);
        g.lineTo(x, 10);
        g.fill();
      }
      if (i === selected) {
        g.strokeStyle = ink;
        g.lineWidth = 1;
        g.strokeRect(x - 1.5, -0.5, p.kind === 'hot' ? 19 : 3, 17);
      }
      g.lineWidth = 1;
    });

    // Playhead.
    const px = Math.round(toX(audio.currentTime, w)) + 0.5;
    g.strokeStyle = css('--color-signal');
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(px, 0);
    g.lineTo(px, h);
    g.stroke();
  }

  function setView(start: number): void {
    viewStart = Math.min(Math.max(0, start), Math.max(0, duration - span()));
    scroll.value = String(duration > span() ? Math.round((viewStart / (duration - span())) * 1000) : 0);
    scroll.disabled = zoom === 1;
    draw();
  }

  function setZoom(next: number, around = viewStart + span() / 2): void {
    zoom = next;
    zoomLabel.textContent = `${zoom}×`;
    zoomOut.disabled = zoom === ZOOMS[0];
    zoomIn.disabled = zoom === ZOOMS[ZOOMS.length - 1];
    setView(around - span() / 2);
  }

  function showTime(): void {
    time.textContent = `${clock(audio.currentTime)} · bar ${barBeat(audio.currentTime)}`;
  }

  // Cue list. Rebuilt on every change except typing a name, which updates in place so focus stays.
  function changed(): void {
    points.sort((a, b) => a.startSec - b.startSec);
    const used = new Set(points.flatMap((p) => (p.slot === null ? [] : [p.slot])));
    addHot.disabled = used.size >= LETTERS.length;
    rows.replaceChildren(...points.map(row));
    save.disabled = !dirty();
    draw();
  }

  function move(i: number, t: number, snapIt = true): void {
    const p = points[i]!;
    p.startSec = Math.round((snapIt ? snap(t) : Math.min(duration, Math.max(0, t))) * 1000) / 1000;
    selected = i;
    changed();
    selected = points.indexOf(p);
    draw();
  }

  function nudge(i: number, beats: number): void {
    move(i, snap(points[i]!.startSec) + beats * period);
    status.textContent = `${points[selected!]!.name || 'Cue'} moved to bar ${barBeat(points[selected!]!.startSec)}.`;
  }

  function row(p: CuePoint, i: number): HTMLTableRowElement {
    const id = `cue-${i}`;
    const slot = el(
      'select',
      { class: 'field-input', 'aria-label': `Type of cue ${i + 1}` },
      ...[...LETTERS].map((l, s) => el('option', { value: String(s) }, `Hot cue ${l}`)),
      el('option', { value: 'memory' }, 'Memory only'),
    );
    slot.value = p.slot === null ? 'memory' : String(p.slot);
    for (const option of slot.options) option.disabled = option.value !== 'memory' && option.value !== slot.value && points.some((q) => q.slot === Number(option.value));
    slot.addEventListener('change', () => {
      [p.kind, p.slot] = slot.value === 'memory' ? ['memory', null] : ['hot', Number(slot.value)];
      if (p.kind === 'memory') p.memory = true;
      changed();
    });
    const name = el('input', { id, class: 'field-input w-full', value: p.name, maxlength: '40', 'aria-label': `Name of cue ${i + 1}` });
    name.addEventListener('input', () => {
      p.name = name.value;
      save.disabled = !dirty();
    });
    const color = el('select', { class: 'field-input', 'aria-label': `Color of cue ${i + 1}` }, ...SECTIONS.map((s) => el('option', { value: s }, SECTION_NAMES[s])));
    color.value = p.section;
    color.addEventListener('change', () => {
      p.section = color.value as SectionLabel;
      changed();
    });
    // Hot cues can also leave a memory cue at the same spot; a memory-only cue always is one.
    const memory = el('input', {
      type: 'checkbox',
      class: 'cue-check',
      'aria-label': `Also save ${p.name || `cue ${i + 1}`} as a memory cue`,
      title: p.kind === 'memory' ? 'This cue is a memory cue only.' : 'Also save a memory cue at this spot.',
    });
    memory.checked = p.memory;
    memory.disabled = p.kind === 'memory';
    memory.addEventListener('change', () => {
      p.memory = memory.checked;
      changed();
    });
    const step = (text: string, beats: number, aria: string) => {
      const b = el('button', { type: 'button', class: 'btn btn-secondary btn-sm cue-step', 'aria-label': `${aria}: ${p.name || `cue ${i + 1}`}` }, text);
      b.addEventListener('click', () => nudge(i, beats));
      return b;
    };
    const from = el('button', { type: 'button', class: 'btn btn-secondary btn-sm whitespace-nowrap', 'aria-label': `Play from ${p.name || `cue ${i + 1}`}` }, 'Play from');
    from.addEventListener('click', () => {
      audio.currentTime = p.startSec;
      void audio.play();
    });
    const remove = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', 'aria-label': `Remove ${p.name || `cue ${i + 1}`}` }, 'Remove');
    remove.addEventListener('click', () => {
      points.splice(i, 1);
      selected = points.length ? Math.min(i, points.length - 1) : null;
      status.textContent = `${p.name || 'Cue'} removed.`;
      changed();
    });
    const tr = el(
      'tr',
      i === selected ? { 'aria-selected': 'true' } : {},
      el('td', {}, el('div', { class: 'flex items-center gap-2' }, el('span', { class: 'cue-slot', 'data-section': p.section, 'aria-hidden': 'true' }, label(p)), slot)),
      el('td', {}, name),
      el('td', {}, color),
      el('td', {}, memory),
      el(
        'td',
        { class: 'tabular-nums' },
        el(
          'div',
          { class: 'flex items-center gap-2 whitespace-nowrap' },
          el('span', { class: 'font-semibold' }, `Bar ${barBeat(p.startSec)}`),
          el('span', { class: 'detail-muted' }, clock(p.startSec)),
          onBeat(p.startSec) ? null : el('span', { class: 'status-badge', 'data-status': 'needs-review', title: 'This cue is not on a beat of the current grid.' }, 'Off beat'),
        ),
      ),
      el('td', {}, el('div', { class: 'flex gap-1' }, step('−1 bar', -r.grid.beatsPerBar, 'Back one bar'), step('−1', -1, 'Back one beat'), step('+1', 1, 'Forward one beat'), step('+1 bar', r.grid.beatsPerBar, 'Forward one bar'))),
      el('td', {}, el('div', { class: 'flex gap-1' }, from, remove)),
    );
    tr.addEventListener('focusin', () => {
      if (selected !== i) {
        selected = i;
        rows.querySelectorAll('tr').forEach((t, j) => (j === i ? t.setAttribute('aria-selected', 'true') : t.removeAttribute('aria-selected')));
        draw();
      }
    });
    return tr;
  }

  function add(kind: CuePoint['kind']): void {
    const free = [...LETTERS].findIndex((_l, s) => !points.some((p) => p.slot === s));
    const at = snap(audio.currentTime);
    const point: CuePoint = kind === 'hot' ? { name: `Cue ${LETTERS[free]}`, kind, slot: free, startSec: at, section: 'main', memory: true } : { name: 'Memory', kind, slot: null, startSec: at, section: 'main', memory: true };
    points.push(point);
    changed();
    selected = points.indexOf(point);
    changed();
    status.textContent = `${point.name} added at bar ${barBeat(at)}.`;
    rows.querySelectorAll<HTMLInputElement>('input')[selected]?.focus();
  }

  // Pointer: drag a cue (snapped unless Alt), or click to move the playhead.
  let dragging: number | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    const w = canvas.clientWidth;
    const x = e.offsetX;
    const hit = points.findIndex((p) => {
      const px = toX(p.startSec, w);
      return (e.offsetY <= 18 && x >= px - 6 && x <= px + 18) || Math.abs(x - px) <= 5;
    });
    if (hit >= 0) {
      dragging = hit;
      selected = hit;
      canvas.setPointerCapture(e.pointerId);
      changed();
    } else {
      audio.currentTime = Math.min(duration, Math.max(0, toTime(x, w)));
      showTime();
      draw();
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (dragging === null) return;
    const p = points[dragging]!;
    p.startSec = Math.round((e.altKey ? Math.min(duration, Math.max(0, toTime(e.offsetX, canvas.clientWidth))) : snap(toTime(e.offsetX, canvas.clientWidth))) * 1000) / 1000;
    draw();
  });
  canvas.addEventListener('pointerup', () => {
    if (dragging === null) return;
    move(dragging, points[dragging]!.startSec, false);
    status.textContent = `${points[selected!]!.name || 'Cue'} moved to bar ${barBeat(points[selected!]!.startSec)}.`;
    dragging = null;
  });
  canvas.addEventListener('keydown', (e) => {
    if (e.key === ' ') {
      e.preventDefault();
      play.click();
    } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && selected !== null) {
      e.preventDefault();
      nudge(selected, (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? r.grid.beatsPerBar : 1));
      canvas.focus();
    }
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (e.ctrlKey) {
        const at = toTime(e.offsetX, canvas.clientWidth);
        const i = ZOOMS.indexOf(zoom) + (e.deltaY < 0 ? 1 : -1);
        if (ZOOMS[i]) setZoom(ZOOMS[i]!, at);
      } else setView(viewStart + ((e.deltaX || e.deltaY) / canvas.clientWidth) * span());
    },
    { passive: false },
  );
  scroll.addEventListener('input', () => setView((Number(scroll.value) / 1000) * (duration - span())));
  zoomIn.addEventListener('click', () => setZoom(ZOOMS[ZOOMS.indexOf(zoom) + 1]!));
  zoomOut.addEventListener('click', () => setZoom(ZOOMS[ZOOMS.indexOf(zoom) - 1]!));
  addHot.addEventListener('click', () => add('hot'));
  addMemory.addEventListener('click', () => add('memory'));
  setBar1.addEventListener('click', () => {
    downbeat = Math.round(snap(audio.currentTime) * 1000) / 1000;
    changed();
    showTime();
    status.textContent = `Bar 1 now starts at ${clock(downbeat)}. Save to keep it; the export uses it for the beat grid.`;
  });

  // Playback: the playhead follows the audio and the view scrolls with it.
  let frame = 0;
  const tick = () => {
    showTime();
    if (audio.currentTime > viewStart + span() * 0.9 || audio.currentTime < viewStart) setView(audio.currentTime - span() * 0.1);
    else draw();
    if (!audio.paused) frame = requestAnimationFrame(tick);
  };
  play.addEventListener('click', () => (audio.paused ? void audio.play().catch((e: unknown) => (status.textContent = `Could not play the audio. ${errorMessage(e)}`)) : audio.pause()));
  audio.addEventListener('play', () => {
    play.textContent = 'Pause';
    frame = requestAnimationFrame(tick);
  });
  audio.addEventListener('pause', () => {
    play.textContent = 'Play';
    cancelAnimationFrame(frame);
    tick();
  });

  // Saving and leaving.
  const leave = () => {
    if (dirty() && !confirm('Discard your changes to these cues?')) return;
    dialog.close();
  };
  close.addEventListener('click', leave);
  cancel.addEventListener('click', leave);
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    leave();
  });
  dialog.addEventListener('close', () => {
    audio.pause();
    cancelAnimationFrame(frame);
    resizer.disconnect();
    if (blobUrl) URL.revokeObjectURL(blobUrl);
    dialog.remove();
  });
  save.addEventListener('click', async () => {
    try {
      const next = await window.api.cues.save({
        trackId: track.id,
        points: points.map((p) => ({ ...p, name: p.name.trim() })),
        downbeatSec: downbeat === r.grid.firstDownbeatSec ? null : downbeat,
      });
      onChange(next);
      initial.splice(0, initial.length, ...structuredClone(points));
      initialDownbeat = downbeat;
      dialog.close();
    } catch (e) {
      status.textContent = `Could not save the cues. ${errorMessage(e)}`;
    }
  });
  reset.addEventListener('click', async () => {
    if (!confirm('Replace your cues and bar 1 with the detected ones?')) return;
    try {
      const next = await window.api.cues.reset(track.id);
      onChange(next);
      points = structuredClone(detected);
      initial.splice(0, initial.length, ...structuredClone(points));
      downbeat = initialDownbeat = r.grid.firstDownbeatSec;
      showTime();
      reset.hidden = true;
      selected = points.length ? 0 : null;
      changed();
      status.textContent = 'Back to the detected cues.';
    } catch (e) {
      status.textContent = errorMessage(e);
    }
  });

  const resizer = new ResizeObserver(() => draw());
  document.body.append(dialog);
  dialog.showModal();
  resizer.observe(canvas);
  setZoom(1);
  changed();
  canvas.focus();
  window.api.cues
    .audio(track.id)
    .then(({ data, type }) => {
      blobUrl = URL.createObjectURL(new Blob([data], { type }));
      audio.src = blobUrl;
      return loadPeaks(data);
    })
    .then((p) => {
      peaks = p;
      waveStatus.textContent = '';
      draw();
    })
    .catch((e: unknown) => {
      console.error(`[cue-editor] waveform: ${errorMessage(e)}`);
      waveStatus.textContent = `Could not load the waveform. ${errorMessage(e)} You can still place cues on the grid.`;
    });
  audio.addEventListener('error', () => {
    const err = audio.error;
    console.error(`[cue-editor] audio: code ${err?.code ?? '?'} ${err?.message ?? ''}`);
    status.textContent = `Preview audio failed${err ? ` (code ${err.code}${err.message ? `: ${err.message}` : ''})` : ''}.`;
  });
}
