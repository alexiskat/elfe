import { it, expect, describe } from 'vitest';
import { normaliseSlot, londonLocalToUtcIso } from '../src/normalise';
import fixture from './fixtures/date-rcp.json';
import type { RawSlot } from '../src/types';

const base = fixture.slots.find((s: any) => s.data_source === 'gladstone') as RawSlot;
const raw = (o: Record<string, unknown>): RawSlot => ({ ...base, ...o });
const SR = (iso: string) => ({ ...(base.slot_reference as object), StartDateTime: iso });

describe('times', () => {
  it('gladstone times are UTC (BST date shows +1 in London, stored as given)', () => {
    expect(normaliseSlot(raw({ data_source: 'gladstone', start_time: '2027-07-01 13:00:00' }))!.start).toBe('2027-07-01T13:00:00.000Z');
  });
  it('active_in_time times are London local: BST', () => {
    expect(normaliseSlot(raw({ data_source: 'active_in_time', start_time: '2027-07-01 13:00:00' }))!.start).toBe('2027-07-01T12:00:00.000Z');
  });
  it('active_in_time times are London local: GMT', () => {
    expect(normaliseSlot(raw({ data_source: 'active_in_time', start_time: '2027-01-10 13:00:00' }))!.start).toBe('2027-01-10T13:00:00.000Z');
  });
  it('londonLocalToUtcIso handles the BST changeover day', () => {
    expect(londonLocalToUtcIso('2027-03-28 12:00:00')).toBe('2027-03-28T11:00:00.000Z');
  });
});

describe('closures', () => {
  // A drop-in closure row as their API sends it (active_in_time, capacity -1).
  const shut = (o: Record<string, unknown>) => raw({ data_source: 'active_in_time', capacity: '-1', availability: '-1', slot_reference: null, activity_name: '', ...o });
  it('keeps them as closed, with no spaces and no Book button', () => {
    const s = normaliseSlot(shut({ title: 'Pool Closed', activityGroupName: 'Pool Closed' }))!;
    expect(s).toMatchObject({ title: 'Pool Closed', closed: true, spaces: 0, capacity: null });
    expect(s.book).toBeUndefined();
  });
  it('takes the reason from activity_name when the title has none', () => {
    expect(normaliseSlot(shut({ title: 'Pool Closed', activityGroupName: 'Pool Closed', activity_name: 'Closure - Holiday' }))!.title).toBe('Closure - Holiday');
    expect(normaliseSlot(shut({ title: 'Pool Closed', activityGroupName: 'Pool Closed', activity_name: 'Pool Closed - Staff Training' }))!.title).toBe('Pool Closed - Staff Training');
  });
  it('spots closures in the title or group, never activity_name alone', () => {
    expect(normaliseSlot(shut({ title: 'Closure &#8211; Holiday', activityGroupName: 'Closure - Holiday' }))!).toMatchObject({ title: 'Closure – Holiday', closed: true });
    expect(normaliseSlot(shut({ title: 'All Pools Closed', activityGroupName: 'All Pools Closed' }))!.closed).toBe(true);
    // their label can contradict the title: the title wins
    expect(normaliseSlot(shut({ title: 'Sauna (Closed)', activityGroupName: 'Sauna (Closed)', activity_name: 'Sauna Open' }))!).toMatchObject({ title: 'Sauna (Closed)', closed: true });
    expect(normaliseSlot(shut({ title: 'Casual Swimming', activityGroupName: 'Casual Swimming', activity_name: 'Pool Closed' }))!.closed).toBeUndefined();
  });
  it('an open session is not closed', () => {
    expect(normaliseSlot(base)!.closed).toBeUndefined();
  });
  it('"closed for/due to/until …" is still a closure', () => {
    expect(normaliseSlot(shut({ title: 'Pool closed for maintenance', activityGroupName: 'Pool closed for maintenance' }))!).toMatchObject({ title: 'Pool closed for maintenance', closed: true, spaces: 0 });
    expect(normaliseSlot(shut({ title: 'Sauna Closed due to repairs', activityGroupName: 'Sauna Closed due to repairs' }))!.closed).toBe(true);
    expect(normaliseSlot(shut({ title: 'Pool Closed until 14:00', activityGroupName: 'Pool Closed until 14:00' }))!.closed).toBe(true);
    expect(normaliseSlot(shut({ title: 'Closure for Gala', activityGroupName: 'Closure for Gala' }))!.closed).toBe(true);
  });
  it('a word after closed/closure means a real session, not a closure', () => {
    expect(normaliseSlot(shut({ title: 'Lane swim (Closed group)', activityGroupName: 'Lane swim (Closed group)' }))!.closed).toBeUndefined();
    expect(normaliseSlot(shut({ title: 'Closure Prep', activityGroupName: 'Closure Prep' }))!.closed).toBeUndefined();
  });
  it('a bookable session is never a closure, whatever its title', () => {
    const s = normaliseSlot(raw({ title: 'Pool Closed', activityGroupName: 'Pool Closed', capacity: '20', availability: '5' }))!;
    expect(s.closed).toBeUndefined();
    expect(s.spaces).toBe(5);
  });
  it('an all-pools closure with no category counts as pool, so the Swim filter shows it', () => {
    expect(normaliseSlot(shut({ title: 'All Pools Closed', activityGroupName: 'All Pools Closed', category: [] }))!.cats).toEqual(['pool']);
    expect(normaliseSlot(shut({ title: 'Sauna (Closed)', activityGroupName: 'Sauna (Closed)', category: [] }))!.cats).toEqual([]); // saunas have no chip, open or shut
  });
});

