import { describe, expect, it } from 'vitest';
import type { CalendarEvent } from '../../types/calendar';
import {
  DEFAULT_FILTERS,
  buildAgenda,
  dayLabel,
  dedupeEvents,
  filterEvents,
  findTodayIndex,
  formatDuration,
  groupByDate,
  presetWindow,
  sortEvents,
  toDateKey,
} from './agendaUtils';
import { computeOffsets, computeRange } from '../../hooks/useVirtualList';

const NOW = new Date(2025, 0, 15, 12, 0);
const iso = (d: number, h: number, m = 0) => new Date(2025, 0, d, h, m).toISOString();

function ev(id: string, title: string, start: string, end: string, extra: Partial<CalendarEvent> = {}): CalendarEvent {
  return { id, title, calendar: 'work', start_time: start, end_time: end, all_day: false, ...extra };
}

describe('agendaUtils', () => {
  it('sorts chronologically with all-day first', () => {
    const a = ev('a', 'B', iso(15, 10), iso(15, 11));
    const b = ev('b', 'A', iso(15, 9), iso(15, 10));
    const c = ev('c', 'AllDay', iso(15, 0), iso(16, 0), { all_day: true });
    expect(sortEvents([a, b, c]).map((e) => e.id)).toEqual(['c', 'b', 'a']);
  });

  it('dedupes by id + occurrence', () => {
    const a = ev('a', 'X', iso(15, 9), iso(15, 10));
    expect(dedupeEvents([a, { ...a }])).toHaveLength(1);
  });

  it('filters by calendar, type and keyword', () => {
    const events = [
      ev('1', 'Team standup', iso(15, 9), iso(15, 10), { is_recurring: true }),
      ev('2', 'Lunch', iso(15, 12), iso(15, 13), { calendar: 'personal' }),
      ev('3', 'Holiday', iso(15, 0), iso(16, 0), { all_day: true, calendar: 'shared' }),
    ];
    expect(filterEvents(events, { ...DEFAULT_FILTERS, calendars: ['personal'] }).map((e) => e.id)).toEqual(['2']);
    expect(filterEvents(events, { ...DEFAULT_FILTERS, type: 'all_day' }).map((e) => e.id)).toEqual(['3']);
    expect(filterEvents(events, { ...DEFAULT_FILTERS, type: 'recurring' }).map((e) => e.id)).toEqual(['1']);
    expect(filterEvents(events, { ...DEFAULT_FILTERS, keyword: ' STAND ' }).map((e) => e.id)).toEqual(['1']);
  });

  it('groups multi-day events across each day they touch', () => {
    const multi = ev('m', 'Trip', iso(15, 22), iso(17, 10));
    const groups = groupByDate([multi]);
    expect(groups.map((g) => g.dateKey)).toEqual(['2025-01-15', '2025-01-16', '2025-01-17']);
    expect(groups.map((g) => g.items[0].continued)).toEqual([false, true, true]);
  });

  it('treats an end at midnight as exclusive', () => {
    const e = ev('m', 'Block', iso(15, 10), iso(17, 0));
    expect(groupByDate([e]).map((g) => g.dateKey)).toEqual(['2025-01-15', '2025-01-16']);
  });

  it('clips groups to the window', () => {
    const multi = ev('m', 'Trip', iso(15, 22), iso(17, 10));
    const groups = groupByDate([multi], { start: new Date(2025, 0, 16), end: new Date(2025, 0, 17) });
    expect(groups.map((g) => g.dateKey)).toEqual(['2025-01-16']);
  });

  it('builds rows with headers and respects collapsed sections', () => {
    const events = [ev('1', 'A', iso(15, 9), iso(15, 10)), ev('2', 'B', iso(16, 9), iso(16, 10))];
    const open = buildAgenda(events, DEFAULT_FILTERS, new Set(), undefined, NOW);
    expect(open.rows.map((r) => r.kind)).toEqual(['header', 'event', 'header', 'event']);
    expect(open.total).toBe(2);
    const closed = buildAgenda(events, DEFAULT_FILTERS, new Set(['2025-01-15']), undefined, NOW);
    expect(closed.rows.map((r) => r.kind)).toEqual(['header', 'header', 'event']);
    expect(findTodayIndex(open.rows, NOW)).toBe(0);
  });

  it('labels days relative to today', () => {
    expect(dayLabel('2025-01-15', NOW)).toBe('Today');
    expect(dayLabel('2025-01-16', NOW)).toBe('Tomorrow');
    expect(dayLabel('2025-01-14', NOW)).toBe('Yesterday');
    expect(dayLabel('2025-02-15', NOW)).toMatch(/Feb 15/);
  });

  it('formats durations', () => {
    expect(formatDuration(ev('a', 'a', iso(15, 9), iso(15, 9, 30)))).toBe('30m');
    expect(formatDuration(ev('a', 'a', iso(15, 9), iso(15, 11)))).toBe('2h');
    expect(formatDuration(ev('a', 'a', iso(15, 9), iso(15, 10, 15)))).toBe('1h 15m');
    expect(formatDuration(ev('a', 'a', iso(15, 0), iso(16, 0), { all_day: true }))).toBe('All day');
  });

  it('computes preset windows from local midnight', () => {
    const w = presetWindow('7d', NOW);
    expect(toDateKey(w.start)).toBe('2025-01-15');
    expect(toDateKey(w.end)).toBe('2025-01-22');
  });
});

describe('virtual list math', () => {
  const sizes = [44, 76, 76, 44, 76];
  it('computes prefix offsets', () => {
    expect(computeOffsets(sizes)).toEqual([0, 44, 120, 196, 240, 316]);
  });
  it('computes visible range with overscan', () => {
    const offsets = computeOffsets(sizes);
    // viewport 0..100 touches rows 0 (0-44) and 1 (44-120)
    expect(computeRange(offsets, 0, 100, 0)).toEqual([0, 1]);
    // viewport 130..180 sits entirely in row 2 (120-196); overscan 1 -> rows 1..3
    expect(computeRange(offsets, 130, 50, 1)).toEqual([1, 3]);
    expect(computeRange(computeOffsets([]), 0, 100, 2)).toEqual([0, -1]);
  });
});
