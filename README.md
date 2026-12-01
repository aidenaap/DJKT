# Local Playlist Matcher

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
| `npm run dist:win` | Build the NSIS installer into `dist/` |

## Layout

- `src/main` – app lifecycle, window, security hardening, validated IPC handlers
- `src/preload` – the narrow `window.api` bridge
- `src/renderer` – UI (TypeScript + Tailwind, no framework)
- `src/core/playlist` – playlist file import: format detection, CSV parser, per-source importers
- `src/core/downloads` – yt-dlp wrapper (search, MP3 download, tool check) and the background download runner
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
3. High and review matches are saved as `<library>/<project>/<Artist> - <Title>.mp3`. Lower matches are marked
   **Check source**; open the track to watch the video and download it yourself.

Keep yt-dlp current (`yt-dlp -U` or `winget upgrade yt-dlp.yt-dlp`); YouTube changes often break old versions.
Only download audio you have the right to use.

## Troubleshooting

`Error: Electron uninstall` means Electron's binary download was skipped during `npm install`.
`npm run dev` now fetches it automatically; you can also run `node node_modules/electron/install.js`.

Data is stored in `%APPDATA%/Local Playlist Matcher/library.db`.
