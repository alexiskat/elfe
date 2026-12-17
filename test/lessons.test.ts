import { it, expect, describe } from 'vitest';
import { normaliseLessons, type Lesson } from '../src/coaching';
import {
  defaultLessonView, lessonPath, lessonQuery, levelSlug, matchLesson, parseLessonView, pruneLevels, selectLessons, termLine, todayDay, venueKey,
} from '../src/lessons';
import fixture from './fixtures/coaching.json';

const now = new Date('2026-12-17T12:00:00Z'); // a Thursday
const ALL = 'days=mon,tue,wed,thu,fri,sat,sun';
const { lessons } = normaliseLessons(fixture, '2026-12-16T12:00:00Z');
const parse = (q: string, at = now) => parseLessonView(new URLSearchParams(q), at);
const shown = (q: string) => selectLessons(lessons, parse(q));

describe('parseLessonView', () => {
  it("defaults to Swimming on today's weekday (London)", () => {
    expect(parse('')).toEqual(defaultLessonView(now));
    expect(parse('')).toMatchObject({ sports: ['swimming'], days: [4] });
    expect(todayDay(new Date('2026-12-20T23:30:00Z'))).toBe(0); // Sunday night in Edinburgh
    expect(todayDay(new Date('2026-07-05T23:30:00Z'))).toBe(1); // already Monday in summer time
  });
  it('reads every filter and drops what it does not know', () => {
    expect(parse('sport=tennis&age=junior,elderly&level=tennis-red-1,BAD!&venue=meadows-tennis&days=sat,sun,xyz&from=9&to=12&spaces=1')).toEqual({
      sports: ['tennis'], ages: ['junior'], levels: ['tennis-red-1'], venues: ['meadows-tennis'], days: [6, 0], from: 9, to: 12, spaces: true,
    });
    expect(parse('sport=curling').sports).toEqual(['swimming']);
    expect(parse('days=xyz').days).toEqual([4]); // never no day
    expect(parse('from=25&to=x')).toMatchObject({ from: null, to: null });
  });
  it('takes up to 3 sports, in the chips\' order', () => {
    expect(parse('sport=tennis,swimming').sports).toEqual(['swimming', 'tennis']);
    expect(parse('sport=judo,dance,tennis,swimming,netball').sports).toEqual(['swimming', 'tennis', 'dance']);
  });
  it('takes repeated params (the form) and comma lists (shared links) alike', () => {
    expect(parse('days=mon&days=wed&sport=judo&sport=dance')).toEqual(parse('days=mon,wed&sport=judo,dance'));
  });
  it('round-trips through the shortest query; today is the default day', () => {
    for (const q of ['', 'sport=swimming,gymnastics', 'days=mon,sat', ALL, 'age=under5,adult&level=swim-skills-1-plus&venue=royal-commonwealth-pool&days=mon,sun&from=17&spaces=1']) {
      expect(lessonQuery(parse(q), now)).toBe(q);
    }
    expect(lessonQuery(parse('days=thu'), now)).toBe('');
    expect(lessonPath(parse(''), now)).toBe('/lessons');
    expect(lessonPath(parse('days=sat'), now)).toBe('/lessons?days=sat');
  });
});

describe('slugs', () => {
  it('keeps "Skills 1+" apart from "Skills 1"', () => {
    expect(levelSlug('Swim Skills 1+')).toBe('swim-skills-1-plus');
    expect(levelSlug('Swim Skills 1')).toBe('swim-skills-1');
    expect(levelSlug('Swim Baby (0 - 12mths)')).toBe('swim-baby-0-12mths');
  });
  it('uses the elfe venue slug, else one from their centre name', () => {
    expect(venueKey({ venue: 'Royal Commonwealth Pool', venueSlug: 'royal-commonwealth-pool' })).toBe('royal-commonwealth-pool');
    expect(venueKey({ venue: 'Tumbles At Portobello', venueSlug: null })).toBe('tumbles-at-portobello');
  });
});

