import type { CalendarEvent, CalendarKind } from '../../types/calendar';

export type AgendaTypeFilter = 'all' | 'timed' | 'all_day' | 'recurring';
export type AgendaPreset = 'today' | '7d' | '30d' | '90d';

export interface AgendaFilters {
  /** Empty array means every calendar. */
  calendars: CalendarKind[];
  type: AgendaTypeFilter;
  keyword: string;
}

export interface AgendaWindow {
  start: Date;
  end: Date;
}

export interface AgendaItem {
  event: CalendarEvent;
  /** True when the event started on an earlier day. */
  continued: boolean;
}

export interface AgendaGroup {
  dateKey: string;
  date: Date;
  items: AgendaItem[];
}

export type AgendaRow =
  | { kind: 'header'; key: string; dateKey: string; label: string; count: number; collapsed: boolean; isToday: boolean }
  | { kind: 'event'; key: string; dateKey: string; item: AgendaItem };

export interface AgendaResult {
  rows: AgendaRow[];
  groups: AgendaGroup[];
  total: number;
}

export const DEFAULT_FILTERS: AgendaFilters = { calendars: [], type: 'all', keyword: '' };

const DAY_MS = 86_400_000;

const pad = (n: number) => String(n).padStart(2, '0');

export function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function fromDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

const startMs = (e: CalendarEvent) => new Date(e.start_time).getTime();
const endMs = (e: CalendarEvent) => new Date(e.end_time).getTime();

export function sortEvents(events: readonly CalendarEvent[]): CalendarEvent[] {
  return [...events].sort((a, b) => {
    const dayA = toDateKey(new Date(a.start_time));
    const dayB = toDateKey(new Date(b.start_time));
    if (dayA !== dayB) return dayA < dayB ? -1 : 1;
    if (a.all_day !== b.all_day) return a.all_day ? -1 : 1;
    const diff = startMs(a) - startMs(b);
    if (diff !== 0) return diff;
    return a.title.localeCompare(b.title);
  });
}

export function dedupeEvents(events: readonly CalendarEvent[]): CalendarEvent[] {
  const seen = new Set<string>();
  const out: CalendarEvent[] = [];
  for (const e of events) {
    const key = `${e.id}|${e.occurrence_start ?? e.start_time}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(e);
  }
  return out;
}

export function filterEvents(events: readonly CalendarEvent[], filters: AgendaFilters): CalendarEvent[] {
  const kw = filters.keyword.trim().toLowerCase();
  return events.filter((e) => {
    if (filters.calendars.length > 0 && !filters.calendars.includes(e.calendar)) return false;
    if (filters.type === 'all_day' && !e.all_day) return false;
    if (filters.type === 'timed' && e.all_day) return false;
    if (filters.type === 'recurring' && !(e.is_recurring || e.recurrence_rule)) return false;
    if (kw) {
      const hay = `${e.title} ${e.description ?? ''} ${e.location ?? ''}`.toLowerCase();
      if (!hay.includes(kw)) return false;
    }
    return true;
  });
}

/** Group events by each local day they touch. An end exactly at midnight is exclusive. */
export function groupByDate(events: readonly CalendarEvent[], window?: AgendaWindow): AgendaGroup[] {
  const map = new Map<string, AgendaGroup>();
  const winStart = window ? startOfDay(window.start).getTime() : -Infinity;
  const winEnd = window ? window.end.getTime() : Infinity;

  for (const event of sortEvents(events)) {
    const s = new Date(event.start_time);
    const e = new Date(event.end_time);
    const first = startOfDay(s);
    let last = startOfDay(e);
    if (e.getTime() > s.getTime() && e.getTime() === last.getTime()) last = addDays(last, -1);
    if (last.getTime() < first.getTime()) last = first;

    // Guard against pathological ranges.
    const maxDays = 366;
    let day = first;
    for (let i = 0; i < maxDays && day.getTime() <= last.getTime(); i++, day = addDays(day, 1)) {
      if (day.getTime() < winStart || day.getTime() >= winEnd) continue;
      const dateKey = toDateKey(day);
      let group = map.get(dateKey);
      if (!group) {
        group = { dateKey, date: day, items: [] };
        map.set(dateKey, group);
      }
      group.items.push({ event, continued: day.getTime() > first.getTime() });
    }
  }
  return [...map.values()].sort((a, b) => (a.dateKey < b.dateKey ? -1 : 1));
}

export function dayLabel(dateKey: string, now: Date = new Date()): string {
  const d = fromDateKey(dateKey);
  const today = startOfDay(now);
  const diff = Math.round((d.getTime() - today.getTime()) / DAY_MS);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    ...(d.getFullYear() !== today.getFullYear() ? { year: 'numeric' as const } : {}),
  });
}

export function formatDuration(event: CalendarEvent): string {
  if (event.all_day) return 'All day';
  const mins = Math.max(0, Math.round((endMs(event) - startMs(event)) / 60_000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}m`;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function presetWindow(preset: AgendaPreset, now: Date = new Date()): AgendaWindow {
  const start = startOfDay(now);
  const days = preset === 'today' ? 1 : preset === '7d' ? 7 : preset === '30d' ? 30 : 90;
  return { start, end: addDays(start, days) };
}

export function buildAgenda(
  events: readonly CalendarEvent[],
  filters: AgendaFilters = DEFAULT_FILTERS,
  collapsed: ReadonlySet<string> = new Set(),
  window?: AgendaWindow,
  now: Date = new Date(),
): AgendaResult {
  const filtered = filterEvents(dedupeEvents(events), filters);
  const groups = groupByDate(filtered, window);
  const todayKey = toDateKey(now);
  const rows: AgendaRow[] = [];
  for (const g of groups) {
    const isCollapsed = collapsed.has(g.dateKey);
    rows.push({
      kind: 'header',
      key: `h-${g.dateKey}`,
      dateKey: g.dateKey,
      label: dayLabel(g.dateKey, now),
      count: g.items.length,
      collapsed: isCollapsed,
      isToday: g.dateKey === todayKey,
    });
    if (isCollapsed) continue;
    for (const item of g.items) {
      rows.push({
        kind: 'event',
        key: `e-${g.dateKey}-${item.event.id}-${item.event.occurrence_start ?? item.event.start_time}`,
        dateKey: g.dateKey,
        item,
      });
    }
  }
  return { rows, groups, total: filtered.length };
}

/** Index of today's header, or the next upcoming one; falls back to the last header. */
export function findTodayIndex(rows: readonly AgendaRow[], now: Date = new Date()): number {
  const todayKey = toDateKey(now);
  let lastHeader = -1;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.kind !== 'header') continue;
    lastHeader = i;
    if (r.dateKey >= todayKey) return i;
  }
  return lastHeader;
}

export const agendaUtils = {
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
};

export default agendaUtils;
