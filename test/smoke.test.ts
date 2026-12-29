import { it, expect, describe } from 'vitest';
import { dailyProblems, lessonsProblems, spacesProblems } from '../scripts/smoke';
import { normaliseLessons } from '../src/coaching';
import { parseLessonView } from '../src/lessons';
import { lessonsPage } from '../src/render/lessons';
import fixture from './fixtures/coaching.json';

// The live check reads the page the worker renders, so test it against that.
const now = new Date('2026-12-15T12:00:00Z'); // a Tuesday: the fixture has swimming classes then
const render = (data: Parameters<typeof lessonsPage>[0]['data']) => lessonsPage({ view: parseLessonView(new URLSearchParams(), now), data, now, noindex: false });

describe('smoke: /lessons', () => {
  it('passes when the default view has class rows', () => {
    expect(lessonsProblems(200, render({ ...normaliseLessons(fixture, now.toISOString()), stale: false }))).toEqual([]);
  });
  it('fails with no rows, and says when their system is down', () => {
    expect(lessonsProblems(200, render(null))).toEqual(['their coaching system is down (no classes, nothing cached)']);
    expect(lessonsProblems(200, render({ fetchedAt: now.toISOString(), lessons: [], stale: false }))).toEqual([]); // a term break isn't a fault
    const notToday = normaliseLessons(fixture, now.toISOString()).lessons.filter((l) => l.day !== 2); // classes listed, none on the day shown
    expect(lessonsProblems(200, render({ fetchedAt: now.toISOString(), lessons: notToday, stale: false }))).toEqual(['no class rows']);
  });
  it('fails on an error status', () => {
    expect(lessonsProblems(503, '')).toEqual(['HTTP 503']);
  });
});

describe('daily data freshness (smoke --daily)', () => {
  const now = new Date('2026-12-22T12:00:00Z');
  it('passes when every source was stored in the last 48 h', () => {
    expect(dailyProblems({ hangar: '2026-12-22T05:00:00.000Z', alien: '2026-12-22T05:00:00.000Z', snowCourses: '2026-12-21T05:30:00.000Z' }, now)).toEqual([]);
  });
  it('names a source that is old or was never stored', () => {
    expect(dailyProblems({ hangar: '2026-12-20T05:00:00.000Z', alien: '2026-12-22T05:00:00.000Z', snowCourses: null }, now)).toEqual([
      'hangar: last refreshed 2026-12-20T05:00:00.000Z, over 48 h ago',
      'snowCourses: never refreshed (run the cron or stage.yml: docs/ci.md)',
    ]);
    expect(dailyProblems({ error: 'no database' }, now)).toEqual(['no daily data: no database']);
    expect(dailyProblems({}, now)).toEqual(['no daily rows listed']);
    expect(dailyProblems(null, now)).toEqual(['no answer']);
  });
});

it('real spaces: given within the hour, or no bookable sessions', () => {
  const now = new Date('2026-12-29T12:00:00Z'), slots = [{ act: 'A1' }];
  expect(spacesProblems({ slots, spacesAt: '2026-12-29T11:30:00.000Z', spacesFailed: 'failed' }, now)).toEqual([]);
  expect(spacesProblems({ slots, spacesFailed: 'blocked' }, now)).toEqual([]); // outside the UK
  expect(spacesProblems({ slots, spacesAt: '2026-12-29T10:59:00.000Z' }, now)).toEqual(['last real spaces from 2026-12-29T10:59:00.000Z, over an hour ago']);
  expect(spacesProblems({ slots, spacesFailed: 'failed' }, now)).toEqual(['the booking site has given no spaces for today']);
  expect(spacesProblems({ slots: [{}] }, now)).toEqual([]);
  expect(spacesProblems({ error: 'x' }, now)).toEqual(['no sessions list']);
});
