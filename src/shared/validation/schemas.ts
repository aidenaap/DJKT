import { z } from 'zod';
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

export const matchStartSchema = z.object({
  projectId: projectIdSchema,
  /** unmatched: tracks never searched or whose search failed. all: every track without a manual choice. */
  scope: z.enum(['unmatched', 'all']),
});

export const selectCandidateSchema = z.object({ trackId: trackIdSchema, candidateId: z.number().int().positive() });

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
};
