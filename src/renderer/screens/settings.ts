import type { Settings } from '../../shared/validation/schemas';
import { RIGHTS_NOTICE } from '../../shared/constants/download-status';
import { el, errorMessage } from '../components/dom';

type NumberKey = 'searchTimeoutSeconds' | 'highConfidenceThreshold' | 'reviewThreshold';

function numberField(key: NumberKey, label: string, hint: string, value: number, min: number, max: number) {
  const input = el('input', {
    id: key,
    name: key,
    type: 'number',
    min: String(min),
    max: String(max),
    step: '1',
    value: String(value),
    class: 'field-input w-32 tabular-nums',
    'aria-describedby': `${key}-hint ${key}-error`,
  });
  const error = el('p', { id: `${key}-error`, class: 'field-error' });
  const wrapper = el(
    'div',
    { class: 'flex flex-col gap-1' },
    el('label', { for: key, class: 'font-condensed font-semibold' }, label),
    el('p', { id: `${key}-hint`, class: 'text-base text-ink-soft' }, hint),
    input,
    error,
  );
  return { wrapper, input, error };
}

export async function renderSettings(root: HTMLElement): Promise<void> {
  let settings: Settings = await window.api.settings.get();
  const status = el('p', { role: 'status', 'aria-live': 'polite', class: 'text-ink-soft' });

  const themeOptions = (['system', 'light', 'dark'] as const).map((value) => {
    const radio = el('input', { type: 'radio', name: 'theme', id: `theme-${value}`, value, class: 'choice-radio' });
    radio.checked = settings.theme === value;
    const text = { system: 'Match Windows', light: 'Light', dark: 'Dark' }[value];
    return el(
      'label',
      { for: `theme-${value}`, class: 'choice-card' },
      el('span', { class: 'theme-swatch', 'data-theme': value, 'aria-hidden': 'true' }),
      el('span', { class: 'choice-row' }, radio, text),
    );
  });

  const folderText = el('p', { id: 'library-folder', class: 'break-all tabular-nums' });
  const showFolder = () => (folderText.textContent = settings.libraryFolder ?? 'No folder chosen yet.');
  showFolder();
  const chooseFolder = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', 'aria-describedby': 'library-folder' }, 'Choose folder');
  chooseFolder.addEventListener('click', async () => {
    const folder = await window.api.dialog.chooseFolder('library');
    if (folder === null) return;
    settings = await window.api.settings.update({ libraryFolder: folder });
    showFolder();
    status.textContent = 'Base library folder saved.';
  });

  const downloadsToggle = el('input', { type: 'checkbox', role: 'switch', id: 'youtube-downloads', name: 'youtubeDownloads', class: 'switch-input', 'aria-describedby': 'rights-notice' });
  downloadsToggle.checked = settings.youtubeDownloads;

  const formatOptions = (
    [
      ['mp3-320', 'MP3, 320 kbps (max)', 'Plays in every DJ app. Re-encoded from YouTube’s stream, so it cannot sound better than the source.'],
      ['m4a', 'M4A, original (no re-encode)', 'YouTube’s AAC stream copied as-is. Smaller, with no extra quality loss.'],
    ] as const
  ).map(([value, label, hint]) => {
    const radio = el('input', { type: 'radio', name: 'audioFormat', id: `format-${value}`, value, 'aria-describedby': `format-${value}-hint` });
    radio.checked = settings.audioFormat === value;
    return el(
      'div',
      { class: 'flex items-start gap-2' },
      radio,
      el('div', {}, el('label', { for: `format-${value}` }, label), el('p', { id: `format-${value}-hint`, class: 'text-base text-ink-soft' }, hint)),
    );
  });

  const rangeOptions = (
    [
      ['70-140', '70–140 BPM', 'Hip-hop, pop, rock, reggae, R&B, Afrobeats. Tracks over 140 BPM show at half tempo.'],
      ['78-156', '78–156 BPM', 'Mixed sets: house, disco and pop. Tracks under 78 BPM show doubled; over 156, halved.'],
      ['88-176', '88–176 BPM', 'Club music: house, techno, drum and bass. Tracks under 88 BPM show at double tempo.'],
    ] as const
  ).map(([value, label, hint]) => {
    const radio = el('input', { type: 'radio', name: 'bpmRange', id: `bpm-${value}`, value, 'aria-describedby': `bpm-${value}-hint` });
    radio.checked = settings.bpmRange === value;
    return el(
      'div',
      { class: 'flex items-start gap-2' },
      radio,
      el('div', {}, el('label', { for: `bpm-${value}` }, label), el('p', { id: `bpm-${value}-hint`, class: 'text-base text-ink-soft' }, hint)),
    );
  });

  const toolsText = el('p', { id: 'tools-folder', class: 'break-all tabular-nums' });
  const toolsStatus = el('p', { role: 'status', 'aria-live': 'polite', class: 'font-semibold' });
  const usePath = el('button', { type: 'button', class: 'btn btn-secondary btn-sm' }, 'Use system PATH');
  const showTools = () => {
    toolsText.textContent = settings.toolsFolder ?? 'Using yt-dlp and ffmpeg from the system PATH.';
    usePath.hidden = settings.toolsFolder === null;
  };
  showTools();
  const chooseTools = el('button', { type: 'button', class: 'btn btn-secondary btn-sm', 'aria-describedby': 'tools-folder' }, 'Choose folder');
  chooseTools.addEventListener('click', async () => {
    const folder = await window.api.dialog.chooseFolder('tools');
    if (folder === null) return;
    settings = await window.api.settings.update({ toolsFolder: folder });
    showTools();
    toolsStatus.textContent = 'Tools folder saved. Check the tools to confirm they run.';
  });
  usePath.addEventListener('click', async () => {
    settings = await window.api.settings.update({ toolsFolder: null });
    showTools();
    toolsStatus.textContent = 'Using the system PATH.';
  });
  const checkTools = el('button', { type: 'button', class: 'btn btn-secondary btn-sm' }, 'Check tools');
  checkTools.addEventListener('click', async () => {
    toolsStatus.textContent = 'Checking…';
    const found = await window.api.downloads.checkTools();
    const line = (name: string, version: string | null) => (version ? `${name} ${version} found.` : `${name} not found.`);
    toolsStatus.textContent = `${line('yt-dlp', found.ytdlp)} ${line('ffmpeg', found.ffmpeg)}`;
  });

  const fields = {
    searchTimeoutSeconds: numberField('searchTimeoutSeconds', 'Search timeout (seconds)', 'How long to wait for a source before moving on. 5 to 120.', settings.searchTimeoutSeconds, 5, 120),
    highConfidenceThreshold: numberField('highConfidenceThreshold', 'High-confidence score', 'Matches at or above this score are marked high confidence.', settings.highConfidenceThreshold, 1, 100),
    reviewThreshold: numberField('reviewThreshold', 'Review score', 'Matches at or above this score, but below high confidence, need review.', settings.reviewThreshold, 0, 99),
  };

  const form = el(
    'form',
    { class: 'flex max-w-[68ch] flex-col gap-10 xl:max-w-5xl', novalidate: '' },
    el(
      'section',
      { 'aria-labelledby': 'library-heading', class: 'flex flex-col gap-3' },
      el('h2', { id: 'library-heading' }, 'Base library folder'),
      el(
        'p',
        { class: 'text-base text-ink-soft' },
        'Downloads are saved here, in a subfolder for each project named after the project.',
      ),
      folderText,
      el('div', {}, chooseFolder),
    ),
    el(
      'fieldset',
      {},
      el('legend', { class: 'mb-4 text-2xl font-bold font-condensed' }, 'Matching'),
      el('div', { class: 'grid gap-6 xl:grid-cols-3' }, ...Object.values(fields).map((f) => f.wrapper)),
    ),
    el(
      'fieldset',
      { class: 'flex max-w-[68ch] flex-col gap-3', 'aria-describedby': 'bpm-range-help' },
      el('legend', { class: 'mb-2 text-2xl font-bold font-condensed' }, 'BPM range'),
      el(
        'p',
        { id: 'bpm-range-help', class: 'text-base text-ink-soft' },
        'Tempo detection can land on half or double the real BPM. Every result is folded into this range. After changing it, run analysis again; BPMs you fixed by hand are kept.',
      ),
      ...rangeOptions,
    ),
    el(
      'fieldset',
      { class: 'flex max-w-[68ch] flex-col gap-4' },
      el('legend', { class: 'mb-2 text-2xl font-bold font-condensed' }, 'YouTube downloads'),
      el(
        'label',
        { for: 'youtube-downloads', class: 'flex cursor-pointer items-center gap-4 font-semibold' },
        downloadsToggle,
        'Find and download audio from YouTube',
      ),
      el('p', { id: 'rights-notice', class: 'font-semibold' }, RIGHTS_NOTICE),
      el('fieldset', { class: 'flex flex-col gap-3' }, el('legend', { class: 'mb-1 font-condensed font-semibold' }, 'Audio format'), ...formatOptions),
      el(
        'p',
        { class: 'text-base text-ink-soft' },
        'Needs yt-dlp and ffmpeg (yt-dlp also needs Deno for YouTube). Install them with winget: yt-dlp.yt-dlp, Gyan.FFmpeg and DenoLand.Deno, or put yt-dlp.exe and ffmpeg.exe in one folder and choose it below.',
      ),
      toolsText,
      el('div', { class: 'flex flex-wrap gap-4' }, chooseTools, usePath, checkTools),
      toolsStatus,
    ),
    el(
      'fieldset',
      {},
      el('legend', { class: 'mb-4 text-2xl font-bold font-condensed' }, 'Theme'),
      el('div', { class: 'grid max-w-[68ch] gap-4 xl:max-w-none xl:grid-cols-3' }, ...themeOptions),
    ),
    el('div', {}, el('button', { type: 'submit', class: 'btn btn-primary' }, 'Save settings')),
  );

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    for (const f of Object.values(fields)) {
      f.input.removeAttribute('aria-invalid');
      f.error.textContent = '';
    }
    const theme = (form.querySelector<HTMLInputElement>('input[name="theme"]:checked')?.value ?? 'system') as Settings['theme'];
    const patch = {
      theme,
      searchTimeoutSeconds: fields.searchTimeoutSeconds.input.valueAsNumber,
      highConfidenceThreshold: fields.highConfidenceThreshold.input.valueAsNumber,
      reviewThreshold: fields.reviewThreshold.input.valueAsNumber,
      youtubeDownloads: downloadsToggle.checked,
      audioFormat: (form.querySelector<HTMLInputElement>('input[name="audioFormat"]:checked')?.value ?? 'mp3-320') as Settings['audioFormat'],
      bpmRange: (form.querySelector<HTMLInputElement>('input[name="bpmRange"]:checked')?.value ?? '70-140') as Settings['bpmRange'],
    };
    try {
      settings = await window.api.settings.update(patch);
      status.textContent = 'Settings saved.';
    } catch (e) {
      const message = errorMessage(e);
      // Main reports the first failing field; flag it if we can tell which one.
      const key = (message.includes('Review threshold') ? 'reviewThreshold' : undefined) as NumberKey | undefined;
      const target = key ? fields[key] : Object.values(fields).find((f) => !f.input.checkValidity() || Number.isNaN(f.input.valueAsNumber));
      if (target) {
        target.input.setAttribute('aria-invalid', 'true');
        target.error.textContent = message;
        target.input.focus();
      }
      status.textContent = `Settings not saved. ${message}`;
    }
  });

  root.replaceChildren(el('div', { class: 'flex flex-col gap-10' }, el('h1', {}, 'Settings'), form, status));
}
