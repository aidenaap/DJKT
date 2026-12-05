import { z } from 'zod';
import { KEY_NAMES } from '../constants/keys';
import { MAX_IMPORT_CHARS } from '../constants/limits';

export const projectNameSchema = z.string().trim().min(1, 'Enter a project name.').max(120);
export const projectIdSchema = z.number().int().positive();

export const importFileSchema = z.object({
  fileName: z.string().trim().min(1).max(260),
  text: z.string().max(MAX_IMPORT_CHARS, 'This file is larger than 20 MB. Split the playlist and import it in parts.'),
});

const columnIndex = z.number().int().min(0);
export const columnMappingSchema = z
  .object({
    title: columnIndex,
    artist: columnIndex,
    album: columnIndex.nullable(),
    duration: columnIndex.nullable(),
    isrc: columnIndex.nullable(),
  })
  .strict()
  .refine((m) => m.title !== m.artist, { message: 'Choose different columns for title and artist.', path: ['artist'] });

export const importCommitSchema = z.object({
  projectId: projectIdSchema,
  file: importFileSchema,
  playlistIndex: z.number().int().min(0),
  mapping: columnMappingSchema.nullable(),
});

export const trackIdSchema = z.number().int().positive();

/** A BPM and key the user set or confirmed in track details. */
export const analysisEditSchema = z.object({
  trackId: trackIdSchema,
  bpm: z.number().min(40, 'Enter a BPM from 40 to 250.').max(250, 'Enter a BPM from 40 to 250.'),
  key: z.enum(KEY_NAMES),
});
export type AnalysisEdit = z.infer<typeof analysisEditSchema>;

const cuePointSchema = z
  .object({
    name: z.string().trim().max(40, 'Keep cue names to 40 characters.'),
    kind: z.enum(['hot', 'memory']),
    slot: z.number().int().min(0).max(7).nullable(),
    startSec: z.number().min(0).max(24 * 3600),
    section: z.enum(['intro', 'main', 'build', 'drop', 'breakdown', 'outro']),
    memory: z.boolean().default(true),
  })
  .refine((c) => (c.kind === 'hot') === (c.slot !== null), { message: 'Hot cues need a slot; memory cues have none.' });

/** The user's cues for one track. Each hot cue slot (A-H) is used once. */
export const cuesSaveSchema = z
  .object({
    trackId: trackIdSchema,
    points: z.array(cuePointSchema).max(64, 'A track can have up to 64 cues.'),
    /** Bar 1 set by the user. Null keeps the analyzer's first downbeat. */
    downbeatSec: z.number().min(0).max(24 * 3600).nullable().default(null),
  })
  .refine((r) => new Set(r.points.flatMap((c) => (c.slot === null ? [] : [c.slot]))).size === r.points.filter((c) => c.slot !== null).length, {
    message: 'Each hot cue letter can be used once.',
  });
export type CuesSave = z.infer<typeof cuesSaveSchema>;

export const EXPORT_TARGETS = ['rekordbox', 'serato', 'traktor'] as const;
export type ExportTarget = (typeof EXPORT_TARGETS)[number];

export const exportStartSchema = z.object({
  projectId: projectIdSchema,
  /** The DJ app the cues are written for; the user picks one before exporting. */
  target: z.enum(EXPORT_TARGETS, { message: 'Choose rekordbox, Serato or Traktor first.' }),
  zip: z.boolean(),
  /** Portable zip: the folder on the other computer where it will be unzipped, so rekordbox.xml can point there. */
  targetFolder: z
    .string()
    .trim()
    .max(400, 'Keep the folder path under 400 characters.')
    .regex(/^(?:[A-Za-z]:[\\/]|\/)/, 'Enter a full folder path, such as C:\\Users\\Name\\Music\\Set or /Users/name/Music/Set.')
    .nullable()
    .default(null),
});
export type ExportStart = z.infer<typeof exportStartSchema>;

/** Step 06 DJ set: four settings plus an optional first track. Duration in minutes, or 'all' to use every track that fits. */
export const SET_DURATIONS = ['30', '45', '60', '90', '120', 'all'] as const;
export const setSettingsSchema = z.object({
  duration: z.enum(SET_DURATIONS).default('60'),
  energy: z.enum(['build', 'waves', 'high']).default('waves'),
  harmonic: z.enum(['strict', 'flexible', 'relaxed']).default('flexible'),
  bpm: z.enum(['conservative', 'adventurous']).default('conservative'),
  /** The user's first track; null lets the set creator pick one. */
  openerTrackId: z.number().int().positive().nullable().default(null),
});
export type SetSettings = z.infer<typeof setSettingsSchema>;

