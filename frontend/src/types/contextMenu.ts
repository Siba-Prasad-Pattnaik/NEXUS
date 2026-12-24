import type { ComponentType } from 'react';

export type UserRole = 'owner' | 'admin' | 'editor' | 'viewer';
export type Permission = 'read' | 'create' | 'update' | 'delete' | 'share';
export type EntityType = 'event' | 'task' | 'project' | 'habit' | 'note';

export interface MenuPosition {
  x: number;
  y: number;
}

export interface MenuTarget {
  type: EntityType;
  id: string;
  label?: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  data?: Record<string, any>;
}

export type MenuActionHandler = (target: MenuTarget) => void | Promise<void>;
export type MenuActions = Partial<Record<string, MenuActionHandler>>;

export interface MenuItemDef {
  id: string;
  label: string | ((target: MenuTarget) => string);
  icon?: ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>;
  shortcut?: string;
  permission?: Permission;
  danger?: boolean;
  separatorBefore?: boolean;
  order?: number;
  visible?: (target: MenuTarget) => boolean;
  disabled?: (target: MenuTarget) => boolean;
}

export interface ResolvedMenuItem {
  id: string;
  label: string;
  icon?: MenuItemDef['icon'];
  shortcut?: string;
  danger: boolean;
  disabled: boolean;
  separatorBefore: boolean;
  onSelect: () => void | Promise<void>;
}
