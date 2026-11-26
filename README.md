# Local Playlist Matcher

Local-first Windows desktop app for matching playlist exports to recordings and organizing a music library.
It never extracts or downloads audio from streaming services.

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
- `src/core/matching` – query variations, version detection, candidate scoring, the background match runner
- `src/core/providers/search` – search provider interface and the MusicBrainz adapter
- `src/core/storage` – SQLite database, migrations, repositories
- `src/shared` – IPC channel names, API types, Zod schemas
- `tests/unit` – Vitest tests; `tests/fixtures` – sample playlist exports

## Matching

Candidates come from the [MusicBrainz API](https://musicbrainz.org/doc/MusicBrainz_API): no API key, at most one
request per second, and a User-Agent naming the app (`src/main/app.ts`). Add a public product URL to that User-Agent
before distributing. Only title, artist, album and ISRC are sent. Scores follow spec section 3.4; manual choices are
never overwritten by a re-run.

## Troubleshooting

`Error: Electron uninstall` means Electron's binary download was skipped during `npm install`.
`npm run dev` now fetches it automatically; you can also run `node node_modules/electron/install.js`.

Data is stored in `%APPDATA%/Local Playlist Matcher/library.db`.
