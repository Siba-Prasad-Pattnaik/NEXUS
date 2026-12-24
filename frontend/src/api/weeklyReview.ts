import { api, isNetworkError } from './client';
import { addDaysISO, plannerApi, toISODate } from './planner';
import type { PlannerTask } from './planner';

/* ------------------------------------------------------------------ types */

export interface WeeklyGoal {
  id: string;
  title: string;
  status: string;
  color: string | null;
  unit: string | null;
  current_value: number;
  target_value: number;
  progress_percent: number;
  deadline: string | null;
  on_track: boolean | null;
  is_overdue: boolean;
}

export interface GoalPatch {
  target_value?: number;
  deadline?: string | null;
  status?: 'active' | 'paused' | 'completed' | 'abandoned';
}

export interface DayStat {
  date: string;
  label: string;
  completed: number;
  planned: number;
}

export interface WeeklyMetrics {
  weekStart: string;
  weekEnd: string;
  planned: number;
  completed: number;
  completionRate: number; // 0-100
  carryOver: number;
  overdue: number;
  estimatedMinutesDone: number;
  byDay: DayStat[];
  byPriority: Record<string, { done: number; total: number }>;
}

export type InsightTone = 'positive' | 'neutral' | 'warning';
export interface WeeklyInsight {
  id: string;
  tone: InsightTone;
  title: string;
  detail: string;
}

export interface ReminderSchedule {
  enabled: boolean;
  weekday: number; // 0 = Monday … 6 = Sunday
  time: string; // HH:MM (24h)
  leadMinutes: number;
  recurring: boolean;
}

export interface ReminderSaveResult {
  schedule: ReminderSchedule;
  synced: boolean;
  nextOccurrence: string | null;
}

export const WEEKDAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const RRULE_DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

export const DEFAULT_REMINDER: ReminderSchedule = {
  enabled: false,
  weekday: 4,
  time: '16:00',
  leadMinutes: 15,
  recurring: true,
};

/* ---------------------------------------------------------------- helpers */

function shouldFallback(err: unknown): boolean {
  if (isNetworkError(err)) return true;
  const status = (err as { response?: { status?: number } })?.response?.status;
  return status === 404 || status === 405 || status === 501;
}

function unwrap<T>(body: unknown): T {
  const b = body as { data?: T } | T;
  if (b && typeof b === 'object' && !Array.isArray(b) && 'data' in (b as object)) {
    return (b as { data?: T }).data as T;
  }
  return b as T;
}

function unwrapList<T>(body: unknown): T[] {
  const v = unwrap<unknown>(body);
  if (Array.isArray(v)) return v as T[];
  const items = (v as { items?: unknown } | undefined)?.items;
  return Array.isArray(items) ? (items as T[]) : [];
}

function parseISO(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Monday (ISO) of the week containing `iso`. */
export function weekStartOf(iso: string): string {
  const d = parseISO(iso);
  const offset = (d.getDay() + 6) % 7;
  return toISODate(new Date(d.getFullYear(), d.getMonth(), d.getDate() - offset));
}

export function weekEndOf(weekStart: string): string {
  return addDaysISO(weekStart, 6);
}

export function formatWeekRange(weekStart: string): string {
  const s = parseISO(weekStart);
  const e = parseISO(weekEndOf(weekStart));
  const fmt = (d: Date, withYear: boolean) =>
    d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}) });
  return `${fmt(s, false)} – ${fmt(e, true)}`;
}

