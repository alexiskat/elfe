// Opening hours for venues that publish no timetable: turn up while they're open (climbing walls, the ski slope's
// open practice). Hand-kept from each venue's own page; `checked` is shown next to them, because holiday hours
// change without warning. Update `week`/`except` and `checked` together.
import type { What } from '../activities';

export interface Hours {
  slug: string;        // the venue (src/venues-other.json)
  what: What;          // the activity chip it shows under
  label?: string;      // what's open, when it isn't the whole venue: "Open practice"
  checked: string;     // YYYY-MM-DD, when these were last compared with `source`
  source: string;      // the venue's page these come from
  week: string[];      // index 0 = Sunday: "10:00-22:00", "09:30-13:30,14:30-19:00", or "" for closed
  except?: Record<string, string>; // YYYY-MM-DD → that day's hours instead, same format
}

const weekdays = (mf: string, sat: string, sun = sat) => [sun, mf, mf, mf, mf, mf, sat];
// Where a venue publishes no festive hours (checked 2026-12-20): assumed shut on Christmas, Boxing Day and New Year's Day.
const ASSUMED_CLOSED = { '2026-12-25': '', '2026-12-26': '', '2027-01-01': '' };

export const HOURS: Hours[] = [
  // Edinburgh Leisure's, but its timetable lists no climbing: only the climbing walls' hours say when to go.
  // Festive hours (24 Dec – 4 Jan) are in a PDF; only the closed days are copied here.
  {
    slug: 'edinburgh-international-climbing-arena', what: 'climb', label: 'Climbing', checked: '2026-12-20',
    source: 'https://www.edinburghleisure.co.uk/venues/edinburgh-international-climbing-arena/',
    week: ['09:00-18:00', '10:00-21:00', '10:00-22:00', '10:00-21:00', '10:00-22:00', '10:00-21:00', '09:00-18:00'],
    except: { '2026-12-25': '', '2026-12-26': '', '2027-01-01': '', '2027-01-02': '' },
  },
  {
    slug: 'climbing-hangar-edinburgh', what: 'climb', checked: '2026-12-20', source: 'https://www.theclimbinghangar.com/locations/edinburgh',
    week: ['09:00-19:00', '10:00-22:00', '10:00-22:00', '06:30-22:00', '10:00-22:00', '06:30-21:00', '09:00-19:00'],
    except: ASSUMED_CLOSED,
  },
  // Festive hours: the "December opening hours" image on their home page.
  {
    slug: 'alien-rock', what: 'climb', checked: '2026-12-20', source: 'https://www.alienrock.co.uk/', week: weekdays('10:00-22:00', '10:00-19:00'),
    except: { '2026-12-24': '10:00-19:00', '2026-12-25': '', '2026-12-26': '', '2026-12-31': '10:00-19:00', '2027-01-01': '' },
  },
  {
    slug: 'alien-bloc', what: 'climb', checked: '2026-12-20', source: 'https://www.alienrock.co.uk/bouldering/', week: weekdays('10:00-22:00', '10:00-19:00'),
    except: { '2026-12-24': '10:00-19:00', '2026-12-25': '', '2026-12-31': '10:00-19:00', '2027-01-01': '' },
  },
  {
    slug: 'eden-rock-edinburgh', what: 'climb', checked: '2026-12-20', source: 'https://www.edenrockclimbing.com/contact-edinburgh', week: weekdays('10:00-22:00', '10:00-20:00'),
    except: ASSUMED_CLOSED,
  },
  {
    slug: 'midlothian-snowsports-centre', what: 'snow', label: 'Open practice', checked: '2026-12-20',
    source: 'https://www.midlothian.gov.uk/info/200281/snowsports_centre/788/practice_tickets',
    week: ['10:30-19:00', '09:30-21:00', '09:30-21:00', '09:30-21:00', '09:30-21:00', '09:30-21:00', '09:30-13:30,14:30-19:00'],
    except: {
      '2026-12-24': '09:30-14:45', '2026-12-25': '', '2026-12-26': '', '2026-12-27': '14:00-19:00',
      '2026-12-28': '14:00-21:00', '2026-12-29': '14:00-21:00', '2026-12-30': '14:00-21:00', '2026-12-31': '09:30-14:45',
      '2027-01-01': '', '2027-01-02': '', '2027-01-03': '14:00-19:00', '2027-01-04': '14:00-21:00', '2027-01-05': '14:00-21:00', '2027-01-06': '14:00-21:00',
    },
  },
];

/** Minutes after midnight, as [open, close) pairs. */
export type Ranges = [number, number][];
const mins = (hhmm: string) => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5);
export const parseRanges = (s: string): Ranges => (s ? s.split(',').map((r) => r.split('-').map(mins) as [number, number]) : []);

/** A venue's hours on a date (YYYY-MM-DD): the exception for that day, else its weekday's. */
export const hoursOn = (h: Hours, date: string): Ranges =>
  parseRanges(h.except?.[date] ?? h.week[new Date(date + 'T00:00:00Z').getUTCDay()]);

/** Open at any time in [from, to) minutes? */
export const openDuring = (r: Ranges, from: number, to: number) => r.some(([o, c]) => o < to && c > from);
