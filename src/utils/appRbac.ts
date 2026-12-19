/**
 * Which app modules a logged-in user may open. Mirrors the /admin sidebar
 * rules (apps/web Sidebar.tsx + HRM Role Permissions):
 *  - Admin / Owner / Hotel Admin: everything.
 *  - Role permissions (HRM → Roles & RBAC) decide the modules; the staff
 *    member's own "Assigned PMS Modules" (Edit Staff) replace the modules it
 *    offers.
 *  - Only the staff list → those modules. Nothing configured → a safe
 *    default for the role.
 */
import type { AdminModuleId } from '../types/pms';

type AnyRec = Record<string, any>;

/** RBAC module id → /admin sidebar tab ids (same as HRM_RBAC_MODULES on the web). */
const RBAC_MODULE_TABS: Array<{ id: string; tabs: string[]; legacyKey?: string }> = [
  { id: 'dashboard', tabs: ['dashboard'] },
  { id: 'frontDesk', tabs: ['frontDesk', 'todayBookings', 'bookingEngine', 'websiteBuilder', 'userList'], legacyKey: 'canManageBookings' },
  { id: 'calendar', tabs: ['calendar'], legacyKey: 'canManageBookings' },
  { id: 'rooms', tabs: ['rooms'], legacyKey: 'canManageRooms' },
  { id: 'housekeeping', tabs: ['housekeeping'], legacyKey: 'canManageRooms' },
  { id: 'pos', tabs: ['pos'] },
  { id: 'inventory', tabs: ['inventory'] },
  { id: 'invoice', tabs: ['invoice'], legacyKey: 'canManageBookings' },
  { id: 'reports', tabs: ['reports', 'dailyReport'], legacyKey: 'canViewReports' },
  { id: 'finance', tabs: ['finance', 'expenses', 'handover'], legacyKey: 'canManageExpenses' },
  { id: 'otaManager', tabs: ['otaManager'], legacyKey: 'canManageOta' },
  { id: 'staff', tabs: ['staff'], legacyKey: 'canManageStaff' },
  { id: 'leaves', tabs: ['staff'], legacyKey: 'canManageStaff' },
  { id: 'roles', tabs: ['staff'], legacyKey: 'canManageStaff' },
  { id: 'profile', tabs: ['profile', 'policies'], legacyKey: 'canManagePolicies' },
  { id: 'auditLogs', tabs: ['auditLogs'], legacyKey: 'canViewReports' },
];

/** Modules the staff "Assigned PMS Modules" list can switch on/off (web PMS_MODULES_CATALOG). */
const STAFF_CHOOSABLE = new Set([
  'dashboard', 'frontDesk', 'invoice', 'rooms', 'housekeeping', 'pos', 'inventory', 'finance', 'staff', 'auditLogs',
]);

const FULL_ACCESS_ROLES = new Set(['admin', 'owner', 'superadmin', 'hoteladmin', 'hotel admin']);

function defaultTabsForRole(role: string): string[] {
  const r = role.toLowerCase();
  if (r.includes('manager')) return Array.from(STAFF_CHOOSABLE);
  if (r.includes('account') || r.includes('cashier')) return ['dashboard', 'frontDesk', 'invoice', 'pos', 'inventory', 'finance'];
  if (r.includes('housekeep') || r.includes('maintenance') || r.includes('clean')) return ['rooms', 'housekeeping', 'inventory'];
  if (r.includes('kitchen') || r.includes('chef') || r.includes('waiter') || r.includes('restaurant')) return ['pos', 'inventory'];
  if (r.includes('security')) return ['frontDesk', 'rooms'];
  return ['dashboard', 'frontDesk', 'invoice', 'rooms', 'housekeeping', 'pos'];
}

function tabsFromRolePermission(rp: AnyRec): string[] {
  const roleLower = String(rp.roleName || '').toLowerCase();
  const tabs = new Set<string>();
  const mp: AnyRec | null = rp.modulePermissions && Object.keys(rp.modulePermissions).length > 0 ? rp.modulePermissions : null;
  for (const mod of RBAC_MODULE_TABS) {
    let on: boolean;
    if (mp) {
      const access = mp[mod.id];
      on = Boolean(access && Object.values(access).some(Boolean));
    } else {
      const isFullAdmin = roleLower === 'admin' || roleLower === 'manager' || roleLower === 'owner';
      const legacyOn = mod.legacyKey ? Boolean(rp[mod.legacyKey]) : false;
      const isPosRole =
        mod.id === 'pos' &&
        (roleLower.includes('kitchen') || roleLower.includes('cashier') || roleLower.includes('reception') || isFullAdmin);
      on = isFullAdmin || legacyOn || isPosRole || mod.id === 'dashboard';
    }
    if (on) mod.tabs.forEach((t) => tabs.add(t));
  }
  return Array.from(tabs);
}

/** Returns null for full access, else the set of allowed /admin tab ids. */
export function resolveAllowedTabs(params: {
  role?: string;
  username?: string;
  staff?: AnyRec[];
  rolePermissions?: AnyRec[];
}): Set<string> | null {
  const role = String(params.role || '').trim();
  const roleLower = role.toLowerCase();
  if (!roleLower || FULL_ACCESS_ROLES.has(roleLower)) return null;
  const uname = String(params.username || '').trim().toLowerCase();
  const me = (params.staff || []).find((s) => s && String(s.username || '').trim().toLowerCase() === uname);
  const staffTabs: string[] = Array.isArray(me?.allowedModules) ? me!.allowedModules.filter(Boolean) : [];
  const rp = (params.rolePermissions || []).find(
    (r) => r && String(r.roleName || '').trim().toLowerCase() === roleLower
  );
  const roleTabs = rp ? tabsFromRolePermission(rp) : [];
  if (roleTabs.length > 0) {
    if (staffTabs.length === 0) return new Set(roleTabs);
    const out = new Set(roleTabs.filter((t) => !STAFF_CHOOSABLE.has(t)));
    staffTabs.forEach((t) => out.add(t));
    return out;
  }
  if (staffTabs.length > 0) return new Set(staffTabs);
  return new Set(defaultTabsForRole(role));
}

/** App screens that are always reachable (menu, alerts). */
const ALWAYS_OPEN: AdminModuleId[] = ['more', 'notifications'];

/** /admin tab id that controls each app module. */
const APP_MODULE_TAB: Partial<Record<AdminModuleId, string>> = {
  stayOverview: 'calendar',
  membership: 'profile',
};

export function canOpenModule(allowed: Set<string> | null, mod: AdminModuleId): boolean {
  if (!allowed) return true;
  if (ALWAYS_OPEN.includes(mod)) return true;
  const tab = APP_MODULE_TAB[mod] || mod;
  if (allowed.has(tab)) return true;
  // Calendar comes with Front Desk access on the web sidebar too.
  if (mod === 'stayOverview' && allowed.has('frontDesk')) return true;
  return false;
}

/** First module to land on after login for a restricted user. */
export function firstAllowedModule(allowed: Set<string> | null): AdminModuleId {
  if (!allowed) return 'dashboard';
  const order: AdminModuleId[] = ['dashboard', 'housekeeping', 'frontDesk', 'rooms', 'pos', 'invoice', 'inventory', 'reports', 'finance', 'staff'];
  return order.find((m) => canOpenModule(allowed, m)) || 'more';
}
