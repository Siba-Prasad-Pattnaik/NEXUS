import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { useYearEvents } from '../../hooks/useYearEvents';
import { CALENDAR_COLORS } from '../../types/calendar';
import type { CalendarKind } from '../../types/calendar';
import { cn } from '../../utils/cn';
import {
  MONTH_NAMES,
  addDays,
  addMonths,
  buildMonthGrid,
  buildYearIndex,
  densityLevel,
  formatLongDate,
  isValidDateKey,
  parseDateKey,
  summarizeYear,
  toDateKey,
  weekdayLabels,
} from '../../utils/yearView';
import type { DayAggregate, DensityLevel } from '../../utils/yearView';
import { EventDayList } from './EventDayList';

export interface YearViewProps {
  year: number;
  onYearChange: (year: number) => void;
  /** Zoom into a month (0-based month index). */
  onOpenMonth?: (year: number, month: number) => void;
  selectedDate?: string | null;
  onSelectDate?: (key: string | null) => void;
  weekStartsOn?: 0 | 1;
  className?: string;
}

const CALENDARS: CalendarKind[] = ['personal', 'work', 'shared'];

export const DENSITY_CLASS: Record<DensityLevel, string> = {
  0: 'text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800',
  1: 'bg-indigo-100 text-indigo-950 hover:bg-indigo-200 dark:bg-indigo-950 dark:text-indigo-100',
  2: 'bg-indigo-300 text-indigo-950 hover:bg-indigo-400 dark:bg-indigo-800 dark:text-white',
  3: 'bg-indigo-600 text-white hover:bg-indigo-700 dark:bg-indigo-600',
  4: 'bg-indigo-800 text-white hover:bg-indigo-900 dark:bg-indigo-400 dark:text-indigo-950',
};

interface MonthTileProps {
  year: number;
  month: number;
  weekStartsOn: 0 | 1;
  index: Map<string, DayAggregate>;
  monthCount: number;
  todayKey: string;
  selectedKey: string | null;
  focusKey: string;
  isCurrentMonth: boolean;
  onOpenMonth: (month: number) => void;
  onSelect: (key: string) => void;
  onKeyNav: (e: KeyboardEvent<HTMLButtonElement>, key: string) => void;
  registerDay: (key: string, el: HTMLButtonElement | null) => void;
}

