import { it, expect, describe } from 'vitest';
import { lessonsProblems } from '../scripts/smoke';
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
