import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '../ui/Button';
import { cn } from '../../utils/cn';
import { addDaysISO } from '../../api/planner';
import type { PlannerTask } from '../../api/planner';
import {
  WEEKDAY_NAMES,
  formatDayLabel,
  formatWeekRange,
  nextOccurrence,
} from '../../api/weeklyReview';
import type { ReminderSchedule, WeeklyGoal, WeeklyInsight } from '../../api/weeklyReview';
import { useWeeklyReview } from './useWeeklyReview';
import type { UseWeeklyReview } from './useWeeklyReview';

export interface WeeklyReviewProps {
  /** Any ISO date (YYYY-MM-DD) inside the week to review. Defaults to the current week. */
  initialDate?: string;
  className?: string;
}

const CARD = 'rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-700 dark:bg-slate-900';
const FIELD =
  'min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100';

const PRIORITY_STYLES: Record<string, string> = {
  urgent: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200',
  high: 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-200',
  medium: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200',
  low: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

const TONE_STYLES: Record<WeeklyInsight['tone'], string> = {
  positive: 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100',
  warning: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100',
  neutral: 'border-slate-300 bg-slate-50 text-slate-800 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-100',
};

const TONE_ICON: Record<WeeklyInsight['tone'], string> = { positive: '▲', warning: '!', neutral: '•' };

function Section({ title, subtitle, action, children }: { title: string; subtitle?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className={CARD}>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
          {subtitle ? <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">{subtitle}</p> : null}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function Stat({ label, value, hint, accent }: { label: string; value: string; hint?: string; accent?: string }) {
  return (
    <div className={CARD}>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-600 dark:text-slate-400">{label}</p>
      <p className={cn('mt-1 text-3xl font-bold tabular-nums text-slate-900 dark:text-slate-50', accent)}>{value}</p>
      {hint ? <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">{hint}</p> : null}
    </div>
  );
}

function ProgressBar({ percent, color, label }: { percent: number; color?: string | null; label: string }) {
  const pct = Math.max(0, Math.min(100, Math.round(percent)));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
    >
      <div
        className="h-full rounded-full bg-indigo-600 transition-all duration-500"
        style={{ width: `${pct}%`, ...(color ? { backgroundColor: color } : {}) }}
      />
    </div>
  );
}

/* ------------------------------------------------------------ metrics */

function MetricsDashboard({ r }: { r: UseWeeklyReview }) {
  const { metrics, previous, goals } = r;
  const delta = previous.planned ? metrics.completionRate - previous.completionRate : null;
  const active = goals.filter((g) => g.status === 'active');
  const avgGoal = active.length ? Math.round(active.reduce((s, g) => s + g.progress_percent, 0) / active.length) : 0;
  const maxDay = Math.max(1, ...metrics.byDay.map((d) => Math.max(d.planned, d.completed)));
  const hours = Math.round((metrics.estimatedMinutesDone / 60) * 10) / 10;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat
          label="Tasks completed"
          value={`${metrics.completed}/${metrics.planned}`}
          hint={hours ? `≈ ${hours}h of estimated work` : 'planned for this week'}
        />
        <Stat
          label="Completion rate"
          value={`${metrics.completionRate}%`}
          accent={metrics.completionRate >= 70 ? 'text-emerald-700 dark:text-emerald-400' : undefined}
          hint={delta === null ? 'No data for last week' : `${delta >= 0 ? '+' : ''}${delta} pts vs last week`}
        />
        <Stat
          label="Goal progress"
          value={`${avgGoal}%`}
          hint={`${active.length} active goal${active.length === 1 ? '' : 's'}`}
        />
        <Stat
          label="Carry-over"
          value={String(metrics.carryOver)}
          accent={metrics.carryOver ? 'text-amber-700 dark:text-amber-400' : undefined}
          hint={metrics.overdue ? `${metrics.overdue} overdue from earlier` : 'unfinished tasks to plan'}
        />
      </div>

      <div className={CARD}>
        <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-slate-100">Daily activity</h3>
        <ul className="flex h-40 items-end gap-2 sm:gap-4" aria-label="Tasks planned and completed per day">
          {metrics.byDay.map((d) => (
            <li key={d.date} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
              <div className="flex h-full w-full items-end justify-center gap-1">
                <div
                  className="w-3 rounded-t bg-slate-300 transition-all duration-500 dark:bg-slate-600 sm:w-5"
                  style={{ height: `${(d.planned / maxDay) * 100}%` }}
                  title={`${d.planned} planned`}
                />
                <div
                  className="w-3 rounded-t bg-indigo-600 transition-all duration-500 sm:w-5"
                  style={{ height: `${(d.completed / maxDay) * 100}%` }}
                  title={`${d.completed} completed`}
                />
              </div>
              <span className="text-xs text-slate-700 dark:text-slate-300">{d.label}</span>
              <span className="sr-only">{`${d.label}: ${d.completed} of ${d.planned} done`}</span>
            </li>
          ))}
        </ul>
        <div className="mt-3 flex gap-4 text-xs text-slate-700 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-slate-300 dark:bg-slate-600" />Planned</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-indigo-600" />Completed</span>
        </div>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------- insights */

function Insights({ items }: { items: WeeklyInsight[] }) {
  return (
    <ul className="grid gap-3 md:grid-cols-2">
      {items.map((i) => (
        <li key={i.id} className={cn('flex gap-3 rounded-lg border p-3', TONE_STYLES[i.tone])}>
          <span aria-hidden="true" className="mt-0.5 w-4 text-center text-sm font-bold">{TONE_ICON[i.tone]}</span>
          <div>
            <p className="text-sm font-semibold">{i.title}</p>
            <p className="mt-0.5 text-sm opacity-90">{i.detail}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------- unfinished tasks */

function UnfinishedTasks({ r }: { r: UseWeeklyReview }) {
  const { unfinished, nextWeekStart, busy, moveTasks, completeTask, cancelTask } = r;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState<string>(nextWeekStart);

  useEffect(() => {
    setTarget(nextWeekStart);
  }, [nextWeekStart]);

  useEffect(() => {
    // Drop selections for tasks that are no longer in the unfinished list.
    setSelected((prev) => {
      const ids = new Set(unfinished.map((t) => t.id));
      const next = new Set([...prev].filter((id) => ids.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [unfinished]);

  const allSelected = unfinished.length > 0 && selected.size === unfinished.length;
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDaysISO(nextWeekStart, i)), [nextWeekStart]);

  const moveSelected = () => {
    void moveTasks([...selected], target);
    setSelected(new Set());
  };

  if (!unfinished.length) {
    return (
      <div className="rounded-lg border border-dashed border-slate-300 p-8 text-center dark:border-slate-700">
        <p className="text-2xl" aria-hidden="true">🎉</p>
        <p className="mt-2 text-sm font-medium text-slate-900 dark:text-slate-100">Nothing left behind</p>
        <p className="text-sm text-slate-600 dark:text-slate-400">Every task due this week is wrapped up.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60">
        <label className="flex items-center gap-2 text-sm text-slate-800 dark:text-slate-200">
          <input
            type="checkbox"
            className="h-5 w-5 accent-indigo-700"
            checked={allSelected}
            onChange={() => setSelected(allSelected ? new Set() : new Set(unfinished.map((t) => t.id)))}
          />
          Select all ({selected.size}/{unfinished.length})
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-700 dark:text-slate-300">
          Move to
          <input type="date" className={FIELD} value={target} onChange={(e) => setTarget(e.target.value)} />
        </label>
        <Button onClick={moveSelected} disabled={!selected.size || !target}>
          Move {selected.size || ''} selected
        </Button>
        <Button
          variant="secondary"
          onClick={() => void moveTasks(unfinished.map((t) => t.id), nextWeekStart)}
        >
          Carry all to next Monday
        </Button>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Quick pick a day next week">
        {days.map((d) => (
          <button
            key={d}
            type="button"
            onClick={() => setTarget(d)}
            aria-pressed={target === d}
            className={cn(
              'min-h-[44px] rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600',
              target === d
                ? 'border-indigo-700 bg-indigo-700 text-white'
                : 'border-slate-300 text-slate-800 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800',
            )}
          >
            {formatDayLabel(d)}
          </button>
        ))}
      </div>

      <ul className="divide-y divide-slate-200 dark:divide-slate-700">
        {unfinished.map((t: PlannerTask) => {
          const isBusy = !!busy[t.id];
          return (
            <li key={t.id} className={cn('flex flex-wrap items-center gap-3 py-3 transition-opacity', isBusy && 'opacity-50')}>
              <input
                type="checkbox"
                className="h-5 w-5 accent-indigo-700"
                aria-label={`Select ${t.title}`}
                checked={selected.has(t.id)}
                onChange={() => toggle(t.id)}
                disabled={isBusy}
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">{t.title}</p>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Due {t.due_date ? formatDayLabel(t.due_date) : 'no date'}
                  {t.estimated_minutes ? ` · ${t.estimated_minutes} min` : ''}
                </p>
              </div>
              <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium capitalize', PRIORITY_STYLES[t.priority])}>
                {t.priority}
              </span>
              <div className="flex gap-1">
                <Button variant="ghost" className="px-2" disabled={isBusy} onClick={() => void completeTask(t.id)} aria-label={`Mark ${t.title} done`}>
                  Done
                </Button>
                <Button variant="ghost" className="px-2" disabled={isBusy} onClick={() => void moveTasks([t.id], target)} aria-label={`Move ${t.title} to ${target}`}>
                  Move
                </Button>
                <Button variant="ghost" className="px-2 text-red-700 dark:text-red-400" disabled={isBusy} onClick={() => void cancelTask(t.id)} aria-label={`Drop ${t.title}`}>
                  Drop
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------ goal adjuster */

function GoalCard({ goal, busy, onProgress, onUpdate }: {
  goal: WeeklyGoal;
  busy: boolean;
  onProgress: UseWeeklyReview['setGoalProgress'];
  onUpdate: UseWeeklyReview['updateGoal'];
}) {
  const [current, setCurrent] = useState(String(goal.current_value));
  const [target, setTarget] = useState(String(goal.target_value));
  const [deadline, setDeadline] = useState(goal.deadline ?? '');

  useEffect(() => {
    setCurrent(String(goal.current_value));
    setTarget(String(goal.target_value));
    setDeadline(goal.deadline ?? '');
  }, [goal.current_value, goal.target_value, goal.deadline]);

  const curNum = Number(current);
  const tgtNum = Number(target);
  const progressDirty = current !== '' && Number.isFinite(curNum) && curNum >= 0 && curNum !== goal.current_value;
  const planDirty =
    (target !== '' && Number.isFinite(tgtNum) && tgtNum > 0 && tgtNum !== goal.target_value) ||
    deadline !== (goal.deadline ?? '');
  const behind = goal.status === 'active' && (goal.is_overdue || goal.on_track === false);

  const savePlan = () => {
    const patch: Parameters<UseWeeklyReview['updateGoal']>[1] = {};
    if (Number.isFinite(tgtNum) && tgtNum > 0 && tgtNum !== goal.target_value) patch.target_value = tgtNum;
    if (deadline !== (goal.deadline ?? '')) patch.deadline = deadline || null;
    void onUpdate(goal.id, patch);
  };

  return (
    <li className={cn('rounded-lg border border-slate-200 p-4 transition-opacity dark:border-slate-700', busy && 'opacity-60')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{goal.title}</h3>
        <div className="flex items-center gap-2 text-xs">
          <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium capitalize text-slate-800 dark:bg-slate-800 dark:text-slate-200">
            {goal.status}
          </span>
          {behind ? (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-900 dark:bg-amber-950 dark:text-amber-200">Behind</span>
          ) : null}
        </div>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <div className="flex-1"><ProgressBar percent={goal.progress_percent} color={goal.color} label={`${goal.title} progress`} /></div>
        <span className="w-12 text-right text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
          {Math.round(goal.progress_percent)}%
        </span>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-700 dark:text-slate-300">
          Current{goal.unit ? ` (${goal.unit})` : ''}
          <input type="number" min={0} className={FIELD} value={current} onChange={(e) => setCurrent(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-700 dark:text-slate-300">
          Target{goal.unit ? ` (${goal.unit})` : ''}
          <input type="number" min={1} className={FIELD} value={target} onChange={(e) => setTarget(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-700 dark:text-slate-300">
          Deadline
          <input type="date" className={FIELD} value={deadline} onChange={(e) => setDeadline(e.target.value)} />
        </label>
        <div className="flex items-end gap-2">
          <Button
            variant="secondary"
            className="flex-1"
            disabled={busy || !progressDirty}
            onClick={() => void onProgress(goal.id, curNum)}
          >
            Log progress
          </Button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <Button disabled={busy || !planDirty} onClick={savePlan}>Save plan</Button>
        {goal.status === 'active' ? (
          <Button variant="ghost" disabled={busy} onClick={() => void onUpdate(goal.id, { status: 'paused' })}>Pause</Button>
        ) : goal.status === 'paused' ? (
          <Button variant="ghost" disabled={busy} onClick={() => void onUpdate(goal.id, { status: 'active' })}>Resume</Button>
        ) : null}
        {goal.status === 'active' || goal.status === 'paused' ? (
          <Button variant="ghost" className="text-red-700 dark:text-red-400" disabled={busy} onClick={() => void onUpdate(goal.id, { status: 'abandoned' })}>
            Abandon
          </Button>
        ) : null}
      </div>
    </li>
  );
}

function GoalAdjuster({ r }: { r: UseWeeklyReview }) {
  if (!r.goals.length) {
    return (
      <div className="rounded-lg border border-dashed border-slate-300 p-8 text-center text-sm text-slate-600 dark:border-slate-700 dark:text-slate-400">
        No goals yet. Create one in Goals to track it in your weekly review.
      </div>
    );
  }
  return (
    <ul className="space-y-3">
      {r.goals.map((g) => (
        <GoalCard key={g.id} goal={g} busy={!!r.busy[g.id]} onProgress={r.setGoalProgress} onUpdate={r.updateGoal} />
      ))}
    </ul>
  );
}

/* ------------------------------------------------- reminder scheduler */

function ReminderScheduler({ r }: { r: UseWeeklyReview }) {
  const [draft, setDraft] = useState<ReminderSchedule>(r.reminder);
  useEffect(() => setDraft(r.reminder), [r.reminder]);
  const upd = (patch: Partial<ReminderSchedule>) => setDraft((d) => ({ ...d, ...patch }));
  const next = nextOccurrence(draft);
  const nextLabel = next
    ? new Date(next).toLocaleString(undefined, { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    : null;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    r.setReminder(draft);
    void r.saveReminder(draft);
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <label className="flex items-center gap-3 text-sm font-medium text-slate-900 dark:text-slate-100">
        <input
          type="checkbox"
          className="h-5 w-5 accent-indigo-700"
          checked={draft.enabled}
          onChange={(e) => upd({ enabled: e.target.checked })}
        />
        Remind me to do my weekly review
      </label>

      <fieldset disabled={!draft.enabled} className="grid gap-3 sm:grid-cols-3 disabled:opacity-50">
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-700 dark:text-slate-300">
          Day
          <select className={FIELD} value={draft.weekday} onChange={(e) => upd({ weekday: Number(e.target.value) })}>
            {WEEKDAY_NAMES.map((n, i) => <option key={n} value={i}>{n}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-700 dark:text-slate-300">
          Time
          <input type="time" className={FIELD} value={draft.time} onChange={(e) => upd({ time: e.target.value })} required />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-700 dark:text-slate-300">
          Notify me
          <select className={FIELD} value={draft.leadMinutes} onChange={(e) => upd({ leadMinutes: Number(e.target.value) })}>
            {[0, 5, 15, 30, 60].map((m) => (
              <option key={m} value={m}>{m === 0 ? 'At the time' : `${m} min before`}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-slate-800 dark:text-slate-200 sm:col-span-3">
          <input
            type="checkbox"
            className="h-5 w-5 accent-indigo-700"
            checked={draft.recurring}
            onChange={(e) => upd({ recurring: e.target.checked })}
          />
          Repeat every week
        </label>
      </fieldset>

      {nextLabel ? (
        <p className="text-sm text-slate-700 dark:text-slate-300">
          Next reminder: <strong>{nextLabel}</strong>
          {draft.recurring ? ` · repeats every ${WEEKDAY_NAMES[draft.weekday]}` : ' · one time'}
        </p>
      ) : (
        <p className="text-sm text-slate-600 dark:text-slate-400">Reminders are off.</p>
      )}
      {r.reminderResult && !r.reminderResult.synced && r.reminderResult.schedule.enabled ? (
        <p className="text-xs text-amber-800 dark:text-amber-300">Saved on this device only — the server could not be reached.</p>
      ) : null}

      <Button type="submit" disabled={r.savingReminder}>
        {r.savingReminder ? 'Saving…' : 'Save reminder'}
      </Button>
    </form>
  );
}

/* ------------------------------------------------------------ root */

export function WeeklyReview({ initialDate, className }: WeeklyReviewProps) {
  const r = useWeeklyReview(initialDate);

  return (
    <div className={cn('mx-auto w-full max-w-6xl space-y-6 p-4 sm:p-6', className)}>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-400">Weekly review</p>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-50">{formatWeekRange(r.weekStart)}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Reflect on the week, adjust your goals and plan {formatWeekRange(r.nextWeekStart)}.
          </p>
        </div>
        <div className="flex items-center gap-2" role="group" aria-label="Choose week">
          <Button variant="secondary" onClick={r.prevWeek} aria-label="Previous week">←</Button>
          <Button variant="secondary" onClick={r.thisWeek} disabled={r.isCurrentWeek}>This week</Button>
          <Button variant="secondary" onClick={r.nextWeek} aria-label="Next week">→</Button>
        </div>
      </header>

      <div aria-live="polite" className="min-h-0">
        {r.notice ? (
          <div
            role={r.notice.kind === 'error' ? 'alert' : 'status'}
            className={cn(
              'flex items-center justify-between gap-3 rounded-lg border px-4 py-2 text-sm',
              r.notice.kind === 'error'
                ? 'border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100'
                : 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100',
            )}
          >
            <span>{r.notice.text}</span>
            <button type="button" onClick={r.dismissNotice} aria-label="Dismiss message" className="min-h-[44px] min-w-[44px] text-lg leading-none">×</button>
          </div>
        ) : null}
      </div>

      {r.error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-100">
          <span>{r.error}</span>
          <Button variant="secondary" onClick={() => void r.reload()}>Retry</Button>
        </div>
      ) : null}

      {r.loading ? (
        <div className="space-y-4" aria-busy="true" aria-label="Loading weekly review">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => <div key={i} className="h-28 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />)}
          </div>
          <div className="h-56 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
        </div>
      ) : (
        <>
          <MetricsDashboard r={r} />

          <Section title="Insights" subtitle="Patterns from your task analytics and goals">
            <Insights items={r.insights} />
          </Section>

          <Section
            title="Unfinished tasks"
            subtitle={`${r.unfinished.length} task${r.unfinished.length === 1 ? '' : 's'} to reschedule, finish or drop`}
          >
            <UnfinishedTasks r={r} />
          </Section>

          <Section title="Adjust goals" subtitle="Log progress and re-plan targets and deadlines">
            <GoalAdjuster r={r} />
          </Section>
        </>
      )}

      <Section title="Review reminder" subtitle="Schedule a recurring weekly review nudge">
        <ReminderScheduler r={r} />
      </Section>
    </div>
  );
}

export default WeeklyReview;
