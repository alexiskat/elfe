import type { Chip, Slot } from './types';

export const CHIP_CATS: Record<Chip, string> = { swim: 'pool', fitness: 'fitness-classes', gym: 'gym-cardio', team: 'team-sports', climb: 'climbing', snow: 'snowsports', golf: 'golf', kids: 'kids-family' };
export const isChip = (s: string): s is Chip => Object.hasOwn(CHIP_CATS, s);

/** Upcoming slots (not yet started), optionally one category, sorted by start then title. */
export function selectSlots(slots: Slot[], opts: { chip?: Chip; now: Date }): Slot[] {
  const now = opts.now.toISOString();
  const cat = opts.chip && CHIP_CATS[opts.chip];
  return slots
    .filter((s) => s.start >= now && (!cat || s.cats.includes(cat)))
    .sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
}
