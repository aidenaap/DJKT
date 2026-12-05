# Synthetic DJ

Local-first Windows desktop app for matching playlist exports to recordings and organizing a music library.
It can download audio from YouTube with yt-dlp; this is off by default and you are responsible for having the
rights to what you download.

## Requirements

- Node.js 22.13+ (Electron 45 bundles Node 24, which provides `node:sqlite`; no native modules)
- Windows 10/11 x64 to build the installer

## Commands

| Command | What it does |
| --- | --- |
| `npm install` | Install dependencies |
| `npm run dev` | Run the app with hot reload |
| `npm test` | Unit tests (Vitest) |
| `npm run typecheck` | Type-check main, preload and renderer |
| `npm run build:analyzer` | Build the audio analyzer exe (needs Python 3.13 x64) |
| `npm run dist:win` | Build the analyzer, then the NSIS installer into `dist/` |

## Layout

- `src/main` – app lifecycle, window, security hardening, validated IPC handlers
- `src/preload` – the narrow `window.api` bridge
- `src/renderer` – UI (TypeScript + Tailwind, no framework)
- `src/core/playlist` – playlist file import: format detection, CSV parser, per-source importers
- `analyzer` – Python audio analyzer (librosa): BPM, beat grid, downbeat and key; bundled as a PyInstaller exe
- `src/core/analysis` – analyzer process client, background analysis runner, ID3 tag writer
- `src/core/downloads` – yt-dlp wrapper (search, audio download, tool check) and the background download runner
- `src/core/matching` – query variations, version detection, candidate scoring, the background match runner
- `src/core/providers/search` – search provider interface, the MusicBrainz adapter and the YouTube (yt-dlp search) adapter
- `src/core/storage` – SQLite database, migrations, repositories
- `src/shared` – IPC channel names, API types, Zod schemas
- `tests/unit` – Vitest tests; `tests/fixtures` – sample playlist exports

## Matching

