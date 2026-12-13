// Staff roles and permissions (Q1 default: the admin panel's 5 roles and its permission map, helpers.ts PERM).
// A staff member can hold several roles; effective permissions are the union. Shared by the API (policies)
// and the admin panel (what to show), but only the API enforces them.

export const STAFF_ROLES = ['SUPER_ADMIN', 'ADMIN', 'REVIEWER', 'LEAD_MANAGER', 'SUPPORT'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  SUPER_ADMIN: 'Super admin',
  ADMIN: 'Admin',
  REVIEWER: 'Reviewer',
  LEAD_MANAGER: 'Lead manager',
  SUPPORT: 'Support',
};

export const PERMISSIONS = {
  view: ['SUPER_ADMIN', 'ADMIN', 'REVIEWER', 'LEAD_MANAGER', 'SUPPORT'],
  review: ['SUPER_ADMIN', 'ADMIN', 'REVIEWER', 'SUPPORT'],
  decide: ['SUPER_ADMIN', 'ADMIN', 'REVIEWER'],
  leads: ['SUPER_ADMIN', 'ADMIN', 'LEAD_MANAGER', 'SUPPORT'],
  leadsW: ['SUPER_ADMIN', 'ADMIN', 'LEAD_MANAGER'],
  safety: ['SUPER_ADMIN', 'ADMIN', 'REVIEWER'],
  privacy: ['SUPER_ADMIN', 'ADMIN'],
  admin: ['SUPER_ADMIN', 'ADMIN'],
  export: ['SUPER_ADMIN', 'ADMIN'],
  super: ['SUPER_ADMIN'],
} as const satisfies Record<string, readonly StaffRole[]>;
export type Permission = keyof typeof PERMISSIONS;

export const hasPermission = (roles: readonly StaffRole[], p: Permission): boolean =>
  roles.some((r) => (PERMISSIONS[p] as readonly StaffRole[]).includes(r));