/** The set as the user left it: tracks in order (locked ones keep their place on Regenerate) and tracks they removed. */
export const setEditSchema = z.object({
  projectId: projectIdSchema,
  settings: setSettingsSchema,
  entries: z.array(z.object({ trackId: z.number().int().positive(), locked: z.boolean() })).max(5000),
  removed: z.array(z.number().int().positive()).max(5000),
});
export type SetEdit = z.infer<typeof setEditSchema>;

export const setExportSchema = z.object({
  projectId: projectIdSchema,
  target: z.enum(EXPORT_TARGETS, { message: 'Choose rekordbox, Serato or Traktor first.' }),
});
export type SetExport = z.infer<typeof setExportSchema>;

export const matchStartSchema = z.object({
  projectId: projectIdSchema,
  /** unmatched: tracks never searched or whose search failed. all: every track without a manual choice. */
  scope: z.enum(['unmatched', 'all']),
});

export const selectCandidateSchema = z.object({ trackId: trackIdSchema, candidateId: z.number().int().positive() });

export const downloadStartSchema = z.object({
  projectId: projectIdSchema,
  /** One track, using its stored YouTube source even if it scored low. Omitted: every track not downloaded yet. */
  trackId: trackIdSchema.optional(),
});

export const folderPurposeSchema = z.enum(['library', 'tools']);

export const audioFormatSchema = z.enum(['mp3-320', 'm4a']);
export type AudioFormat = z.infer<typeof audioFormatSchema>;

/** One-octave tempo ranges, min to max BPM. A tempo outside the chosen one is reported at its half or double. */
export const BPM_RANGES = ['70-140', '78-156', '88-176'] as const;
export const bpmRangeSchema = z.enum(BPM_RANGES);
export type BpmRange = z.infer<typeof bpmRangeSchema>;
export const bpmBounds = (range: BpmRange) => range.split('-').map(Number) as [min: number, max: number];

export type DownloadStart = z.infer<typeof downloadStartSchema>;
export type FolderPurpose = z.infer<typeof folderPurposeSchema>;
export type MatchStart = z.infer<typeof matchStartSchema>;
export type SelectCandidate = z.infer<typeof selectCandidateSchema>;

export type ImportFile = z.infer<typeof importFileSchema>;
export type ColumnMapping = z.infer<typeof columnMappingSchema>;
export type ImportCommit = z.infer<typeof importCommitSchema>;

export const settingsSchema = z
  .object({
    theme: z.enum(['system', 'light', 'dark']),
    libraryFolder: z.string().max(1024).nullable(),
    searchTimeoutSeconds: z.number().int().min(5).max(120),
    highConfidenceThreshold: z.number().int().min(1).max(100),
    reviewThreshold: z.number().int().min(0).max(99),
    youtubeDownloads: z.boolean(),
    /** Folder holding yt-dlp.exe and ffmpeg.exe. Null: use the system PATH. */
    toolsFolder: z.string().max(1024).nullable(),
    audioFormat: audioFormatSchema,
    bpmRange: bpmRangeSchema,
  })
  .refine((s) => s.reviewThreshold < s.highConfidenceThreshold, {
    message: 'Review threshold must be lower than the high-confidence threshold.',
    path: ['reviewThreshold'],
  });

export const settingsPatchSchema = z
  .object({
    theme: z.enum(['system', 'light', 'dark']),
    libraryFolder: z.string().max(1024).nullable(),
    searchTimeoutSeconds: z.number(),
    highConfidenceThreshold: z.number(),
    reviewThreshold: z.number(),
    youtubeDownloads: z.boolean(),
    toolsFolder: z.string().max(1024).nullable(),
    audioFormat: audioFormatSchema,
    bpmRange: bpmRangeSchema,
  })
  .partial()
  .strict();

export type Settings = z.infer<typeof settingsSchema>;
export type SettingsPatch = z.infer<typeof settingsPatchSchema>;

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  libraryFolder: null,
  searchTimeoutSeconds: 15,
  highConfidenceThreshold: 90,
  reviewThreshold: 70,
  youtubeDownloads: false,
  toolsFolder: null,
  audioFormat: 'mp3-320',
  bpmRange: '70-140',
};
