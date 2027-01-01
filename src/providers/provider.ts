// What every provider other than Edinburgh Leisure declares (the registry, index.ts, reads only this).
// Adding one: a file exporting a Provider, a line in PROVIDERS, its venues in venues-other.json; see CLAUDE.md.
import type { Exhibition } from './museums';
import type { What } from '../activities';
import type { Deps } from '../data';
import type { Slot } from '../types';

/** How its data stays fresh (docs/adr/0001). */
export type Method = 'live' | 'daily' | 'snapshot' | 'hand-kept';

/** A provider whose data the daily cron fetches into D1. */
export interface DailyRefresh<D> {
  row: string;                                     // its row in the `daily` table
  cron: '0 5 * * *' | '30 5 * * *' | '45 5 * * *';                // which run (wrangler.jsonc): each must fit 50 subrequests
  cost: number;                                    // worst-case subrequests of one refresh: fetches + 1 database write
  refresh(deps: Deps): Promise<D | null>;          // null on any failure: the last good copy stays
}

/** A provider whose row a GitHub job writes: too many pages for the Worker (scripts/stage.ts, stage.yml). */
export interface JobRow { row: string }

export interface Provider<D = unknown> {
  name: string;          // as the Data sources page names it
  venues: string[];      // slugs: its own in venues-other.json (each has exactly one provider), or an Edinburgh Leisure venue it adds sessions to
  activities: What[];    // the Activities its sessions are under; none: only under All and Kids
  kids?: true;           // its family sessions show under Kids, though "All" leaves its Activities out
  method: Method;
  cost: number;          // worst-case subrequests a page load spends on it (cache reads and writes, fetches); its daily row comes in the registry's one shared read
  dayCost?: number;      // the same, for each day shown, when it's fetched a day at a time
  daily?: DailyRefresh<D> | JobRow;
  /** Its sessions on these dates (YYYY-MM-DD), whether its own data is out of date, and when that was fetched (live only; '' = never). `daily`: its stored row, if any. */
  sessions(dates: string[], deps: Deps, daily: D | undefined): Promise<{ slots: Slot[]; exhibitions?: Exhibition[]; stale: boolean; fetchedAt?: string }>;
}
