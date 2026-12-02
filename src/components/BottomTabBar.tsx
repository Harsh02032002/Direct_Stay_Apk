import React, { useEffect, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  LayoutDashboard,
  CalendarDays,
  CalendarCheck2,
  ReceiptText,
  BedDouble,
  Sparkles,
  UtensilsCrossed,
  Globe,
  Boxes,
  Globe2,
  Wallet,
  FileBarChart2,
  Users,
  KeyRound,
  ShieldCheck,
  Bell,
  Settings,
} from 'lucide-react-native';
import { AdminModuleId } from '../types/pms';
import { COLORS } from '../theme/colors';

export type AdminBottomTab = AdminModuleId;

interface BottomTabBarProps {
  activeModule: AdminModuleId;
  onSelectModule: (mod: AdminModuleId) => void;
  onOpenDrawer: () => void;
  badges?: Partial<Record<AdminModuleId, number>>;
  dirtyCount?: number;
  unpaidCount?: number;
  alertCount?: number;
}

const TAB_WIDTH = 76;
const TAB_GAP = 4;

const TABS: Array<{
  key: AdminModuleId;
  label: string;
  Icon: any;
}> = [
  { key: 'dashboard', label: 'Home', Icon: LayoutDashboard },
  { key: 'stayOverview', label: 'Stay Map', Icon: CalendarDays },
  { key: 'frontDesk', label: 'Front Desk', Icon: CalendarCheck2 },
  { key: 'rooms', label: 'Rooms', Icon: BedDouble },
  { key: 'invoice', label: 'Invoices', Icon: ReceiptText },
  { key: 'housekeeping', label: 'Cleaning', Icon: Sparkles },
  { key: 'pos', label: 'POS', Icon: UtensilsCrossed },
  { key: 'bookingEngine', label: 'Booking', Icon: Globe },
  { key: 'finance', label: 'Finance', Icon: Wallet },
  { key: 'reports', label: 'Reports', Icon: FileBarChart2 },
  { key: 'inventory', label: 'Inventory', Icon: Boxes },
  { key: 'otaManager', label: 'OTA', Icon: Globe2 },
  { key: 'staff', label: 'HRM', Icon: Users },
  { key: 'userList', label: 'Users', Icon: KeyRound },
  { key: 'auditLogs', label: 'Audit', Icon: ShieldCheck },
  { key: 'notifications', label: 'Alerts', Icon: Bell },
  { key: 'profile', label: 'Settings', Icon: Settings },
];

export const BottomTabBar: React.FC<BottomTabBarProps> = ({
  activeModule,
  onSelectModule,
  badges = {},
  dirtyCount = 0,
  unpaidCount = 0,
  alertCount = 0,
}) => {
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const scrollRef = useRef<ScrollView | null>(null);

  useEffect(() => {
    const idx = TABS.findIndex((t) => t.key === activeModule);
    if (idx < 0 || !scrollRef.current) return;
    const itemCenter = idx * (TAB_WIDTH + TAB_GAP) + TAB_WIDTH / 2 + 8;
    const targetX = Math.max(0, itemCenter - screenWidth / 2);
    scrollRef.current.scrollTo({ x: targetX, animated: true });
  }, [activeModule, screenWidth]);

  const resolveBadge = (key: AdminModuleId): number => {
    if (typeof badges[key] === 'number' && (badges[key] || 0) > 0) {
      return badges[key] || 0;
    }
    if ((key === 'rooms' || key === 'housekeeping') && dirtyCount > 0) return dirtyCount;
    if (key === 'invoice' && unpaidCount > 0) return unpaidCount;
    if (key === 'notifications' && alertCount > 0) return alertCount;
    return 0;
  };

  return (
    <View style={[styles.wrapper, { paddingBottom: Math.max(insets.bottom, 6) }]}>
      <View style={styles.goldTopHairline} />
      <ScrollView
        ref={scrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        bounces
        decelerationRate="fast"
        contentContainerStyle={styles.scrollRow}
      >
        {TABS.map(({ key, label, Icon }) => {
          const isActive = activeModule === key;
          const badge = resolveBadge(key);

          return (
            <TouchableOpacity
              key={key}
              activeOpacity={0.8}
              onPress={() => onSelectModule(key)}
              style={[styles.tabBtn, isActive && styles.tabBtnActive]}
            >
              {isActive && <View style={styles.activePillIndicator} />}
              <View style={styles.iconBox}>
                <Icon
                  size={19}
                  color={isActive ? COLORS.goldBright : '#A89A8E'}
                  strokeWidth={isActive ? 2.4 : 1.9}
                />
                {badge > 0 && (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>{badge > 99 ? '99+' : badge}</Text>
                  </View>
                )}
              </View>
              <Text style={[styles.label, isActive && styles.labelActive]} numberOfLines={1}>
                {label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    backgroundColor: COLORS.espresso,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.24,
    shadowRadius: 8,
    elevation: 16,
  },
  goldTopHairline: {
    height: 1.5,
    backgroundColor: COLORS.gold,
    opacity: 0.55,
  },
  scrollRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingTop: 6,
    paddingBottom: 2,
    gap: TAB_GAP,
  },
  tabBtn: {
    width: TAB_WIDTH,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
    position: 'relative',
  },
  tabBtnActive: {
    backgroundColor: '#261D16',
    borderColor: 'rgba(196, 154, 58, 0.45)',
  },
  activePillIndicator: {
    position: 'absolute',
    top: -1,
    width: 26,
    height: 2.5,
    borderRadius: 3,
    backgroundColor: COLORS.goldBright,
  },
  iconBox: {
    position: 'relative',
    marginBottom: 3,
  },
  badge: {
    position: 'absolute',
    top: -5,
    right: -10,
    backgroundColor: COLORS.rose,
    borderRadius: 9,
    minWidth: 15,
    height: 15,
    paddingHorizontal: 3.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 8.5,
    fontWeight: '800',
  },
  label: {
    fontSize: 10,
    fontWeight: '600',
    color: '#A89A8E',
  },
  labelActive: {
    color: COLORS.goldBright,
    fontWeight: '800',
  },
});
