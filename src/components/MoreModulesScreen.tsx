import React, { useMemo, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, ScrollView, StyleSheet, Alert } from 'react-native';
import {
  BedDouble,
  Bell,
  Boxes,
  Building2,
  CalendarCheck2,
  CalendarDays,
  Clock,
  FileBarChart2,
  Globe,
  Globe2,
  KeyRound,
  LogOut,
  ReceiptText,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Users,
  UserX,
  UtensilsCrossed,
  Wallet,
  X,
  BadgeCheck,
} from 'lucide-react-native';
import { AdminModuleId } from '../types/pms';
import { COLORS, RADII } from '../theme/colors';
import { PageTitleBar } from './DesignSystemUI';

interface ModuleTile {
  id: AdminModuleId;
  label: string;
  Icon: any;
  group: 'Operations' | 'Billing & Finance' | 'Management & Channels';
  neutral?: boolean;
  /** Sub-modules (same as the /admin sidebar); each opens that tab directly. */
  subs?: Array<{ id: string; label: string }>;
}

const MODULE_TILES: ModuleTile[] = [
  {
    id: 'frontDesk',
    label: 'Front office',
    Icon: CalendarCheck2,
    group: 'Operations',
    subs: [
      { id: 'checkin', label: 'New reservation / Check-in' },
      { id: 'reservations', label: 'Reservation list' },
      { id: 'inhouse', label: 'In-house guests' },
      { id: 'groups', label: 'Group bookings' },
      { id: 'guests', label: 'Guest profiles' },
      { id: 'selfservice', label: 'Guest self service' },
      { id: 'services', label: 'Guest services' },
      { id: 'noshow', label: 'No-show' },
      { id: 'water', label: 'Water bottles' },
      { id: 'cform', label: 'C-Form' },
    ],
  },
  {
    id: 'rooms',
    label: 'Rooms',
    Icon: BedDouble,
    group: 'Operations',
    subs: [
      { id: 'rack', label: 'Room status' },
      { id: 'categories', label: 'Categories & rate plan' },
      { id: 'banquet', label: 'Banquet halls & bookings' },
      { id: 'buildingFloor', label: 'Building & floor' },
      { id: 'amenities', label: 'Amenities' },
      { id: 'blocked', label: 'Blocked rooms' },
      { id: 'packages', label: 'Meal plans & packages' },
    ],
  },
  {
    id: 'housekeeping',
    label: 'Housekeeping',
    Icon: Sparkles,
    group: 'Operations',
    subs: [
      { id: 'cleaning', label: 'Cleaning queue' },
      { id: 'water', label: 'Water bottles' },
      { id: 'laundry', label: 'Laundry' },
      { id: 'lostfound', label: 'Lost & found' },
    ],
  },
  {
    id: 'pos',
    label: 'POS & F&B',
    Icon: UtensilsCrossed,
    group: 'Operations',
    subs: [
      { id: 'terminal', label: 'POS terminal' },
      { id: 'advance_booking', label: 'Advance food' },
      { id: 'kds', label: 'Kitchen KDS' },
      { id: 'orders_current', label: 'Current orders' },
      { id: 'orders_history', label: 'Order history' },
      { id: 'tables', label: 'Tables' },
      { id: 'catalog', label: 'Menu & catalog' },
      { id: 'qr_menu', label: 'Digital QR menu' },
      { id: 'reports', label: 'POS reports' },
      { id: 'settings', label: 'POS settings' },
    ],
  },
  { id: 'stayOverview', label: 'Stay map', Icon: CalendarDays, group: 'Operations' },

  { id: 'invoice', label: 'Invoices', Icon: ReceiptText, group: 'Billing & Finance' },
  {
    id: 'finance',
    label: 'Finance',
    Icon: Wallet,
    group: 'Billing & Finance',
    subs: [
      { id: 'overview', label: 'Overview & ledger' },
      { id: 'expenses', label: 'Expenses' },
      { id: 'petty', label: 'Petty cash' },
      { id: 'cashbank', label: 'Cash & bank' },
      { id: 'vouchers', label: 'Vouchers' },
      { id: 'vendors', label: 'Vendor & owner payments' },
      { id: 'closing', label: 'Shift closing' },
      { id: 'pl', label: 'P&L & GST' },
    ],
  },
  { id: 'reports', label: 'Reports', Icon: FileBarChart2, group: 'Billing & Finance' },
  { id: 'membership', label: 'Membership', Icon: BadgeCheck, group: 'Billing & Finance' },

  {
    id: 'inventory',
    label: 'Inventory',
    Icon: Boxes,
    group: 'Management & Channels',
    neutral: true,
    subs: [
      { id: 'stock', label: 'Stock' },
      { id: 'po', label: 'Purchase orders' },
      { id: 'vendors', label: 'Vendors' },
    ],
  },
  {
    id: 'staff',
    label: 'Team & HRM',
    Icon: Users,
    group: 'Management & Channels',
    neutral: true,
    subs: [
      { id: 'staff', label: 'Staff directory' },
      { id: 'roles', label: 'Roles & RBAC' },
      { id: 'attendance', label: 'Attendance' },
      { id: 'salary', label: 'Payroll & salary' },
      { id: 'roster', label: 'Shift roster' },
      { id: 'leaves', label: 'Leaves' },
    ],
  },
  { id: 'userList', label: 'User logins', Icon: KeyRound, group: 'Management & Channels', neutral: true },
  {
    id: 'profile',
    label: 'Settings',
    Icon: Settings,
    group: 'Management & Channels',
    neutral: true,
    subs: [
      { id: 'profile_setup', label: 'Profile setup' },
      { id: 'properties', label: 'Properties & plan' },
      { id: 'tax', label: 'Tax setup' },
      { id: 'payment_mode', label: 'Payment mode' },
      { id: 'whatsapp', label: 'WhatsApp' },
      { id: 'shift', label: 'Shift setup' },
      { id: 'coupons', label: 'Coupons' },
      { id: 'master', label: 'Master setup' },
    ],
  },
  { id: 'bookingEngine', label: 'Booking engine', Icon: Globe, group: 'Management & Channels', neutral: true },
  {
    id: 'otaManager',
    label: 'Channel mgr',
    Icon: Globe2,
    group: 'Management & Channels',
    neutral: true,
    subs: [
      { id: 'calendar', label: 'Rate Calendar' },
      { id: 'channels', label: 'Connected OTAs' },
      { id: 'agents', label: 'Travel agents' },
      { id: 'feed', label: 'OTA bookings' },
    ],
  },
  { id: 'notifications', label: 'Notifications', Icon: Bell, group: 'Management & Channels', neutral: true },
  { id: 'auditLogs', label: 'Audit logs', Icon: ShieldCheck, group: 'Management & Channels', neutral: true },
];

