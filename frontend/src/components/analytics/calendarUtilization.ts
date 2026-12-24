/**
 * Calendar utilization: types, API access (with mock fallback) and pure helpers.
 * Shape mirrors backend `CalendarAnalytics` (GET /api/v1/analytics/calendar).
 */
import { api } from '../../api/client';

export interface DayLoad {
  date: string;
  scheduled_minutes: number;
  event_count: number;
}
export interface HeatCell {
  weekday: number; // 0 = Monday
  hour: number;
  minutes: number;
}
export interface FreeBlock {
  date: string;
  start_hour: number;
  end_hour: number;
  minutes: number;
}
export interface CalendarUtilization {
  start: string;
  end: string;
  work_start_hour: number;
  work_end_hour: number;
  total_scheduled_hours: number;
  avg_daily_hours: number;
  meeting_density: number;
  utilization_pct: number;
  busiest_day: string | null;
  busiest_hour: number | null;
  daily: DayLoad[];
  heatmap: HeatCell[];
  free_blocks: FreeBlock[];
}
export interface WeeklyLoad {
  weekStart: string;
  hours: number;
  events: number;
}

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

// ----------------------------------------------------------------- dates
export function toISODate(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}
export function parseISODate(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}
export function addDays(s: string, n: number): string {
  const d = parseISODate(s);
  d.setDate(d.getDate() + n);
  return toISODate(d);
}
export function mondayOf(s: string): string {
  const d = parseISODate(s);
  return addDays(s, -((d.getDay() + 6) % 7));
}
export function rangeForDays(days: number, today: Date = new Date()): { start: string; end: string } {
  const end = toISODate(today);
  return { start: addDays(end, -(days - 1)), end };
}
export function formatHour(h: number): string {
  const hh = Math.floor(h);
  const mm = Math.round((h - hh) * 60);
  const suffix = hh >= 12 ? 'pm' : 'am';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return mm ? `${h12}:${String(mm).padStart(2, '0')}${suffix}` : `${h12}${suffix}`;
}

// ----------------------------------------------------------------- derived
export function weeklyLoad(daily: DayLoad[]): WeeklyLoad[] {
  const map = new Map<string, WeeklyLoad>();
  for (const d of daily) {
    const key = mondayOf(d.date);
    const cur = map.get(key) ?? { weekStart: key, hours: 0, events: 0 };
    cur.hours += d.scheduled_minutes / 60;
    cur.events += d.event_count;
    map.set(key, cur);
  }
  return [...map.values()]
    .sort((a, b) => a.weekStart.localeCompare(b.weekStart))
    .map((w) => ({ ...w, hours: Math.round(w.hours * 10) / 10 }));
}

export function heatGrid(cells: HeatCell[]): { grid: number[][]; max: number } {
  const grid = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  let max = 0;
  for (const c of cells) {
    const row = grid[c.weekday];
    if (!row || c.hour < 0 || c.hour > 23) continue;
    row[c.hour] = (row[c.hour] ?? 0) + c.minutes;
    max = Math.max(max, row[c.hour] ?? 0);
  }
  return { grid, max };
}

export function topFreeBlocks(blocks: FreeBlock[], limit = 5): FreeBlock[] {
  return [...blocks].sort((a, b) => b.minutes - a.minutes || a.date.localeCompare(b.date)).slice(0, limit);
}

export function totalFreeHours(blocks: FreeBlock[]): number {
  return Math.round((blocks.reduce((s, b) => s + b.minutes, 0) / 60) * 10) / 10;
}

// ----------------------------------------------------------------- export
export function toCsv(data: CalendarUtilization): string {
  const lines: string[] = ['section,date_or_weekday,hour,minutes,events'];
  for (const d of data.daily) lines.push(`daily,${d.date},,${d.scheduled_minutes},${d.event_count}`);
  for (const w of weeklyLoad(data.daily)) lines.push(`weekly,${w.weekStart},,${Math.round(w.hours * 60)},${w.events}`);
  for (const c of data.heatmap) lines.push(`heatmap,${WEEKDAYS[c.weekday] ?? c.weekday},${c.hour},${c.minutes},`);
  for (const f of data.free_blocks) {
    lines.push(`free,${f.date},${f.start_hour}-${f.end_hour},${f.minutes},`);
  }
  return lines.join('\n');
}