describe('exclusions', () => {
  it('keeps golf tee times, named by their holes', () => {
    const s = normaliseSlot(raw({ title: 'Golf', activity_name: '18 Hole Thu 08:50', category: [{ slug: 'golf' }] }))!;
    expect(s.cats).toEqual(['golf']);
    expect(s.title).toBe('18-hole tee time');
    expect(normaliseSlot(raw({ location_name: 'Braid Hills - Golf Course', category: [{ slug: 'golf' }] }))!.room).toBe(''); // just repeats the course
    expect(normaliseSlot(raw({ title: 'Golf', activity_name: 'Something else', category: [{ slug: 'golf' }] }))!.title).toBe('Golf');
  });
  it('keeps golf plus another category', () => {
    expect(normaliseSlot(raw({ category: [{ slug: 'golf' }, { slug: 'pool' }] }))!.cats).toEqual(['golf', 'pool']);
  });
});

describe('details link', () => {
  it('only uses a numeric post id', () => {
    expect(normaliseSlot(raw({ post_id: 123 }))!.details).toBe('https://www.edinburghleisure.co.uk/?p=123');
    expect(normaliseSlot(raw({ post_id: '1\r\nX' }))!.details).toBe('https://www.edinburghleisure.co.uk/');
  });
  it('drop-in sessions link to the venue page: their post ids 404 upstream (e.g. ?p=6376, Dec 2026)', () => {
    expect(normaliseSlot(raw({ data_source: 'active_in_time', post_id: '6376', venuePostId: '3272' }))!.details)
      .toBe('https://www.edinburghleisure.co.uk/venues/royal-commonwealth-pool/');
    expect(normaliseSlot(raw({ data_source: 'active_in_time', post_id: '6376', venuePostId: '99999' }))!.details)
      .toBe('https://www.edinburghleisure.co.uk/?p=6376'); // unknown venue: best we have
  });
  it('classes whose page is gone upstream also link to the venue page (Flexibility, 9yrs to 15yrs Swim)', () => {
    for (const post_id of ['23441', '13994'])
      expect(normaliseSlot(raw({ data_source: 'gladstone', post_id, venuePostId: '3272' }))!.details)
        .toBe('https://www.edinburghleisure.co.uk/venues/royal-commonwealth-pool/');
    expect(normaliseSlot(raw({ data_source: 'gladstone', post_id: '6236', venuePostId: '3272' }))!.details)
      .toBe('https://www.edinburghleisure.co.uk/?p=6236');
  });
});

