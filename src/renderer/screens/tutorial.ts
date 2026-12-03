import { el } from '../components/dom';

type Child = Node | string;

/** Link that opens in the user's browser (the main process sends https links there). */
const external = (href: string, text: string) =>
  el('a', { href, target: '_blank', rel: 'noopener noreferrer', class: 'text-link' }, text, el('span', { class: 'sr-only' }, ' (opens in your browser)'));
const internal = (href: string, text: string) => el('a', { href, class: 'text-link' }, text);
const strong = (text: string) => el('strong', {}, text);
const steps = (...items: Child[][]) => el('ol', { class: 'tutorial-list list-decimal' }, ...items.map((parts) => el('li', {}, ...parts)));
const bullets = (...items: Child[][]) => el('ul', { class: 'tutorial-list list-disc' }, ...items.map((parts) => el('li', {}, ...parts)));
const h3 = (text: string) => el('h3', { class: 'font-condensed text-xl font-bold' }, text);
const note = (...parts: Child[]) => el('p', { class: 'text-base text-ink-soft' }, ...parts);

function section(n: number, id: string, title: string, ...body: Node[]): HTMLElement {
  return el(
    'section',
    { 'aria-labelledby': id, class: 'flex flex-col gap-4' },
    el('div', { class: 'panel-head' }, el('span', { class: 'step', 'aria-hidden': 'true' }, String(n).padStart(2, '0')), el('h2', { id }, title)),
    ...body,
  );
}

export async function renderTutorial(root: HTMLElement): Promise<void> {
  root.replaceChildren(
    el(
      'div',
      { class: 'tutorial flex flex-col gap-12' },
      el(
        'header',
        { class: 'flex flex-col gap-4' },
        el('h1', {}, 'Tutorial'),
        el('p', { class: 'max-w-[60ch] text-ink-soft' }, 'Turn a streaming playlist into a matched, tagged music library on this PC, in five steps.'),
      ),

      section(
        1,
        'export-heading',
        'Export your playlist as a CSV',
        el('p', {}, 'This app never signs in to Spotify. Instead, save your playlist as a CSV file with a free web tool, then import that file here.'),
        h3('Exportify (recommended)'),
        steps(
          ['Open ', external('https://exportify.app/', 'exportify.app'), ' in your browser.'],
          ['Select ', strong('Get started'), ' and sign in to Spotify. Exportify asks for read-only access to your playlists and library.'],
          ['Find the playlist and select ', strong('Export'), '. Liked Songs is listed at the top.'],
          ['Save the CSV file somewhere easy to find, such as Downloads.'],
        ),
        note(
          'Exportify runs entirely in your browser and does not store your data. Its source is public on ',
          external('https://github.com/watsonbox/exportify', 'GitHub'),
          '. ',
          strong('Export all'),
          ' saves a zip with one CSV per playlist: unzip it and import each CSV into its own project.',
        ),
        h3('Other tools'),
        bullets(
          [
            external('https://www.tunemymusic.com/transfer/spotify-to-file', 'TuneMyMusic'),
            ': choose Spotify as the source and ',
            strong('Export to file'),
            ' as the target, pick your playlists, then download the CSV. It also exports from Apple Music, YouTube Music and Amazon Music. It matches songs as it exports, so check its report for anything it skipped.',
          ],
          [
            external('https://soundiiz.com/tutorial/export-spotify-to-excel', 'Soundiiz'),
            ': select the playlist, choose ',
            strong('Export as file'),
            ', then ',
            strong('CSV (EXCEL)'),
            '. Exporting playlists to a file needs a Soundiiz Premium plan.',
          ],
          [
            strong('Spotify account data'),
            ': in your Spotify account’s privacy settings, request your account data. Spotify emails it to you, which can take several days. Import the ',
            strong('Playlist1.json'),
            ' file from the download.',
          ],
        ),
        note('If the app does not recognize a file’s columns, it asks you to choose which column holds the title and the artist.'),
      ),

      section(
        2,
        'import-heading-tutorial',
        'Create a project and import',
        steps(
          ['Open ', internal('#/projects', 'Projects'), ', name a project and select ', strong('Create project'), '. One project holds one playlist.'],
          ['Open the project, then drag the CSV or JSON file onto ', strong('Import a playlist'), ', or select ', strong('Browse files'), '.'],
          ['Check the preview and select ', strong('Import playlist'), '.'],
        ),
      ),

      section(
        3,
        'match-heading-tutorial',
        'Match recordings',
        steps(
          ['In ', strong('Recording matching'), ', start matching. Each track is searched on MusicBrainz and the likely recordings are scored.'],
          ['High-confidence matches are accepted. Tracks marked for review need a look: select a track to compare candidates, then choose ', strong('Use this match'), ' or ', strong('Mark as unavailable'), '.'],
        ),
        note('You can change the score thresholds in ', internal('#/settings', 'Settings'), '.'),
      ),

      section(
        4,
        'download-heading-tutorial',
        'Download audio (optional)',
        steps(
          ['In ', internal('#/settings', 'Settings'), ', turn on YouTube downloads, choose a base library folder and an audio format, and install the tools listed there (yt-dlp, ffmpeg and Deno).'],
          ['Back in the project, start ', strong('Audio downloads'), '. Files are saved in a subfolder named after the project.'],
        ),
        note('Only download audio you have the right to use.'),
      ),

      section(
        5,
        'analysis-heading-tutorial',
        'Analyze BPM and key',
        steps(
          ['In ', strong('BPM and key'), ', start the analysis. Each downloaded track is measured on this PC, and the BPM and key are saved in its MP3 tags for DJ software to read.'],
          ['Tracks marked ', strong('Check'), ' are uncertain. Confirm them by ear before you rely on them.'],
        ),
      ),
    ),
  );
}
