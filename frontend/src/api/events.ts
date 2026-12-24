import { api, isNetworkError } from './client';
import type { CalendarEvent, ConflictInfo, EventInput, EventRange } from '../types/calendar';

interface Envelope<T> { data?: T; items?: T }

function unwrap<T>(body: unknown): T {
  const b = body as Envelope<T> | T;
  if (b && typeof b === 'object' && !Array.isArray(b) && 'data' in (b as object)) {
    return (b as Envelope<T>).data as T;
  }
  return b as T;
}

function list(body: unknown): CalendarEvent[] {
  const v = unwrap<unknown>(body);
  if (Array.isArray(v)) return v as CalendarEvent[];
  const items = (v as Envelope<CalendarEvent[]> | undefined)?.items;
  return Array.isArray(items) ? items : [];
}

/* ---------- offline mock store (used when API unreachable) ---------- */
const mockStore: CalendarEvent[] = (() => {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  const at = (dayOff: number, h: number, len = 1): [string, string] => {
    const s = new Date(d); s.setDate(s.getDate() + dayOff); s.setHours(h);
    const e = new Date(s); e.setHours(h + len);
    return [s.toISOString(), e.toISOString()];
  };
  const mk = (id: string, title: string, cal: CalendarEvent['calendar'], r: [string, string], rule?: string): CalendarEvent => ({
    id, title, calendar: cal, start_time: r[0], end_time: r[1], all_day: false,
    recurrence_rule: rule ?? null, is_recurring: !!rule,
  });
  return [
    mk('m1', 'Team standup', 'work', at(0, 9, 1), 'FREQ=DAILY;COUNT=30'),
    mk('m2', 'Design review', 'work', at(0, 9, 2)),
    mk('m3', 'Lunch with Sam', 'personal', at(1, 12)),
    mk('m4', 'Quarterly planning', 'shared', at(2, 14, 2)),
    mk('m5', 'Gym', 'personal', at(-1, 18), 'FREQ=WEEKLY;BYDAY=MO,WE,FR'),
  ];
})();

let mockSeq = 100;

function overlaps(a: CalendarEvent, s: string, e: string, ignore?: string) {
  return a.id !== ignore && new Date(a.start_time) < new Date(e) && new Date(a.end_time) > new Date(s);
}

function mockApply(id: string, patch: Partial<CalendarEvent>): CalendarEvent {
  const ev = mockStore.find((x) => x.id === id || x.series_id === id);
  if (!ev) throw new Error('Event not found');
  Object.assign(ev, patch);
  return ev;
}

export const eventsApi = {
  async list(range: EventRange): Promise<CalendarEvent[]> {
    try {
      const res = await api.get('/calendar/events', {
        params: { start: range.start, end: range.end, start_date: range.start, end_date: range.end },
      });
      return list(res.data);
    } catch (err) {
      if (!isNetworkError(err)) throw err;
      return mockStore.filter((e) => overlaps(e, range.start, range.end));
    }
  },

  async get(id: string): Promise<CalendarEvent> {
    const res = await api.get(`/calendar/events/${id}`);
    return unwrap<CalendarEvent>(res.data);
  },

  async create(input: EventInput): Promise<CalendarEvent> {
    try {
      const res = await api.post('/calendar/events', input);
      return unwrap<CalendarEvent>(res.data);
    } catch (err) {
      if (!isNetworkError(err)) throw err;
      const ev: CalendarEvent = {
        calendar: 'personal', all_day: false, ...input, id: `m${++mockSeq}`,
        is_recurring: !!input.recurrence_rule,
      };
      mockStore.push(ev);
      return ev;
    }
  },

  async update(id: string, patch: Partial<EventInput>): Promise<CalendarEvent> {
    try {
      const res = await api.patch(`/calendar/events/${id}`, patch);
      return unwrap<CalendarEvent>(res.data);
    } catch (err) {
      if (!isNetworkError(err)) throw err;
      return mockApply(id, patch as Partial<CalendarEvent>);
    }
  },

  async move(id: string, start_time: string, end_time: string): Promise<CalendarEvent> {
    try {
      const res = await api.patch(`/calendar/events/${id}/move`, { start_time, end_time });
      return unwrap<CalendarEvent>(res.data);
    } catch (err) {
      if (!isNetworkError(err)) throw err;
      return mockApply(id, { start_time, end_time });
    }
  },

  async resize(id: string, end_time: string): Promise<CalendarEvent> {
    try {
      const res = await api.patch(`/calendar/events/${id}/resize`, { end_time });
      return unwrap<CalendarEvent>(res.data);
    } catch (err) {
      if (!isNetworkError(err)) throw err;
      return mockApply(id, { end_time });
    }
  },

  async remove(id: string): Promise<void> {
    try {
      await api.delete(`/calendar/events/${id}`);
    } catch (err) {
      if (!isNetworkError(err)) throw err;
      const i = mockStore.findIndex((e) => e.id === id);
      if (i >= 0) mockStore.splice(i, 1);
    }
  },

  async conflicts(start: string, end: string, excludeId?: string): Promise<ConflictInfo[]> {
    try {
      const res = await api.get('/calendar/conflicts', {
        params: { start, end, exclude_id: excludeId },
      });
      const v = unwrap<unknown>(res.data);
      const arr = Array.isArray(v) ? v : ((v as { items?: unknown[] })?.items ?? []);
      return arr.map((x) => {
        const o = x as Partial<ConflictInfo> & { id?: string };
        return { event_id: o.event_id ?? o.id ?? '', title: o.title ?? '', start_time: o.start_time ?? '', end_time: o.end_time ?? '' };
      });
    } catch (err) {
      if (!isNetworkError(err)) throw err;
      return mockStore.filter((e) => overlaps(e, start, end, excludeId))
        .map((e) => ({ event_id: e.id, title: e.title, start_time: e.start_time, end_time: e.end_time }));
    }
  },
};
