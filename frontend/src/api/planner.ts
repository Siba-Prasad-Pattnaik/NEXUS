import { api, isNetworkError } from './client';
import { eventsApi } from './events';
import type { CalendarEvent } from '../types/calendar';

export type TaskStatus = 'todo' | 'in_progress' | 'done' | 'cancelled';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface PlannerTask {
  id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  due_date: string | null;
  estimated_minutes?: number | null;
  completed_at?: string | null;
}

export interface TaskCreateInput {
  title: string;
  priority?: TaskPriority;
  due_date?: string | null;
  status?: TaskStatus;
}

export interface JournalCreateInput {
  title: string;
  content: string;
  entry_date: string;
  mood?: number | null;
  energy_level?: number | null;
  tags?: string[];
}

export interface JournalEntry extends JournalCreateInput {
  id: string;
}

export function toISODate(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function addDaysISO(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return toISODate(new Date(y, m - 1, d + n));
}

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

function normalizeTask(raw: Record<string, unknown>): PlannerTask {
  const s = String(raw.status ?? 'todo').toLowerCase();
  const status: TaskStatus =
    s === 'done' || s === 'completed' ? 'done'
      : s === 'in_progress' ? 'in_progress'
        : s === 'cancelled' || s === 'canceled' ? 'cancelled'
          : 'todo';
  const p = String(raw.priority ?? 'medium').toLowerCase();
  const priority: TaskPriority = p === 'low' || p === 'high' || p === 'urgent' ? p : 'medium';
  const due = raw.due_date ?? raw.due_at ?? null;
  return {
    id: String(raw.id),
    title: String(raw.title ?? 'Untitled task'),
    status,
    priority,
    due_date: due ? String(due).slice(0, 10) : null,
    estimated_minutes: (raw.estimated_minutes as number | null | undefined) ?? null,
    completed_at: (raw.completed_at as string | null | undefined) ?? null,
  };
}

/* ---------- offline mock data ---------- */
const today0 = toISODate(new Date());
const mockTasks: PlannerTask[] = [
  { id: 'pt1', title: 'Ship weekly status report', status: 'done', priority: 'high', due_date: today0, completed_at: new Date().toISOString() },
  { id: 'pt2', title: 'Review pull requests', status: 'done', priority: 'medium', due_date: today0, completed_at: new Date().toISOString() },
  { id: 'pt3', title: 'Draft Q3 roadmap outline', status: 'in_progress', priority: 'high', due_date: today0, estimated_minutes: 90 },
  { id: 'pt4', title: 'Reply to vendor emails', status: 'todo', priority: 'low', due_date: today0, estimated_minutes: 20 },
  { id: 'pt5', title: 'Book dentist appointment', status: 'todo', priority: 'medium', due_date: addDaysISO(today0, -1) },
];
let mockSeq = 1000;

export const plannerApi = {
  async listTasks(): Promise<PlannerTask[]> {
    try {
      const res = await api.get('/tasks', { params: { page_size: 200 } });
      return unwrapList<Record<string, unknown>>(res.data).map(normalizeTask);
    } catch (err) {
      if (!shouldFallback(err)) throw err;
      return mockTasks.map((t) => ({ ...t }));
    }
  },

  async listEvents(dateISO: string): Promise<CalendarEvent[]> {
    const [y, m, d] = dateISO.split('-').map(Number);
    const start = new Date(y, m - 1, d, 0, 0, 0).toISOString();
    const end = new Date(y, m - 1, d, 23, 59, 59).toISOString();
    return eventsApi.list({ start, end });
  },

  async updateTask(id: string, patch: Partial<Pick<PlannerTask, 'status' | 'due_date' | 'priority' | 'title'>>): Promise<PlannerTask> {
    try {
      const res = await api.patch(`/tasks/${id}`, patch);
      return normalizeTask(unwrap<Record<string, unknown>>(res.data));
    } catch (err) {
      if (!shouldFallback(err)) throw err;
      const t = mockTasks.find((x) => x.id === id);
      if (!t) throw new Error('Task not found');
      Object.assign(t, patch);
      if (patch.status === 'done') t.completed_at = new Date().toISOString();
      return { ...t };
    }
  },

  async createTask(input: TaskCreateInput): Promise<PlannerTask> {
    const body = { priority: 'medium', status: 'todo', ...input };
    try {
      const res = await api.post('/tasks', body);
      return normalizeTask(unwrap<Record<string, unknown>>(res.data));
    } catch (err) {
      if (!shouldFallback(err)) throw err;
      const t: PlannerTask = {
        id: `pt${++mockSeq}`,
        title: input.title,
        status: input.status ?? 'todo',
        priority: input.priority ?? 'medium',
        due_date: input.due_date ?? null,
      };
      mockTasks.push(t);
      return { ...t };
    }
  },

  async createJournalEntry(input: JournalCreateInput): Promise<JournalEntry> {
    try {
      const res = await api.post('/journal', input);
      const out = unwrap<Record<string, unknown>>(res.data);
      return { ...input, id: String(out?.id ?? '') };
    } catch (err) {
      if (!shouldFallback(err)) throw err;
      return { ...input, id: `j${++mockSeq}` };
    }
  },
};
