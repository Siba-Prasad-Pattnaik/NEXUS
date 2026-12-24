import { memo } from 'react';
import { CALENDAR_COLORS } from '../../types/calendar';
import { cn } from '../../utils/cn';
import { formatDuration, formatLongDate, formatTimeRange, occurrenceMinutes } from '../../utils/yearView';
import type { DayAggregate } from '../../utils/yearView';

export interface EventDayListProps {
  dateKey: string;
  aggregate?: DayAggregate;
  onClose?: () => void;
  className?: string;
}

/** Lists the events of a single day (used by the year & month views). */
export const EventDayList = memo(function EventDayList({ dateKey, aggregate, onClose, className }: EventDayListProps) {
  const items = aggregate?.occurrences ?? [];
  return (
    <section
      aria-label={`Events on ${formatLongDate(dateKey)}`}
      data-testid="event-day-list"
      className={cn(
        'rounded-xl border border-neutral-200 bg-white p-4 shadow-sm dark:border-neutral-800 dark:bg-neutral-900',
        className,
      )}
    >
      <header className="mb-3 flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">{formatLongDate(dateKey)}</h3>
          <p className="text-xs text-neutral-600 dark:text-neutral-400" aria-live="polite">
            {items.length === 0 ? 'No events' : `${items.length} event${items.length === 1 ? '' : 's'}`}
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Clear selected day"
            className="rounded-md px-2 py-1 text-xs text-neutral-600 hover:bg-neutral-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            Clear
          </button>
        )}
      </header>
      {items.length === 0 ? (
        <p className="rounded-lg bg-neutral-50 px-3 py-6 text-center text-sm text-neutral-600 dark:bg-neutral-800/50 dark:text-neutral-400">
          Nothing scheduled — a free day.
        </p>
      ) : (
        <ul className="space-y-2">
          {items.map((o) => (
            <li
              key={o.id}
              className="flex items-start gap-3 rounded-lg border-l-4 bg-neutral-50 px-3 py-2 dark:bg-neutral-800/60"
              style={{ borderLeftColor: CALENDAR_COLORS[o.event.calendar] }}
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-neutral-900 dark:text-neutral-100">{o.event.title}</p>
                <p className="text-xs text-neutral-600 dark:text-neutral-400">
                  {formatTimeRange(o)}
                  {!o.event.all_day && ` · ${formatDuration(occurrenceMinutes(o))}`}
                  {o.event.location ? ` · ${o.event.location}` : ''}
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[11px] capitalize text-neutral-700 ring-1 ring-neutral-200 dark:bg-neutral-900 dark:text-neutral-300 dark:ring-neutral-700">
                {o.event.calendar}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
});

export default EventDayList;