const MonthTile = memo(function MonthTile(p: MonthTileProps) {
  const grid = useMemo(() => buildMonthGrid(p.year, p.month, p.weekStartsOn), [p.year, p.month, p.weekStartsOn]);
  const labels = useMemo(() => weekdayLabels(p.weekStartsOn), [p.weekStartsOn]);
  const name = MONTH_NAMES[p.month];
  return (
    <article
      aria-labelledby={`yv-month-${p.month}`}
      data-testid={`year-month-${p.month}`}
      className={cn(
        'rounded-xl border bg-white p-3 shadow-sm transition-shadow hover:shadow-md dark:bg-neutral-900',
        p.isCurrentMonth
          ? 'border-indigo-500 ring-1 ring-indigo-500/40'
          : 'border-neutral-200 dark:border-neutral-800',
      )}
    >
      <h3 id={`yv-month-${p.month}`} className="mb-2 flex items-center justify-between">
        <button
          type="button"
          onClick={() => p.onOpenMonth(p.month)}
          aria-label={`Open ${name} ${p.year} month view, ${p.monthCount} event${p.monthCount === 1 ? '' : 's'}`}
          className={cn(
            'rounded-md px-1.5 py-0.5 text-sm font-semibold hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:hover:bg-neutral-800',
            p.isCurrentMonth ? 'text-indigo-700 dark:text-indigo-300' : 'text-neutral-900 dark:text-neutral-100',
          )}
        >
          {name}
        </button>
        <span className="text-xs tabular-nums text-neutral-600 dark:text-neutral-400" aria-hidden="true">
          {p.monthCount > 0 ? p.monthCount : ''}
        </span>
      </h3>
      <div role="grid" aria-label={`${name} ${p.year}`} className="text-center text-xs">
        <div role="row" className="mb-1 grid grid-cols-7">
          {labels.map((l, i) => (
            <span
              key={i}
              role="columnheader"
              aria-label={l.long}
              className="text-[10px] font-medium uppercase text-neutral-600 dark:text-neutral-400"
            >
              {l.short}
            </span>
          ))}
        </div>
        {grid.map((row, r) => (
          <div role="row" key={r} className="grid grid-cols-7 gap-0.5">
            {row.map((cell, c) => {
              if (!cell) return <span key={c} role="gridcell" aria-hidden="true" className="h-7" />;
              const agg = p.index.get(cell.key);
              const count = agg?.count ?? 0;
              const level = densityLevel(count);
              const isToday = cell.key === p.todayKey;
              const isSelected = cell.key === p.selectedKey;
              return (
                <span key={c} role="gridcell" aria-selected={isSelected}>
                  <button
                    type="button"
                    ref={(el) => p.registerDay(cell.key, el)}
                    tabIndex={cell.key === p.focusKey ? 0 : -1}
                    data-testid={`year-day-${cell.key}`}
                    data-level={level}
                    aria-label={`${formatLongDate(cell.key)}, ${count === 0 ? 'no events' : `${count} event${count === 1 ? '' : 's'}`}${isToday ? ', today' : ''}`}
                    aria-current={isToday ? 'date' : undefined}
                    aria-pressed={isSelected}
                    onClick={() => p.onSelect(cell.key)}
                    onKeyDown={(e) => p.onKeyNav(e, cell.key)}
                    className={cn(
                      'relative flex h-7 w-full items-center justify-center rounded-md tabular-nums transition-colors',
                      'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-1',
                      DENSITY_CLASS[level],
                      isToday && 'font-bold ring-2 ring-amber-500',
                      isSelected && 'outline outline-2 outline-offset-1 outline-neutral-900 dark:outline-white',
                    )}
                  >
                    {cell.day}
                  </button>
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </article>
  );
});

/** Year-at-a-glance: 12 mini calendars shaded by event density. */
export function YearView({
  year,
  onYearChange,
  onOpenMonth,
  selectedDate = null,
  onSelectDate,
  weekStartsOn = 0,
  className,
}: YearViewProps) {
  const { events, loading, error, refresh } = useYearEvents(year);
  const [visible, setVisible] = useState<Set<CalendarKind>>(() => new Set(CALENDARS));
  const [internalSelected, setInternalSelected] = useState<string | null>(null);
  const selected = onSelectDate ? selectedDate : internalSelected;
  const validSelected = isValidDateKey(selected) && parseDateKey(selected).getFullYear() === year ? selected : null;

  const today = new Date();
  const todayKey = toDateKey(today);
  const todayInYear = today.getFullYear() === year;

  const index = useMemo(() => buildYearIndex(events, year, visible), [events, year, visible]);
  const summary = useMemo(() => summarizeYear(index), [index]);

  // Roving tabindex: one focusable day for the whole year.
  const defaultFocus = validSelected ?? (todayInYear ? todayKey : toDateKey(new Date(year, 0, 1)));
  const [focusKey, setFocusKey] = useState<string>(defaultFocus);
  const effectiveFocus = parseDateKey(focusKey).getFullYear() === year ? focusKey : defaultFocus;
  const dayRefs = useRef(new Map<string, HTMLButtonElement>());
  const pendingFocus = useRef(false);
  const [announce, setAnnounce] = useState('');

  const registerDay = useCallback((key: string, el: HTMLButtonElement | null) => {
    if (el) dayRefs.current.set(key, el);
    else dayRefs.current.delete(key);
  }, []);

  useEffect(() => {
    if (pendingFocus.current) {
      pendingFocus.current = false;
      dayRefs.current.get(effectiveFocus)?.focus();
    }
  }, [effectiveFocus]);

  useEffect(() => {
    if (!loading) {
      setAnnounce(`${year}: ${summary.total} event${summary.total === 1 ? '' : 's'} across ${summary.activeDays} days`);
    }
  }, [loading, year, summary.total, summary.activeDays]);

  const select = useCallback(
    (key: string) => {
      setFocusKey(key);
      if (onSelectDate) onSelectDate(key === selectedDate ? null : key);
      else setInternalSelected((cur) => (cur === key ? null : key));
    },
    [onSelectDate, selectedDate],
  );

  const onKeyNav = useCallback(
    (e: KeyboardEvent<HTMLButtonElement>, key: string) => {
      const d = parseDateKey(key);
      let next: Date | null = null;
      switch (e.key) {
        case 'ArrowLeft': next = addDays(d, -1); break;
        case 'ArrowRight': next = addDays(d, 1); break;
        case 'ArrowUp': next = addDays(d, -7); break;
        case 'ArrowDown': next = addDays(d, 7); break;
        case 'PageUp': next = addMonths(d, -1); break;
        case 'PageDown': next = addMonths(d, 1); break;
        case 'Home': next = new Date(d.getFullYear(), d.getMonth(), 1); break;
        case 'End': next = new Date(d.getFullYear(), d.getMonth() + 1, 0); break;
        case 'Enter':
          if (e.shiftKey) {
            e.preventDefault();
            onOpenMonth?.(d.getFullYear(), d.getMonth());
          }
          return;
        default: return;
      }
      e.preventDefault();
      if (next.getFullYear() !== year) {
        // Crossing a year boundary: navigate and keep the cursor on the new date.
        setFocusKey(toDateKey(next));
        pendingFocus.current = true;
        onYearChange(next.getFullYear());
        return;
      }
      pendingFocus.current = true;
      setFocusKey(toDateKey(next));
    },
    [onOpenMonth, onYearChange, year],
  );

  const toggleCalendar = (k: CalendarKind) =>
    setVisible((cur) => {
      const next = new Set(cur);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  const openMonth = useCallback((m: number) => onOpenMonth?.(year, m), [onOpenMonth, year]);
  const currentMonth = todayInYear ? today.getMonth() : -1;

  const btn =
    'rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-sm font-medium text-neutral-800 hover:bg-neutral-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100 dark:hover:bg-neutral-800';

  return (
    <section aria-label={`Year view ${year}`} data-testid="year-view" className={cn('space-y-4', className)}>
      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2" role="group" aria-label="Year navigation">
          <button type="button" className={btn} onClick={() => onYearChange(year - 1)} aria-label={`Previous year, ${year - 1}`}>
            &lsaquo;
          </button>
          <h2 className="min-w-[4.5rem] text-center text-2xl font-semibold tabular-nums text-neutral-900 dark:text-neutral-50">
            {year}
          </h2>
          <button type="button" className={btn} onClick={() => onYearChange(year + 1)} aria-label={`Next year, ${year + 1}`}>
            &rsaquo;
          </button>
          <button
            type="button"
            className={btn}
            onClick={() => {
              const y = new Date().getFullYear();
              setFocusKey(toDateKey(new Date()));
              onYearChange(y);
            }}
          >
            Today
          </button>
        </div>

        <label className="flex items-center gap-2 text-sm text-neutral-700 dark:text-neutral-300">
          <span>Jump to</span>
          <select
            aria-label="Jump to month"
            value=""
            onChange={(e) => {
              if (e.target.value !== '') openMonth(Number(e.target.value));
            }}
            className="rounded-lg border border-neutral-300 bg-white px-2 py-1.5 text-sm text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"
          >
            <option value="">Month&hellip;</option>
            {MONTH_NAMES.map((m, i) => (
              <option key={m} value={i}>
                {m}
              </option>
            ))}
          </select>
        </label>

        <div className="ml-auto flex flex-wrap items-center gap-2" role="group" aria-label="Calendar filters">
          {CALENDARS.map((k) => {
            const on = visible.has(k);
            return (
              <button
                key={k}
                type="button"
                aria-pressed={on}
                onClick={() => toggleCalendar(k)}
                data-testid={`year-filter-${k}`}
                className={cn(
                  'flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium capitalize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
                  on
                    ? 'border-neutral-400 bg-white text-neutral-900 dark:border-neutral-500 dark:bg-neutral-900 dark:text-neutral-100'
                    : 'border-neutral-200 bg-neutral-100 text-neutral-500 line-through dark:border-neutral-800 dark:bg-neutral-800 dark:text-neutral-400',
                )}
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: CALENDAR_COLORS[k] }} aria-hidden="true" />
                {k}
              </button>
            );
          })}
        </div>
      </div>

      {/* Summary + legend */}
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-neutral-700 dark:text-neutral-300" data-testid="year-summary">
        <span>
          <strong className="tabular-nums text-neutral-900 dark:text-neutral-50">{summary.total}</strong> events
        </span>
        <span>
          <strong className="tabular-nums text-neutral-900 dark:text-neutral-50">{summary.activeDays}</strong> active days
        </span>
        {summary.busiestMonth && (
          <span>
            Busiest month: <strong>{MONTH_NAMES[summary.busiestMonth.month]}</strong> ({summary.busiestMonth.count})
          </span>
        )}
        {summary.busiestDay && (
          <span>
            Busiest day: <strong>{formatLongDate(summary.busiestDay.key).replace(/, \d{4}$/, '')}</strong> ({summary.busiestDay.count})
          </span>
        )}
        <span className="ml-auto flex items-center gap-1.5 text-xs" aria-label="Density legend">
          Less
          {([0, 1, 2, 3, 4] as DensityLevel[]).map((l) => (
            <span
              key={l}
              aria-hidden="true"
              className={cn('h-4 w-4 rounded border border-neutral-200 dark:border-neutral-700', l === 0 ? 'bg-white dark:bg-neutral-900' : DENSITY_CLASS[l])}
            />
          ))}
          More
        </span>
      </div>

      {error && (
        <div role="alert" className="flex items-center justify-between rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900 dark:border-red-900 dark:bg-red-950 dark:text-red-100">
          <span>Couldn&rsquo;t load events: {error}</span>
          <button type="button" onClick={refresh} className="font-medium underline">
            Retry
          </button>
        </div>
      )}

      <p className="sr-only" role="status" aria-live="polite">
        {announce}
      </p>

      <div className="grid gap-4 xl:grid-cols-[1fr_20rem]">
        <div
          aria-busy={loading}
          data-testid="year-grid"
          className={cn(
            'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 transition-opacity',
            loading && 'opacity-60',
          )}
        >
          {Array.from({ length: 12 }, (_, m) => (
            <MonthTile
              key={m}
              year={year}
              month={m}
              weekStartsOn={weekStartsOn}
              index={index}
              monthCount={summary.monthCounts[m] ?? 0}
              todayKey={todayKey}
              selectedKey={validSelected}
              focusKey={effectiveFocus}
              isCurrentMonth={m === currentMonth}
              onOpenMonth={openMonth}
              onSelect={select}
              onKeyNav={onKeyNav}
              registerDay={registerDay}
            />
          ))}
        </div>

        <aside aria-label="Selected day" className="xl:sticky xl:top-4 xl:self-start">
          {validSelected ? (
            <EventDayList
              dateKey={validSelected}
              aggregate={index.get(validSelected)}
              onClose={() => (onSelectDate ? onSelectDate(null) : setInternalSelected(null))}
            />
          ) : (
            <p className="rounded-xl border border-dashed border-neutral-300 p-4 text-sm text-neutral-600 dark:border-neutral-700 dark:text-neutral-400">
              Select a day to see its events. Use arrow keys to move, PageUp/PageDown to change month, and Shift+Enter to open a month.
            </p>
          )}
        </aside>
      </div>
    </section>
  );
}

export default YearView;
