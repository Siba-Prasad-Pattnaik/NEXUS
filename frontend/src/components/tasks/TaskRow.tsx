import { useMemo } from 'react';
import type { MenuActions, MenuTarget } from '../../types/contextMenu';
import { useEntityContextMenu } from '../../hooks/useContextMenu';
import { cn } from '../../utils/cn';

export interface TaskSummary {
  id: string;
  title: string;
  completed: boolean;
}

export interface TaskRowProps {
  task: TaskSummary;
  onOpen?: (t: TaskSummary) => void;
  onToggleComplete?: (t: TaskSummary) => void;
  onSchedule?: (t: TaskSummary) => void;
  onEdit?: (t: TaskSummary) => void;
  onDuplicate?: (t: TaskSummary) => void;
  onDelete?: (t: TaskSummary) => void;
  className?: string;
}

/** Task list row with a contextual menu. */
export function TaskRow({ task, onOpen, onToggleComplete, onSchedule, onEdit, onDuplicate, onDelete, className }: TaskRowProps) {
  const target = useMemo<MenuTarget>(
    () => ({ type: 'task', id: task.id, label: task.title, data: { completed: task.completed } }),
    [task],
  );
  const actions = useMemo<MenuActions>(() => {
    const a: MenuActions = {};
    if (onOpen) a.open = () => onOpen(task);
    if (onToggleComplete) a['toggle-complete'] = () => onToggleComplete(task);
    if (onSchedule) a.schedule = () => onSchedule(task);
    if (onEdit) a.edit = () => onEdit(task);
    if (onDuplicate) a.duplicate = () => onDuplicate(task);
    if (onDelete) a.delete = () => onDelete(task);
    return a;
  }, [task, onOpen, onToggleComplete, onSchedule, onEdit, onDuplicate, onDelete]);
  const menuProps = useEntityContextMenu(target, actions);

  return (
    <li
      data-testid={`task-row-${task.id}`}
      tabIndex={0}
      className={cn(
        'flex items-center gap-3 rounded-lg px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500',
        className,
      )}
      {...menuProps}
    >
      <input
        type="checkbox"
        checked={task.completed}
        onChange={() => onToggleComplete?.(task)}
        aria-label={`Complete ${task.title}`}
      />
      <span className={cn('flex-1 truncate', task.completed && 'text-neutral-500 line-through')}>{task.title}</span>
    </li>
  );
}

export default TaskRow;
