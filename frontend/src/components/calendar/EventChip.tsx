import { useMemo } from 'react';
import type { MenuActions, MenuTarget } from '../../types/contextMenu';
import { useEntityContextMenu } from '../../hooks/useContextMenu';
import { cn } from '../../utils/cn';

export interface CalendarEventSummary {
  id: string;
  title: string;
  start: string;
  end?: string;
  color?: string;
}

export interface EventChipProps {
  event: CalendarEventSummary;
  onOpen?: (e: CalendarEventSummary) => void;
  onEdit?: (e: CalendarEventSummary) => void;
  onDuplicate?: (e: CalendarEventSummary) => void;
  onShare?: (e: CalendarEventSummary) => void;
  onDelete?: (e: CalendarEventSummary) => void;
  className?: string;
}

/** Calendar event chip with a contextual menu (right-click, Shift+F10, ContextMenu key). */
export function EventChip({ event, onOpen, onEdit, onDuplicate, onShare, onDelete, className }: EventChipProps) {
  const target = useMemo<MenuTarget>(
    () => ({ type: 'event', id: event.id, label: event.title, data: { ...event } }),
    [event],
  );
  const actions = useMemo<MenuActions>(() => {
    const a: MenuActions = {};
    if (onOpen) a.open = () => onOpen(event);
    if (onEdit) a.edit = () => onEdit(event);
    if (onDuplicate) a.duplicate = () => onDuplicate(event);
    if (onShare) a.share = () => onShare(event);
    if (onDelete) a.delete = () => onDelete(event);
    return a;
  }, [event, onOpen, onEdit, onDuplicate, onShare, onDelete]);
  const menuProps = useEntityContextMenu(target, actions);

  return (
    <button
      type="button"
      data-testid={`event-chip-${event.id}`}
      onClick={() => onOpen?.(event)}
      style={{ borderLeftColor: event.color ?? '#6366f1' }}
      className={cn(
        'block w-full truncate rounded-md border-l-4 bg-indigo-50 px-2 py-1 text-left text-xs text-neutral-900',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:bg-indigo-950/40 dark:text-neutral-100',
        className,
      )}
      {...menuProps}
    >
      {event.title}
    </button>
  );
}

export default EventChip;