describe('spaces and links', () => {
  it('capacity -1 is drop in', () => {
    const s = normaliseSlot(raw({ capacity: '-1', availability: '0' }))!;
    expect(s.spaces).toBeNull();
    expect(s.capacity).toBeNull();
  });
  it('availability 0 is full with no book link', () => {
    const s = normaliseSlot(raw({ capacity: '18', availability: '0' }))!;
    expect(s.spaces).toBe(0);
    expect(s.book).toBeUndefined();
  });
  it('gladstone with spaces links to the booking calendar', () => {
    const s = normaliseSlot(raw({ availability: '5', activity_id: 'RCFIT0000001821', slot_reference: SR('2026-12-16T13:00:00Z') }))!;
    expect(s.spaces).toBe(5);
    expect(s.book).toBe('https://edinburghleisure.gladstonego.cloud/book/calendar/RCFIT0000001821?activityDate=2026-12-16T13:00:00Z');
  });
  it('gladstone with a malformed id or start gets no book link (Details still works)', () => {
    for (const [activity_id, start] of [['RC/../x', '2026-12-16T13:00:00Z'], ['RCFIT1', '2026-12-16T13:00:00Z&x=1'], ['RCFIT1', ''], ['', '2026-12-16T13:00:00Z']]) {
      const s = normaliseSlot(raw({ availability: '5', activity_id, slot_reference: SR(start) }))!;
      expect(s.book, `${activity_id} ${start}`).toBeUndefined();
      expect(s.details).toMatch(/^https:\/\/www\.edinburghleisure\.co\.uk\//);
    }
  });
  it('active_in_time has no book link', () => {
    expect(normaliseSlot(raw({ data_source: 'active_in_time', availability: '5' }))!.book).toBeUndefined();
  });
  it('roller uses its checkout link', () => {
    expect(normaliseSlot(raw({ data_source: 'roller', availability: '5', roller_checkout: { checkout_link: 'https://roller.example/x' } }))!.book).toBe('https://roller.example/x');
  });
  it('drops a roller link that is not https', () => {
    expect(normaliseSlot(raw({ data_source: 'roller', availability: '5', roller_checkout: { checkout_link: 'javascript:alert(1)' } }))!.book).toBeUndefined();
    expect(normaliseSlot(raw({ data_source: 'roller', availability: '5', roller_checkout: { checkout_link: 'http://roller.example/x' } }))!.book).toBeUndefined();
  });
  it('details always links to the official activity page', () => {
    expect(normaliseSlot(raw({ post_id: '6236' }))!.details).toBe('https://www.edinburghleisure.co.uk/?p=6236');
  });
});

describe('class under an umbrella title', () => {
  const sub = (title: string, activity_name: unknown) => normaliseSlot(raw({ title, activity_name }))!.sub;
  it('reads it from activity_name, without the day and time', () => {
    expect(sub('Social Sports', 'Pickleball Wed 10:00')).toBe('Pickleball');
    expect(sub('Pool Fitness Classes', 'Hydrospin Tue 18:00')).toBe('Hydrospin');
    expect(sub('Keep Active', 'Chair Yoga Mon 11:00')).toBe('Chair Yoga');
    expect(sub('KEEP ACTIVE', 'Strength &amp; Bal Thu 10:30')).toBe('Strength & Bal');
    expect(sub('Gym Class', 'Get Up + Go 09:00')).toBe('Get Up + Go');
    expect(sub('Gym Class', 'Cardio  Blast Tue 18:00')).toBe('Cardio Blast');
    expect(sub('Yoga', 'Hatha Yoga Mon 09:30')).toBe('Hatha Yoga');
    expect(sub('Cycling', 'R.P.M. Tue 18:15')).toBe('R.P.M.');
    expect(sub('Pilates', 'Piloxing Thu 19:00')).toBe('Piloxing');
    expect(sub('Pilates', 'Pilates Improver Mon18:25')).toBe('Pilates Improver');
    expect(sub('Yoga', 'Sunrise Yoga Sat 07:00')).toBe('Sunrise Yoga'); // "Sun" only as a whole word
  });
  it('only for umbrella titles: a label is a staff note, sometimes wrong', () => {
    expect(sub('Family Fun Swimming', 'Yoga Wed 10:00')).toBeUndefined();
    expect(sub('Zumba', 'Zumba Toning Sun 10:00')).toBeUndefined();
  });
  it('none when the label is empty or just repeats the title', () => {
    expect(sub('Circuits', 'Circuits Mon 18:00')).toBeUndefined();
    expect(sub('Yoga', 'Yoga Wed 19:00')).toBeUndefined();
    expect(sub('Dance', 'Wed 10:00')).toBeUndefined();
    expect(sub('Dance', '')).toBeUndefined();
    expect(sub('Dance', null)).toBeUndefined();
  });
});

describe('restriction tag', () => {
  it('reads it from activity_name when the title hides it', () => {
    expect(normaliseSlot(raw({ title: 'Swimming', activity_name: 'Women Ad Only Swim 15:30' }))!.tag).toBe('Women only');
    expect(normaliseSlot(raw({ title: 'Gym Class', activity_name: 'Ladies Who Lift' }))!.tag).toBe('Women only');
    expect(normaliseSlot(raw({ title: 'Swimming', activity_name: 'Men Only Swim 18:00' }))!.tag).toBe('Men only');
    expect(normaliseSlot(raw({ title: 'Swimming', activity_name: "Mens Only Swim" }))!.tag).toBe('Men only');
    expect(normaliseSlot(raw({ title: 'Swimming', activity_name: 'Adults Only Swim' }))!.tag).toBe('Adults only');
    expect(normaliseSlot(raw({ title: 'Swimming', activity_name: 'Ad Only Swim 07:00' }))!.tag).toBe('Adults only');
  });
  it('ignores case', () => {
    expect(normaliseSlot(raw({ title: 'Swimming', activity_name: 'MEN ONLY SWIM' }))!.tag).toBe('Men only');
    expect(normaliseSlot(raw({ title: 'Swimming', activity_name: 'adults only swim' }))!.tag).toBe('Adults only');
    expect(normaliseSlot(raw({ title: 'Swimming', activity_name: 'LADIES swim' }))!.tag).toBe('Women only');
  });
  it('women wins over adults, and "men" inside "women" is not men', () => {
    expect(normaliseSlot(raw({ title: 'Swimming', activity_name: 'Women Ad Only Swim 15:30' }))!.tag).toBe('Women only');
    expect(normaliseSlot(raw({ title: 'Swimming', activity_name: 'Women Only Swim' }))!.tag).toBe('Women only');
  });
  it('a label naming both women and men gets no tag', () => {
    expect(normaliseSlot(raw({ title: 'Swimming', activity_name: 'Women and Men Only Swim' }))!.tag).toBeUndefined();
    expect(normaliseSlot(raw({ title: 'Swimming', activity_name: 'Ladies & Mens Only' }))!.tag).toBeUndefined();
  });
  it('a bare "Adult" or "Men" is a level or name, not a rule', () => {
    expect(normaliseSlot(raw({ title: 'Tennis Classes', activity_name: 'Adult Beg 1' }))!.tag).toBeUndefined();
    expect(normaliseSlot(raw({ title: 'Social Sports', activity_name: 'Adult Badminton' }))!.tag).toBeUndefined();
    expect(normaliseSlot(raw({ title: 'Yoga', activity_name: 'Mens Health Yoga' }))!.tag).toBeUndefined();
  });
  it('skips it when the title already says so, or nothing does', () => {
    expect(normaliseSlot(raw({ title: 'Sauna &#8211; Women Only', activity_name: 'Women Sauna' }))!.tag).toBeUndefined();
    expect(normaliseSlot(raw({ title: 'Lane Swimming (Adults Only)', activity_name: 'Adults Only Lanes' }))!.tag).toBeUndefined();
    expect(normaliseSlot(raw({ title: 'Swimming', activity_name: 'Family Fun Swim' }))!.tag).toBeUndefined();
    expect(normaliseSlot(raw({ title: 'Swimming', activity_name: undefined }))!.tag).toBeUndefined();
  });
});

describe('fields', () => {
  it('keeps an unknown venue using venue_name', () => {
    const s = normaliseSlot(raw({ venuePostId: '99999', venue_name: 'New Place' }))!;
    expect(s.venueId).toBe(99999);
    expect(s.venueName).toBe('New Place');
  });
  it('decodes HTML entities in text', () => {
    expect(normaliseSlot(raw({ title: 'Mums &amp; Tots &#8211; Pool' }))!.title).toBe('Mums & Tots – Pool');
  });
  it('maps the fixture slot', () => {
    const s = normaliseSlot(base)!;
    expect(s).toMatchObject({ id: '6833283', title: 'Tai chi', group: 'Tai Chi', venueId: 3272, room: 'Wellness Studio', cats: ['fitness-classes'], instructor: 'James C' });
  });
});
