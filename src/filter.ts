import { CHIP_CATS, type Chip } from './activities';
import type { Slot } from './types';

/** Upcoming slots (not yet started), optionally one category, sorted by start then title. */
export function selectSlots(slots: Slot[], opts: { chip?: Chip; now: Date }): Slot[] {
  const now = opts.now.toISOString();
  const cat = opts.chip && CHIP_CATS[opts.chip];
  return slots
    .filter((s) => s.start >= now && (!cat || s.cats.includes(cat)))
    .sort((a, b) => a.start.localeCompare(b.start) || a.title.localeCompare(b.title));
}
