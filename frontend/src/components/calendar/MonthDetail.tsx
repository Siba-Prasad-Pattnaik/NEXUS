import { useMemo, useState } from 'react';
import { useYearEvents } from '../../hooks/useYearEvents';
import { CALENDAR_COLORS } from '../../types/calendar';
import { cn } from '../../utils/cn';
import {
  MONTH_NAMES,
  buildMonthGrid,
  buildYearIndex,
  formatLongDate,
  toDateKey,
  weekdayLabels,
} from '../../utils/yearView';
import { EventDayList } from './EventDayList';

export interface MonthDetailProps {
  year: number;
  month: number;
  onNavigate: (year: number, month: number) => void;
  onBackToYear: () => void;
  weekStartsOn?: 0 | 1;
  className?: string;
}

/** Zoomed-in month grid reached from the year view. */
export function MonthDetail({ year, month, onNavigate, onBackToYear, weekStartsOn = 0, className }: MonthDetailProps) {
  const { events, loading, error, refresh } = useYearEvents(year);
  const index = useMemo(() => buildYearIndex(events, year), [events, year]);
  const grid = useMemo(() => buildMonthGrid(year, month, weekStartsOn), [year, month, weekStartsOn]);
  const labels = useMemo(() => weekdayLabels(weekStartsOn), [weekStartsOn]);
  const [selected, setSelected] = useState<string | null>(null);
  const todayKey = toDateKey(new Date());

  const go = (delta: number) => {
    const d = new Date(year, month + delta, 1);
    setSelected(null);
    onNavigate(d.getFullYear(), d.getMonth());
  };
  const btn =
    'rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium text-neutral-800 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100';

  return (
    <section aria-label={`${MONTH_NAMES[month]} ${year}`} data-testid="month-detail" className={cn('space-y-4', className)}>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={btn} onClick={onBackToYear}>
          &larr; {year}
        </button>
        <button type="button" className={btn} onClick={() => go(-1)} aria-label="Previous month">
          &lsaquo;
        </button>
        <h2 className="min-w-[10rem] text-center text-2xl font-semibold text-neutral-900 dark:text-neutral-50">
          {MONTH_NAMES[month]} {year}
        </h2>
        <button type="button" className={btn} onClick={() => go(1)} aria-label="Next month">
          &rsaquo;
        </button>
      </div>
      {error && (
        <div role="alert" className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
          Couldn&rsquo;t load events: {error}{' '}
          <button type="button" onClick={refresh} className="font-medium underline">
            Retry
          </button>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div role="grid" aria-label={`${MONTH_NAMES[month]} ${year}`} aria-busy={loading} className="overflow-x-auto">
          <div className="min-w-[34rem]">
            <div role="row" className="grid grid-cols-7 border-b border-neutral-200 dark:border-neutral-800">
              {labels.map((l) => (
                <span key={l.long} role="columnheader" className="px-2 py-1 text-xs font-medium text-neutral-600 dark:text-neutral-400">
                  {l.long.slice(0, 3)}
                </span>
              ))}
            </div>
            {grid.map((row, r) => (
              <div role="row" key={r} className="grid grid-cols-7">
                {row.map((cell, c) => {
                  if (!cell) return <span key={c} role="gridcell" aria-hidden="true" className="min-h-[5.5rem] border border-neutral-100 dark:border-neutral-900" />;
                  const agg = index.get(cell.key);
                  const shown = agg?.occurrences.slice(0, 3) ?? [];
                  const more = (agg?.count ?? 0) - shown.length;
                  const isSel = selected === cell.key;
                  return (
                    <span key={c} role="gridcell" aria-selected={isSel} className="block">
                      <button
                        type="button"
                        data-testid={`month-day-${cell.key}`}
                        aria-label={`${formatLongDate(cell.key)}, ${agg?.count ?? 0} events`}
                        aria-pressed={isSel}
                        onClick={() => setSelected((cur) => (cur === cell.key ? null : cell.key))}
                        className={cn(
                          'flex min-h-[5.5rem] w-full flex-col gap-0.5 border border-neutral-200 p-1 text-left text-xs hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500 dark:border-neutral-800 dark:hover:bg-neutral-800',
                          isSel && 'bg-indigo-50 dark:bg-indigo-950/40',
                        )}
                      >
                        <span className={cn('w-fit rounded-full px-1.5 tabular-nums', cell.key === todayKey ? 'bg-amber-500 font-bold text-neutral-900' : 'text-neutral-800 dark:text-neutral-200')}>
                          {cell.day}
                        </span>
                        {shown.map((o) => (
                          <span key={o.id} className="truncate rounded border-l-2 bg-neutral-100 px-1 text-[11px] text-neutral-900 dark:bg-neutral-800 dark:text-neutral-100" style={{ borderLeftColor: CALENDAR_COLORS[o.event.calendar] }}>
                            {o.event.title}
                          </span>
                        ))}
                        {more > 0 && <span className="text-[11px] text-neutral-600 dark:text-neutral-400">+{more} more</span>}
                      </button>
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        <aside aria-label="Selected day">
          {selected ? (
            <EventDayList dateKey={selected} aggregate={index.get(selected)} onClose={() => setSelected(null)} />
          ) : (
            <p className="rounded-xl border border-dashed border-neutral-300 p-4 text-sm text-neutral-600 dark:border-neutral-700 dark:text-neutral-400">
              Select a day to see its events.
            </p>
          )}
        </aside>
      </div>
    </section>
  );
}

export default MonthDetail;
