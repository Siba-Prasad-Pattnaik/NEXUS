import type { ProjectCardProps, ProjectSummary } from './ProjectCard';
import { ProjectCard } from './ProjectCard';

export interface ProjectBoardProps extends Omit<ProjectCardProps, 'project' | 'className'> {
  projects: ProjectSummary[];
}

/** Grid board of project cards; every card exposes the contextual menu. */
export function ProjectBoard({ projects, ...handlers }: ProjectBoardProps) {
  if (projects.length === 0) {
    return <p className="text-sm text-neutral-500">No projects yet.</p>;
  }
  return (
    <section aria-label="Projects" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {projects.map((p) => (
        <ProjectCard key={p.id} project={p} {...handlers} />
      ))}
    </section>
  );
}

export default ProjectBoard;
