import type { LucideIcon } from 'lucide-react';

export type Theme = 'light' | 'dark';

export interface NavItem {
  key: string;
  label: string;
  to: string;
  /** Path prefix used to determine the active state. */
  match: string;
  icon: LucideIcon;
}

export type QuickCreateKind = 'task' | 'event' | 'project' | 'habit' | 'note';