export function downloadBlob(filename: string, content: string, mime: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ----------------------------------------------------------------- mock
function rand(seed: number): number {
  const x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

export function buildMockUtilization(start: string, end: string): CalendarUtilization {
  const WS = 9;
  const WE = 17;
  const daily: DayLoad[] = [];
  const heat = new Map<string, number>();
  const free: FreeBlock[] = [];
  let seed = 1;
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const wd = (parseISODate(d).getDay() + 6) % 7;
    let minutes = 0;
    let count = 0;
    const busy = new Set<number>();
    if (wd < 5) {
      for (let h = WS; h < WE; h++) {
        seed += 1;
        const likely = h === 10 || h === 14 || h === 15 ? 0.6 : h === 12 ? 0.1 : 0.3;
        if (rand(seed) < likely) {
          const m = rand(seed + 7) > 0.5 ? 60 : 30;
          minutes += m;
          count += 1;
          busy.add(h);
          heat.set(`${wd}:${h}`, (heat.get(`${wd}:${h}`) ?? 0) + m);
        }
      }
      let runStart: number | null = null;
      for (let h = WS; h <= WE; h++) {
        const isBusy = busy.has(h) || h === WE;
        if (!isBusy && runStart === null) runStart = h;
        if (isBusy && runStart !== null) {
          if (h - runStart >= 1) free.push({ date: d, start_hour: runStart, end_hour: h, minutes: (h - runStart) * 60 });
          runStart = null;
        }
      }
    }
    daily.push({ date: d, scheduled_minutes: minutes, event_count: count });
  }
  const workDays = daily.filter((x) => (((parseISODate(x.date).getDay() + 6) % 7) < 5)).length;
  const total = daily.reduce((s, x) => s + x.scheduled_minutes, 0);
  const events = daily.reduce((s, x) => s + x.event_count, 0);
  const heatmap = [...heat.entries()].map(([k, minutes]) => {
    const [w, h] = k.split(':').map(Number);
    return { weekday: w ?? 0, hour: h ?? 0, minutes };
  });
  const busiest = [...daily].sort((a, b) => b.scheduled_minutes - a.scheduled_minutes)[0];
  const hourTotals = new Map<number, number>();
  for (const c of heatmap) hourTotals.set(c.hour, (hourTotals.get(c.hour) ?? 0) + c.minutes);
  const busiestHour = [...hourTotals.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const days = Math.max(1, daily.length);
  const capacity = workDays * (WE - WS) * 60 || 1;
  return {
    start,
    end,
    work_start_hour: WS,
    work_end_hour: WE,
    total_scheduled_hours: Math.round((total / 60) * 10) / 10,
    avg_daily_hours: Math.round((total / 60 / days) * 100) / 100,
    meeting_density: workDays ? Math.round((events / (workDays * (WE - WS))) * 1000) / 1000 : 0,
    utilization_pct: Math.min(100, Math.round((total / capacity) * 1000) / 10),
    busiest_day: busiest && busiest.scheduled_minutes > 0 ? busiest.date : null,
    busiest_hour: busiestHour,
    daily,
    heatmap,
    free_blocks: free,
  };
}

// ----------------------------------------------------------------- api
export interface UtilizationResult {
  data: CalendarUtilization;
  isMock: boolean;
}

interface Envelope<T> {
  data?: T;
}

export async function fetchCalendarUtilization(start: string, end: string): Promise<UtilizationResult> {
  try {
    const res = await api.get<CalendarUtilization | Envelope<CalendarUtilization>>('/v1/analytics/calendar', {
      params: { start, end },
    });
    const body = res.data;
    const data = (body as Envelope<CalendarUtilization>).data ?? (body as CalendarUtilization);
    if (!data || !Array.isArray(data.daily)) throw new Error('Unexpected calendar analytics payload');
    return { data, isMock: false };
  } catch {
    return { data: buildMockUtilization(start, end), isMock: true };
  }
}
