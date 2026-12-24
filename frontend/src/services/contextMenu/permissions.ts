import type { Permission, UserRole } from '../../types/contextMenu';

const ALL: Permission[] = ['read', 'create', 'update', 'delete', 'share'];

export const ROLE_PERMISSIONS: Record<UserRole, ReadonlyArray<Permission>> = {
  owner: ALL,
  admin: ALL,
  editor: ['read', 'create', 'update', 'delete'],
  viewer: ['read'],
};

/** Resolve whether a role may perform the permission. Unknown/missing role falls back to viewer. */
export function hasPermission(role: UserRole | undefined | null, permission: Permission | undefined): boolean {
  if (!permission) return true;
  const perms = ROLE_PERMISSIONS[role ?? 'viewer'] ?? ROLE_PERMISSIONS.viewer;
  return perms.includes(permission);
}
