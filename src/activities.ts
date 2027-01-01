// Activities: what a visitor chooses first (GLOSSARY.md). One entry each, in chip order; the chip, its URLs, the
// heading's noun and the category a Session must carry all come from here. Kids is a filter, not an Activity, but
// has a chip and URLs too. Colours: --color-<id> (both themes) and a .kind--<id> rule in public/app.css; a test checks.
import { raw, type Raw } from './html';
import { icons } from './icons';

export const ACTIVITIES = [
  { id: 'swim', category: 'pool', label: 'Swim', noun: 'Swimming', icon: icons.waves },
  { id: 'gym', category: 'gym-cardio', label: 'Gym', noun: 'Gym sessions', icon: icons.dumbbell },
  { id: 'fitness', category: 'fitness-classes', label: 'Fitness', noun: 'Fitness classes', icon: icons.activity },
  { id: 'team', category: 'team-sports', label: 'Team sports', noun: 'Team sports', icon: icons.football },
  { id: 'climb', category: 'climbing', label: 'Climb', noun: 'Climbing', icon: icons.mountain },
  { id: 'snow', category: 'snowsports', label: 'Snow', noun: 'Snowsports', icon: icons.snowflake },
  // not in "All": tee times would swamp every list; ticked on its own
  { id: 'golf', category: 'golf', label: 'Golf', noun: 'Golf tee times', icon: icons.flag, notInAll: true },
  // nor these: a night out, not something to go and do, and film times would swamp the rest
  { id: 'theatre', category: 'theatre', label: 'Theatre', noun: 'Theatre', icon: icons.drama, notInAll: true },
  { id: 'film', category: 'film', label: 'Film', noun: 'Films', icon: icons.clapperboard, notInAll: true },
  { id: 'event', category: 'events', label: 'Events', noun: 'Events', icon: icons.ticket, notInAll: true },
  { id: 'exhibition', category: 'exhibitions', label: 'Exhibitions', noun: 'Exhibitions', icon: icons.landmark, notInAll: true },
] as const;

export type What = (typeof ACTIVITIES)[number]['id'];
export type Chip = What | 'kids';
export const WHATS: readonly What[] = ACTIVITIES.map((a) => a.id);
const KIDS = { category: 'kids-family', label: 'Kids', icon: icons.baby };

const by = <T>(f: (a: (typeof ACTIVITIES)[number]) => T) => Object.fromEntries(ACTIVITIES.map((a) => [a.id, f(a)])) as Record<What, T>;
export const CHIP_CATS: Record<Chip, string> = { ...by((a) => a.category), kids: KIDS.category };
export const CHIP_LABEL: Record<Chip, string> = { ...by((a) => a.label), kids: KIDS.label };
export const CHIP_ICON: Record<Chip, Raw> = { ...by((a) => raw(a.icon)), kids: raw(KIDS.icon) };
export const NOUN: Record<What, string> = by((a) => a.noun);
/** Categories of Activities left out of "All": a Session only in these shows only when its Activity is ticked. */
export const NOT_IN_ALL: ReadonlySet<string> = new Set(ACTIVITIES.filter((a) => 'notInAll' in a).map((a) => a.category));

export const isChip = (s: string): s is Chip => Object.hasOwn(CHIP_CATS, s);