interface MoreModulesScreenProps {
  hotelLocation: string;
  recentModules: AdminModuleId[];
  badges?: Partial<Record<AdminModuleId, number>>;
  onSelectModule: (mod: AdminModuleId, sub?: string) => void;
  onOpenPropertySwitch: () => void;
  onLogout: () => void;
  /** Sends an account deletion request to DirectStay (Google Play requirement). */
  onRequestAccountDeletion?: () => Promise<string>;
  /** Hide modules the user may not open (RBAC). */
  canOpen?: (mod: AdminModuleId) => boolean;
}

export const MoreModulesScreen: React.FC<MoreModulesScreenProps> = ({
  hotelLocation,
  recentModules,
  badges = {},
  onSelectModule,
  onOpenPropertySwitch,
  onLogout,
  onRequestAccountDeletion,
  canOpen,
}) => {
  const visibleTiles = useMemo(() => (canOpen ? MODULE_TILES.filter((t) => canOpen(t.id)) : MODULE_TILES), [canOpen]);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();

  const filtered = useMemo(() => {
    if (!q) return visibleTiles;
    return visibleTiles.filter((t) =>
      `${t.label} ${t.group} ${(t.subs || []).map((s) => s.label).join(' ')}`.toLowerCase().includes(q)
    );
  }, [q, visibleTiles]);

  const recentItems = useMemo(() => {
    const ids = recentModules.length > 0 ? recentModules : (['stayOverview', 'finance', 'reports', 'pos'] as AdminModuleId[]);
    return ids
      .map((id) => visibleTiles.find((m) => m.id === id))
      .filter(Boolean) as ModuleTile[];
  }, [recentModules, visibleTiles]);

  const groups: Array<ModuleTile['group']> = [
    'Operations',
    'Billing & Finance',
    'Management & Channels',
  ];

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <View style={{ marginHorizontal: -16 }}>
        <PageTitleBar location={hotelLocation} title="All modules" />
      </View>

      {/* Search bar */}
      <View style={styles.searchBox}>
        <Search size={16} color={COLORS.textSecondary} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search modules, reports, settings..."
          placeholderTextColor="#ABA397"
          style={styles.searchInput}
        />
        {query.length > 0 ? (
          <TouchableOpacity onPress={() => setQuery('')}>
            <X size={15} color={COLORS.textSecondary} />
          </TouchableOpacity>
        ) : null}
      </View>

      {/* Recently Used */}
      {!q && recentItems.length > 0 ? (
        <View style={{ gap: 7 }}>
          <Text style={styles.recentCaps}>RECENTLY USED</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 7 }}
          >
            {recentItems.map((item, idx) => (
              <TouchableOpacity
                key={item.id}
                activeOpacity={0.8}
                onPress={() => onSelectModule(item.id)}
                style={[styles.recentChip, idx === 0 && styles.recentChipFirst]}
              >
                {idx === 0 ? <Clock size={12} color={COLORS.goldDark} /> : null}
                <Text style={[styles.recentText, idx === 0 && { color: COLORS.goldDark, fontWeight: '600' }]}>
                  {item.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      ) : null}

      {/* Grouped Module Grids */}
      {groups.map((grp) => {
        const items = filtered.filter((m) => m.group === grp);
        if (items.length === 0) return null;
        return (
          <View key={grp} style={styles.card}>
            <Text style={styles.secTitle}>{grp}</Text>
            <View style={styles.grid}>
              {items.map((mod) => {
                const IconComp = mod.Icon;
                const badge = badges[mod.id] || 0;
                return (
                  <TouchableOpacity
                    key={mod.id}
                    activeOpacity={0.78}
                    onPress={() => onSelectModule(mod.id)}
                    style={styles.tile}
                  >
                    <View style={[styles.tileIco, mod.neutral && styles.tileIcoNeutral]}>
                      <IconComp
                        size={20}
                        color={mod.neutral ? '#4A453E' : COLORS.goldDark}
                        strokeWidth={1.8}
                      />
                      {badge > 0 ? (
                        <View style={styles.tileBadge}>
                          <Text style={styles.tileBadgeText}>{badge > 99 ? '99+' : badge}</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.tileLbl} numberOfLines={2}>
                      {mod.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Sub-modules: every /admin sub-module opens directly */}
            {items
              .filter((m) => (m.subs || []).length > 0)
              .map((mod) => {
                const subs = (mod.subs || []).filter(
                  (s) => !q || `${mod.label} ${s.label}`.toLowerCase().includes(q)
                );
                const shown = subs.length > 0 ? subs : mod.subs || [];
                return (
                  <View key={`${mod.id}-subs`} style={{ gap: 6 }}>
                    <Text style={styles.subHead}>{mod.label}</Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                      {shown.map((sub) => (
                        <TouchableOpacity
                          key={sub.id}
                          activeOpacity={0.8}
                          onPress={() => onSelectModule(mod.id, sub.id)}
                          style={styles.recentChip}
                        >
                          <Text style={styles.recentText}>{sub.label}</Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                );
              })}
          </View>
        );
      })}

      {/* Property Switch & Sign Out */}
      <View style={styles.actionCard}>
        {(!canOpen || canOpen('profile')) && (
          <>
        <TouchableOpacity activeOpacity={0.8} onPress={onOpenPropertySwitch} style={styles.utilRow}>
          <View style={[styles.utilIco, { backgroundColor: COLORS.cream }]}>
            <Building2 size={17} color={COLORS.goldDark} strokeWidth={1.8} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.utilTitle}>Properties, Settings &amp; Administration</Text>
            <Text style={styles.utilSub}>Switch hotel + all 12 /admin Settings &amp; Administration sub-modules</Text>
          </View>
        </TouchableOpacity>
        <View style={styles.divider} />
          </>
        )}
        {onRequestAccountDeletion && (
          <>
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() =>
                Alert.alert(
                  'Delete account?',
                  'This sends a request to DirectStay to permanently delete your hotel account and its data. We verify it with your registered mobile or e-mail and finish within 30 days. GST invoices and payment records are kept as tax law requires.',
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Request deletion',
                      style: 'destructive',
                      onPress: () => {
                        onRequestAccountDeletion()
                          .then((ref) =>
                            Alert.alert('Request sent', `Reference: ${ref}\nOur team will contact you on your registered number or e-mail.`),
                          )
                          .catch((e) =>
                            Alert.alert(
                              'Could not send',
                              `${e?.message || 'Please try again.'}\nYou can also open directstay.online/delete-account or e-mail contact@directstay.online.`,
                            ),
                          );
                      },
                    },
                  ],
                )
              }
              style={styles.utilRow}
            >
              <View style={[styles.utilIco, { backgroundColor: COLORS.roseSoft }]}>
                <UserX size={17} color={COLORS.rose} strokeWidth={1.8} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.utilTitle, { color: COLORS.rose }]}>Delete account</Text>
                <Text style={styles.utilSub}>Ask DirectStay to delete your account and data</Text>
              </View>
            </TouchableOpacity>
            <View style={styles.divider} />
          </>
        )}
        <TouchableOpacity activeOpacity={0.8} onPress={onLogout} style={styles.utilRow}>
          <View style={[styles.utilIco, { backgroundColor: COLORS.roseSoft }]}>
            <LogOut size={17} color={COLORS.rose} strokeWidth={1.8} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.utilTitle, { color: COLORS.rose }]}>Sign out</Text>
            <Text style={styles.utilSub}>End current DirectStay session</Text>
          </View>
        </TouchableOpacity>
      </View>
      <Text style={{ textAlign: 'center', fontSize: 11, color: COLORS.textMuted, marginTop: 4 }}>
        DirectStay App build {process.env.EXPO_PUBLIC_BUILD_NUMBER || 'dev'}
      </Text>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  content: {
    padding: 16,
    paddingBottom: 28,
    gap: 12,
  },
  searchBox: {
    height: 44,
    borderRadius: RADII.input,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 13.5,
    color: COLORS.textPrimary,
    paddingVertical: 0,
  },
  recentCaps: {
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 0.6,
    color: COLORS.textSecondary,
  },
  recentChip: {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  recentChipFirst: {
    backgroundColor: COLORS.cream,
    borderColor: COLORS.gold,
  },
  recentText: {
    fontSize: 11.5,
    fontWeight: '500',
    color: COLORS.textSecondary,
  },
  card: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.card,
    padding: 14,
    gap: 12,
  },
  subHead: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textSecondary,
    letterSpacing: 0.3,
  },
  secTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: 14,
  },
  tile: {
    width: '25%',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 3,
  },
  tileIco: {
    width: 48,
    height: 48,
    borderRadius: 13,
    backgroundColor: COLORS.cream,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  tileIcoNeutral: {
    backgroundColor: '#F4F1EA',
  },
  tileBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 17,
    height: 17,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: COLORS.rose,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: COLORS.card,
  },
  tileBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '700',
  },
  tileLbl: {
    fontSize: 10.5,
    fontWeight: '500',
    color: COLORS.textPrimary,
    textAlign: 'center',
    lineHeight: 14,
  },
  actionCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.card,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  utilRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
  },
  utilIco: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  utilTitle: {
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  utilSub: {
    fontSize: 11.5,
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  divider: {
    height: 1,
    backgroundColor: COLORS.divider,
  },
});
