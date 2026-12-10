import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  Modal,
  Alert,
} from 'react-native';
import {
  ArrowLeftRight,
  BedDouble,
  Calendar,
  CalendarPlus,
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Search,
  Sparkles,
  LogIn,
  LogOut,
  Plus,
  UtensilsCrossed,
  KeyRound,
  TrendingUp,
  TrendingDown,
  X,
} from 'lucide-react-native';
import { usePms } from '../context/PmsContext';
import { COLORS } from '../theme/colors';
import { AdminModuleId } from '../types/pms';
import { daysRemainingSafe } from '../utils/iosPlatformHelpers';
import { addDaysIst, getTodayIst } from '../utils/reportingDates';
import {
  computeDashboardMetrics,
  LiveRackFilter,
  MetricDelta,
  RoomRackCardInfo,
} from '../utils/dashboardMetrics';
import type { FrontDeskPrefill, FrontSubMode } from './FrontDeskScreen';
import type { ReportViewId } from '../utils/reportsEngine';

export interface PosRoomServiceTarget {
  bookingId?: string;
  roomNumber: string;
  guestName?: string;
  nonce: number;
}

interface DashboardScreenProps {
  onNavigateModule: (
    mod: AdminModuleId,
    frontSubMode?: FrontSubMode,
    prefill?: FrontDeskPrefill
  ) => void;
  onOpenPosRoomService?: (target: PosRoomServiceTarget) => void;
  onOpenReport?: (reportId: ReportViewId) => void;
}

function formatINR(val: number): string {
  return `₹${Math.round(Number(val || 0)).toLocaleString('en-IN')}`;
}

