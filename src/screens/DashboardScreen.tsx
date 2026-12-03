import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  TextInput,
  StyleSheet,
} from 'react-native';
import {
  ArrowUpRight,
  BedDouble,
  Calendar,
  CalendarPlus,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Search,
  Sparkles,
  Bell,
  BarChart3,
  LogIn,
  LogOut,
  Plus,
  X,
} from 'lucide-react-native';
import { usePms } from '../context/PmsContext';
import { COLORS } from '../theme/colors';
import { AdminModuleId } from '../types/pms';
import { daysRemainingSafe } from '../utils/iosPlatformHelpers';
import type { FrontSubMode } from './FrontDeskScreen';

interface DashboardScreenProps {
  onNavigateModule: (mod: AdminModuleId, frontSubMode?: FrontSubMode) => void;
}

function formatINR(val: number): string {
  return `₹${Math.round(Number(val || 0)).toLocaleString('en-IN')}`;
}

function formatTodayLabel(): string {
  const now = new Date();
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `Today • ${days[now.getDay()]}, ${months[now.getMonth()]} ${now.getDate()}, ${now.getFullYear()}`;
}

export const DashboardScreen: React.FC<DashboardScreenProps> = ({ onNavigateModule }) => {
  const { state, syncing, refreshLiveState, hotelProfile } = usePms();
  const [searchQuery, setSearchQuery] = useState('');
  const [rackFilter, setRackFilter] = useState<'All' | 'Vacant' | 'Occupied' | 'Dirty' | 'Reserved'>('All');
  const [opsTab, setOpsTab] = useState<'arrivals' | 'departures' | 'inhouse' | 'recent'>('arrivals');

  const todayStr = new Date().toISOString().slice(0, 10);

  // Room counts
  const totalRooms = state.rooms.length;
  const occupiedRooms = state.rooms.filter((r) => r.status === 'Occupied');
  const vacantRooms = state.rooms.filter((r) => r.status === 'Available' || r.status === 'Clean');
  const dirtyRooms = state.rooms.filter((r) => r.status === 'Dirty');
  const reservedRooms = state.rooms.filter((r) => r.status === 'Reserved');
  const outOfOrderRooms = state.rooms.filter(
    (r) => r.status === 'Blocked' || r.status === 'Out of Service'
  );
  const inspectedRooms = state.rooms.filter((r) => r.status === 'Inspection');
  const occupancyPct = totalRooms > 0 ? Math.round((occupiedRooms.length / totalRooms) * 100) : 0;

  // Stays & Guests
  const activeBookings = useMemo(
    () => state.bookings.filter((b) => b.status !== 'Cancelled' && b.status !== 'No Show'),
    [state.bookings]
  );

  const todayArrivals = useMemo(
    () => activeBookings.filter((b) => b.checkInDate === todayStr),
    [activeBookings, todayStr]
  );
  const arrivalsCheckedIn = todayArrivals.filter((b) => b.isCheckedIn || b.status === 'Checked In').length;

  const todayDepartures = useMemo(
    () => activeBookings.filter((b) => b.checkOutDate === todayStr),
    [activeBookings, todayStr]
  );
  const departuresOut = todayDepartures.filter((b) => b.isCompleted || b.status === 'CheckedOut').length;

  const inHouseStays = useMemo(
    () => activeBookings.filter((b) => (b.isCheckedIn || b.status === 'Checked In') && !b.isCompleted),
    [activeBookings]
  );
  const inHouseAdults = inHouseStays.reduce((s, b) => s + (Number(b.adults) || 1), 0);
  const inHouseChildren = inHouseStays.reduce((s, b) => s + (Number(b.children) || 0), 0);
  const inHouseGuestsTotal = inHouseAdults + inHouseChildren;

  // Today's Revenue, ADR & RevPAR (matching /admin DashboardModule)
  const activeInvoices = useMemo(
    () =>
      state.invoices.filter(
        (inv) =>
          inv &&
          inv.documentType !== 'CreditNote' &&
          inv.invoiceType !== 'Credit Note' &&
          inv.invoiceStatus !== 'Superseded' &&
          !inv.supersededByCreditNoteId
      ),
    [state.invoices]
  );

  const todayRoomRev = useMemo(() => {
    // Nightly room revenue from active in-house stays + today's checkouts
    const stayRev = inHouseStays.reduce((s, b) => {
      const rm = state.rooms.find((r) => r.number === b.roomNumber);
      const nights = Math.max(1, Number(b.nights) || 1);
      const perNight = rm?.rate ? Number(rm.rate) : (Number(b.roomSubtotal || b.bookingAmount || 0) / nights);
      return s + (Number(perNight) || 0);
    }, 0);
    const todayInvPaid = activeInvoices
      .filter((i) => String(i.dateCreated || i.date || '').slice(0, 10) === todayStr)
      .reduce((s, i) => s + (Number(i.paidAmount ?? i.advancePaid ?? i.finalAmount) || 0), 0);
    return Math.max(stayRev, todayInvPaid);
  }, [inHouseStays, state.rooms, activeInvoices, todayStr]);

  const todayPosRev = useMemo(
    () =>
      state.posOrders
        .filter((o) => String((o as any).date || (o as any).createdAt || '').slice(0, 10) === todayStr)
        .reduce((s, o) => s + (Number(o.grandTotal ?? o.totalAmount) || 0), 0),
    [state.posOrders, todayStr]
  );

  const todayRevenue = Math.round(todayRoomRev + todayPosRev);
  const occupiedCountForAdr = Math.max(occupiedRooms.length, inHouseStays.length);
  const adrToday = occupiedCountForAdr > 0 ? Math.round(todayRoomRev / occupiedCountForAdr) : 0;
  const sellableRooms = Math.max(0, totalRooms - outOfOrderRooms.length) || totalRooms;
  const revparToday = sellableRooms > 0 ? Math.round(todayRoomRev / sellableRooms) : 0;

  // Housekeeping & Alerts metrics
  const cleaningInProgress = state.cleaningLogs.filter(
    (l) => String(l.status || '').toLowerCase() === 'in progress'
  ).length;
  const pendingCleaningTasks = state.cleaningLogs.filter((l) => l.status !== 'Completed').length;
  const unpaidInvoicesCount = activeInvoices.filter((i) => !i.isPaid).length;
  const lowStockCount = state.inventoryProducts.filter(
    (p) => Number(p.currentStock) <= Number(p.minStockLevel || 5)
  ).length;
  const unreadAlertsCount = state.notifications.filter((n) => !n.read).length;

  // Global search filter across rooms & bookings
  const q = searchQuery.trim().toLowerCase();
  const searchMatches = useMemo(() => {
    if (!q) return [];
    const bkgMatches = activeBookings
      .filter((b) =>
        `${b.guestName || ''} ${b.mobile || ''} ${b.roomNumber || ''} ${b.bookingNo || ''}`
          .toLowerCase()
          .includes(q)
      )
      .slice(0, 5)
      .map((b) => ({
        id: `bkg-${b.id}`,
        title: `${b.guestName || 'Guest'} • Rm ${b.roomNumber}`,
        sub: `${b.checkInDate} → ${b.checkOutDate} • ${b.status}`,
        onPress: () => onNavigateModule('frontDesk', b.isCheckedIn ? 'inhouse' : 'reservations'),
      }));
    const rmMatches = state.rooms
      .filter((r) => `${r.number} ${r.category || ''} ${r.status}`.toLowerCase().includes(q))
      .slice(0, 4)
      .map((r) => ({
        id: `rm-${r.id}`,
        title: `Room ${r.number} (${r.category || 'Standard'})`,
        sub: `${r.status} • ₹${r.rate || 0}/night`,
        onPress: () => onNavigateModule('rooms'),
      }));
    return [...bkgMatches, ...rmMatches];
  }, [q, activeBookings, state.rooms, onNavigateModule]);

  // Live Room Rack filtered list
  const rackRooms = useMemo(() => {
    if (rackFilter === 'All') return state.rooms;
    if (rackFilter === 'Vacant') {
      return state.rooms.filter((r) => r.status === 'Available' || r.status === 'Clean');
    }
    return state.rooms.filter((r) => r.status === rackFilter);
  }, [state.rooms, rackFilter]);

  // Membership banner check
  const subscriptionDaysLeft = daysRemainingSafe(hotelProfile?.subscriptionEndDate);
  const isMembershipExpired =
    hotelProfile?.subscriptionStatus === 'Expired' ||
    (subscriptionDaysLeft !== null && subscriptionDaysLeft < 0);
  const isMembershipExpiring =
    !isMembershipExpired && subscriptionDaysLeft !== null && subscriptionDaysLeft <= 30;

  // Operations table list
  const opsList =
    opsTab === 'arrivals'
      ? todayArrivals
      : opsTab === 'departures'
      ? todayDepartures
      : opsTab === 'inhouse'
      ? inHouseStays
      : activeBookings.slice(0, 8);

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={syncing} onRefresh={refreshLiveState} />}
    >
      {/* ==================================================================== */}
      {/* TOP HEADER CARD (EXACT /admin DashboardModule HEADER + SEARCH)       */}
      {/* ==================================================================== */}
      <View style={styles.headerCard}>
        <Text style={styles.pageTitle}>Dashboard</Text>

        {/* Global Search Input */}
        <View style={styles.searchWrap}>
          <Search size={15} color={COLORS.textMuted} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search guests, rooms, reservations..."
            placeholderTextColor={COLORS.textMuted}
            style={styles.searchInput}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <X size={15} color={COLORS.textMuted} />
            </TouchableOpacity>
          )}
        </View>

        {q.length > 0 && (
          <View style={styles.searchResultsBox}>
            {searchMatches.length === 0 ? (
              <Text style={styles.emptyMiniText}>No matching guests, rooms, or bookings.</Text>
            ) : (
              searchMatches.map((m) => (
                <TouchableOpacity key={m.id} onPress={m.onPress} style={styles.searchResultRow}>
                  <Text style={styles.searchResultTitle} numberOfLines={1}>
                    {m.title}
                  </Text>
                  <Text style={styles.searchResultSub} numberOfLines={1}>
                    {m.sub}
                  </Text>
                </TouchableOpacity>
              ))
            )}
          </View>
        )}

        {/* Action Buttons Row (+ New Reservation, + Walk-In, Today Date Pill) */}
        <View style={styles.headerActionsRow}>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => onNavigateModule('frontDesk', 'advance')}
            style={styles.darkPrimaryBtn}
          >
            <Plus size={14} color={COLORS.goldBright} strokeWidth={2.6} />
            <Text style={styles.darkPrimaryBtnText}>New Reservation</Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => onNavigateModule('frontDesk', 'checkin')}
            style={styles.goldSecondaryBtn}
          >
            <LogIn size={13} color={COLORS.espresso} />
            <Text style={styles.goldSecondaryBtnText}>Walk-In</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.datePill}>
          <Calendar size={13} color={COLORS.goldDark} />
          <Text style={styles.datePillText}>{formatTodayLabel()}</Text>
        </View>
      </View>

      {/* Expiring / Expired Membership Alert Banner */}
      {(isMembershipExpired || isMembershipExpiring) && (
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => onNavigateModule('profile')}
          style={[
            styles.alertBanner,
            {
              backgroundColor: isMembershipExpired ? COLORS.roseSoft : COLORS.amberSoft,
              borderColor: isMembershipExpired ? COLORS.roseBorder : COLORS.amberBorder,
            },
          ]}
        >
          <View style={{ flex: 1 }}>
            <Text
              style={{
                fontSize: 12,
                fontWeight: '800',
                color: isMembershipExpired ? COLORS.rose : COLORS.amber,
              }}
            >
              {isMembershipExpired
                ? `Membership Expired (${Math.abs(subscriptionDaysLeft || 0)}d overdue)`
                : `Membership Expiring in ${subscriptionDaysLeft} day(s)`}
            </Text>
            <Text style={{ fontSize: 10.5, color: COLORS.textSecondary, marginTop: 2 }}>
              Tap Renew Now for UPI Pay &amp; 18% GST renewal.
            </Text>
          </View>
          <View style={styles.renewChip}>
            <Text style={{ fontSize: 10.5, fontWeight: '800', color: COLORS.espresso }}>
              Renew →
            </Text>
          </View>
        </TouchableOpacity>
      )}

      {/* ==================================================================== */}
      {/* ROW 1: 6 EXACT /admin KPI CARDS (1-ROW FINGER-SWIPEABLE RAIL)        */}
      {/* ==================================================================== */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.kpiScrollRow}
      >
        {/* 1. TODAY'S REVENUE */}
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => onNavigateModule('reports')}
          style={styles.kpiCard}
        >
          <Text style={styles.kpiOverline}>TODAY&apos;S REVENUE</Text>
          <Text style={styles.kpiBigVal} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {formatINR(todayRevenue)}
          </Text>
          <View style={styles.kpiFooter}>
            <Text style={styles.kpiFooterText} numberOfLines={1}>
              Room + F&amp;B + Other
            </Text>
            <View style={styles.kpiBadge}>
              <Text style={styles.kpiBadgeText}>{occupancyPct}%</Text>
            </View>
          </View>
        </TouchableOpacity>

        {/* 2. ADR TODAY */}
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => onNavigateModule('reports')}
          style={styles.kpiCard}
        >
          <Text style={styles.kpiOverline}>ADR TODAY</Text>
          <Text style={styles.kpiBigVal} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {formatINR(adrToday)}
          </Text>
          <View style={styles.kpiFooter}>
            <Text style={styles.kpiFooterText} numberOfLines={1}>
              Avg Daily Rate
            </Text>
            <View style={styles.kpiBadge}>
              <Text style={styles.kpiBadgeText}>{occupiedCountForAdr} Rm</Text>
            </View>
          </View>
        </TouchableOpacity>

        {/* 3. REVPAR TODAY */}
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => onNavigateModule('reports')}
          style={styles.kpiCard}
        >
          <Text style={styles.kpiOverline}>REVPAR TODAY</Text>
          <Text style={styles.kpiBigVal} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {formatINR(revparToday)}
          </Text>
          <View style={styles.kpiFooter}>
            <Text style={styles.kpiFooterText} numberOfLines={1}>
              Per Sellable Room
            </Text>
            <View style={styles.kpiBadge}>
              <Text style={styles.kpiBadgeText}>{sellableRooms} Total</Text>
            </View>
          </View>
        </TouchableOpacity>

        {/* 4. ARRIVALS TODAY */}
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => onNavigateModule('frontDesk', 'reservations')}
          style={styles.kpiCard}
        >
          <Text style={styles.kpiOverline}>ARRIVALS TODAY</Text>
          <Text style={styles.kpiBigVal}>{todayArrivals.length}</Text>
          <View style={styles.kpiFooter}>
            <Text style={styles.kpiFooterText} numberOfLines={1}>
              Expected Today
            </Text>
            <View style={[styles.kpiBadge, { backgroundColor: COLORS.emeraldSoft }]}>
              <Text style={[styles.kpiBadgeText, { color: COLORS.emerald }]}>
                {arrivalsCheckedIn} In
              </Text>
            </View>
          </View>
        </TouchableOpacity>

        {/* 5. DEPARTURES TODAY */}
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => onNavigateModule('frontDesk', 'inhouse')}
          style={styles.kpiCard}
        >
          <Text style={styles.kpiOverline}>DEPARTURES TODAY</Text>
          <Text style={styles.kpiBigVal}>{todayDepartures.length}</Text>
          <View style={styles.kpiFooter}>
            <Text style={styles.kpiFooterText} numberOfLines={1}>
              Due Out Today
            </Text>
            <View style={[styles.kpiBadge, { backgroundColor: COLORS.amberSoft }]}>
              <Text style={[styles.kpiBadgeText, { color: COLORS.amber }]}>
                {departuresOut} Out
              </Text>
            </View>
          </View>
        </TouchableOpacity>

        {/* 6. IN-HOUSE GUESTS */}
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => onNavigateModule('frontDesk', 'inhouse')}
          style={styles.kpiCard}
        >
          <Text style={styles.kpiOverline}>IN-HOUSE GUESTS</Text>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 5 }}>
            <Text style={styles.kpiBigVal}>{inHouseStays.length}</Text>
            <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.textSecondary }}>
              ({inHouseGuestsTotal} Pax)
            </Text>
          </View>
          <View style={styles.kpiFooter}>
            <Text style={styles.kpiFooterText} numberOfLines={1}>
              {inHouseAdults}A, {inHouseChildren}C Active
            </Text>
          </View>
        </TouchableOpacity>
      </ScrollView>

      {/* ==================================================================== */}
      {/* ROW 2: 4 /admin STATUS & SNAPSHOT CARDS (1-ROW FINGER-SWIPEABLE)     */}
      {/* ==================================================================== */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.statusCardsScrollRow}
      >
        {/* CARD 1: ROOM STATUS */}
        <View style={styles.statusCard}>
          <View style={styles.statusCardHeader}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <BedDouble size={15} color={COLORS.emerald} />
              <Text style={styles.statusCardTitle}>ROOM STATUS</Text>
            </View>
            <TouchableOpacity onPress={() => onNavigateModule('rooms')}>
              <ArrowUpRight size={14} color={COLORS.goldDark} />
            </TouchableOpacity>
          </View>

          {[
            { label: 'Vacant', val: vacantRooms.length, Icon: BedDouble, color: COLORS.emerald, mod: 'rooms' as const },
            { label: 'Occupied', val: occupiedRooms.length, Icon: BedDouble, color: COLORS.blue, mod: 'frontDesk' as const },
            { label: 'Dirty', val: dirtyRooms.length, Icon: Sparkles, color: COLORS.amber, mod: 'housekeeping' as const },
            { label: 'Clean', val: vacantRooms.length, Icon: CheckCircle2, color: COLORS.emerald, mod: 'housekeeping' as const },
            { label: 'Out of Order', val: outOfOrderRooms.length, Icon: AlertTriangle, color: COLORS.rose, mod: 'rooms' as const },
            { label: 'Inspected', val: inspectedRooms.length, Icon: ShieldCheck, color: COLORS.indigo, mod: 'housekeeping' as const },
          ].map((row) => (
            <TouchableOpacity
              key={row.label}
              onPress={() => onNavigateModule(row.mod)}
              style={styles.statusListRow}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <row.Icon size={13} color={row.color} />
                <Text style={styles.statusListLabel}>{row.label}</Text>
              </View>
              <Text style={styles.statusListVal}>{row.val}</Text>
            </TouchableOpacity>
          ))}

          <View style={styles.statusCardFooter}>
            <Text style={styles.statusFooterLabel}>Total Rooms</Text>
            <Text style={styles.statusFooterVal}>{totalRooms}</Text>
          </View>
        </View>

        {/* CARD 2: HOUSEKEEPING STATUS */}
        <View style={styles.statusCard}>
          <View style={styles.statusCardHeader}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Sparkles size={15} color={COLORS.goldDark} />
              <Text style={styles.statusCardTitle}>HOUSEKEEPING</Text>
            </View>
            <TouchableOpacity onPress={() => onNavigateModule('housekeeping')}>
              <ArrowUpRight size={14} color={COLORS.goldDark} />
            </TouchableOpacity>
          </View>

          {[
            { label: 'Rooms to Clean', val: dirtyRooms.length, color: COLORS.amber },
            { label: 'Cleaning In Progress', val: cleaningInProgress, color: COLORS.blue },
            { label: 'Ready / Clean', val: vacantRooms.length, color: COLORS.emerald },
            { label: 'Pending Tasks', val: pendingCleaningTasks, color: COLORS.goldDark },
            { label: 'Laundry Orders', val: state.laundryOrders.length, color: COLORS.indigo },
            { label: 'Lost & Found', val: state.lostAndFound.length, color: COLORS.rose },
          ].map((row) => (
            <TouchableOpacity
              key={row.label}
              onPress={() => onNavigateModule('housekeeping')}
              style={styles.statusListRow}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={[styles.dotIndicator, { backgroundColor: row.color }]} />
                <Text style={styles.statusListLabel}>{row.label}</Text>
              </View>
              <Text style={styles.statusListVal}>{row.val}</Text>
            </TouchableOpacity>
          ))}

          <View style={styles.statusCardFooter}>
            <Text style={styles.statusFooterLabel}>Total Rooms</Text>
            <Text style={styles.statusFooterVal}>{totalRooms}</Text>
          </View>
        </View>

        {/* CARD 3: ALERTS & TASKS */}
        <View style={styles.statusCard}>
          <View style={styles.statusCardHeader}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Bell size={15} color={COLORS.rose} />
              <Text style={styles.statusCardTitle}>ALERTS &amp; TASKS</Text>
            </View>
            <TouchableOpacity onPress={() => onNavigateModule('notifications')}>
              <ArrowUpRight size={14} color={COLORS.goldDark} />
            </TouchableOpacity>
          </View>

          {[
            { label: 'Unpaid Folios', val: unpaidInvoicesCount, color: COLORS.rose, mod: 'invoice' as const },
            { label: 'Dirty Turnaround', val: dirtyRooms.length, color: COLORS.amber, mod: 'housekeeping' as const },
            { label: 'Due-Out Today', val: todayDepartures.length, color: COLORS.blue, mod: 'frontDesk' as const },
            { label: 'Low Stock Store', val: lowStockCount, color: COLORS.rose, mod: 'inventory' as const },
            { label: 'Unread Alerts', val: unreadAlertsCount, color: COLORS.goldDark, mod: 'notifications' as const },
          ].map((row) => (
            <TouchableOpacity
              key={row.label}
              onPress={() => onNavigateModule(row.mod)}
              style={styles.statusListRow}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <View style={[styles.dotIndicator, { backgroundColor: row.color }]} />
                <Text style={styles.statusListLabel}>{row.label}</Text>
              </View>
              <Text style={styles.statusListVal}>{row.val}</Text>
            </TouchableOpacity>
          ))}

          <View style={styles.statusCardFooter}>
            <Text style={styles.statusFooterLabel}>Active Alerts</Text>
            <Text style={styles.statusFooterVal}>{dirtyRooms.length + unpaidInvoicesCount}</Text>
          </View>
        </View>

        {/* CARD 4: QUICK SNAPSHOT */}
        <View style={styles.statusCard}>
          <View style={styles.statusCardHeader}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <BarChart3 size={15} color={COLORS.indigo} />
              <Text style={styles.statusCardTitle}>QUICK SNAPSHOT</Text>
            </View>
            <TouchableOpacity onPress={() => onNavigateModule('finance')}>
              <ArrowUpRight size={14} color={COLORS.goldDark} />
            </TouchableOpacity>
          </View>

          {[
            { label: 'Occupancy Rate', val: `${occupancyPct}%`, mod: 'stayOverview' as const },
            { label: 'Reserved Rooms', val: String(reservedRooms.length), mod: 'frontDesk' as const },
            { label: 'POS Orders Today', val: String(state.posOrders.length), mod: 'pos' as const },
            { label: 'F&B Today', val: formatINR(todayPosRev), mod: 'pos' as const },
            { label: 'Total Staff', val: String(state.staff.length), mod: 'staff' as const },
          ].map((row) => (
            <TouchableOpacity
              key={row.label}
              onPress={() => onNavigateModule(row.mod)}
              style={styles.statusListRow}
            >
              <Text style={styles.statusListLabel}>{row.label}</Text>
              <Text style={styles.statusListVal}>{row.val}</Text>
            </TouchableOpacity>
          ))}

          <View style={styles.statusCardFooter}>
            <Text style={styles.statusFooterLabel}>Today Revenue</Text>
            <Text style={styles.statusFooterVal}>{formatINR(todayRevenue)}</Text>
          </View>
        </View>
      </ScrollView>

      {/* ==================================================================== */}
      {/* ROW 3: LIVE ROOM STATUS RACK (INTERACTIVE ROOM GRID — MATCHES /admin) */}
      {/* ==================================================================== */}
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 }}>
            <BedDouble size={16} color={COLORS.goldDark} />
            <Text style={styles.sectionTitle} numberOfLines={1}>
              Live Room Status Rack
            </Text>
          </View>
          <TouchableOpacity onPress={() => onNavigateModule('rooms')} style={styles.linkBtn}>
            <Text style={styles.linkBtnText}>Manage</Text>
            <ArrowUpRight size={13} color={COLORS.goldDark} />
          </TouchableOpacity>
        </View>

        {/* Rack Filter Chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6, marginBottom: 10 }}
        >
          {(['All', 'Vacant', 'Occupied', 'Dirty', 'Reserved'] as const).map((f) => {
            const active = rackFilter === f;
            return (
              <TouchableOpacity
                key={f}
                onPress={() => setRackFilter(f)}
                style={[styles.filterPill, active && styles.filterPillActive]}
              >
                <Text style={[styles.filterPillText, active && styles.filterPillTextActive]}>
                  {f}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {rackRooms.length === 0 ? (
          <Text style={styles.emptyText}>No rooms in this status filter.</Text>
        ) : (
          <View style={styles.rackGrid}>
            {rackRooms.slice(0, 18).map((rm) => {
              const isOcc = rm.status === 'Occupied';
              const isDirty = rm.status === 'Dirty';
              const isRes = rm.status === 'Reserved';
              const isBlk = rm.status === 'Blocked' || rm.status === 'Out of Service';
              const activeGuest = isOcc
                ? inHouseStays.find((b) => String(b.roomNumber) === String(rm.number))
                : null;
              const palette = isOcc
                ? { bg: COLORS.roseSoft, border: COLORS.roseBorder, text: COLORS.rose }
                : isDirty
                ? { bg: COLORS.amberSoft, border: COLORS.amberBorder, text: COLORS.amber }
                : isRes
                ? { bg: COLORS.blueSoft, border: COLORS.blueBorder, text: COLORS.blue }
                : isBlk
                ? { bg: '#F1F5F9', border: COLORS.border, text: COLORS.textSecondary }
                : { bg: COLORS.emeraldSoft, border: COLORS.emeraldBorder, text: COLORS.emerald };

              return (
                <TouchableOpacity
                  key={rm.id}
                  activeOpacity={0.82}
                  onPress={() =>
                    onNavigateModule(
                      isOcc ? 'frontDesk' : isDirty ? 'housekeeping' : 'frontDesk',
                      isOcc ? 'inhouse' : 'checkin'
                    )
                  }
                  style={[
                    styles.rackTile,
                    { backgroundColor: palette.bg, borderColor: palette.border },
                  ]}
                >
                  <Text style={[styles.rackNum, { color: COLORS.espresso }]} numberOfLines={1}>
                    Rm {rm.number}
                  </Text>
                  <Text style={[styles.rackStatus, { color: palette.text }]} numberOfLines={1}>
                    {activeGuest ? activeGuest.guestName : rm.status}
                  </Text>
                  <Text style={styles.rackRate} numberOfLines={1}>
                    ₹{rm.rate || 0}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </View>

      {/* ==================================================================== */}
      {/* ROW 4: TODAY'S OPERATIONS (ARRIVALS / DEPARTURES / IN-HOUSE / RECENT) */}
      {/* ==================================================================== */}
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle} numberOfLines={1}>
            Today&apos;s Front Desk Operations
          </Text>
          <TouchableOpacity onPress={() => onNavigateModule('frontDesk')} style={styles.linkBtn}>
            <Text style={styles.linkBtnText}>Open Desk</Text>
            <ArrowUpRight size={13} color={COLORS.goldDark} />
          </TouchableOpacity>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 6, marginBottom: 10 }}
        >
          {[
            { id: 'arrivals' as const, label: `Arrivals (${todayArrivals.length})` },
            { id: 'departures' as const, label: `Departures (${todayDepartures.length})` },
            { id: 'inhouse' as const, label: `In-House (${inHouseStays.length})` },
            { id: 'recent' as const, label: `Recent (${Math.min(8, activeBookings.length)})` },
          ].map((t) => {
            const active = opsTab === t.id;
            return (
              <TouchableOpacity
                key={t.id}
                onPress={() => setOpsTab(t.id)}
                style={[styles.filterPill, active && styles.filterPillActive]}
              >
                <Text style={[styles.filterPillText, active && styles.filterPillTextActive]}>
                  {t.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {opsList.length === 0 ? (
          <Text style={styles.emptyText}>No stays in this tab for today.</Text>
        ) : (
          opsList.map((b) => {
            const isNoGst =
              b.isWithoutGst === true ||
              b.gstInvoice === false ||
              (b.gstRate !== undefined && Number(b.gstRate) <= 0);
            return (
              <TouchableOpacity
                key={b.id}
                activeOpacity={0.82}
                onPress={() =>
                  onNavigateModule('frontDesk', b.isCheckedIn ? 'inhouse' : 'reservations')
                }
                style={styles.bookingRow}
              >
                <View style={{ flex: 1, marginRight: 10 }}>
                  <Text style={styles.guestName} numberOfLines={1}>
                    {b.guestName || b.customerName}
                  </Text>
                  <Text style={styles.bookingMeta} numberOfLines={1}>
                    Rm {b.roomNumber} • {b.checkInDate} → {b.checkOutDate}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end', flexShrink: 0 }}>
                  <Text style={styles.amountText}>
                    {formatINR(b.totalPayable || b.bookingAmount || 0)}
                  </Text>
                  <View style={styles.rowBadges}>
                    <View
                      style={[
                        styles.miniBadge,
                        { backgroundColor: isNoGst ? COLORS.amberSoft : COLORS.emeraldSoft },
                      ]}
                    >
                      <Text
                        style={[
                          styles.miniBadgeText,
                          { color: isNoGst ? COLORS.amber : COLORS.emerald },
                        ]}
                      >
                        {isNoGst ? 'No GST' : `GST ${b.gstRate || 5}%`}
                      </Text>
                    </View>
                    <View style={[styles.miniBadge, { backgroundColor: '#F1F5F9' }]}>
                      <Text style={[styles.miniBadgeText, { color: COLORS.textSecondary }]}>
                        {b.status}
                      </Text>
                    </View>
                  </View>
                </View>
              </TouchableOpacity>
            );
          })
        )}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 12, paddingBottom: 28, gap: 12 },
  headerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E8DEC8',
    gap: 10,
  },
  pageTitle: {
    fontSize: 21,
    fontWeight: '800',
    color: COLORS.espresso,
    letterSpacing: -0.3,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 11,
    height: 40,
  },
  searchInput: {
    flex: 1,
    fontSize: 12.5,
    color: COLORS.textPrimary,
    paddingVertical: 0,
  },
  searchResultsBox: {
    backgroundColor: '#FAF7F0',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E5DAC3',
    padding: 6,
  },
  searchResultRow: {
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#EFE6D2',
  },
  searchResultTitle: { fontSize: 12.5, fontWeight: '800', color: COLORS.espresso },
  searchResultSub: { fontSize: 10.5, color: COLORS.textSecondary, marginTop: 1 },
  emptyMiniText: { fontSize: 11.5, color: COLORS.textMuted, padding: 8 },
  headerActionsRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  darkPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.espresso,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    flex: 1.2,
  },
  darkPrimaryBtnText: { fontSize: 12, fontWeight: '800', color: COLORS.goldBright },
  goldSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: COLORS.gold,
    borderWidth: 1,
    borderColor: COLORS.goldDark,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    flex: 0.8,
  },
  goldSecondaryBtnText: { fontSize: 12, fontWeight: '800', color: COLORS.espresso },
  datePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    alignSelf: 'flex-start',
    backgroundColor: '#FAF6EE',
    borderWidth: 1,
    borderColor: '#E5D5B2',
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 7,
  },
  datePillText: { fontSize: 11.5, fontWeight: '700', color: COLORS.espresso },
  alertBanner: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  renewChip: {
    backgroundColor: COLORS.gold,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.goldDark,
  },
  kpiScrollRow: {
    flexDirection: 'row',
    gap: 10,
    paddingRight: 6,
  },
  kpiCard: {
    width: 170,
    minHeight: 104,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 13,
    borderWidth: 1,
    borderColor: '#E8DEC8',
    justifyContent: 'space-between',
  },
  kpiOverline: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: '#7A6A53',
  },
  kpiBigVal: {
    fontSize: 21,
    fontWeight: '900',
    color: COLORS.espresso,
    marginTop: 4,
  },
  kpiFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    paddingTop: 7,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    gap: 6,
  },
  kpiFooterText: { fontSize: 10.5, color: COLORS.textSecondary, fontWeight: '600', flex: 1 },
  kpiBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  kpiBadgeText: { fontSize: 9.5, fontWeight: '800', color: COLORS.textPrimary },
  statusCardsScrollRow: {
    flexDirection: 'row',
    gap: 10,
    paddingRight: 6,
  },
  statusCard: {
    width: 248,
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 13,
    borderWidth: 1,
    borderColor: '#E8DEC8',
    justifyContent: 'space-between',
  },
  statusCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    marginBottom: 4,
  },
  statusCardTitle: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
    color: COLORS.espresso,
  },
  statusListRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: '#F8FAFC',
  },
  statusListLabel: { fontSize: 12, fontWeight: '600', color: COLORS.textPrimary },
  statusListVal: { fontSize: 12.5, fontWeight: '800', color: COLORS.espresso },
  dotIndicator: { width: 8, height: 8, borderRadius: 4 },
  statusCardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 9,
    marginTop: 4,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
  },
  statusFooterLabel: { fontSize: 11.5, fontWeight: '800', color: COLORS.espresso },
  statusFooterVal: { fontSize: 12.5, fontWeight: '900', color: COLORS.espresso },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E8DEC8',
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    gap: 8,
  },
  sectionTitle: { flex: 1, fontSize: 14, fontWeight: '800', color: COLORS.espresso },
  linkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#FAF6EE',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#EADBC0',
  },
  linkBtnText: { fontSize: 11, fontWeight: '800', color: COLORS.goldDark },
  filterPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#F4F6F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  filterPillActive: {
    backgroundColor: COLORS.espresso,
    borderColor: COLORS.espresso,
  },
  filterPillText: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary },
  filterPillTextActive: { color: COLORS.goldBright, fontWeight: '800' },
  rackGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  rackTile: {
    width: '31%',
    borderRadius: 11,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderWidth: 1,
  },
  rackNum: { fontSize: 12, fontWeight: '900' },
  rackStatus: { fontSize: 10, fontWeight: '700', marginTop: 2 },
  rackRate: { fontSize: 9.5, fontWeight: '700', color: COLORS.textSecondary, marginTop: 2 },
  emptyText: { fontSize: 12, color: COLORS.textMuted, paddingVertical: 10 },
  bookingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  guestName: { fontSize: 13, fontWeight: '800', color: COLORS.textPrimary },
  bookingMeta: { fontSize: 11, color: COLORS.textSecondary, marginTop: 2 },
  amountText: { fontSize: 13, fontWeight: '800', color: COLORS.textPrimary },
  rowBadges: { flexDirection: 'row', gap: 5, marginTop: 4 },
  miniBadge: { paddingHorizontal: 7, paddingVertical: 2.5, borderRadius: 6 },
  miniBadgeText: { fontSize: 9.5, fontWeight: '800' },
});
