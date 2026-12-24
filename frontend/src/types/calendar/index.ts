export type CalendarKind = 'personal' | 'work' | 'shared';
export type Frequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

export interface RecurrenceRule {
  freq: Frequency;
  interval: number;
  byday?: string[];
  count?: number | null;
  until?: string | null;
}

export interface CalendarEvent {
  id: string;
  title: string;
  description?: string | null;
  location?: string | null;
  calendar: CalendarKind;
  start_time: string;
  end_time: string;
  all_day: boolean;
  timezone?: string | null;
  recurrence_rule?: string | null;
  is_recurring?: boolean;
  series_id?: string | null;
  occurrence_start?: string | null;
  has_conflict?: boolean;
}

export interface EventInput {
  title: string;
  description?: string | null;
  location?: string | null;
  calendar?: CalendarKind;
  start_time: string;
  end_time: string;
  all_day?: boolean;
  timezone?: string | null;
  recurrence_rule?: string | null;
}

export interface EventRange {
  start: string;
  end: string;
}

export interface ConflictInfo {
  event_id: string;
  title: string;
  start_time: string;
  end_time: string;
}

export const CALENDAR_COLORS: Record<CalendarKind, string> = {
  personal: '#6366f1',
  work: '#0ea5e9',
  shared: '#f59e0b',
};