export function formatDayLabel(iso: string): string {
  return parseISO(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

function inRange(iso: string | null | undefined, start: string, end: string): boolean {
  if (!iso) return false;
  const d = iso.slice(0, 10);
  return d >= start && d <= end;
}

/* --------------------------------------------------------------- metrics */

export function isOpen(t: PlannerTask): boolean {
  return t.status === 'todo' || t.status === 'in_progress';
}

export function computeMetrics(tasks: PlannerTask[], weekStart: string): WeeklyMetrics {
  const weekEnd = weekEndOf(weekStart);
  const byDay: DayStat[] = WEEKDAY_SHORT.map((label, i) => ({
    date: addDaysISO(weekStart, i),
    label,
    completed: 0,
    planned: 0,
  }));
  const byPriority: WeeklyMetrics['byPriority'] = {};
  let planned = 0;
  let completed = 0;
  let minutes = 0;

  for (const t of tasks) {
    if (t.status === 'cancelled') continue;
    const doneInWeek = t.status === 'done' && (inRange(t.completed_at, weekStart, weekEnd) || inRange(t.due_date, weekStart, weekEnd));
    const dueInWeek = inRange(t.due_date, weekStart, weekEnd);
    if (!dueInWeek && !doneInWeek) continue;
    planned += 1;
    const p = (byPriority[t.priority] ??= { done: 0, total: 0 });
    p.total += 1;
    const anchor = (dueInWeek ? t.due_date : t.completed_at)?.slice(0, 10);
    const day = byDay.find((d) => d.date === anchor);
    if (day) day.planned += 1;
    if (t.status === 'done') {
      completed += 1;
      p.done += 1;
      minutes += t.estimated_minutes ?? 0;
      const doneDay = byDay.find((d) => d.date === (t.completed_at ?? t.due_date ?? '').slice(0, 10)) ?? day;
      if (doneDay) doneDay.completed += 1;
    }
  }

  const carryOver = tasks.filter((t) => isOpen(t) && !!t.due_date && (t.due_date as string) <= weekEnd).length;
  const overdue = tasks.filter((t) => isOpen(t) && !!t.due_date && (t.due_date as string) < weekStart).length;

  return {
    weekStart,
    weekEnd,
    planned,
    completed,
    completionRate: planned ? Math.round((completed / planned) * 100) : 0,
    carryOver,
    overdue,
    estimatedMinutesDone: minutes,
    byDay,
    byPriority,
  };
}

/** Tasks that were not finished and are due on or before the end of the reviewed week. */
export function unfinishedTasks(tasks: PlannerTask[], weekStart: string): PlannerTask[] {
  const end = weekEndOf(weekStart);
  return tasks
    .filter((t) => isOpen(t) && !!t.due_date && (t.due_date as string) <= end)
    .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)));
}

/* ------------------------------------------------------------- insights */

export type ServerAnalytics = Record<string, unknown> | null;

export function buildInsights(
  current: WeeklyMetrics,
  previous: WeeklyMetrics | null,
  goals: WeeklyGoal[],
  server: ServerAnalytics,
): WeeklyInsight[] {
  const out: WeeklyInsight[] = [];

  if (previous && previous.planned > 0) {
    const delta = current.completionRate - previous.completionRate;
    out.push({
      id: 'trend',
      tone: delta >= 0 ? 'positive' : 'warning',
      title: delta >= 0 ? `Completion up ${delta} pts vs last week` : `Completion down ${Math.abs(delta)} pts vs last week`,
      detail: `${current.completionRate}% this week vs ${previous.completionRate}% last week.`,
    });
  }

  const best = [...current.byDay].sort((a, b) => b.completed - a.completed)[0];
  if (best && best.completed > 0) {
    out.push({
      id: 'best-day',
      tone: 'positive',
      title: `${best.label} was your most productive day`,
      detail: `${best.completed} task${best.completed === 1 ? '' : 's'} completed. Schedule deep work on similar days.`,
    });
  }

  const urgent = current.byPriority['urgent'] ?? current.byPriority['high'];
  if (urgent && urgent.total > 0 && urgent.done < urgent.total) {
    out.push({
      id: 'priority',
      tone: 'warning',
      title: `${urgent.total - urgent.done} high-priority task${urgent.total - urgent.done === 1 ? '' : 's'} unfinished`,
      detail: 'Move them to early next week so they get first claim on your focus time.',
    });
  }

  if (current.overdue > 0) {
    out.push({
      id: 'overdue',
      tone: 'warning',
      title: `${current.overdue} task${current.overdue === 1 ? ' is' : 's are'} overdue from earlier weeks`,
      detail: 'Reschedule or cancel them to keep your plan honest.',
    });
  }

  const behind = goals.filter((g) => g.status === 'active' && (g.is_overdue || g.on_track === false));
  if (behind.length) {
    out.push({
      id: 'goals-behind',
      tone: 'warning',
      title: `${behind.length} goal${behind.length === 1 ? ' is' : 's are'} behind schedule`,
      detail: `${behind.map((g) => g.title).slice(0, 2).join(', ')} — adjust progress or the target below.`,
    });
  } else if (goals.some((g) => g.status === 'active')) {
    out.push({ id: 'goals-ok', tone: 'positive', title: 'Active goals are on track', detail: 'Keep the momentum going next week.' });
  }

  const serverRate = Number((server as { completion_rate?: unknown } | null)?.completion_rate);
  if (Number.isFinite(serverRate) && serverRate > 0) {
    const pct = serverRate <= 1 ? Math.round(serverRate * 100) : Math.round(serverRate);
    out.push({
      id: 'analytics',
      tone: 'neutral',
      title: `Analytics reports ${pct}% overall completion`,
      detail: 'Based on your task analytics for this period.',
    });
  }

  if (!out.length) {
    out.push({ id: 'empty', tone: 'neutral', title: 'Not enough data yet', detail: 'Complete a few tasks to unlock weekly insights.' });
  }
  return out;
}

