/** @vitest-environment happy-dom */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  arrive, markGone, notePending, readTrail, resetTrailMemory, stepHref, takePending, writeTrail,
  type TrailStep,
} from '@/lib/trail/sessionTrail';

const mara: TrailStep = { type: 'person', key: '1', label: 'Mara Linden' };
const ivy: TrailStep = { type: 'person', key: '2', label: 'Ivy Linden' };
const fam: TrailStep = { type: 'family', key: '7', label: 'Ivy & Tomas Hale' };
const tomas: TrailStep = { type: 'person', key: '3', label: 'Tomas Hale' };
const labels = (t: TrailStep[]) => t.map((s) => s.label);

describe('session trail reducer (#26)', () => {
  it('grows when a link is followed from the last step', () => {
    let t = arrive([], mara, 'other');
    t = arrive(t, ivy, 'link');
    t = arrive(t, fam, 'link');
    t = arrive(t, tomas, 'link');
    expect(labels(t)).toEqual(['Mara Linden', 'Ivy Linden', 'Ivy & Tomas Hale', 'Tomas Hale']);
  });

  it('starts again when the page is reached any other way', () => {
    expect(arrive([mara, ivy], tomas, 'other')).toEqual([tomas]);
  });

  it('collapses a loop to the revisited record', () => {
    expect(labels(arrive([mara, ivy], mara, 'link'))).toEqual(['Mara Linden']);
  });

  it('truncates to the record on Back or Forward, and resets on one not in the trail', () => {
    expect(labels(arrive([mara, ivy, fam], ivy, 'history'))).toEqual(['Mara Linden', 'Ivy Linden']);
    expect(arrive([mara, ivy], tomas, 'history')).toEqual([tomas]);
  });

  it('keeps the trail on a reload of its last page and refreshes the label', () => {
    const t = arrive([mara, ivy], { ...ivy, label: 'Ivy Hale' }, 'other');
    expect(labels(t)).toEqual(['Mara Linden', 'Ivy Hale']);
  });

  it('marks a deleted record and clears the mark when it is visited again', () => {
    const t = markGone([mara, ivy, tomas], 'person', '2');
    expect(t[1].gone).toBe(true);
    expect(arrive(t, ivy, 'link')[1].gone).toBeUndefined();
    expect(markGone([mara], 'family', '9')).toEqual([mara]);
  });

  it('keeps at most 30 steps', () => {
    let t: TrailStep[] = [];
    for (let i = 0; i < 40; i++) t = arrive(t, { type: 'person', key: String(i), label: `P${i}` }, 'link');
    expect(t).toHaveLength(30);
    expect(t.at(-1)?.key).toBe('39');
  });

  it('links a place known only by its name by name', () => {
    expect(stepHref({ type: 'place', key: '12' })).toBe('/places/view?id=12');
    expect(stepHref({ type: 'place', key: 'Uppsala, Sweden' })).toBe('/places/view?name=Uppsala%2C%20Sweden');
    expect(stepHref(fam)).toBe('/families/view?id=7');
  });
});

describe('session trail storage (#26)', () => {
  beforeEach(() => { sessionStorage.clear(); resetTrailMemory(); vi.restoreAllMocks(); });

  it('round-trips the trail through sessionStorage and drops malformed rows', () => {
    writeTrail([mara, ivy]);
    expect(readTrail()).toEqual([mara, ivy]);
    sessionStorage.setItem('heirloom.trail', JSON.stringify([mara, { type: 'nope', key: 1 }]));
    expect(readTrail()).toEqual([mara]);
  });

  it('hands a followed link over once, and only while fresh', () => {
    notePending('person:1', 1000);
    expect(takePending(2000)).toBe('person:1');
    expect(takePending(2000)).toBeNull();
    notePending('person:1', 1000);
    expect(takePending(60_000)).toBeNull();
  });

  it('falls back to memory when storage is unavailable', () => {
    vi.spyOn(window, 'sessionStorage', 'get').mockImplementation(() => { throw new Error('blocked'); });
    writeTrail([mara, ivy]);
    expect(readTrail()).toEqual([mara, ivy]);
    notePending('person:2', 5);
    expect(takePending(10)).toBe('person:2');
  });
});