describe('matching', () => {
  it("shows today's weekday only, unless days are picked", () => {
    expect(shown('').every((l) => l.sport === 'swimming' && l.day === 4)).toBe(true);
    expect(shown(ALL).length).toBe(lessons.filter((l) => l.sport === 'swimming').length);
    expect(shown('days=sat').every((l) => l.day === 6)).toBe(true);
  });
  it('mixes up to 3 sports', () => {
    const two = shown(`sport=swimming,tennis&${ALL}`);
    expect(new Set(two.map((l) => l.sport))).toEqual(new Set(['swimming', 'tennis']));
    expect(two.length).toBe(lessons.filter((l) => l.sport === 'swimming' || l.sport === 'tennis').length);
  });
  it('an age group or a level: either matches', () => {
    const babies = shown(`level=swim-baby-0-12mths&${ALL}`);
    expect(babies.length).toBeGreaterThan(0);
    expect(babies.every((l) => l.name === 'Swim Baby (0 - 12mths)')).toBe(true);
    const adults = shown(`age=adult&${ALL}`);
    expect(adults.every((l) => l.age === 'adult')).toBe(true);
    expect(shown(`age=adult&level=swim-baby-0-12mths&${ALL}`).length).toBe(adults.length + babies.length);
  });
  it('a level narrows its own sport only', () => {
    const mixed = shown(`sport=swimming,tennis&level=swim-baby-0-12mths&${ALL}`);
    expect(mixed.filter((l) => l.sport === 'swimming').every((l) => l.name === 'Swim Baby (0 - 12mths)')).toBe(true);
    expect(mixed.filter((l) => l.sport === 'tennis').length).toBe(lessons.filter((l) => l.sport === 'tennis').length);
  });
  it('forgets levels of sports no longer ticked', () => {
    expect(pruneLevels(parse('sport=tennis&level=swim-baby-0-12mths,tennis-red-meadows'), lessons).levels).toEqual(['tennis-red-meadows']);
    expect(pruneLevels(parse('level=swim-baby-0-12mths'), []).levels).toEqual(['swim-baby-0-12mths']); // no data: leave the URL alone
  });
  it('filters by start time and venue', () => {
    expect(shown(`from=17&${ALL}`).every((l) => l.start >= '17:00')).toBe(true);
    expect(shown(`to=12&${ALL}`).every((l) => l.start < '12:00')).toBe(true);
    const v = venueKey(shown(ALL)[0]);
    expect(shown(`venue=${v}&${ALL}`).every((l) => venueKey(l) === v)).toBe(true);
  });
  it('"Has spaces" hides full classes but keeps unknown ones', () => {
    const base: Lesson = { ...lessons[0], sport: 'swimming', day: 4 };
    const v = parse('spaces=1');
    expect(matchLesson({ ...base, spaces: 2 }, v)).toBe(true);
    expect(matchLesson({ ...base, spaces: 0 }, v)).toBe(false);
    expect(matchLesson({ ...base, spaces: -3 }, v)).toBe(false);
    expect(matchLesson({ ...base, spaces: null }, v)).toBe(true);
    expect(matchLesson({ ...base, spaces: 0 }, parse(''))).toBe(true);
  });
});

describe('termLine', () => {
  it('names this term and the next', () => {
    expect(termLine('2026-12-17')).toBe('This term: Mon 19 Oct – Sun 20 Dec 2026. Next term: Mon 4 Jan – Sun 4 Apr 2027.');
  });
  it('only the next one in a break, nothing after the last known term', () => {
    expect(termLine('2026-12-25')).toBe('Next term: Mon 4 Jan – Sun 4 Apr 2027.');
    expect(termLine('2027-06-27')).toBe('This term: Mon 12 Apr – Sun 27 Jun 2027.');
    expect(termLine('2027-07-01')).toBe('');
  });
});

describe('crafted URLs stay cheap', () => {
  it('caps level and venue lists, so a huge query can\'t burn CPU', () => {
    const many = Array.from({ length: 2000 }, (_, i) => `x${i}`).join(',');
    const v = parseLessonView(new URLSearchParams(`level=${many}&venue=${many}`), new Date('2026-12-17T10:00:00Z'));
    expect(v.levels).toHaveLength(40);
    expect(v.venues).toHaveLength(40);
  });
});
