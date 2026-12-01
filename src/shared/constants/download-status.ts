import type { DownloadStatus } from '../types/api';

export const DOWNLOAD_STATUS_LABELS: Record<DownloadStatus, string> = {
  done: 'Downloaded',
  'needs-review': 'Check source',
  'not-found': 'Not on YouTube',
  failed: 'Download failed',
};

/** Shown wherever downloads can be turned on or started. */
export const RIGHTS_NOTICE =
  'Only download audio you have the right to use, such as tracks you own, have licensed or that are free to download. You are responsible for what you download, and downloading from YouTube may break its Terms of Service.';
