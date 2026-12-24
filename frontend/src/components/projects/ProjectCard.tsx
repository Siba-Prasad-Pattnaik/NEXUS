// Placeholder stub for 0a8baac4-52ca-4228-99b6-075779d11e9d_TASK-16 (full card UI lands in that task)
import { useMemo } from 'react';
import type { MenuActions, MenuTarget } from '../../types/contextMenu';
import { useEntityContextMenu } from '../../hooks/useContextMenu';
import { cn } from '../../utils/cn';

export interface ProjectSummary {
  id: string;
  name: string;
  color?: string;
  archived?: boolean;
  progress?: number;
}

type Handler = (project: ProjectSummary) => void;
export interface ProjectCardProps {
  project: ProjectSummary;
  className?: string;
  onOpen?: Handler;
  onEdit?: Handler;
  onAddTask?: Handler;
  onShare?: Handler;
  onArchive?: Handler;
  onDelete?: Handler;
}

export function ProjectCard({ project, className, onOpen, onEdit, onAddTask, onShare, onArchive, onDelete }: ProjectCardProps) {
  const target = useMemo<MenuTarget>(
    () => ({ type: 'project', id: project.id, label: project.name, data: { archived: !!project.archived } }),
    [project],
  );
  const actions: MenuActions = {};
  const bind = (id: string, fn?: Handler) => {
    if (fn) actions[id] = () => fn(project);
  };
  bind('open', onOpen); bind('edit', onEdit); bind('add-task', onAddTask);
  bind('share', onShare); bind('archive', onArchive); bind('delete', onDelete);
  const menuProps = useEntityContextMenu(target, actions);
  return (
    <article tabIndex={0} aria-label={project.name} {...menuProps}
      className={cn('rounded-xl border border-neutral-200 bg-white p-4 outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-neutral-700 dark:bg-neutral-900', className)}>
      <h3 className="truncate font-medium">{project.name}</h3>
      <p className="text-xs text-neutral-500">{Math.round(project.progress ?? 0)}% complete</p>
    </article>
  );
}

export default ProjectCard;
