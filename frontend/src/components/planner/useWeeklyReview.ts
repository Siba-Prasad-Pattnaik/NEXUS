import { useCallback, useEffect, useMemo, useState } from 'react';
import { addDaysISO, toISODate } from '../../api/planner';
import type { PlannerTask } from '../../api/planner';
import {
  buildInsights,
  computeMetrics,
  loadReminder,
  unfinishedTasks,
  weekEndOf,
  weekStartOf,
  weeklyReviewApi,
} from '../../api/weeklyReview';
import type {
  GoalPatch,
  ReminderSchedule,
  ReminderSaveResult,
  ServerAnalytics,
  WeeklyGoal,
} from '../../api/weeklyReview';

export interface ReviewNotice {
  kind: 'success' | 'error';
  text: string;
}

function errText(err: unknown, fallback: string): string {
  const e = err as { response?: { data?: { detail?: unknown; message?: unknown } }; message?: string };
  const d = e?.response?.data?.message ?? e?.response?.data?.detail;
  if (typeof d === 'string' && d) return d;
  return e?.message || fallback;
}

export function useWeeklyReview(initialDate?: string) {
  const [weekStart, setWeekStart] = useState<string>(() => weekStartOf(initialDate ?? toISODate(new Date())));
  const [tasks, setTasks] = useState<PlannerTask[]>([]);
  const [goals, setGoals] = useState<WeeklyGoal[]>([]);
  const [analytics, setAnalytics] = useState<ServerAnalytics>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [notice, setNotice] = useState<ReviewNotice | null>(null);
  const [reminder, setReminder] = useState<ReminderSchedule>(() => loadReminder());
  const [reminderResult, setReminderResult] = useState<ReminderSaveResult | null>(null);
  const [savingReminder, setSavingReminder] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [t, g, a] = await Promise.all([
        weeklyReviewApi.listTasks(),
        weeklyReviewApi.listGoals(),
        weeklyReviewApi.fetchAnalytics(weekStart, weekEndOf(weekStart)).catch(() => null),
      ]);
      setTasks(t);
      setGoals(g);
      setAnalytics(a);
    } catch (err) {
      setError(errText(err, 'Could not load your weekly review data.'));
    } finally {
      setLoading(false);
    }
  }, [weekStart]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!notice) return undefined;
    const id = window.setTimeout(() => setNotice(null), 4000);
    return () => window.clearTimeout(id);
  }, [notice]);

  const metrics = useMemo(() => computeMetrics(tasks, weekStart), [tasks, weekStart]);
  const previous = useMemo(() => computeMetrics(tasks, addDaysISO(weekStart, -7)), [tasks, weekStart]);
  const unfinished = useMemo(() => unfinishedTasks(tasks, weekStart), [tasks, weekStart]);
  const insights = useMemo(
    () => buildInsights(metrics, previous, goals, analytics),
    [metrics, previous, goals, analytics],
  );

  const nextWeekStart = addDaysISO(weekStart, 7);
  const isCurrentWeek = weekStart === weekStartOf(toISODate(new Date()));

  const markBusy = (id: string, v: boolean) => setBusy((b) => ({ ...b, [id]: v }));
  const replaceTask = (t: PlannerTask) => setTasks((prev) => prev.map((x) => (x.id === t.id ? { ...x, ...t } : x)));
  const replaceGoal = (g: WeeklyGoal) => setGoals((prev) => prev.map((x) => (x.id === g.id ? g : x)));

  const prevWeek = useCallback(() => setWeekStart((w) => addDaysISO(w, -7)), []);
  const nextWeek = useCallback(() => setWeekStart((w) => addDaysISO(w, 7)), []);
  const thisWeek = useCallback(() => setWeekStart(weekStartOf(toISODate(new Date()))), []);

  const moveTasks = useCallback(async (ids: string[], dueDate: string) => {
    if (!ids.length) return;
    ids.forEach((id) => markBusy(id, true));
    const results = await Promise.allSettled(ids.map((id) => weeklyReviewApi.moveTask(id, dueDate)));
    let ok = 0;
    results.forEach((r, i) => {
      markBusy(ids[i], false);
      if (r.status === 'fulfilled') {
        ok += 1;
        replaceTask(r.value);
      }
    });
    const failed = ids.length - ok;
    setNotice(
      failed
        ? { kind: 'error', text: `Moved ${ok} of ${ids.length} tasks — ${failed} failed.` }
        : { kind: 'success', text: `Moved ${ok} task${ok === 1 ? '' : 's'} to ${dueDate}.` },
    );
  }, []);

  const completeTask = useCallback(async (id: string) => {
    markBusy(id, true);
    try {
      const t = await weeklyReviewApi.completeTask(id);
      replaceTask({ ...t, completed_at: t.completed_at ?? new Date().toISOString() });
      setNotice({ kind: 'success', text: 'Task marked as done.' });
    } catch (err) {
      setNotice({ kind: 'error', text: errText(err, 'Could not complete task.') });
    } finally {
      markBusy(id, false);
    }
  }, []);

  const cancelTask = useCallback(async (id: string) => {
    markBusy(id, true);
    try {
      const t = await weeklyReviewApi.cancelTask(id);
      replaceTask(t);
      setNotice({ kind: 'success', text: 'Task dropped from your plan.' });
    } catch (err) {
      setNotice({ kind: 'error', text: errText(err, 'Could not cancel task.') });
    } finally {
      markBusy(id, false);
    }
  }, []);

  const setGoalProgress = useCallback(async (id: string, value: number) => {
    markBusy(id, true);
    try {
      replaceGoal(await weeklyReviewApi.setGoalProgress(id, value));
      setNotice({ kind: 'success', text: 'Goal progress updated.' });
    } catch (err) {
      setNotice({ kind: 'error', text: errText(err, 'Could not update goal progress.') });
    } finally {
      markBusy(id, false);
    }
  }, []);

  const updateGoal = useCallback(async (id: string, patch: GoalPatch) => {
    markBusy(id, true);
    try {
      replaceGoal(await weeklyReviewApi.updateGoal(id, patch));
      setNotice({ kind: 'success', text: 'Goal adjusted.' });
    } catch (err) {
      setNotice({ kind: 'error', text: errText(err, 'Could not adjust goal.') });
    } finally {
      markBusy(id, false);
    }
  }, []);

  const saveReminder = useCallback(async (schedule: ReminderSchedule) => {
    setSavingReminder(true);
    try {
      const res = await weeklyReviewApi.saveReminder(schedule);
      setReminder(res.schedule);
      setReminderResult(res);
      setNotice({
        kind: 'success',
        text: schedule.enabled
          ? res.synced
            ? 'Weekly review reminder scheduled.'
            : 'Reminder saved on this device (server unavailable).'
          : 'Weekly review reminder turned off.',
      });
    } catch (err) {
      setNotice({ kind: 'error', text: errText(err, 'Could not save reminder.') });
    } finally {
      setSavingReminder(false);
    }
  }, []);

  return {
    weekStart,
    weekEnd: weekEndOf(weekStart),
    nextWeekStart,
    isCurrentWeek,
    loading,
    error,
    notice,
    dismissNotice: () => setNotice(null),
    metrics,
    previous,
    unfinished,
    goals,
    insights,
    busy,
    reminder,
    reminderResult,
    savingReminder,
    reload: load,
    prevWeek,
    nextWeek,
    thisWeek,
    moveTasks,
    completeTask,
    cancelTask,
    setGoalProgress,
    updateGoal,
    setReminder,
    saveReminder,
  };
}

export type UseWeeklyReview = ReturnType<typeof useWeeklyReview>;