Candidates come from the [MusicBrainz API](https://musicbrainz.org/doc/MusicBrainz_API): no API key, at most one
request per second, and a User-Agent naming the app (`src/main/app.ts`). Add a public product URL to that User-Agent
before distributing. Only title, artist, album and ISRC are sent. Scores follow spec section 3.4; manual choices are
never overwritten by a re-run.

## YouTube downloads

Off by default. Turn on in Settings › YouTube downloads, and choose a library folder.

1. Install the tools: `winget install yt-dlp.yt-dlp Gyan.FFmpeg DenoLand.Deno` (yt-dlp needs Deno for YouTube),
   or put `yt-dlp.exe` and `ffmpeg.exe` in one folder and choose it in Settings. Use **Check tools** to confirm.
2. In a project, select **Download N tracks**. Each track's playlist title, artist and duration are searched on YouTube
   (`ytsearch`, no API key) and the results are scored by the same matcher as MusicBrainz.
3. High and review matches are saved as `<library>/<project>/<Artist> - <Title>.mp3` (or `.m4a`). Lower matches are marked
   **Check source**; open the track to watch the video and download it yourself.

Audio format (Settings): **MP3 320 kbps** (default, `--audio-quality 320K`, works in every DJ app) or **M4A original**
(YouTube's AAC stream copied with no re-encode). YouTube streams are about 128–160 kbps, so 320 kbps MP3 is the
maximum setting but cannot add detail the source lacks.

Keep yt-dlp current (`yt-dlp -U` or `winget upgrade yt-dlp.yt-dlp`); YouTube changes often break old versions.
Only download audio you have the right to use.

## BPM and key analysis

Select **Analyze N tracks** in a project (step 04). Each downloaded file is analyzed on your PC by `analyzer/`, a
long-lived Python helper the app starts once and keeps running. It analyzes up to 4 tracks in parallel (one per CPU
core, leaving one free).

- **BPM and grid:** onset envelope at 22.05 kHz mono, best tempo in 78–180 BPM, then refined over the whole track with
  a zoom FFT of the envelope and its harmonics (about ±0.01 BPM on steady tracks). The beat phase comes from the kick
  and bass band, and the downbeat (4/4) from where kicks and chord changes land. Confidence is how well 20-second parts
  of the track agree on the grid.
- **Key:** CQT chroma against Krumhansl–Kessler and Temperley profiles; shown as the key name and its Camelot code.
  Confidence is the margin over the best key that would clash (relative keys and fifths don't count against it).
- **Output:** results are stored in the app database; MP3s also get ID3 `TBPM` (whole number, per the ID3 spec) and
  `TKEY` (e.g. `F#m`). Uncertain tracks show **Check**. Unchanged files are not analyzed again; bump
  `ANALYZER_VERSION` in `analyzer/audio_analyzer/__init__.py` when results change.

- **Cue points:** downbeats are grouped into 8-bar phrases (placed where loudness, bass and timbre change most), and
  each phrase is labeled intro, main, build, drop, breakdown or outro from its loudness and bass. Hot cues A–F (Intro,
  Main, Drop, Breakdown, Drop 2, Outro), each also saved as a memory cue, plus a memory-only cue at other section
  starts, are exported to rekordbox.xml as
  `POSITION_MARK`s in section colors. Unclear phrasing or no drop shows **Check** on the track's Cue points card.
  BPM and key you fixed in track details are kept when a track is analyzed again.
- **Cue editor:** **Edit cues** on a track's Cue points card opens the waveform with the beat grid. Drag cues (they
  snap to beats; hold Alt to place freely), nudge them by a beat or bar, add, remove, rename, recolor and preview them,
  or reset to the detected cues. Each hot cue's **Memory** box (on by default) also writes a memory cue at the same
  spot. **Set bar 1 here** restarts the bar count at the beat under the playhead; it is saved with the cues and used
  as the export's beat grid start (`TEMPO Inizio`). Your cues are stored in their own table (`track_cues`), replace the detected ones in
  rekordbox.xml and are never changed by re-analysis. The editor gets the audio over IPC, by track id, for files
  the app downloaded; it plays from a `blob:` URL, so no custom protocol or `file://` access is needed.

MP3, WAV, FLAC, AIFF and OGG are decoded with libsndfile; M4A needs ffmpeg (Settings › Download tools).
Half/double tempo is ambiguous for some genres (85 vs 170 BPM); the grid is constant, so live or tempo-changing tracks
are flagged rather than followed.

Development: `powershell -File analyzer/build.ps1` creates `analyzer/.venv`, runs the analyzer tests and builds the
exe; `npm run dev` then runs `analyzer/main.py` with that venv. To check against your own tracks with known values:
`analyzer/.venv/Scripts/python analyzer/tests/validate.py known.csv` (columns `path,bpm,key`).

Licenses: see `THIRD_PARTY_NOTICES.md`. Only permissive or LGPL libraries are used (no Essentia, aubio or madmom).

## Export for DJ software

Step 05 asks which app you play from, then writes its cues next to an `.m3u8` (paths relative to the folder, for any
app) in the project's folder:

- **rekordbox:** `<project> - rekordbox.xml` with whole-number `AverageBpm`, key, the precise constant grid
  (`TEMPO`), hot cues and memory cues.
- **Serato DJ:** hot cues A–H and the grid written into each MP3 as `Serato Markers2` and `Serato BeatGrid` GEOB
  tags (layout from the reverse-engineered [serato-tags](https://github.com/Holzhaus/serato-tags) docs). Other tags
  are kept byte for byte. M4A files and memory-only cues are skipped.
- **Traktor:** `<project> - Traktor.nml` with BPM, `MUSICAL_KEY`, a grid marker (`CUE_V2` type 4), hot cues and a
  playlist, for Traktor's Import Playlist.

**Make a portable zip** writes `<project>.zip` with the audio at its root and the M3U. For rekordbox and Traktor,
enter the folder you will unzip it to on the other computer and the zip also holds the XML or NML with locations in
that folder; Serato's cues are already inside the MP3s.

## DJ Set Creator (optional step 06)

Builds a set from the downloaded, analyzed tracks (at least 4) with BPM, key, energy and danceability. Settings: set
length (a target, not a rule), energy shape (gradual build, peaks and valleys, high energy), harmonic mixing (strict,
flexible, relaxed), BPM flexibility (conservative, adventurous) and an optional first track.

`src/core/set-creator/` scores every pair of tracks on tempo (half and double time count), Camelot key relations,
energy step and groove, then a beam search builds the set as a whole against the chosen energy curve, with penalties
for repeats and flat runs. Tracks that only fit with rough transitions are left out, so a set can end short of its
target. Each transition lists why it works. Moved tracks lock in place; Regenerate rebuilds around locked tracks and
leaves removed ones out. The same tracks and settings always give the same set. **Export set** writes
`<project> - DJ Set` for the chosen app plus an `.m3u8`, in set order.

## Troubleshooting

`Error: Electron uninstall` means Electron's binary download was skipped during `npm install`.
`npm run dev` now fetches it automatically; you can also run `node node_modules/electron/install.js`.

Data is stored in `%APPDATA%/Synthetic DJ/library.db`. Installs from before the rename keep using `%APPDATA%/Local Playlist Matcher`.
