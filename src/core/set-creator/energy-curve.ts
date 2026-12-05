import type { SetSettings } from '../../shared/validation/schemas';

/**
 * Target energy (0-1, relative to the library's quietest and most intense tracks) at position t (0 = first track,
 * 1 = last). Shapes follow how DJs pace a set: a warm-up, waves of tension and release, and a closer after the peak.
 */
export function targetEnergy(shape: SetSettings['energy'], t: number): number {
  const x = Math.min(1, Math.max(0, t));
  if (shape === 'build') {
    // Low start, steady climb with two short breathers, peak near the end, then a closing track a little lower.
    const climb = 0.15 + 0.85 * x ** 1.3;
    const breathers = -0.12 * bump(x, 0.42, 0.05) - 0.12 * bump(x, 0.7, 0.05);
    const close = x > 0.92 ? -2.5 * (x - 0.92) : 0;
    return clamp(climb + breathers + close);
  }
  if (shape === 'waves') {
    // Three peaks of rising height with cooldowns between; opens and closes mid-energy.
    const wave = 0.5 - 0.5 * Math.cos(2 * Math.PI * 2.5 * x);
    return clamp(0.25 + 0.15 * x + 0.55 * wave * (0.75 + 0.25 * x));
  }
  // High throughout: starts strong, small dips keep it from going flat.
  return clamp(0.72 + 0.18 * x - 0.12 * bump(x, 0.35, 0.06) - 0.12 * bump(x, 0.68, 0.06) - (x > 0.95 ? 1.5 * (x - 0.95) : 0));
}

const bump = (x: number, center: number, width: number) => Math.exp(-(((x - center) / width) ** 2));
const clamp = (x: number) => Math.min(1, Math.max(0, x));
