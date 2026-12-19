import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Home,
  BarChart2,
  Users,
  LayoutGrid,
  Calendar,
  BedDouble,
  CheckSquare,
  UtensilsCrossed,
} from 'lucide-react-native';
import { AdminModuleId } from '../types/pms';
import { COLORS } from '../theme/colors';

export type AdminBottomTab = AdminModuleId;
export type AppRoleGroup = 'admin' | 'front_office' | 'staff';

export function resolveRoleGroup(rawRole?: string): AppRoleGroup {
  const r = String(rawRole || '').toLowerCase();
  if (r.includes('housekeep') || r.includes('clean') || r.includes('waiter') || r.includes('kitchen') || r.includes('restaurant') || r.includes('chef')) {
    return 'staff';
  }
  if (r.includes('front') || r.includes('recept') || r.includes('desk')) {
    return 'front_office';
  }
  return 'admin';
}

export function resolveRoleDisplayLabel(rawRole?: string): string {
  const grp = resolveRoleGroup(rawRole);
  if (grp === 'staff') return rawRole?.trim() || 'Hotel Staff';
  if (grp === 'front_office') return rawRole?.trim() || 'Front Office Manager';
  return 'Hotel Admin';
}

interface BottomTabBarProps {
  activeModule: AdminModuleId;
  roleGroup?: AppRoleGroup;
  onSelectModule: (mod: AdminModuleId) => void;
  onOpenDrawer?: () => void;
  badges?: Partial<Record<AdminModuleId, number>>;
  dirtyCount?: number;
  unpaidCount?: number;
  alertCount?: number;
  /** Hide tabs the user may not open (RBAC). */
  canOpen?: (mod: AdminModuleId) => boolean;
}

interface TabDef {
  id: string;
  target: AdminModuleId;
  label: string;
  Icon: any;
  matches: AdminModuleId[];
}

const ROLE_TABS: Record<AppRoleGroup, TabDef[]> = {
  admin: [
    { id: 'home', target: 'dashboard', label: 'Home', Icon: Home, matches: ['dashboard', 'stayOverview'] },
    { id: 'bookings', target: 'frontDesk', label: 'Booking', Icon: Calendar, matches: ['frontDesk', 'invoice'] },
    { id: 'pos', target: 'pos', label: 'POS', Icon: UtensilsCrossed, matches: ['pos'] },
    { id: 'reports', target: 'reports', label: 'Reports', Icon: BarChart2, matches: ['reports'] },
    {
      id: 'more',
      target: 'more',
      label: 'More',
      Icon: LayoutGrid,
      matches: ['more', 'rooms', 'housekeeping', 'staff', 'userList', 'finance', 'inventory', 'otaManager', 'bookingEngine', 'auditLogs', 'notifications', 'profile', 'membership'],
    },
  ],
  front_office: [
    { id: 'home', target: 'dashboard', label: 'Home', Icon: Home, matches: ['dashboard', 'stayOverview'] },
    { id: 'bookings', target: 'frontDesk', label: 'Bookings', Icon: Calendar, matches: ['frontDesk', 'invoice'] },
    { id: 'rooms', target: 'rooms', label: 'Rooms', Icon: BedDouble, matches: ['rooms', 'housekeeping'] },
    {
      id: 'more',
      target: 'more',
      label: 'More',
      Icon: LayoutGrid,
      matches: ['more', 'pos', 'finance', 'reports', 'inventory', 'staff', 'userList', 'otaManager', 'bookingEngine', 'auditLogs', 'notifications', 'profile'],
    },
  ],
  staff: [
    { id: 'tasks', target: 'housekeeping', label: 'My tasks', Icon: CheckSquare, matches: ['housekeeping', 'dashboard'] },
    { id: 'orders', target: 'pos', label: 'Orders', Icon: UtensilsCrossed, matches: ['pos'] },
    { id: 'rooms', target: 'rooms', label: 'Rooms', Icon: BedDouble, matches: ['rooms'] },
    {
      id: 'more',
      target: 'more',
      label: 'More',
      Icon: LayoutGrid,
      matches: ['more', 'frontDesk', 'invoice', 'finance', 'reports', 'inventory', 'staff', 'userList', 'otaManager', 'bookingEngine', 'auditLogs', 'notifications', 'profile', 'stayOverview'],
    },
  ],
};

export const BottomTabBar: React.FC<BottomTabBarProps> = ({
  activeModule,
  canOpen,
  roleGroup = 'admin',
  onSelectModule,
  badges = {},
  dirtyCount = 0,
}) => {
  const insets = useSafeAreaInsets();
  const tabs = (ROLE_TABS[roleGroup] || ROLE_TABS.admin).filter((t) => t.target === 'more' || !canOpen || canOpen(t.target));

  const badgeForTab = (tab: TabDef): number => {
    if (tab.target === 'rooms' || tab.target === 'housekeeping') {
      return badges[tab.target] || dirtyCount || 0;
    }
    return badges[tab.target] || 0;
  };

  return (
    <View style={[styles.wrapper, { paddingBottom: Math.max(insets.bottom, 8) }]}>
      <View style={styles.row}>
        {tabs.map((tab) => {
          const isActive = tab.matches.includes(activeModule);
          const badge = badgeForTab(tab);
          const IconComp = tab.Icon;

          return (
            <TouchableOpacity
              key={tab.id}
              activeOpacity={0.78}
              onPress={() => onSelectModule(tab.target)}
              style={styles.tabBtn}
            >
              <View style={styles.iconWrap}>
                <IconComp
                  size={20}
                  color={isActive ? COLORS.gold : COLORS.textSecondary}
                  strokeWidth={isActive ? 2 : 1.75}
                />
                {badge > 0 && tab.id !== 'more' ? (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{badge > 99 ? '99+' : badge}</Text>
                  </View>
                ) : null}
              </View>
              <Text
                style={[styles.label, isActive && styles.labelActive]}
                numberOfLines={1}
              >
                {tab.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    backgroundColor: COLORS.card,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingTop: 8,
    paddingHorizontal: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  tabBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    gap: 3,
  },
  iconWrap: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -10,
    minWidth: 15,
    height: 15,
    paddingHorizontal: 3.5,
    borderRadius: 8,
    backgroundColor: COLORS.rose,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: COLORS.card,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 8.5,
    fontWeight: '700',
  },
  label: {
    fontSize: 10.5,
    fontWeight: '500',
    color: COLORS.textSecondary,
  },
  labelActive: {
    color: COLORS.goldDark,
    fontWeight: '600',
  },
});