/* -------------------------------------------------------------- mock data */

const thisMonday = weekStartOf(toISODate(new Date()));
const mockGoals: WeeklyGoal[] = [
  { id: 'g1', title: 'Run 100 km this month', status: 'active', color: '#6366f1', unit: 'km', current_value: 62, target_value: 100, progress_percent: 62, deadline: addDaysISO(thisMonday, 14), on_track: true, is_overdue: false },
  { id: 'g2', title: 'Finish Q3 roadmap', status: 'active', color: '#10b981', unit: '%', current_value: 35, target_value: 100, progress_percent: 35, deadline: addDaysISO(thisMonday, 5), on_track: false, is_overdue: false },
  { id: 'g3', title: 'Read 2 books', status: 'active', color: '#f59e0b', unit: 'books', current_value: 1, target_value: 2, progress_percent: 50, deadline: addDaysISO(thisMonday, 20), on_track: true, is_overdue: false },
];

function normalizeGoal(raw: Record<string, unknown>): WeeklyGoal {
  const target = Number(raw.target_value ?? 100) || 100;
  const current = Number(raw.current_value ?? 0) || 0;
  const pct = raw.progress_percent != null ? Number(raw.progress_percent) : (current / target) * 100;
  return {
    id: String(raw.id),
    title: String(raw.title ?? 'Untitled goal'),
    status: String(raw.status ?? 'active'),
    color: (raw.color as string | null | undefined) ?? null,
    unit: (raw.unit as string | null | undefined) ?? null,
    current_value: current,
    target_value: target,
    progress_percent: Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0)),
    deadline: raw.deadline ? String(raw.deadline).slice(0, 10) : null,
    on_track: (raw.on_track as boolean | null | undefined) ?? null,
    is_overdue: Boolean(raw.is_overdue),
  };
}

/* -------------------------------------------------------------------- API */

const REMINDER_KEY = 'nexus.weeklyReview.reminder';

export function loadReminder(): ReminderSchedule {
  try {
    const raw = localStorage.getItem(REMINDER_KEY);
    if (raw) return { ...DEFAULT_REMINDER, ...(JSON.parse(raw) as Partial<ReminderSchedule>) };
  } catch {
    /* ignore corrupt storage */
  }
  return { ...DEFAULT_REMINDER };
}

export function nextOccurrence(s: ReminderSchedule, from: Date = new Date()): string | null {
  if (!s.enabled) return null;
  const [hh, mm] = s.time.split(':').map(Number);
  const offset = (s.weekday - ((from.getDay() + 6) % 7) + 7) % 7;
  const candidate = new Date(from.getFullYear(), from.getMonth(), from.getDate() + offset, hh || 0, mm || 0);
  if (candidate.getTime() <= from.getTime()) candidate.setDate(candidate.getDate() + 7);
  return candidate.toISOString();
}

