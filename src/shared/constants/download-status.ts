import type { DownloadStatus } from '../types/api';
import type { AudioFormat } from '../validation/schemas';

/** Short names for the audio format setting, as shown on the download step. */
export const AUDIO_FORMAT_LABELS: Record<AudioFormat, string> = {
  'mp3-320': 'MP3, 320 kbps',
  m4a: 'M4A, original (no re-encode)',
};

export const DOWNLOAD_STATUS_LABELS: Record<DownloadStatus, string> = {
  done: 'Downloaded',
  'needs-review': 'Check source',
  'not-found': 'Not on YouTube',
  failed: 'Download failed',
};

/** Shown wherever downloads can be turned on or started. */
export const RIGHTS_NOTICE =
  'Only download audio you have the right to use, such as tracks you own, have licensed or that are free to download. You are responsible for what you download, and downloading from YouTube may break its Terms of Service.';
