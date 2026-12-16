// shortcut: venues.json is a snapshot; re-run `node scripts/venues.ts` when EL adds or removes a venue
import data from './venues.json';
import type { Venue } from './types';

export const venues: Venue[] = data as Venue[];
const byId = new Map(venues.map((v) => [v.postId, v]));
const bySlug = new Map(venues.map((v) => [v.slug, v]));

export const venueById = (postId: number): Venue | undefined => byId.get(postId);
export const venueBySlug = (slug: string): Venue | undefined => bySlug.get(slug);
