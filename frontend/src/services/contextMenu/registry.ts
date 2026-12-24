import {
  Archive,
  CalendarClock,
  CheckCircle2,
  Copy,
  ExternalLink,
  Flame,
  Pencil,
  Share2,
  Trash2,
} from 'lucide-react';
import type {
  EntityType,
  MenuActions,
  MenuItemDef,
  MenuTarget,
  ResolvedMenuItem,
  UserRole,
} from '../../types/contextMenu';
import { hasPermission } from './permissions';

const open: MenuItemDef = { id: 'open', label: 'Open', icon: ExternalLink, shortcut: 'Enter', permission: 'read', order: 0 };
const edit: MenuItemDef = { id: 'edit', label: 'Edit', icon: Pencil, shortcut: 'E', permission: 'update', order: 10 };
const duplicate: MenuItemDef = { id: 'duplicate', label: 'Duplicate', icon: Copy, shortcut: 'D', permission: 'create', order: 20 };
const share: MenuItemDef = { id: 'share', label: 'Share', icon: Share2, shortcut: 'S', permission: 'share', order: 30 };
const del: MenuItemDef = {
  id: 'delete',
  label: (t) => (t.label ? `Delete “${t.label}”` : 'Delete'),
  icon: Trash2,
  shortcut: 'Delete',
  permission: 'delete',
  danger: true,
  separatorBefore: true,
  order: 100,
};

export const DEFAULT_MENU_DEFS: Record<EntityType, MenuItemDef[]> = {
  event: [open, edit, duplicate, share, del],
  task: [
    open,
    {
      id: 'toggleComplete',
      label: (t) => (t.data?.completed ? 'Mark as incomplete' : 'Mark as complete'),
      icon: CheckCircle2,
      shortcut: 'C',
      permission: 'update',
      order: 5,
    },
    edit,
    { id: 'schedule', label: 'Schedule on calendar', icon: CalendarClock, shortcut: 'T', permission: 'update', order: 15 },
    duplicate,
    del,
  ],
  project: [
    open,
    edit,
    share,
    {
      id: 'archive',
      label: (t) => (t.data?.archived ? 'Unarchive project' : 'Archive project'),
      icon: Archive,
      shortcut: 'A',
      permission: 'update',
      order: 40,
    },
    del,
  ],
  habit: [
    open,
    { id: 'checkIn', label: 'Mark done today', icon: Flame, shortcut: 'C', permission: 'update', order: 5 },
    edit,
    del,
  ],
  note: [open, edit, duplicate, share, del],
};

export class ContextMenuRegistry {
  private defs = new Map<EntityType, MenuItemDef[]>();

  constructor(initial: Partial<Record<EntityType, MenuItemDef[]>> = DEFAULT_MENU_DEFS) {
    (Object.keys(initial) as EntityType[]).forEach((k) => this.defs.set(k, [...(initial[k] ?? [])]));
  }

  /** Register (or replace by id) items for an entity type. Returns an unregister function. */
  register(type: EntityType, items: MenuItemDef[]): () => void {
    const list = this.defs.get(type) ?? [];
    const ids = new Set(items.map((i) => i.id));
    this.defs.set(type, [...list.filter((d) => !ids.has(d.id)), ...items]);
    return () => {
      this.defs.set(type, (this.defs.get(type) ?? []).filter((d) => !ids.has(d.id)));
    };
  }

  getDefinitions(type: EntityType): MenuItemDef[] {
    return [...(this.defs.get(type) ?? [])];
  }

  /**
   * Build the concrete menu: filter by visibility + role permission, hide items the surface
   * has no handler for, sort by order, and bind handlers.
   */
  resolve(target: MenuTarget, role: UserRole | undefined | null, actions: MenuActions): ResolvedMenuItem[] {
    const defs = this.getDefinitions(target.type)
      .map((d, idx) => ({ d, idx }))
      .sort((a, b) => (a.d.order ?? 50) - (b.d.order ?? 50) || a.idx - b.idx);
    const out: ResolvedMenuItem[] = [];
    for (const { d } of defs) {
      const handler = actions[d.id];
      if (!handler) continue;
      if (!hasPermission(role, d.permission)) continue;
      if (d.visible && !d.visible(target)) continue;
      out.push({
        id: d.id,
        label: typeof d.label === 'function' ? d.label(target) : d.label,
        icon: d.icon,
        shortcut: d.shortcut,
        danger: !!d.danger,
        disabled: d.disabled ? d.disabled(target) : false,
        separatorBefore: !!d.separatorBefore,
        onSelect: () => handler(target),
      });
    }
    // A separator is meaningless on the first item.
    if (out.length) out[0] = { ...out[0], separatorBefore: false };
    return out;
  }
}

export const contextMenuRegistry = new ContextMenuRegistry();