export const DashboardScreen: React.FC<DashboardScreenProps> = ({
  onNavigateModule,
  onOpenPosRoomService,
  onOpenReport,
}) => {
  const {
    state,
    syncing,
    refreshLiveState,
    hotelProfile,
    updateRoomStatusOrRate,
    assignRoomToBooking,
    transferGuestRoom,
  } = usePms();

  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayIst());
  const [showDateInput, setShowDateInput] = useState(false);
  const [dateDraft, setDateDraft] = useState(() => getTodayIst());
  const [searchQuery, setSearchQuery] = useState('');
  const [rackFilter, setRackFilter] = useState<LiveRackFilter>('All');

  // Assign Room Modal
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignBookingId, setAssignBookingId] = useState('');
  const [assignRoomNo, setAssignRoomNo] = useState('');
  const [assignBusy, setAssignBusy] = useState(false);

  // Room Move Modal
  const [moveModalOpen, setMoveModalOpen] = useState(false);
  const [moveBookingId, setMoveBookingId] = useState('');
  const [moveRoomNo, setMoveRoomNo] = useState('');
  const [keepOriginalRate, setKeepOriginalRate] = useState(true);
  const [moveBusy, setMoveBusy] = useState(false);

  const metrics = useMemo(
    () => computeDashboardMetrics(state, hotelProfile, selectedDate),
    [state, hotelProfile, selectedDate]
  );

  const isViewingToday = metrics.selectedDate === metrics.todayIst;

  const availableCleanRooms = useMemo(
    () =>
      state.rooms.filter(
        (r) => r.status === 'Available' || r.status === 'Clean'
      ),
    [state.rooms]
  );

  // Global search filter across rooms & bookings
  const q = searchQuery.trim().toLowerCase();
  const searchMatches = useMemo(() => {
    if (!q) return [];
    const bkgMatches = state.bookings
      .filter((b) => {
        const st = String(b.status || '').toLowerCase();
        if (st === 'cancelled' || st === 'no show' || st === 'no-show') return false;
        return `${b.guestName || ''} ${b.mobile || ''} ${b.roomNumber || ''} ${b.bookingNo || ''}`
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 5)
      .map((b) => ({
        id: `bkg-${b.id}`,
        title: `${b.guestName || 'Guest'} • Rm ${b.roomNumber || 'Unassigned'}`,
        sub: `${b.checkInDate} → ${b.checkOutDate} • ${b.status}`,
        onPress: () =>
          onNavigateModule('frontDesk', b.isCheckedIn ? 'inhouse' : 'reservations'),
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
  }, [q, state.bookings, state.rooms, onNavigateModule]);

  // Filtered category-grouped Live Room Rack
  const filteredCategories = useMemo(() => {
    return metrics.rackByCategory
      .map((cat) => ({
        ...cat,
        cards:
          rackFilter === 'All'
            ? cat.cards
            : cat.cards.filter((c) => c.displayState === rackFilter),
      }))
      .filter((cat) => cat.cards.length > 0);
  }, [metrics.rackByCategory, rackFilter]);

  // Membership banner check
  const subscriptionDaysLeft = daysRemainingSafe(hotelProfile?.subscriptionEndDate);
  const isMembershipExpired =
    hotelProfile?.subscriptionStatus === 'Expired' ||
    (subscriptionDaysLeft !== null && subscriptionDaysLeft < 0);
  const isMembershipExpiring =
    !isMembershipExpired && subscriptionDaysLeft !== null && subscriptionDaysLeft <= 30;

  const openReportOrModule = (reportId: ReportViewId) => {
    if (onOpenReport) {
      onOpenReport(reportId);
    } else {
      onNavigateModule('reports');
    }
  };

  const handleRoomClean = async (card: RoomRackCardInfo) => {
    await updateRoomStatusOrRate(card.room.id, 'Available');
  };

  const handleOpenAssignModal = () => {
    const firstBkg = metrics.unassignedBookings[0];
    const firstRm = availableCleanRooms[0];
    setAssignBookingId(firstBkg?.id || '');
    setAssignRoomNo(firstRm?.number || '');
    setAssignModalOpen(true);
  };

  const handleConfirmAssign = async () => {
    if (!assignBookingId || !assignRoomNo) {
      Alert.alert('Select Both', 'Choose a booking and an available room.');
      return;
    }
    setAssignBusy(true);
    const res = await assignRoomToBooking(assignBookingId, assignRoomNo);
    setAssignBusy(false);
    if (!res.ok) {
      Alert.alert('Assign Failed', res.error || 'Could not assign room.');
      return;
    }
    setAssignModalOpen(false);
    Alert.alert('Room Assigned', `Room ${assignRoomNo} has been assigned successfully.`);
  };

  const handleOpenMoveModal = () => {
    const firstInHouse = metrics.inHouseStays[0];
    const firstRm = availableCleanRooms[0];
    setMoveBookingId(firstInHouse?.id || '');
    setMoveRoomNo(firstRm?.number || '');
    setKeepOriginalRate(true);
    setMoveModalOpen(true);
  };

  const handleConfirmMove = async () => {
    if (!moveBookingId || !moveRoomNo) {
      Alert.alert('Select Both', 'Choose an in-house guest and a destination room.');
      return;
    }
    setMoveBusy(true);
    const res = await transferGuestRoom(moveBookingId, moveRoomNo, undefined, keepOriginalRate);
    setMoveBusy(false);
    if (!res.ok) {
      Alert.alert('Room Move Failed', res.error || 'Could not transfer guest.');
      return;
    }
    setMoveModalOpen(false);
    Alert.alert('Room Moved', `Guest transferred to Room ${moveRoomNo}. Old room marked Dirty.`);
  };

  const renderDeltaBadge = (delta: MetricDelta) => {
    const isUp = delta.direction === 'up';
    const isDown = delta.direction === 'down';
    return (
      <View
        style={[
          styles.deltaPill,
          isUp
            ? styles.deltaPillUp
            : isDown
            ? styles.deltaPillDown
            : styles.deltaPillFlat,
        ]}
      >
        {isUp ? (
          <TrendingUp size={10} color={COLORS.emerald} />
        ) : isDown ? (
          <TrendingDown size={10} color={COLORS.rose} />
        ) : null}
        <Text
          style={[
            styles.deltaText,
            isUp
              ? { color: COLORS.emerald }
              : isDown
              ? { color: COLORS.rose }
              : { color: COLORS.textSecondary },
          ]}
        >
          {delta.label}
        </Text>
      </View>
    );
  };

  const rackBadgeStyle = (st: RoomRackCardInfo['displayState']) => {
    switch (st) {
      case 'Occupied':
        return { bg: COLORS.blueSoft, border: COLORS.blueBorder, text: COLORS.blue };
      case 'Booked':
        return { bg: COLORS.purpleSoft, border: '#DDD6FE', text: COLORS.purple };
      case 'Dirty':
        return { bg: COLORS.amberSoft, border: COLORS.amberBorder, text: COLORS.amber };
      case 'Blocked':
        return { bg: COLORS.roseSoft, border: COLORS.roseBorder, text: COLORS.rose };
      default:
        return { bg: COLORS.emeraldSoft, border: COLORS.emeraldBorder, text: COLORS.emerald };
    }
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={syncing} onRefresh={refreshLiveState} />}
    >
      {/* ==================================================================== */}
      {/* HEADER + GLOBAL SEARCH + OPERATIONAL DATE BAR (EXACT /admin PARITY)  */}
      {/* ==================================================================== */}
      <View style={styles.headerCard}>
        <View style={styles.headerTitleRow}>
          <View>
            <Text style={styles.pageTitle}>Dashboard</Text>
            <Text style={styles.pageSub}>Live Property Control Center (IST)</Text>
          </View>
          <View style={styles.occPill}>
            <Text style={styles.occPillText}>{metrics.occupancyPct}% Occ</Text>
          </View>
        </View>

        {/* Global Search */}
        <View style={styles.searchWrap}>
          <Search size={15} color={COLORS.textMuted} />
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search guests, rooms, reservations..."
            placeholderTextColor={COLORS.textMuted}
            style={styles.searchInput}
          />
          {searchQuery.length > 0 ? (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <X size={15} color={COLORS.textMuted} />
            </TouchableOpacity>
          ) : null}
        </View>

        {q.length > 0 ? (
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
        ) : null}

        {/* Operational Date Bar */}
        <View style={styles.dateBarRow}>
          <TouchableOpacity
            onPress={() => {
              const prev = addDaysIst(selectedDate, -1);
              setSelectedDate(prev);
              setDateDraft(prev);
            }}
            style={styles.dateArrowBtn}
          >
            <ChevronLeft size={16} color={COLORS.espresso} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => {
              setDateDraft(selectedDate);
              setShowDateInput((v) => !v);
            }}
            style={styles.datePillCenter}
          >
            <Calendar size={13} color={COLORS.goldDark} />
            <Text style={styles.datePillText} numberOfLines={1}>
              {metrics.formattedDateLabel}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => {
              const next = addDaysIst(selectedDate, 1);
              setSelectedDate(next);
              setDateDraft(next);
            }}
            style={styles.dateArrowBtn}
          >
            <ChevronRight size={16} color={COLORS.espresso} />
          </TouchableOpacity>

          {!isViewingToday ? (
            <TouchableOpacity
              onPress={() => {
                const t = getTodayIst();
                setSelectedDate(t);
                setDateDraft(t);
                setShowDateInput(false);
              }}
              style={styles.resetTodayBtn}
            >
              <Text style={styles.resetTodayText}>Today</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        {showDateInput ? (
          <View style={styles.customDateRow}>
            <TextInput
              value={dateDraft}
              onChangeText={setDateDraft}
              placeholder="YYYY-MM-DD"
              placeholderTextColor={COLORS.textMuted}
              style={styles.customDateInput}
            />
            <TouchableOpacity
              onPress={() => {
                if (/^\d{4}-\d{2}-\d{2}$/.test(dateDraft.trim())) {
                  setSelectedDate(dateDraft.trim());
                  setShowDateInput(false);
                } else {
                  Alert.alert('Invalid Date', 'Enter date in YYYY-MM-DD format.');
                }
              }}
              style={styles.applyDateBtn}
            >
              <Text style={styles.applyDateText}>Go</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* Top Primary Buttons */}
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
            style={styles.goldOutlineBtn}
          >
            <LogIn size={14} color={COLORS.goldDark} />
            <Text style={styles.goldOutlineBtnText}>Walk-In</Text>
          </TouchableOpacity>
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => onNavigateModule('pos')}
            style={styles.goldOutlineBtn}
          >
            <UtensilsCrossed size={14} color={COLORS.goldDark} />
            <Text style={styles.goldOutlineBtnText}>POS</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Membership Expiry Alert */}
      {isMembershipExpired || isMembershipExpiring ? (
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => onNavigateModule('profile')}
          style={[
            styles.membershipBanner,
            isMembershipExpired ? styles.membershipBannerDanger : styles.membershipBannerWarn,
          ]}
        >
          <View style={styles.rowCenterGap}>
            {isMembershipExpired ? (
              <AlertTriangle size={16} color={COLORS.rose} />
            ) : (
              <ShieldCheck size={16} color={COLORS.amber} />
            )}
            <Text
              style={[
                styles.membershipTitle,
                { color: isMembershipExpired ? COLORS.rose : COLORS.amber },
              ]}
            >
              {isMembershipExpired
                ? 'Subscription Expired — Tap to Renew'
                : `Subscription Renews in ${subscriptionDaysLeft} day(s)`}
            </Text>
          </View>
        </TouchableOpacity>
      ) : null}

      {/* ==================================================================== */}
      {/* PART 1: 6 CORE KPI CARDS (1-ROW HORIZONTAL SWIPEABLE RAIL)           */}
      {/* ==================================================================== */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.kpiScrollRow}
      >
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => openReportOrModule('daily_sales')}
          style={[styles.kpiCard, styles.kpiCardGold]}
        >
          <Text style={styles.kpiLabel} numberOfLines={1}>{"TODAY'S REVENUE"}</Text>
          <Text style={styles.kpiValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {formatINR(metrics.todaysRevenue)}
          </Text>
          <Text style={styles.kpiSub} numberOfLines={1}>
            Room {formatINR(metrics.todaysRoomRevenue)} • F&B {formatINR(metrics.todaysFnbRevenue)}
          </Text>
          <View style={styles.kpiFooterRow}>
            {renderDeltaBadge(metrics.revenueDelta)}
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => openReportOrModule('revenue_journal')}
          style={styles.kpiCard}
        >
          <Text style={styles.kpiLabel} numberOfLines={1}>ADR TODAY</Text>
          <Text style={styles.kpiValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {formatINR(metrics.adrToday)}
          </Text>
          <Text style={styles.kpiSub} numberOfLines={1}>Avg Daily Room Rate</Text>
          <View style={styles.kpiFooterRow}>
            {renderDeltaBadge(metrics.adrDelta)}
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => onNavigateModule('stayOverview')}
          style={styles.kpiCard}
        >
          <Text style={styles.kpiLabel} numberOfLines={1}>REVPAR TODAY</Text>
          <Text style={styles.kpiValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {formatINR(metrics.revParToday)}
          </Text>
          <Text style={styles.kpiSub} numberOfLines={1}>
            {metrics.roomStatus.occupied}/{metrics.roomStatus.totalRooms} Occupied ({metrics.occupancyPct}%)
          </Text>
          <View style={styles.kpiFooterRow}>
            {renderDeltaBadge(metrics.revParDelta)}
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => openReportOrModule('arrivals_departures')}
          style={styles.kpiCard}
        >
          <Text style={styles.kpiLabel} numberOfLines={1}>ARRIVALS TODAY</Text>
          <Text style={[styles.kpiValue, { color: COLORS.emerald }]}>
            {metrics.arrivalsTodayCount}
          </Text>
          <Text style={styles.kpiSub} numberOfLines={1}>
            Expected on {metrics.selectedDate.slice(5)}
          </Text>
          <View style={styles.kpiFooterRow}>
            <View style={[styles.deltaPill, styles.deltaPillUp]}>
              <Text style={[styles.deltaText, { color: COLORS.emerald }]}>
                {metrics.arrivalsCheckedInCount} Checked In
              </Text>
            </View>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => openReportOrModule('arrivals_departures')}
          style={styles.kpiCard}
        >
          <Text style={styles.kpiLabel} numberOfLines={1}>DEPARTURES TODAY</Text>
          <Text style={[styles.kpiValue, { color: COLORS.amber }]}>
            {metrics.departuresTodayCount}
          </Text>
          <Text style={styles.kpiSub} numberOfLines={1}>Due Out Today</Text>
          <View style={styles.kpiFooterRow}>
            <View style={[styles.deltaPill, { backgroundColor: COLORS.amberSoft }]}>
              <Text style={[styles.deltaText, { color: COLORS.amber }]}>
                {metrics.departuresCompletedCount} Checked Out
              </Text>
            </View>
          </View>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => onNavigateModule('frontDesk', 'inhouse')}
          style={styles.kpiCard}
        >
          <Text style={styles.kpiLabel} numberOfLines={1}>IN-HOUSE GUESTS</Text>
          <Text style={[styles.kpiValue, { color: COLORS.blue }]}>
            {metrics.inHouseGuestsTotal}
          </Text>
          <Text style={styles.kpiSub} numberOfLines={1}>
            {metrics.inHouseRoomsCount} Rooms Occupied
          </Text>
          <View style={styles.kpiFooterRow}>
            <View style={[styles.deltaPill, { backgroundColor: COLORS.blueSoft }]}>
              <Text style={[styles.deltaText, { color: COLORS.blue }]}>
                {metrics.inHouseAdults}A • {metrics.inHouseChildren}C Active
              </Text>
            </View>
          </View>
        </TouchableOpacity>
      </ScrollView>

      {/* ==================================================================== */}
      {/* PART 2: 4 OPERATIONAL STATUS CARDS (1-ROW HORIZONTAL SWIPEABLE)      */}
      {/* ==================================================================== */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.opsScrollRow}
      >
        {/* 1. Room Status */}
        <View style={styles.opsCard}>
          <View style={styles.opsCardHeader}>
            <Text style={styles.opsCardTitle}>Room Status</Text>
            <TouchableOpacity onPress={() => onNavigateModule('rooms')}>
              <Text style={styles.linkMini}>Total: {metrics.roomStatus.totalRooms}</Text>
            </TouchableOpacity>
          </View>
          {[
            { label: 'Vacant', val: metrics.roomStatus.vacant, color: COLORS.emerald, filter: 'Available' as LiveRackFilter },
            { label: 'Occupied', val: metrics.roomStatus.occupied, color: COLORS.blue, filter: 'Occupied' as LiveRackFilter },
            { label: 'Dirty', val: metrics.roomStatus.dirty, color: COLORS.amber, filter: 'Dirty' as LiveRackFilter },
            { label: 'Clean', val: metrics.roomStatus.clean, color: '#0D9488', filter: 'Available' as LiveRackFilter },
            { label: 'Out of Order', val: metrics.roomStatus.outOfOrder, color: COLORS.rose, filter: 'Blocked' as LiveRackFilter },
            { label: 'Inspected', val: metrics.roomStatus.inspected, color: COLORS.purple, filter: 'All' as LiveRackFilter },
          ].map((row) => (
            <TouchableOpacity
              key={row.label}
              onPress={() => setRackFilter(row.filter)}
              style={styles.statRow}
            >
              <View style={styles.rowCenterGap}>
                <View style={[styles.dot, { backgroundColor: row.color }]} />
                <Text style={styles.statLabel}>{row.label}</Text>
              </View>
              <Text style={[styles.statVal, { color: row.color }]}>{row.val}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* 2. Housekeeping Status */}
        <View style={styles.opsCard}>
          <View style={styles.opsCardHeader}>
            <Text style={styles.opsCardTitle}>Housekeeping</Text>
            <TouchableOpacity onPress={() => onNavigateModule('housekeeping')}>
              <Text style={styles.linkMini}>Open →</Text>
            </TouchableOpacity>
          </View>
          {[
            { label: 'Rooms to Clean', val: metrics.housekeepingStatus.roomsToClean, color: COLORS.amber },
            { label: 'Cleaning In Progress', val: metrics.housekeepingStatus.cleaningInProgress, color: COLORS.blue },
            { label: 'Ready Rooms', val: metrics.housekeepingStatus.readyRooms, color: COLORS.emerald },
            { label: 'Inspection Pending', val: metrics.housekeepingStatus.inspectionPending, color: COLORS.purple },
          ].map((row) => (
            <TouchableOpacity
              key={row.label}
              onPress={() => onNavigateModule('housekeeping')}
              style={styles.statRow}
            >
              <View style={styles.rowCenterGap}>
                <View style={[styles.dot, { backgroundColor: row.color }]} />
                <Text style={styles.statLabel}>{row.label}</Text>
              </View>
              <Text style={[styles.statVal, { color: row.color }]}>{row.val}</Text>
            </TouchableOpacity>
          ))}
          <View style={styles.opsCardFooter}>
            <Text style={styles.opsFooterLabel}>Total Inventory</Text>
            <Text style={styles.opsFooterVal}>{metrics.housekeepingStatus.totalRooms} Rooms</Text>
          </View>
        </View>

        {/* 3. Alerts & Tasks */}
        <View style={styles.opsCard}>
          <View style={styles.opsCardHeader}>
            <Text style={styles.opsCardTitle}>Alerts & Tasks</Text>
            <AlertTriangle size={14} color={COLORS.amber} />
          </View>
          {[
            {
              label: 'Late Check-outs',
              val: metrics.alertsAndTasks.lateCheckouts,
              danger: metrics.alertsAndTasks.lateCheckouts > 0,
              onPress: () => onNavigateModule('frontDesk', 'inhouse'),
            },
            {
              label: 'Early Arrivals',
              val: metrics.alertsAndTasks.earlyArrivals,
              danger: false,
              onPress: () => onNavigateModule('frontDesk', 'reservations'),
            },
            {
              label: 'VIP Arrivals',
              val: metrics.alertsAndTasks.vipArrivals,
              danger: false,
              onPress: () => onNavigateModule('frontDesk', 'reservations'),
            },
            {
              label: 'Pending Payments',
              val: metrics.alertsAndTasks.pendingPayments,
              danger: metrics.alertsAndTasks.pendingPayments > 0,
              onPress: () => openReportOrModule('pending_dues'),
            },
            {
              label: 'Open Maintenance',
              val: metrics.alertsAndTasks.openMaintenance,
              danger: metrics.alertsAndTasks.openMaintenance > 0,
              onPress: () => onNavigateModule('rooms'),
            },
            {
              label: 'Overbookings',
              val: metrics.alertsAndTasks.overbookings,
              danger: metrics.alertsAndTasks.overbookings > 0,
              onPress: () => onNavigateModule('stayOverview'),
            },
          ].map((row) => (
            <TouchableOpacity key={row.label} onPress={row.onPress} style={styles.statRow}>
              <Text style={styles.statLabel}>{row.label}</Text>
              <View
                style={[
                  styles.countChip,
                  row.danger ? styles.countChipDanger : styles.countChipNeutral,
                ]}
              >
                <Text
                  style={[
                    styles.countChipText,
                    { color: row.danger ? COLORS.rose : COLORS.textPrimary },
                  ]}
                >
                  {row.val}
                </Text>
              </View>
            </TouchableOpacity>
          ))}
        </View>

        {/* 4. Reservations Snapshot + Expected Occ Tomorrow */}
        <View style={styles.opsCard}>
          <View style={styles.opsCardHeader}>
            <Text style={styles.opsCardTitle}>Reservations Snapshot</Text>
            <CalendarPlus size={14} color={COLORS.goldDark} />
          </View>
          {[
            {
              label: "Today's Bookings",
              val: metrics.reservationsSnapshot.todaysBookings,
              color: COLORS.blue,
              onPress: () => onNavigateModule('frontDesk', 'reservations'),
            },
            {
              label: 'Walk-ins',
              val: metrics.reservationsSnapshot.walkIns,
              color: COLORS.emerald,
              onPress: () => onNavigateModule('frontDesk', 'inhouse'),
            },
            {
              label: 'Cancelled',
              val: metrics.reservationsSnapshot.cancelled,
              color: COLORS.rose,
              onPress: () => openReportOrModule('noshows_cancellations'),
            },
            {
              label: 'No Shows',
              val: metrics.reservationsSnapshot.noShows,
              color: COLORS.amber,
              onPress: () => openReportOrModule('noshows_cancellations'),
            },
          ].map((row) => (
            <TouchableOpacity key={row.label} onPress={row.onPress} style={styles.statRow}>
              <Text style={styles.statLabel}>{row.label}</Text>
              <Text style={[styles.statVal, { color: row.color }]}>{row.val}</Text>
            </TouchableOpacity>
          ))}

          <TouchableOpacity
            onPress={() => onNavigateModule('stayOverview')}
            style={styles.tomorrowOccBox}
          >
            <View>
              <Text style={styles.tomorrowOccLabel}>EXPECTED OCC TOMORROW</Text>
              <Text style={styles.tomorrowOccSub}>
                {metrics.reservationsSnapshot.expectedOccTomorrowRooms} / {metrics.roomStatus.totalRooms} rooms booked
              </Text>
            </View>
            <Text style={styles.tomorrowOccPct}>
              {metrics.reservationsSnapshot.expectedOccTomorrowPct}%
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* ==================================================================== */}
      {/* PART 3: CATEGORY-GROUPED LIVE ROOM STATUS RACK (/admin Part3Section) */}
      {/* ==================================================================== */}
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <View style={styles.rowCenterGap}>
            <BedDouble size={16} color={COLORS.goldDark} />
            <Text style={styles.sectionTitle}>Live Room Status Rack</Text>
          </View>
          <TouchableOpacity onPress={() => onNavigateModule('rooms')}>
            <Text style={styles.linkMini}>Manage All →</Text>
          </TouchableOpacity>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filterScroll}>
          <View style={styles.filterRow}>
            {(['All', 'Available', 'Occupied', 'Booked', 'Dirty', 'Blocked'] as LiveRackFilter[]).map(
              (flt) => {
                const active = rackFilter === flt;
                return (
                  <TouchableOpacity
                    key={flt}
                    onPress={() => setRackFilter(flt)}
                    style={[styles.filterPill, active && styles.filterPillActive]}
                  >
                    <Text style={[styles.filterPillText, active && styles.filterPillTextActive]}>
                      {flt} ({metrics.rackCounts[flt]})
                    </Text>
                  </TouchableOpacity>
                );
              }
            )}
          </View>
        </ScrollView>

        {filteredCategories.length === 0 ? (
          <Text style={styles.emptyBlockText}>No rooms match this status filter.</Text>
        ) : (
          filteredCategories.map((cat) => (
            <View key={cat.category} style={styles.categoryGroup}>
              <View style={styles.categoryHeader}>
                <Text style={styles.categoryTitle}>{cat.category}</Text>
                <Text style={styles.categoryMeta}>
                  {cat.cards.length} Rm • Base {formatINR(cat.baseTariff)}/N
                </Text>
              </View>

              <View style={styles.rackGrid}>
                {cat.cards.map((card) => {
                  const palette = rackBadgeStyle(card.displayState);
                  return (
                    <View
                      key={card.room.id}
                      style={[
                        styles.rackCard,
                        { backgroundColor: palette.bg, borderColor: palette.border },
                      ]}
                    >
                      <View style={styles.rackCardTop}>
                        <Text style={styles.rackRoomNo}>Rm {card.room.number}</Text>
                        <View style={[styles.rackStatusTag, { borderColor: palette.border }]}>
                          <Text style={[styles.rackStatusText, { color: palette.text }]}>
                            {card.displayState}
                          </Text>
                        </View>
                      </View>

                      <Text style={styles.rackRate}>{formatINR(card.rate)}/N</Text>

                      {card.guestName ? (
                        <Text style={styles.rackGuest} numberOfLines={1}>
                          {card.guestName}
                        </Text>
                      ) : null}

                      {card.stayBadge ? (
                        <Text style={styles.rackDates} numberOfLines={1}>
                          {card.stayBadge}
                          {card.dueAmount > 0 ? ` • Due ${formatINR(card.dueAmount)}` : ''}
                        </Text>
                      ) : null}

                      {/* Direct Operational Action Buttons matching /admin */}
                      <View style={styles.rackActionsRow}>
                        {card.displayState === 'Occupied' ? (
                          <>
                            <TouchableOpacity
                              onPress={() => onNavigateModule('frontDesk', 'inhouse')}
                              style={styles.rackBtnDark}
                            >
                              <Text style={styles.rackBtnDarkText}>Check-Out</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              onPress={() => {
                                if (onOpenPosRoomService) {
                                  onOpenPosRoomService({
                                    bookingId: card.activeStay?.id,
                                    roomNumber: card.room.number,
                                    guestName: card.guestName,
                                    nonce: Date.now(),
                                  });
                                } else {
                                  onNavigateModule('pos');
                                }
                              }}
                              style={styles.rackBtnGold}
                            >
                              <Text style={styles.rackBtnGoldText}>Food</Text>
                            </TouchableOpacity>
                          </>
                        ) : card.displayState === 'Booked' ? (
                          <TouchableOpacity
                            onPress={() =>
                              onNavigateModule('frontDesk', 'checkin', {
                                roomNumber: card.room.number,
                                bookingId: card.upcomingBooking?.id,
                                guestName: card.upcomingBooking?.guestName,
                                mobile: card.upcomingBooking?.mobile,
                                checkInDate: card.upcomingBooking?.checkInDate || selectedDate,
                                checkOutDate:
                                  card.upcomingBooking?.checkOutDate ||
                                  addDaysIst(selectedDate, 1),
                                rate: card.rate,
                                mode: 'checkin',
                                nonce: Date.now(),
                              })
                            }
                            style={styles.rackBtnDark}
                          >
                            <Text style={styles.rackBtnDarkText}>Check-In</Text>
                          </TouchableOpacity>
                        ) : card.displayState === 'Dirty' ? (
                          <TouchableOpacity
                            onPress={() => handleRoomClean(card)}
                            style={styles.rackBtnEmerald}
                          >
                            <Text style={styles.rackBtnEmeraldText}>Clean Room</Text>
                          </TouchableOpacity>
                        ) : card.displayState === 'Blocked' ? (
                          <TouchableOpacity
                            onPress={() => handleRoomClean(card)}
                            style={styles.rackBtnOutline}
                          >
                            <Text style={styles.rackBtnOutlineText}>Unblock</Text>
                          </TouchableOpacity>
                        ) : (
                          <TouchableOpacity
                            onPress={() =>
                              onNavigateModule('frontDesk', isViewingToday ? 'checkin' : 'advance', {
                                roomNumber: card.room.number,
                                checkInDate: selectedDate,
                                checkOutDate: addDaysIst(selectedDate, 1),
                                rate: card.rate,
                                mode: isViewingToday ? 'checkin' : 'advance',
                                nonce: Date.now(),
                              })
                            }
                            style={styles.rackBtnEmerald}
                          >
                            <Text style={styles.rackBtnEmeraldText}>Book Room</Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>
          ))
        )}
      </View>

      {/* ==================================================================== */}
      {/* PART 4A: TODAY'S ARRIVALS & TODAY'S DEPARTURES TABLES                */}
      {/* ==================================================================== */}
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <View style={styles.rowCenterGap}>
            <LogIn size={15} color={COLORS.emerald} />
            <Text style={styles.sectionTitle}>
              {"Today's Arrivals"} ({metrics.todaysArrivals.length})
            </Text>
          </View>
          <TouchableOpacity onPress={() => openReportOrModule('arrivals_departures')}>
            <Text style={styles.linkMini}>Report →</Text>
          </TouchableOpacity>
        </View>

        {metrics.todaysArrivals.length === 0 ? (
          <Text style={styles.emptyBlockText}>
            No arrivals scheduled for {metrics.selectedDate}.
          </Text>
        ) : (
          metrics.todaysArrivals.map((row) => (
            <TouchableOpacity
              key={row.id}
              onPress={() =>
                onNavigateModule(
                  'frontDesk',
                  row.status === 'Checked In' ? 'inhouse' : 'reservations'
                )
              }
              style={styles.tableRowCard}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.tableGuest} numberOfLines={1}>
                  {row.guestName}
                </Text>
                <Text style={styles.tableMeta} numberOfLines={1}>
                  Rm {row.roomLabel} • {row.roomType} • ETA {row.eta}
                </Text>
              </View>
              <View style={styles.tableRightCol}>
                <View
                  style={[
                    styles.statusPill,
                    row.status === 'Checked In'
                      ? styles.pillBlue
                      : row.status === 'Checked Out'
                      ? styles.pillNeutral
                      : row.status === 'VIP'
                      ? styles.pillGold
                      : styles.pillEmerald,
                  ]}
                >
                  <Text style={styles.statusPillText}>{row.status}</Text>
                </View>
                {row.dueAmount > 0 ? (
                  <Text style={styles.dueMiniText}>Due {formatINR(row.dueAmount)}</Text>
                ) : null}
              </View>
            </TouchableOpacity>
          ))
        )}
      </View>

      <View style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <View style={styles.rowCenterGap}>
            <LogOut size={15} color={COLORS.amber} />
            <Text style={styles.sectionTitle}>
              {"Today's Departures"} ({metrics.todaysDepartures.length})
            </Text>
          </View>
          <TouchableOpacity onPress={() => openReportOrModule('daily_checkouts')}>
            <Text style={styles.linkMini}>Checkouts →</Text>
          </TouchableOpacity>
        </View>

        {metrics.todaysDepartures.length === 0 ? (
          <Text style={styles.emptyBlockText}>
            No departures scheduled for {metrics.selectedDate}.
          </Text>
        ) : (
          metrics.todaysDepartures.map((row) => (
            <TouchableOpacity
              key={row.id}
              onPress={() => onNavigateModule('frontDesk', 'inhouse')}
              style={styles.tableRowCard}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.tableGuest} numberOfLines={1}>
                  {row.guestName}
                </Text>
                <Text style={styles.tableMeta} numberOfLines={1}>
                  Rm {row.roomLabel} • Out {row.checkoutTime}
                </Text>
              </View>
              <View style={styles.tableRightCol}>
                <View
                  style={[
                    styles.statusPill,
                    row.status === 'Late'
                      ? styles.pillRose
                      : row.status === 'Checked Out'
                      ? styles.pillNeutral
                      : styles.pillAmber,
                  ]}
                >
                  <Text style={styles.statusPillText}>{row.status}</Text>
                </View>
                <Text
                  style={[
                    styles.dueMiniText,
                    { color: row.billStatus === 'Paid' ? COLORS.emerald : COLORS.rose },
                  ]}
                >
                  {row.billStatus === 'Paid' ? 'Paid' : `Due ${formatINR(row.dueAmount)}`}
                </Text>
              </View>
            </TouchableOpacity>
          ))
        )}
      </View>

      {/* ==================================================================== */}
      {/* PART 4B: BOTTOM 6 QUICK ACTIONS (/admin Quick Actions 1:1)           */}
      {/* ==================================================================== */}
      <View style={styles.sectionCard}>
        <View style={styles.sectionHeader}>
          <View style={styles.rowCenterGap}>
            <Sparkles size={15} color={COLORS.goldDark} />
            <Text style={styles.sectionTitle}>Quick Actions</Text>
          </View>
        </View>
        <View style={styles.quickGrid}>
          <TouchableOpacity
            onPress={() => onNavigateModule('frontDesk', 'advance')}
            style={styles.quickTile}
          >
            <CalendarPlus size={18} color={COLORS.goldDark} />
            <Text style={styles.quickTileText}>New Reservation</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => onNavigateModule('frontDesk', 'checkin')}
            style={styles.quickTile}
          >
            <LogIn size={18} color={COLORS.emerald} />
            <Text style={styles.quickTileText}>Walk-in Check In</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => onNavigateModule('frontDesk', 'inhouse')}
            style={styles.quickTile}
          >
            <LogOut size={18} color={COLORS.rose} />
            <Text style={styles.quickTileText}>Check Out</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={handleOpenAssignModal} style={styles.quickTile}>
            <KeyRound size={18} color={COLORS.blue} />
            <Text style={styles.quickTileText}>Assign Room</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={handleOpenMoveModal} style={styles.quickTile}>
            <ArrowLeftRight size={18} color={COLORS.purple} />
            <Text style={styles.quickTileText}>Room Move</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => onNavigateModule('pos')}
            style={[styles.quickTile, styles.quickTileDark]}
          >
            <UtensilsCrossed size={18} color={COLORS.goldBright} />
            <Text style={[styles.quickTileText, { color: COLORS.goldBright }]}>POS Billing</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* ==================================================================== */}
      {/* ASSIGN ROOM MODAL                                                    */}
      {/* ==================================================================== */}
      <Modal
        visible={assignModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setAssignModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Assign Room to Reservation</Text>
              <TouchableOpacity onPress={() => setAssignModalOpen(false)}>
                <X size={18} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 380 }}>
              <Text style={styles.modalLabel}>1. Select Reservation</Text>
              {metrics.unassignedBookings.length === 0 ? (
                <Text style={styles.emptyMiniText}>No pending reservations to assign.</Text>
              ) : (
                metrics.unassignedBookings.map((b) => {
                  const active = assignBookingId === b.id;
                  return (
                    <TouchableOpacity
                      key={b.id}
                      onPress={() => setAssignBookingId(b.id)}
                      style={[styles.modalOption, active && styles.modalOptionActive]}
                    >
                      <Text style={styles.modalOptTitle}>
                        {b.guestName} ({b.bookingNo || b.id})
                      </Text>
                      <Text style={styles.modalOptSub}>
                        {b.checkInDate} → {b.checkOutDate} • Current: Rm {b.roomNumber || 'None'}
                      </Text>
                    </TouchableOpacity>
                  );
                })
              )}

              <Text style={[styles.modalLabel, { marginTop: 12 }]}>2. Pick Available Room</Text>
              <View style={styles.roomPickWrap}>
                {availableCleanRooms.map((r) => {
                  const active = assignRoomNo === r.number;
                  return (
                    <TouchableOpacity
                      key={r.id}
                      onPress={() => setAssignRoomNo(r.number)}
                      style={[styles.roomPickChip, active && styles.roomPickChipActive]}
                    >
                      <Text style={[styles.roomPickText, active && styles.roomPickTextActive]}>
                        Rm {r.number} ({formatINR(r.rate)})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>
            <View style={styles.modalActions}>
              <TouchableOpacity
                onPress={() => setAssignModalOpen(false)}
                style={styles.modalCancelBtn}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={assignBusy}
                onPress={handleConfirmAssign}
                style={styles.modalConfirmBtn}
              >
                <Text style={styles.modalConfirmText}>
                  {assignBusy ? 'Assigning...' : 'Assign Room'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ==================================================================== */}
      {/* ROOM MOVE MODAL                                                      */}
      {/* ==================================================================== */}
      <Modal
        visible={moveModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setMoveModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Room Move (In-House Guest)</Text>
              <TouchableOpacity onPress={() => setMoveModalOpen(false)}>
                <X size={18} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 380 }}>
              <Text style={styles.modalLabel}>1. Select In-House Guest</Text>
              {metrics.inHouseStays.length === 0 ? (
                <Text style={styles.emptyMiniText}>No active in-house guests to move.</Text>
              ) : (
                metrics.inHouseStays.map((b) => {
                  const active = moveBookingId === b.id;
                  return (
                    <TouchableOpacity
                      key={b.id}
                      onPress={() => setMoveBookingId(b.id)}
                      style={[styles.modalOption, active && styles.modalOptionActive]}
                    >
                      <Text style={styles.modalOptTitle}>
                        {b.guestName} • Currently Rm {b.roomNumber}
                      </Text>
                      <Text style={styles.modalOptSub}>
                        Out {b.checkOutDate} • {b.roomType}
                      </Text>
                    </TouchableOpacity>
                  );
                })
              )}

              <Text style={[styles.modalLabel, { marginTop: 12 }]}>2. Destination Room</Text>
              <View style={styles.roomPickWrap}>
                {availableCleanRooms.map((r) => {
                  const active = moveRoomNo === r.number;
                  return (
                    <TouchableOpacity
                      key={r.id}
                      onPress={() => setMoveRoomNo(r.number)}
                      style={[styles.roomPickChip, active && styles.roomPickChipActive]}
                    >
                      <Text style={[styles.roomPickText, active && styles.roomPickTextActive]}>
                        Rm {r.number} ({formatINR(r.rate)})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity
                onPress={() => setKeepOriginalRate((v) => !v)}
                style={styles.toggleRow}
              >
                <CheckCircle2
                  size={16}
                  color={keepOriginalRate ? COLORS.emerald : COLORS.textMuted}
                />
                <Text style={styles.toggleText}>
                  Keep original room rate (no upgrade charge)
                </Text>
              </TouchableOpacity>
            </ScrollView>
            <View style={styles.modalActions}>
              <TouchableOpacity
                onPress={() => setMoveModalOpen(false)}
                style={styles.modalCancelBtn}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={moveBusy}
                onPress={handleConfirmMove}
                style={styles.modalConfirmBtn}
              >
                <Text style={styles.modalConfirmText}>
                  {moveBusy ? 'Moving...' : 'Confirm Move'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 12, paddingBottom: 28, gap: 12 },
  rowCenterGap: { flexDirection: 'row', alignItems: 'center', gap: 6 },

  headerCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 10,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  pageTitle: { fontSize: 19, fontWeight: '900', color: COLORS.textPrimary },
  pageSub: { fontSize: 11, fontWeight: '600', color: COLORS.textMuted, marginTop: 1 },
  occPill: {
    backgroundColor: COLORS.espresso,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 10,
  },
  occPillText: { color: COLORS.goldBright, fontSize: 11.5, fontWeight: '800' },

  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 10,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 9,
    fontSize: 12.5,
    color: COLORS.textPrimary,
    fontWeight: '600',
  },
  searchResultsBox: {
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
    borderRadius: 12,
    padding: 8,
    gap: 6,
  },
  searchResultRow: {
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: COLORS.surfaceWarm,
  },
  searchResultTitle: { fontSize: 12, fontWeight: '800', color: COLORS.textPrimary },
  searchResultSub: { fontSize: 10.5, color: COLORS.textSecondary, marginTop: 1 },
  emptyMiniText: { fontSize: 11.5, color: COLORS.textMuted, padding: 6 },

  dateBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dateArrowBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  datePillCenter: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 34,
    borderRadius: 10,
    backgroundColor: COLORS.goldSoft,
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
    paddingHorizontal: 10,
  },
  datePillText: { fontSize: 11.5, fontWeight: '800', color: COLORS.textPrimary },
  resetTodayBtn: {
    paddingHorizontal: 10,
    height: 34,
    borderRadius: 10,
    backgroundColor: COLORS.espresso,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetTodayText: { fontSize: 11, fontWeight: '800', color: COLORS.goldBright },
  customDateRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  customDateInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textPrimary,
    backgroundColor: COLORS.surfaceWarm,
  },
  applyDateBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: COLORS.espresso,
  },
  applyDateText: { color: COLORS.goldBright, fontWeight: '800', fontSize: 12 },

  headerActionsRow: { flexDirection: 'row', gap: 8 },
  darkPrimaryBtn: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.espresso,
    borderRadius: 11,
    paddingVertical: 10,
  },
  darkPrimaryBtnText: { color: COLORS.goldBright, fontSize: 12, fontWeight: '800' },
  goldOutlineBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: COLORS.goldSoft,
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
    borderRadius: 11,
    paddingVertical: 10,
  },
  goldOutlineBtnText: { color: COLORS.goldDark, fontSize: 12, fontWeight: '800' },

  membershipBanner: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 11,
  },
  membershipBannerDanger: { backgroundColor: COLORS.roseSoft, borderColor: COLORS.roseBorder },
  membershipBannerWarn: { backgroundColor: COLORS.amberSoft, borderColor: COLORS.amberBorder },
  membershipTitle: { fontSize: 12, fontWeight: '800' },

  kpiScrollRow: { flexDirection: 'row', gap: 10, paddingRight: 6 },
  kpiCard: {
    width: 176,
    minHeight: 112,
    backgroundColor: COLORS.surface,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: '#E8DEC8',
    padding: 12,
    justifyContent: 'space-between',
    gap: 3,
  },
  kpiCardGold: { backgroundColor: '#FFFDF8', borderColor: COLORS.goldBorder },
  kpiLabel: { fontSize: 9.5, fontWeight: '800', color: '#7A6A53', letterSpacing: 0.5 },
  kpiValue: { fontSize: 21, fontWeight: '900', color: COLORS.espresso, marginTop: 2 },
  kpiSub: { fontSize: 10.5, fontWeight: '600', color: COLORS.textSecondary },
  kpiFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    marginTop: 4,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  deltaPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 7,
  },
  deltaPillUp: { backgroundColor: COLORS.emeraldSoft },
  deltaPillDown: { backgroundColor: COLORS.roseSoft },
  deltaPillFlat: { backgroundColor: COLORS.surfaceWarm },
  deltaText: { fontSize: 9.5, fontWeight: '800' },

  opsScrollRow: { flexDirection: 'row', gap: 10, paddingRight: 6 },
  opsCard: {
    width: 262,
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E8DEC8',
    padding: 13,
    gap: 7,
    justifyContent: 'space-between',
  },
  opsCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
  },
  opsCardTitle: { fontSize: 13.5, fontWeight: '900', color: COLORS.textPrimary },
  linkMini: { fontSize: 11.5, fontWeight: '800', color: COLORS.goldDark },
  statRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 3,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  statLabel: { fontSize: 12, fontWeight: '600', color: COLORS.textSecondary },
  statVal: { fontSize: 13, fontWeight: '900' },
  countChip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8 },
  countChipDanger: { backgroundColor: COLORS.roseSoft },
  countChipNeutral: { backgroundColor: COLORS.surfaceWarm },
  countChipText: { fontSize: 11.5, fontWeight: '900' },
  opsCardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
    paddingTop: 7,
    marginTop: 2,
  },
  opsFooterLabel: { fontSize: 11.5, fontWeight: '700', color: COLORS.textMuted },
  opsFooterVal: { fontSize: 12, fontWeight: '900', color: COLORS.textPrimary },

  tomorrowOccBox: {
    marginTop: 4,
    padding: 10,
    borderRadius: 12,
    backgroundColor: COLORS.emeraldSoft,
    borderWidth: 1,
    borderColor: COLORS.emeraldBorder,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  tomorrowOccLabel: { fontSize: 9.5, fontWeight: '900', color: COLORS.emerald },
  tomorrowOccSub: { fontSize: 11, fontWeight: '600', color: '#065F46', marginTop: 2 },
  tomorrowOccPct: { fontSize: 22, fontWeight: '900', color: COLORS.emerald },

  sectionCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 10,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: { fontSize: 14, fontWeight: '900', color: COLORS.textPrimary },
  filterScroll: { marginHorizontal: -2 },
  filterRow: { flexDirection: 'row', gap: 6, paddingHorizontal: 2 },
  filterPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  filterPillActive: { backgroundColor: COLORS.espresso, borderColor: COLORS.espresso },
  filterPillText: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary },
  filterPillTextActive: { color: COLORS.goldBright },

  categoryGroup: { gap: 8, marginTop: 4 },
  categoryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.surfaceWarm,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  categoryTitle: { fontSize: 12, fontWeight: '900', color: COLORS.textPrimary },
  categoryMeta: { fontSize: 10.5, fontWeight: '700', color: COLORS.textMuted },
  rackGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  rackCard: {
    width: '48.5%',
    borderRadius: 12,
    borderWidth: 1,
    padding: 10,
    gap: 4,
  },
  rackCardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rackRoomNo: { fontSize: 13.5, fontWeight: '900', color: COLORS.textPrimary },
  rackStatusTag: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
  },
  rackStatusText: { fontSize: 9.5, fontWeight: '800' },
  rackRate: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary },
  rackGuest: { fontSize: 11.5, fontWeight: '800', color: COLORS.textPrimary },
  rackDates: { fontSize: 10, fontWeight: '600', color: COLORS.textSecondary },
  rackActionsRow: { flexDirection: 'row', gap: 5, marginTop: 4 },
  rackBtnDark: {
    flex: 1,
    backgroundColor: COLORS.espresso,
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: 'center',
  },
  rackBtnDarkText: { color: COLORS.goldBright, fontSize: 10.5, fontWeight: '800' },
  rackBtnGold: {
    paddingHorizontal: 10,
    backgroundColor: COLORS.gold,
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: 'center',
  },
  rackBtnGoldText: { color: COLORS.espresso, fontSize: 10.5, fontWeight: '900' },
  rackBtnEmerald: {
    flex: 1,
    backgroundColor: COLORS.emerald,
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: 'center',
  },
  rackBtnEmeraldText: { color: '#FFFFFF', fontSize: 10.5, fontWeight: '800' },
  rackBtnOutline: {
    flex: 1,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingVertical: 6,
    borderRadius: 8,
    alignItems: 'center',
  },
  rackBtnOutlineText: { color: COLORS.textPrimary, fontSize: 10.5, fontWeight: '800' },

  tableRowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 10,
    borderRadius: 11,
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    gap: 8,
  },
  tableGuest: { fontSize: 12.5, fontWeight: '800', color: COLORS.textPrimary },
  tableMeta: { fontSize: 11, fontWeight: '600', color: COLORS.textSecondary, marginTop: 2 },
  tableRightCol: { alignItems: 'flex-end', gap: 3 },
  statusPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  pillBlue: { backgroundColor: COLORS.blueSoft },
  pillEmerald: { backgroundColor: COLORS.emeraldSoft },
  pillAmber: { backgroundColor: COLORS.amberSoft },
  pillRose: { backgroundColor: COLORS.roseSoft },
  pillGold: { backgroundColor: COLORS.goldSoft },
  pillNeutral: { backgroundColor: '#E7E5E4' },
  statusPillText: { fontSize: 10, fontWeight: '800', color: COLORS.textPrimary },
  dueMiniText: { fontSize: 10.5, fontWeight: '800', color: COLORS.rose },
  emptyBlockText: {
    fontSize: 12,
    color: COLORS.textMuted,
    textAlign: 'center',
    paddingVertical: 14,
  },

  quickGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  quickTile: {
    width: '31.2%',
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 6,
    alignItems: 'center',
    gap: 6,
  },
  quickTileDark: { backgroundColor: COLORS.espresso, borderColor: COLORS.espresso },
  quickTileText: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.textPrimary,
    textAlign: 'center',
  },

  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 11, 8, 0.65)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 16,
    gap: 12,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
    paddingBottom: 10,
  },
  modalTitle: { fontSize: 15, fontWeight: '900', color: COLORS.textPrimary },
  modalLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.textSecondary,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  modalOption: {
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceWarm,
    marginBottom: 6,
  },
  modalOptionActive: { borderColor: COLORS.gold, backgroundColor: COLORS.goldSoft },
  modalOptTitle: { fontSize: 12.5, fontWeight: '800', color: COLORS.textPrimary },
  modalOptSub: { fontSize: 11, color: COLORS.textSecondary, marginTop: 2 },
  roomPickWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  roomPickChip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceWarm,
  },
  roomPickChipActive: { backgroundColor: COLORS.espresso, borderColor: COLORS.espresso },
  roomPickText: { fontSize: 11.5, fontWeight: '700', color: COLORS.textPrimary },
  roomPickTextActive: { color: COLORS.goldBright },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    padding: 10,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceWarm,
  },
  toggleText: { fontSize: 12, fontWeight: '700', color: COLORS.textPrimary, flex: 1 },
  modalActions: { flexDirection: 'row', gap: 10, paddingTop: 6 },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  modalCancelText: { fontSize: 12.5, fontWeight: '800', color: COLORS.textSecondary },
  modalConfirmBtn: {
    flex: 1.5,
    paddingVertical: 11,
    borderRadius: 11,
    backgroundColor: COLORS.espresso,
    alignItems: 'center',
  },
  modalConfirmText: { fontSize: 12.5, fontWeight: '800', color: COLORS.goldBright },
});
