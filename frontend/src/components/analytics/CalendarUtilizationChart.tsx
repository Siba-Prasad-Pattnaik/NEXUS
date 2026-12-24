import { useCallback, useEffect, useMemo, useState } from 'react';
import { cn } from '../../utils/cn';
import {
  CalendarUtilization,
  WEEKDAYS,
  addDays,
  downloadBlob,
  fetchCalendarUtilization,
  formatHour,
  heatGrid,
  parseISODate,
  rangeForDays,
  toCsv,
  topFreeBlocks,
  totalFreeHours,
  weeklyLoad,
} from './calendarUtilization';

const PRESETS = [7, 30, 90] as const;

export interface CalendarUtilizationChartProps {
  className?: string;
  /** Initial preset in days. */
  initialDays?: 7 | 30 | 90;
}

function shortDate(s: string): string {
  return parseISODate(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }): JSX.Element {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900">
      <dt className="text-xs font-medium text-gray-500 dark:text-gray-400">{label}</dt>
      <dd className="mt-1 text-xl font-semibold text-gray-900 dark:text-gray-50">{value}</dd>
      {hint ? <p className="text-xs text-gray-500 dark:text-gray-400">{hint}</p> : null}
    </div>
  );
}

function Heatmap({ data }: { data: CalendarUtilization }): JSX.Element {
  const { grid, max } = useMemo(() => heatGrid(data.heatmap), [data.heatmap]);
  const from = Math.max(0, Math.min(data.work_start_hour, 8) - 1);
  const to = Math.min(23, Math.max(data.work_end_hour, 18) + 1);
  const hours = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return (
    <div className="overflow-x-auto">
      <table className="border-separate border-spacing-1 text-xs" aria-label="Busy hours heatmap by weekday and hour">
        <thead>
          <tr>
            <th scope="col" className="sr-only">Weekday</th>
            {hours.map((h) => (
              <th key={h} scope="col" className="min-w-[1.75rem] font-normal text-gray-500 dark:text-gray-400">
                {h % 2 === 0 ? formatHour(h) : ''}
                <span className="sr-only">{formatHour(h)}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {WEEKDAYS.map((name, w) => (
            <tr key={name}>
              <th scope="row" className="pr-2 text-right font-medium text-gray-600 dark:text-gray-300">{name}</th>
              {hours.map((h) => {
                const m = grid[w]?.[h] ?? 0;
                const alpha = max ? 0.12 + 0.88 * (m / max) : 0.06;
                return (
                  <td
                    key={h}
                    title={`${name} ${formatHour(h)}: ${m} min`}
                    aria-label={`${name} ${formatHour(h)}: ${m} minutes booked`}
                    className="h-7 rounded-md"
                    style={{ backgroundColor: m ? `rgba(79, 70, 229, ${alpha.toFixed(2)})` : 'rgba(148, 163, 184, 0.12)' }}
                  />
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-2 flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400" aria-hidden="true">
        <span>Free</span>
        {[0.12, 0.35, 0.6, 0.85, 1].map((a) => (
          <span key={a} className="h-3 w-5 rounded" style={{ backgroundColor: `rgba(79, 70, 229, ${a})` }} />
        ))}
        <span>Busy</span>
      </div>
    </div>
  );
}

function WeeklyTrend({ data }: { data: CalendarUtilization }): JSX.Element {
  const weeks = useMemo(() => weeklyLoad(data.daily), [data.daily]);
  const W = 560;
  const H = 170;
  const pad = { l: 34, r: 10, t: 12, b: 26 };
  const max = Math.max(1, ...weeks.map((w) => w.hours));
  const bw = (W - pad.l - pad.r) / Math.max(1, weeks.length);
  const y = (v: number): number => pad.t + (H - pad.t - pad.b) * (1 - v / max);
  const points = weeks
    .map((w, i) => `${(pad.l + bw * i + bw / 2).toFixed(1)},${y(w.hours).toFixed(1)}`)
    .join(' ');
  const step = Math.ceil(weeks.length / 8);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Weekly meeting load in hours">
      {[0, 0.5, 1].map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={W - pad.r} y1={y(max * t)} y2={y(max * t)} stroke="currentColor" className="text-gray-200 dark:text-gray-800" />
          <text x={pad.l - 6} y={y(max * t) + 4} textAnchor="end" className="fill-gray-500 text-[10px]">
            {Math.round(max * t)}h
          </text>
        </g>
      ))}
      {weeks.map((w, i) => (
        <g key={w.weekStart}>
          <rect
            x={pad.l + bw * i + bw * 0.2}
            y={y(w.hours)}
            width={bw * 0.6}
            height={H - pad.b - y(w.hours)}
            rx={3}
            className="fill-indigo-500/25"
          >
            <title>{`Week of ${shortDate(w.weekStart)}: ${w.hours}h, ${w.events} events`}</title>
          </rect>
          {i % step === 0 ? (
            <text x={pad.l + bw * i + bw / 2} y={H - 8} textAnchor="middle" className="fill-gray-500 text-[10px]">
              {shortDate(w.weekStart)}
            </text>
          ) : null}
        </g>
      ))}
      {weeks.length > 1 ? (
        <polyline points={points} fill="none" strokeWidth={2} className="stroke-indigo-600" strokeLinejoin="round" />
      ) : null}
      {weeks.map((w, i) => (
        <circle key={w.weekStart} cx={pad.l + bw * i + bw / 2} cy={y(w.hours)} r={3} className="fill-indigo-600" />
      ))}
    </svg>
  );
}

export function CalendarUtilizationChart({ className, initialDays = 30 }: CalendarUtilizationChartProps): JSX.Element {
  const [days, setDays] = useState<number | 'custom'>(initialDays);
  const [range, setRange] = useState(() => rangeForDays(initialDays));
  const [data, setData] = useState<CalendarUtilization | null>(null);
  const [isMock, setIsMock] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void fetchCalendarUtilization(range.start, range.end).then((res) => {
      if (cancelled) return;
      setData(res.data);
      setIsMock(res.isMock);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [range.start, range.end]);

  const pickPreset = useCallback((n: number) => {
    setDays(n);
    setRange(rangeForDays(n));
  }, []);

  const onCustom = useCallback((key: 'start' | 'end', value: string) => {
    if (!value) return;
    setDays('custom');
    setRange((r) => {
      const next = { ...r, [key]: value };
      if (next.start > next.end) return key === 'start' ? { start: value, end: value } : { start: value, end: value };
      if (next.end > addDays(next.start, 365)) next.end = addDays(next.start, 365);
      return next;
    });
  }, []);

  const exportCsv = (): void => {
    if (data) downloadBlob(`calendar-utilization_${range.start}_${range.end}.csv`, toCsv(data), 'text/csv');
  };
  const exportJson = (): void => {
    if (data) {
      downloadBlob(
        `calendar-utilization_${range.start}_${range.end}.json`,
        JSON.stringify({ ...data, weekly: weeklyLoad(data.daily) }, null, 2),
        'application/json',
      );
    }
  };

  const free = useMemo(() => (data ? topFreeBlocks(data.free_blocks) : []), [data]);
  const btn =
    'rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500';

  return (
    <section className={cn('space-y-4', className)} aria-labelledby="cal-util-title" aria-busy={loading}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="cal-util-title" className="text-lg font-semibold text-gray-900 dark:text-gray-50">
            Calendar utilization
          </h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {shortDate(range.start)} – {shortDate(range.end)}
            {isMock ? ' · sample data (API unavailable)' : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Date range" className="flex gap-1">
            {PRESETS.map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={days === n}
                onClick={() => pickPreset(n)}
                className={cn(
                  btn,
                  days === n
                    ? 'border-indigo-600 bg-indigo-600 text-white'
                    : 'border-gray-300 text-gray-700 hover:bg-gray-100 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800',
                )}
              >
                {n}d
              </button>
            ))}
          </div>
          <label className="sr-only" htmlFor="cal-util-start">Start date</label>
          <input
            id="cal-util-start"
            type="date"
            value={range.start}
            max={range.end}
            onChange={(e) => onCustom('start', e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-900"
          />
          <label className="sr-only" htmlFor="cal-util-end">End date</label>
          <input
            id="cal-util-end"
            type="date"
            value={range.end}
            min={range.start}
            onChange={(e) => onCustom('end', e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-900"
          />
          <button type="button" onClick={exportCsv} disabled={!data} className={cn(btn, 'border-gray-300 text-gray-700 hover:bg-gray-100 disabled:opacity-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800')}>
            Export CSV
          </button>
          <button type="button" onClick={exportJson} disabled={!data} className={cn(btn, 'border-gray-300 text-gray-700 hover:bg-gray-100 disabled:opacity-50 dark:border-gray-700 dark:text-gray-200 dark:hover:bg-gray-800')}>
            Export JSON
          </button>
        </div>
      </header>

      {!data ? (
        <div className="h-64 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" role="status" aria-label="Loading calendar utilization" />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Utilization" value={`${data.utilization_pct}%`} hint={`of ${formatHour(data.work_start_hour)}–${formatHour(data.work_end_hour)} weekdays`} />
            <Stat label="Scheduled" value={`${data.total_scheduled_hours}h`} hint={`${data.avg_daily_hours}h per day`} />
            <Stat label="Meeting density" value={`${data.meeting_density}/h`} hint="events per working hour" />
            <Stat
              label="Busiest"
              value={data.busiest_day ? shortDate(data.busiest_day) : '—'}
              hint={data.busiest_hour !== null ? `peak hour ${formatHour(data.busiest_hour)}` : 'no events'}
            />
          </dl>

          {data.total_scheduled_hours === 0 ? (
            <p className="rounded-xl border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500 dark:border-gray-700">
              No events in this range. Your calendar is wide open.
            </p>
          ) : null}

          <div className="grid gap-4 lg:grid-cols-2">
            <article className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
              <h3 className="mb-3 text-sm font-semibold text-gray-900 dark:text-gray-50">Busy hours</h3>
              <Heatmap data={data} />
            </article>
            <article className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
              <h3 className="mb-3 text-sm font-semibold text-gray-900 dark:text-gray-50">Meeting load per week</h3>
              <WeeklyTrend data={data} />
            </article>
          </div>

          <article className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900">
            <h3 className="mb-1 text-sm font-semibold text-gray-900 dark:text-gray-50">Longest free blocks</h3>
            <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
              {totalFreeHours(data.free_blocks)}h of open working time in this range
            </p>
            {free.length === 0 ? (
              <p className="text-sm text-gray-500">No free blocks of 30+ minutes.</p>
            ) : (
              <ul className="divide-y divide-gray-100 dark:divide-gray-800">
                {free.map((f) => (
                  <li key={`${f.date}-${f.start_hour}`} className="flex items-center justify-between py-2 text-sm">
                    <span className="text-gray-800 dark:text-gray-100">{shortDate(f.date)}</span>
                    <span className="text-gray-500 dark:text-gray-400">
                      {formatHour(f.start_hour)} – {formatHour(f.end_hour)}
                    </span>
                    <span className="font-medium text-emerald-700 dark:text-emerald-400">{Math.round(f.minutes / 6) / 10}h</span>
                  </li>
                ))}
              </ul>
            )}
          </article>
        </>
      )}
    </section>
  );
}

export default CalendarUtilizationChart;