export const weeklyReviewApi = {
  listTasks(): Promise<PlannerTask[]> {
    return plannerApi.listTasks();
  },

  async moveTask(id: string, dueDate: string): Promise<PlannerTask> {
    return plannerApi.updateTask(id, { due_date: dueDate, status: 'todo' });
  },

  async cancelTask(id: string): Promise<PlannerTask> {
    return plannerApi.updateTask(id, { status: 'cancelled' });
  },

  async completeTask(id: string): Promise<PlannerTask> {
    return plannerApi.updateTask(id, { status: 'done' });
  },

  async listGoals(): Promise<WeeklyGoal[]> {
    try {
      const res = await api.get('/goals', { params: { limit: 100 } });
      return unwrapList<Record<string, unknown>>(res.data).map(normalizeGoal);
    } catch (err) {
      if (!shouldFallback(err)) throw err;
      return mockGoals.map((g) => ({ ...g }));
    }
  },

  async setGoalProgress(id: string, currentValue: number): Promise<WeeklyGoal> {
    try {
      const res = await api.post(`/goals/${id}/progress`, { current_value: currentValue });
      return normalizeGoal(unwrap<Record<string, unknown>>(res.data));
    } catch (err) {
      if (!shouldFallback(err)) throw err;
      const g = mockGoals.find((x) => x.id === id);
      if (!g) throw new Error('Goal not found');
      g.current_value = currentValue;
      g.progress_percent = Math.min(100, (currentValue / g.target_value) * 100);
      if (g.progress_percent >= 100) g.status = 'completed';
      return { ...g };
    }
  },

  async updateGoal(id: string, patch: GoalPatch): Promise<WeeklyGoal> {
    try {
      const res = await api.patch(`/goals/${id}`, patch);
      return normalizeGoal(unwrap<Record<string, unknown>>(res.data));
    } catch (err) {
      if (!shouldFallback(err)) throw err;
      const g = mockGoals.find((x) => x.id === id);
      if (!g) throw new Error('Goal not found');
      if (patch.target_value != null) {
        g.target_value = patch.target_value;
        g.progress_percent = Math.min(100, (g.current_value / patch.target_value) * 100);
      }
      if (patch.deadline !== undefined) g.deadline = patch.deadline;
      if (patch.status) g.status = patch.status;
      return { ...g };
    }
  },

  /** Task analytics for the period (TASK-06). Returns null when the service is unavailable. */
  async fetchAnalytics(start: string, end: string): Promise<ServerAnalytics> {
    try {
      const res = await api.get('/analytics/tasks', { params: { start, end } });
      const body = unwrap<Record<string, unknown>>(res.data);
      return body && typeof body === 'object' ? body : null;
    } catch (err) {
      if (shouldFallback(err) || (err as { response?: { status?: number } })?.response?.status === 422) return null;
      throw err;
    }
  },

  /** Persist the schedule locally and register a recurring weekly notification on the backend. */
  async saveReminder(schedule: ReminderSchedule): Promise<ReminderSaveResult> {
    try {
      localStorage.setItem(REMINDER_KEY, JSON.stringify(schedule));
    } catch {
      /* storage unavailable */
    }
    const next = nextOccurrence(schedule);
    if (!schedule.enabled) return { schedule, synced: false, nextOccurrence: null };
    try {
      await api.post('/notifications', {
        type: 'weekly_review_reminder',
        title: 'Time for your weekly review',
        body: `Review last week, adjust goals and plan the week ahead. Scheduled every ${WEEKDAY_NAMES[schedule.weekday]} at ${schedule.time}.`,
        entity_type: 'weekly_review',
        payload: {
          recurring: schedule.recurring,
          rrule: `FREQ=WEEKLY;BYDAY=${RRULE_DAYS[schedule.weekday]}`,
          time: schedule.time,
          lead_minutes: schedule.leadMinutes,
          next_occurrence: next,
        },
      });
      return { schedule, synced: true, nextOccurrence: next };
    } catch (err) {
      if (!shouldFallback(err)) throw err;
      return { schedule, synced: false, nextOccurrence: next };
    }
  },
};
