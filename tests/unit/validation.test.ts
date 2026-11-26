import { describe, expect, it } from 'vitest';
import { projectIdSchema, projectNameSchema, settingsPatchSchema } from '../../src/shared/validation/schemas';

describe('IPC input schemas', () => {
  it('trims project names and rejects blank or oversized ones', () => {
    expect(projectNameSchema.parse('  Gym mix ')).toBe('Gym mix');
    expect(projectNameSchema.safeParse('   ').success).toBe(false);
    expect(projectNameSchema.safeParse('x'.repeat(121)).success).toBe(false);
  });

  it('accepts only positive integer project ids', () => {
    expect(projectIdSchema.safeParse(3).success).toBe(true);
    expect(projectIdSchema.safeParse('3').success).toBe(false);
    expect(projectIdSchema.safeParse(-1).success).toBe(false);
  });

  it('rejects unknown settings keys', () => {
    expect(settingsPatchSchema.safeParse({ theme: 'dark' }).success).toBe(true);
    expect(settingsPatchSchema.safeParse({ isPaid: true }).success).toBe(false);
  });
});
