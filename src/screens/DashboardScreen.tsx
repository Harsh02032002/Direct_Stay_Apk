import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
  StyleSheet,
  Modal,
  Alert,
  ActivityIndicator,
} from 'react-native';
import {
  ArrowLeftRight,
  BarChart2,
  BedDouble,
  Calendar,
  CalendarPlus,
  CheckCircle2,
  LogIn,
  Sparkles,
  Users,
  UtensilsCrossed,
  Wallet,
  X,
} from 'lucide-react-native';
import { usePms } from '../context/PmsContext';
import { COLORS, RADII } from '../theme/colors';
import { AdminModuleId } from '../types/pms';
import { daysRemainingSafe } from '../utils/iosPlatformHelpers';
import { addDaysIst, getTodayIst } from '../utils/reportingDates';
import {
  computeDashboardMetrics,
  LiveRackFilter,
  RoomRackCardInfo,
} from '../utils/dashboardMetrics';
import type { FrontDeskPrefill, FrontSubMode } from './FrontDeskScreen';
import type { ReportViewId } from '../utils/reportsEngine';
import {
  DatePresetChips,
  DatePresetId,
  EditorialListRow,
  KpiCardItem,
  KpiSwipeRow,
  PageTitleBar,
  StatusPill,
  formatInr,
} from '../components/DesignSystemUI';
import { CustomDateRangeModal } from '../components/CustomDateRangeModal';
import { SettlePaymentSheet } from '../components/SettlePaymentSheet';
import { PromoBannerCarousel } from '../components/PromoBannerCarousel';
import { SupportChatModal } from '../components/SupportChatModal';
import { saveTheme } from '../theme/hotelTheme';
import { platformApi } from '../api/platformApi';
import { MessageCircle } from 'lucide-react-native';
import { buildStayBill } from '../utils/stayBilling';

export interface PosRoomServiceTarget {
  bookingId?: string;
  roomNumber: string;
  guestName?: string;
  nonce: number;
}

interface DashboardScreenProps {
  onNavigateModule: (
    mod: AdminModuleId,
    frontSubMode?: FrontSubMode | string,
    prefill?: FrontDeskPrefill
  ) => void;
  onOpenPosRoomService?: (target: PosRoomServiceTarget) => void;
  onOpenReport?: (reportId: ReportViewId) => void;
  onOpenGlobalSearch?: () => void;
  onOpenPropertySwitch?: () => void;
}

function fmtShortDate(ymd: string): string {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return ymd;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${Number(m[3])} ${months[Number(m[2]) - 1] || m[2]}`;
}

export const DashboardScreen: React.FC<DashboardScreenProps> = ({
  onNavigateModule,
  onOpenPosRoomService,
  onOpenReport,
  onOpenPropertySwitch,
}) => {
  // Android: a Modal that is still closing when its screen unmounts (or when
  // another Modal opens) can leave an invisible native dialog that eats every
  // touch. Let the sheet finish closing before navigating or opening the next.
  const afterSheetClose = (fn: () => void) => {
    setTimeout(fn, 320);
  };
  const {
    state,
    syncing,
    financeLoading,
    hubSummary,
    dailyCollection,
    loadFinanceWindow,
    refreshLiveState,
    hotelProfile,
    updateRoomStatusOrRate,
    assignRoomToBooking,
    transferGuestRoom,
    recordStayPayment,
    session,
  } = usePms();
  const [chatOpen, setChatOpen] = useState(false);

  // Keep this hotel's colours on the device; they apply the next time the app starts.
  useEffect(() => {
    if (!session) return;
    platformApi
      .theme(session)
      .then((r) => saveTheme(r.theme))
      .catch(() => {});
  }, [session]);

  const todayIst = getTodayIst();
  const [datePreset, setDatePreset] = useState<DatePresetId>('today');
  const [fromDate, setFromDate] = useState<string>(todayIst);
  const [toDate, setToDate] = useState<string>(todayIst);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [rackFilter, setRackFilter] = useState<LiveRackFilter>('All');
  const [rackCategory, setRackCategory] = useState<string>('All');
  const [pendingSheetOpen, setPendingSheetOpen] = useState(false);

  // Room Detail Quick Sheet
  const [selectedRoomCard, setSelectedRoomCard] = useState<RoomRackCardInfo | null>(null);

  // Settle Now Payment Sheet
  const [settleTarget, setSettleTarget] = useState<{
    bookingId: string;
    guestName: string;
    guestMobile?: string;
    roomNumber?: string;
    balanceDue: number;
  } | null>(null);

  // Assign Room Modal
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignBookingId, setAssignBookingId] = useState('');
  const [assignRoomNo, setAssignRoomNo] = useState('');
  const [assignBusy, setAssignBusy] = useState(false);

  // Move Room Modal
  const [moveModalOpen, setMoveModalOpen] = useState(false);
  const [moveBookingId, setMoveBookingId] = useState('');
  const [moveRoomNo, setMoveRoomNo] = useState('');
  const [keepOriginalRate, setKeepOriginalRate] = useState(true);
  const [moveBusy, setMoveBusy] = useState(false);

  const selectedDate = toDate || todayIst;

  const metrics = useMemo(
    () => computeDashboardMetrics(state, hotelProfile, selectedDate),
    [state, hotelProfile, selectedDate]
  );

  const handleSelectDatePreset = (preset: DatePresetId) => {
    if (preset === 'custom') {
      setCalendarOpen(true);
      return;
    }
    setDatePreset(preset);
    if (preset === 'today') {
      setFromDate(todayIst);
      setToDate(todayIst);
      void loadFinanceWindow({ date: todayIst });
    } else if (preset === 'yesterday') {
      const yest = addDaysIst(todayIst, -1);
      setFromDate(yest);
      setToDate(yest);
      void loadFinanceWindow({ date: yest });
    } else if (preset === '7days') {
      const f = addDaysIst(todayIst, -6);
      setFromDate(f);
      setToDate(todayIst);
      void loadFinanceWindow({ fromDate: f, toDate: todayIst });
    } else if (preset === 'month') {
      const f = `${todayIst.slice(0, 7)}-01`;
      setFromDate(f);
      setToDate(todayIst);
      void loadFinanceWindow({ fromDate: f, toDate: todayIst });
    }
  };

  const handleApplyCustomRange = (f: string, t: string) => {
    setDatePreset('custom');
    setFromDate(f);
    setToDate(t);
    if (f === t) {
      void loadFinanceWindow({ date: f });
    } else {
      void loadFinanceWindow({ fromDate: f, toDate: t });
    }
  };

  // Server-Authoritative Money Figures from DirectStay v2 APIs
  const isRangeWindow = fromDate !== toDate;
  const serverCash = isRangeWindow
    ? Number(dailyCollection?.totals?.cash ?? 0)
    : Number(dailyCollection?.totals?.cash ?? hubSummary?.dayFinancials?.cash ?? 0);
  const serverUpi = isRangeWindow
    ? Number(dailyCollection?.totals?.upi ?? 0)
    : Number(dailyCollection?.totals?.upi ?? hubSummary?.dayFinancials?.upi ?? 0);
  const serverCard = isRangeWindow
    ? Number(dailyCollection?.totals?.icici ?? 0)
    : Number(dailyCollection?.totals?.icici ?? hubSummary?.dayFinancials?.card ?? 0);
  const serverCollectionTotal = isRangeWindow
    ? Number(dailyCollection?.totals?.totalPayment ?? serverCash + serverUpi + serverCard)
    : Number(
        dailyCollection?.totals?.totalPayment ??
          hubSummary?.dayFinancials?.paymentReceived ??
          serverCash + serverUpi + serverCard
      );

  const prevCollection = Number(hubSummary?.previousDayFinancials?.paymentReceived ?? 0);
  const deltaBadgeText = useMemo(() => {
    if (isRangeWindow) {
      return `${fmtShortDate(fromDate)} – ${fmtShortDate(toDate)}`;
    }
    if (prevCollection > 0) {
      const pct = ((serverCollectionTotal - prevCollection) / prevCollection) * 100;
      const arrow = pct >= 0 ? '↑' : '↓';
      return `${arrow} ${Math.abs(pct).toFixed(1)}% vs yday`;
    }
    if (serverCollectionTotal > 0) return 'Live v2 synced';
    return `${fmtShortDate(selectedDate)}`;
  }, [isRangeWindow, fromDate, toDate, prevCollection, serverCollectionTotal, selectedDate]);

  const rawAbsSum = Math.abs(serverCash) + Math.abs(serverUpi) + Math.abs(serverCard);
  const hasSplitData = rawAbsSum > 0;
  const absSum = Math.max(1, rawAbsSum);
  const cashPct = hasSplitData ? Math.round((Math.abs(serverCash) / absSum) * 100) : 0;
  const upiPct = hasSplitData ? Math.round((Math.abs(serverUpi) / absSum) * 100) : 0;
  const cardPct = hasSplitData ? Math.max(0, 100 - cashPct - upiPct) : 0;

  const serverPendingDue = Number(
    hubSummary?.billingSummary?.allDatesPendingBalanceDue ??
      hubSummary?.billingSummary?.totalPendingBalanceDue ??
      hubSummary?.financialSummary?.receivables?.totalOutstanding ??
      0
  );
  const serverPendingCount = Number(
    hubSummary?.billingSummary?.allDatesPendingCount ??
      hubSummary?.financialSummary?.receivables?.openCount ??
      0
  );
  const serverExpenses = Number(
    dailyCollection?.totalExpenseAmt ??
      (isRangeWindow
        ? hubSummary?.financialSummary?.expenses?.totalOperatingExpensesPaidCash
        : hubSummary?.dayFinancials?.expenses) ??
      0
  );
  const activeStaffCount = state.staff.filter(
    (s) => String(s.status || 'Active').toLowerCase() !== 'inactive'
  ).length;

  const dirtyRooms = state.rooms.filter((r) => r.status === 'Dirty');
  const todayPosOrders = state.posOrders.filter(
    (o) => String(o.date || o.createdAt || '').slice(0, 10) === selectedDate
  );
  const todayPosTotal = todayPosOrders.reduce(
    (s, o) => s + Number(o.grandTotal ?? o.totalAmount ?? 0),
    0
  );

  const departuresPending = Math.max(
    0,
    metrics.departuresTodayCount - metrics.departuresCompletedCount
  );

  // Horizontal Swipe KPI Cards (2 visible + 3rd peeking + page dots)
  // One-line summary for every module, so the home screen shows the whole hotel at a glance.
  const lowStockCount = (state.inventoryProducts || []).filter(
    (p) => Number(p.currentStock || 0) <= Number(p.minStockLevel || 0)
  ).length;
  const unreadNotifications = (state.notifications || []).filter((n) => !n.read).length;
  const activeOtaCount = (state.otaChannels || []).filter((c) =>
    /active|connected|live/i.test(String(c.status || ''))
  ).length;
  const openLostFound = (state.lostAndFound || []).filter(
    (l: any) => !/returned|claimed|closed|disposed/i.test(String(l.status || ''))
  ).length;
  const todayInvoiceCount = state.invoices.filter((iv: any) =>
    String(iv.invoiceDate || iv.createdAt || iv.checkOutDate || '').slice(0, 10) === todayIst
  ).length;

  const pendingDueItems = hubSummary?.billingSummary?.allDatesPendingDueItems || [];
  // Late arrivals (booked for an earlier date, not checked in) and overdue departures,
  // so the Home rows match the Guests board's "Today" view.
  const lateArrivals = state.bookings.filter((b) => {
    const st = String(b.status || '').toLowerCase();
    if (b.isCheckedIn || b.isCompleted || st.includes('cancel') || st.includes('checked out') || st.includes('no show') || st.includes('no-show')) return false;
    const ci = String(b.checkInDate || '').slice(0, 10);
    return Boolean(ci) && ci < todayIst;
  }).length;
  const overdueIds = new Set<string>();
  state.bookings.forEach((b) => {
    const st = String(b.status || '').toLowerCase();
    if (!b.isCheckedIn || b.isCompleted || st.includes('checked out')) return;
    const co = String(b.checkOutDate || '').slice(0, 10);
    if (co && co < todayIst) overdueIds.add(String(b.id));
  });
  state.checkins.forEach((c: any) => {
    const st = String(c.status || '').toLowerCase();
    if (c.checkedOutDateTime || c.isCompleted || st.includes('checked out') || st.includes('cancel')) return;
    const co = String(c.checkOutDate || '').slice(0, 10);
    if (co && co < todayIst) overdueIds.add(String(c.bookingId || c.id));
  });
  const overdueDepartures = overdueIds.size;
  // Every module's summary as a swipeable card; each card opens its module.
  const kpiItems: KpiCardItem[] = [
    {
      id: 'occ',
      label: 'Occupancy',
      value: `${metrics.occupancyPct}%`,
      sub: `${metrics.roomStatus.occupied} / ${metrics.roomStatus.totalRooms} rooms`,
      tone: 'success',
      onPress: () => onNavigateModule('rooms'),
    },
    {
      id: 'pending',
      label: 'Pending settlement',
      value: formatInr(serverPendingDue),
      sub: `${pendingDueItems.length} ${pendingDueItems.length === 1 ? 'guest' : 'guests'} · tap to settle`,
      tone: serverPendingDue > 0 ? 'danger' : 'success',
      onPress: () => setPendingSheetOpen(true),
    },
    {
      id: 'inhouse',
      label: 'In-house',
      value: String(metrics.inHouseRoomsCount).padStart(2, '0'),
      sub: 'Rooms occupied now',
      tone: 'gold',
      onPress: () => onNavigateModule('frontDesk', 'board', { boardTab: 'inhouse', nonce: Date.now() }),
    },
    {
      id: 'arr',
      label: 'Arrivals',
      value: String(metrics.arrivalsTodayCount).padStart(2, '0'),
      sub: `${metrics.arrivalsCheckedInCount} already checked in`,
      tone: 'success',
      onPress: () => onNavigateModule('frontDesk', 'board', { boardTab: 'arrivals', nonce: Date.now() }),
    },
    {
      id: 'dep',
      label: 'Departures',
      value: String(metrics.departuresTodayCount).padStart(2, '0'),
      sub: `${departuresPending} pending out`,
      tone: departuresPending > 0 ? 'gold' : 'neutral',
      onPress: () => onNavigateModule('frontDesk', 'board', { boardTab: 'departures', nonce: Date.now() }),
    },
    {
      id: 'resv',
      label: 'Reservations',
      value: String(metrics.unassignedBookings.length).padStart(2, '0'),
      sub: 'Without a room yet',
      tone: metrics.unassignedBookings.length > 0 ? 'gold' : 'neutral',
      onPress: () => onNavigateModule('frontDesk', 'reservations'),
    },
    {
      id: 'pos',
      label: 'Restaurant & POS',
      value: formatInr(todayPosTotal),
      sub: `${todayPosOrders.length} orders today`,
      tone: 'neutral',
      onPress: () => onNavigateModule('pos'),
    },
    {
      id: 'inv',
      label: 'Invoices',
      value: String(todayInvoiceCount).padStart(2, '0'),
      sub: 'Bills made today',
      tone: 'neutral',
      onPress: () => onNavigateModule('invoice'),
    },
    {
      id: 'exp',
      label: 'Expenses',
      value: formatInr(serverExpenses),
      sub: isRangeWindow ? 'Selected period' : 'Paid today',
      tone: 'neutral',
      onPress: () => onNavigateModule('finance'),
    },
    {
      id: 'hk',
      label: 'Housekeeping',
      value: String(dirtyRooms.length).padStart(2, '0'),
      sub: dirtyRooms.length > 0 ? 'Rooms to clean' : 'All rooms clean',
      tone: dirtyRooms.length > 0 ? 'gold' : 'success',
      onPress: () => onNavigateModule('housekeeping'),
    },
    {
      id: 'stock',
      label: 'Inventory',
      value: String(lowStockCount).padStart(2, '0'),
      sub: lowStockCount > 0 ? 'Items low on stock' : 'Stock is fine',
      tone: lowStockCount > 0 ? 'danger' : 'success',
      onPress: () => onNavigateModule('inventory'),
    },
    {
      id: 'ota',
      label: 'OTA channels',
      value: `${activeOtaCount}/${(state.otaChannels || []).length}`,
      sub: 'Channels active',
      tone: 'neutral',
      onPress: () => onNavigateModule('otaManager'),
    },
    {
      id: 'team',
      label: 'Team active',
      value: String(activeStaffCount).padStart(2, '0'),
      sub: 'Across departments',
      tone: 'success',
      onPress: () => onNavigateModule('staff'),
    },
    {
      id: 'lf',
      label: 'Lost & found',
      value: String(openLostFound).padStart(2, '0'),
      sub: 'Open items',
      tone: 'neutral',
      onPress: () => onNavigateModule('housekeeping', 'lostfound'),
    },
    {
      id: 'notif',
      label: 'Notifications',
      value: String(unreadNotifications).padStart(2, '0'),
      sub: unreadNotifications > 0 ? 'Unread' : 'All caught up',
      tone: unreadNotifications > 0 ? 'gold' : 'success',
      onPress: () => onNavigateModule('notifications'),
    },
  ];

  const subscriptionDaysLeft = daysRemainingSafe(hotelProfile?.subscriptionEndDate);
  // Whole-panel summary (every /admin module at a glance, grouped)
  const isLiveStatus = (st?: string) => !/cancel|no-?show|checked-?out|completed/i.test(String(st || ''));
  const advanceBookings = state.bookings.filter(
    (b: any) => isLiveStatus(b.status) && !b.isCheckedIn && String(b.checkInDate || '').slice(0, 10) > todayIst
  ).length;
  const otaBookingsToday = state.bookings.filter(
    (b: any) =>
      String(b.createdAt || b.bookingDate || '').slice(0, 10) === todayIst &&
      b.bookingSource &&
      !/direct|walk|front|website|phone/i.test(String(b.bookingSource))
  ).length;
  const openPosOrders = state.posOrders.filter(
    (o: any) => !/paid|settled|completed|cancel|closed/i.test(String(o.status || o.paymentStatus || ''))
  ).length;
  const pendingLaundry = (state.laundryOrders || []).filter(
    (l) => !/deliver|complete|returned|closed/i.test(String(l.status || ''))
  ).length;
  const pendingHkTasks = (state.cleaningLogs || []).filter(
    (l) => !/cleaned|inspected|completed/i.test(String(l.status || ''))
  ).length;
  const pettyBalance = (state.pettyCash || []).reduce(
    (sum, r) => sum + (/out/i.test(String(r.type || '')) ? -1 : 1) * Number(r.amount || 0),
    0
  );
  const bankBalance = (state.cashBankAccounts || []).reduce((sum, a) => sum + Number(a.balance || 0), 0);
  const blockedCount = metrics.rackCounts.Blocked || 0;

  const panelSummary: Array<{
    title: string;
    items: Array<{ label: string; value: string; tone?: 'danger' | 'gold' | 'success'; onPress: () => void }>;
  }> = [
    {
      title: 'Front office',
      items: [
        { label: 'In-house', value: String(metrics.inHouseRoomsCount), onPress: () => onNavigateModule('frontDesk', 'inhouse') },
        { label: 'Arrivals', value: String(metrics.arrivalsTodayCount), onPress: () => onNavigateModule('frontDesk', 'reservations') },
        { label: 'Departures', value: String(metrics.departuresTodayCount), tone: departuresPending > 0 ? 'gold' : undefined, onPress: () => onNavigateModule('frontDesk', 'inhouse') },
        { label: 'Advance bookings', value: String(advanceBookings), onPress: () => onNavigateModule('frontDesk', 'reservations') },
        { label: 'No room assigned', value: String(metrics.unassignedBookings.length), tone: metrics.unassignedBookings.length > 0 ? 'gold' : undefined, onPress: () => onNavigateModule('frontDesk', 'reservations') },
        { label: 'Guests', value: String(new Set(state.checkins.map((c: any) => c.mobile).filter(Boolean)).size), onPress: () => onNavigateModule('frontDesk', 'guests') },
      ],
    },
    {
      title: 'Rooms',
      items: [
        { label: 'Vacant', value: String(metrics.rackCounts.Available || 0), tone: 'success', onPress: () => onNavigateModule('rooms') },
        { label: 'Occupied', value: String(metrics.rackCounts.Occupied || 0), onPress: () => onNavigateModule('rooms') },
        { label: 'Reserved', value: String(metrics.rackCounts.Booked || 0), onPress: () => onNavigateModule('rooms') },
        { label: 'Dirty', value: String(metrics.rackCounts.Dirty || 0), tone: (metrics.rackCounts.Dirty || 0) > 0 ? 'gold' : undefined, onPress: () => onNavigateModule('housekeeping') },
        { label: 'Out of order', value: String(blockedCount), tone: blockedCount > 0 ? 'danger' : undefined, onPress: () => onNavigateModule('rooms', 'blocked') },
        { label: 'Occupancy', value: `${metrics.occupancyPct}%`, onPress: () => onNavigateModule('rooms') },
      ],
    },
    {
      title: 'Billing & finance',
      items: [
        { label: 'Collection', value: formatInr(serverCollectionTotal), tone: 'success', onPress: () => onNavigateModule('reports') },
        { label: 'Pending due', value: formatInr(serverPendingDue), tone: serverPendingDue > 0 ? 'danger' : undefined, onPress: () => setPendingSheetOpen(true) },
        { label: 'Invoices today', value: String(todayInvoiceCount), onPress: () => onNavigateModule('invoice') },
        { label: 'Expenses', value: formatInr(serverExpenses), onPress: () => onNavigateModule('finance', 'expenses') },
        { label: 'Petty cash', value: formatInr(pettyBalance), onPress: () => onNavigateModule('finance', 'petty') },
        { label: 'Cash & bank', value: formatInr(bankBalance), onPress: () => onNavigateModule('finance', 'cashbank') },
      ],
    },
    {
      title: 'Operations',
      items: [
        { label: 'POS sales', value: formatInr(todayPosTotal), onPress: () => onNavigateModule('pos', 'orders_history') },
        { label: 'Open orders', value: String(openPosOrders), tone: openPosOrders > 0 ? 'gold' : undefined, onPress: () => onNavigateModule('pos', 'orders_current') },
        { label: 'HK tasks', value: String(pendingHkTasks), tone: pendingHkTasks > 0 ? 'gold' : undefined, onPress: () => onNavigateModule('housekeeping', 'cleaning') },
        { label: 'Laundry', value: String(pendingLaundry), onPress: () => onNavigateModule('housekeeping', 'laundry') },
        { label: 'Low stock', value: String(lowStockCount), tone: lowStockCount > 0 ? 'danger' : undefined, onPress: () => onNavigateModule('inventory', 'stock') },
        { label: 'Lost & found', value: String(openLostFound), onPress: () => onNavigateModule('housekeeping', 'lostfound') },
      ],
    },
    {
      title: 'Channels & team',
      items: [
        { label: 'OTA bookings', value: String(otaBookingsToday), onPress: () => onNavigateModule('otaManager', 'feed') },
        { label: 'OTA channels', value: `${activeOtaCount}/${(state.otaChannels || []).length}`, onPress: () => onNavigateModule('otaManager', 'channels') },
        { label: 'Staff active', value: String(activeStaffCount), onPress: () => onNavigateModule('staff', 'staff') },
        { label: 'Notifications', value: String(unreadNotifications), tone: unreadNotifications > 0 ? 'gold' : undefined, onPress: () => onNavigateModule('notifications') },
        { label: 'Membership', value: subscriptionDaysLeft === null ? '—' : subscriptionDaysLeft < 0 ? 'Expired' : `${subscriptionDaysLeft}d`, tone: subscriptionDaysLeft !== null && subscriptionDaysLeft <= 15 ? 'danger' : undefined, onPress: () => onNavigateModule('membership') },
        { label: 'Reports', value: 'Open', onPress: () => onNavigateModule('reports') },
      ],
    },
  ];

  const availableCleanRooms = useMemo(
    () => state.rooms.filter((r) => r.status === 'Available' || r.status === 'Clean'),
    [state.rooms]
  );

  const filteredRackCards = useMemo(() => {
    const flat = metrics.rackByCategory
      .filter((c) => rackCategory === 'All' || c.category === rackCategory)
      .flatMap((c) => c.cards);
    if (rackFilter === 'All') return flat;
    return flat.filter((c) => c.displayState === rackFilter);
  }, [metrics.rackByCategory, rackFilter, rackCategory]);

  const roomTilePalette = (st: RoomRackCardInfo['displayState']) => {
    switch (st) {
      case 'Occupied':
        return {
          bg: COLORS.roseSoft,
          border: COLORS.roseBorder,
          num: '#8B352A',
          sub: '#A34A3F',
          dot: COLORS.rose,
        };
      case 'Booked':
        return {
          bg: COLORS.blueSoft,
          border: COLORS.blueBorder,
          num: '#235382',
          sub: '#3E6E9E',
          dot: COLORS.blue,
        };
      case 'Dirty':
        return {
          bg: COLORS.amberSoft,
          border: COLORS.amberBorder,
          num: '#85580E',
          sub: '#9E6E1E',
          dot: COLORS.amber,
        };
      case 'Blocked':
        return {
          bg: COLORS.neutralSoft,
          border: COLORS.neutralBorder,
          num: '#575148',
          sub: '#767066',
          dot: COLORS.neutral,
        };
      default:
        return {
          bg: COLORS.emeraldSoft,
          border: COLORS.emeraldBorder,
          num: '#1E5B3A',
          sub: '#3B7856',
          dot: COLORS.emerald,
        };
    }
  };

  const hotelCity = useMemo(() => {
    const addr = String(hotelProfile?.address || '').trim();
    if (!addr) return `${state.rooms.length} ROOMS`;
    const parts = addr
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return parts.length >= 2 ? parts[parts.length - 2] : parts[0];
  }, [hotelProfile?.address, state.rooms.length]);

  const heroTitle =
    datePreset === 'today'
      ? `COLLECTION TODAY · ${fmtShortDate(todayIst).toUpperCase()}`
      : datePreset === 'yesterday'
      ? `COLLECTION YESTERDAY · ${fmtShortDate(fromDate).toUpperCase()}`
      : datePreset === '7days'
      ? 'COLLECTION · LAST 7 DAYS'
      : datePreset === 'month'
      ? 'COLLECTION · THIS MONTH'
      : `COLLECTION · ${fmtShortDate(fromDate).toUpperCase()} – ${fmtShortDate(toDate).toUpperCase()}`;

  const showExpiryWarning = subscriptionDaysLeft !== null && subscriptionDaysLeft <= 15;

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
    Alert.alert('Room Assigned', `Room ${assignRoomNo} assigned successfully.`);
  };

  const handleConfirmMove = async () => {
    if (!moveBookingId || !moveRoomNo) {
      Alert.alert('Select Both', 'Choose an in-house guest and destination room.');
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


  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={syncing || financeLoading}
          onRefresh={async () => {
            await refreshLiveState();
            await loadFinanceWindow(
              isRangeWindow ? { fromDate, toDate } : { date: selectedDate }
            );
          }}
          tintColor={COLORS.gold}
        />
      }
    >
      {/* Page Title Bar */}
      <PageTitleBar
        location={`${hotelProfile?.name || 'DirectStay Property'} · ${hotelCity}`}
        title="Admin dashboard"
        rightSlot={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TouchableOpacity onPress={() => setChatOpen(true)} style={styles.switchPill} accessibilityLabel="Help and live chat">
              <MessageCircle size={14} color={COLORS.goldDark} />
            </TouchableOpacity>
            {onOpenPropertySwitch ? (
              <TouchableOpacity onPress={onOpenPropertySwitch} style={styles.switchPill}>
                <Text style={styles.switchPillText}>Switch</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        }
      />

      {/* Date Filter Chips: Today · Yesterday · 7 days · This month · Custom */}
      <DatePresetChips
        active={datePreset}
        customLabel={
          fromDate === toDate
            ? fmtShortDate(fromDate)
            : `${fmtShortDate(fromDate)}–${fmtShortDate(toDate)}`
        }
        onSelect={handleSelectDatePreset}
      />

      {/* Near-Black Hero Card (#1E1E1E) — Server-Authoritative Collection */}
      <View style={styles.pad}>
        <TouchableOpacity
          activeOpacity={0.92}
          onPress={() => (onOpenReport ? onOpenReport('daily_collection_sheet') : onNavigateModule('reports'))}
          style={styles.heroCard}
        >
          <View style={styles.heroTop}>
            <Text style={styles.heroEyebrow} numberOfLines={1}>
              {heroTitle}
            </Text>
            <View style={styles.heroDelta}>
              {financeLoading ? (
                <ActivityIndicator size="small" color={COLORS.gold} />
              ) : (
                <Text style={styles.heroDeltaText}>{deltaBadgeText}</Text>
              )}
            </View>
          </View>

          <Text style={styles.heroMoney}>{formatInr(serverCollectionTotal)}</Text>

          <View style={styles.splitTrack}>
            {hasSplitData ? (
              <>
                {cashPct > 0 ? (
                  <View style={[styles.splitSeg, { flex: Math.max(cashPct, 4), backgroundColor: COLORS.gold }]} />
                ) : null}
                {upiPct > 0 ? (
                  <View style={[styles.splitSeg, { flex: Math.max(upiPct, 4), backgroundColor: COLORS.emerald }]} />
                ) : null}
                {cardPct > 0 ? (
                  <View style={[styles.splitSeg, { flex: Math.max(cardPct, 4), backgroundColor: '#5B8FD9' }]} />
                ) : null}
              </>
            ) : (
              <View style={[styles.splitSeg, { flex: 1, backgroundColor: '#E8E1D3' }]} />
            )}
          </View>

          <View style={styles.splitMeta}>
            <View style={styles.splitItem}>
              <View style={[styles.sdot, { backgroundColor: COLORS.gold }]} />
              <Text style={styles.splitTxt}>Cash {formatInr(serverCash)}</Text>
            </View>
            <View style={styles.splitItem}>
              <View style={[styles.sdot, { backgroundColor: COLORS.emerald }]} />
              <Text style={styles.splitTxt}>UPI {formatInr(serverUpi)}</Text>
            </View>
            <View style={styles.splitItem}>
              <View style={[styles.sdot, { backgroundColor: '#5B8FD9' }]} />
              <Text style={styles.splitTxt}>Card {formatInr(serverCard)}</Text>
            </View>
          </View>
        </TouchableOpacity>
      </View>

      {/* Today's activity: one row per front-desk list, tap opens the Guests board on that tab */}
      <View style={styles.pad}>
        <View style={styles.card}>
          <View style={styles.cardHdr}>
            <Text style={styles.secTitle}>Today's activity</Text>
            <TouchableOpacity onPress={() => onNavigateModule('frontDesk', 'board', { boardTab: 'arrivals', nonce: Date.now() })}>
              <Text style={styles.secLink}>All guests</Text>
            </TouchableOpacity>
          </View>
          {[
            {
              key: 'arr',
              label: 'Arrivals',
              count: metrics.arrivalsTodayCount,
              sub: `${metrics.arrivalsCheckedInCount} arrived · ${Math.max(0, metrics.arrivalsTodayCount - metrics.arrivalsCheckedInCount)} to come${lateArrivals ? ` · ${lateArrivals} late` : ''}`,
              color: COLORS.emerald,
              onPress: () => onNavigateModule('frontDesk', 'board', { boardTab: 'arrivals', nonce: Date.now() }),
            },
            {
              key: 'dep',
              label: 'Departures',
              count: metrics.departuresTodayCount,
              sub: `${metrics.departuresCompletedCount} checked out · ${departuresPending} pending${overdueDepartures ? ` · ${overdueDepartures} overdue` : ''}`,
              color: COLORS.amber,
              onPress: () => onNavigateModule('frontDesk', 'board', { boardTab: 'departures', nonce: Date.now() }),
            },
            {
              key: 'inh',
              label: 'In-house',
              count: metrics.inHouseRoomsCount,
              sub: `${metrics.occupancyPct}% occupancy`,
              color: COLORS.blue,
              onPress: () => onNavigateModule('frontDesk', 'board', { boardTab: 'inhouse', nonce: Date.now() }),
            },
            {
              key: 'due',
              label: 'Pending settlement',
              count: pendingDueItems.length,
              sub: serverPendingDue > 0 ? `${formatInr(serverPendingDue)} to collect` : 'Nothing pending',
              color: serverPendingDue > 0 ? COLORS.rose : COLORS.neutral,
              onPress: () => setPendingSheetOpen(true),
            },
          ].map((r, i) => (
            <TouchableOpacity
              key={r.key}
              onPress={r.onPress}
              activeOpacity={0.8}
              style={[styles.actRow, i === 0 && { borderTopWidth: 0 }]}
            >
              <View style={[styles.actDot, { backgroundColor: r.color }]} />
              <Text style={styles.actCount}>{r.count}</Text>
              <View style={{ flex: 1 }}>
                <Text style={styles.actLabel}>{r.label}</Text>
                <Text style={styles.actSub} numberOfLines={1}>{r.sub}</Text>
              </View>
              <Text style={styles.actChevron}>›</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Promotional banners from DirectStay (SuperAdmin) */}
      <PromoBannerCarousel session={session} />

      {/* Subscription Reminder (only when <= 15 days left) */}
      {showExpiryWarning ? (
        <View style={styles.pad}>
          <TouchableOpacity
            onPress={() => onNavigateModule('membership')}
            style={styles.expiryBanner}
          >
            <Text style={styles.expiryText}>
              {subscriptionDaysLeft !== null && subscriptionDaysLeft < 0
                ? 'Subscription expired — tap to renew.'
                : `Subscription expires in ${subscriptionDaysLeft} days — tap to renew.`}
            </Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* Horizontal Swipe KPI Row (2 visible + 3rd peeking + page dots) */}
      <KpiSwipeRow items={kpiItems} />

      {/* Whole-panel summary: every module at a glance, tap to open */}
      <View style={styles.pad}>
        <View style={styles.card}>
          <View style={styles.cardHdr}>
            <Text style={styles.secTitle}>Hotel summary</Text>
            <TouchableOpacity onPress={() => onNavigateModule('more')}>
              <Text style={styles.secLink}>All modules</Text>
            </TouchableOpacity>
          </View>
          {panelSummary.map((grp, gi) => (
            <View key={grp.title} style={[{ gap: 6 }, gi > 0 && { marginTop: 10 }]}>
              <Text style={styles.sumGroup}>{grp.title}</Text>
              <View style={styles.sumGrid}>
                {grp.items.map((it) => (
                  <TouchableOpacity key={it.label} activeOpacity={0.8} onPress={it.onPress} style={styles.sumTile}>
                    <Text
                      style={[
                        styles.sumVal,
                        it.tone === 'danger' && { color: COLORS.rose },
                        it.tone === 'gold' && { color: COLORS.goldDark },
                        it.tone === 'success' && { color: COLORS.emerald },
                      ]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                    >
                      {it.value}
                    </Text>
                    <Text style={styles.sumLbl} numberOfLines={1}>
                      {it.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ))}
        </View>
      </View>

      {/* Management Shortcuts (Exact 006 Admin Home layout) */}
      <View style={styles.pad}>
        <View style={styles.card}>
          <View style={styles.cardHdr}>
            <Text style={styles.secTitle}>Shortcuts</Text>
            <TouchableOpacity onPress={() => onNavigateModule('stayOverview')}>
              <Text style={styles.secLink}>Stay calendar</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.scGrid}>
            {[
              { label: 'Stay map', Icon: Calendar, onPress: () => onNavigateModule('stayOverview') },
              { label: 'Reports', Icon: BarChart2, onPress: () => onNavigateModule('reports') },
              { label: 'Finance', Icon: Wallet, onPress: () => onNavigateModule('finance') },
              { label: 'Team', Icon: Users, onPress: () => onNavigateModule('staff') },
            ].map((sc) => {
              const IconComp = sc.Icon;
              return (
                <TouchableOpacity
                  key={sc.label}
                  activeOpacity={0.78}
                  onPress={sc.onPress}
                  style={styles.scItem}
                >
                  <View style={styles.scBox}>
                    <IconComp size={20} color={COLORS.goldDark} strokeWidth={1.8} />
                  </View>
                  <Text style={styles.scLbl}>{sc.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Fast Front-Desk Action Row */}
          <View style={styles.quickActionRow}>
            <TouchableOpacity
              activeOpacity={0.82}
              onPress={() => onNavigateModule('frontDesk', 'advance')}
              style={styles.quickGoldBtn}
            >
              <CalendarPlus size={15} color={COLORS.espresso} strokeWidth={2} />
              <Text style={styles.quickGoldText}>New booking</Text>
            </TouchableOpacity>
            <TouchableOpacity
              activeOpacity={0.82}
              onPress={() => onNavigateModule('frontDesk', 'checkin')}
              style={styles.quickOutlineBtn}
            >
              <LogIn size={15} color={COLORS.textPrimary} strokeWidth={1.9} />
              <Text style={styles.quickOutlineText}>Walk-in</Text>
            </TouchableOpacity>
            <TouchableOpacity
              activeOpacity={0.82}
              onPress={() => onNavigateModule('pos')}
              style={styles.quickOutlineBtn}
            >
              <UtensilsCrossed size={15} color={COLORS.textPrimary} strokeWidth={1.9} />
              <Text style={styles.quickOutlineText}>POS</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Live Room Strip (25/N Rooms with Approved Status Tokens) */}
      <View style={styles.pad}>
        <View style={styles.card}>
          <View style={styles.cardHdr}>
            <Text style={styles.secTitle}>Live room board ({state.rooms.length})</Text>
            <TouchableOpacity onPress={() => onNavigateModule('rooms')}>
              <Text style={styles.secLink}>Full board</Text>
            </TouchableOpacity>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6, marginBottom: 10 }}
          >
            {(['All', 'Available', 'Occupied', 'Booked', 'Dirty', 'Blocked'] as LiveRackFilter[]).map(
              (f) => {
                const act = rackFilter === f;
                return (
                  <TouchableOpacity
                    key={f}
                    onPress={() => setRackFilter(f)}
                    style={[styles.miniFilterChip, act && styles.miniFilterChipActive]}
                  >
                    <Text style={[styles.miniFilterText, act && styles.miniFilterTextActive]}>
                      {f === 'Booked' ? 'Reserved' : f === 'Available' ? 'Vacant' : f} ({metrics.rackCounts[f] ?? 0})
                    </Text>
                  </TouchableOpacity>
                );
              }
            )}
          </ScrollView>

          {metrics.rackByCategory.length > 1 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 6, marginBottom: 10 }}
            >
              {['All', ...metrics.rackByCategory.map((c) => c.category)].map((cat) => {
                const act = rackCategory === cat;
                return (
                  <TouchableOpacity
                    key={cat}
                    onPress={() => setRackCategory(cat)}
                    style={[styles.miniFilterChip, act && styles.miniFilterChipActive]}
                  >
                    <Text style={[styles.miniFilterText, act && styles.miniFilterTextActive]}>
                      {cat === 'All' ? 'All categories' : cat}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : null}

          {filteredRackCards.length === 0 ? (
            <Text style={{ fontSize: 12, color: COLORS.textSecondary, paddingVertical: 8 }}>
              No rooms match this filter.
            </Text>
          ) : null}

          {(() => {
            const renderTile = (card: RoomRackCardInfo) => {
              const tone = roomTilePalette(card.displayState);
              const due = Number(card.dueAmount || 0);
              const sub =
                card.displayState === 'Occupied' || card.displayState === 'Booked'
                  ? (card.guestName || '').split(' ')[0] || card.displayState
                  : card.displayState === 'Available'
                  ? 'Vacant'
                  : card.displayState === 'Blocked'
                  ? 'Out of order'
                  : card.displayState;
              return (
                <TouchableOpacity
                  key={card.room.id}
                  activeOpacity={0.82}
                  onPress={() => setSelectedRoomCard(card)}
                  style={[styles.roomTile, { backgroundColor: tone.bg, borderColor: tone.border }]}
                >
                  <View style={styles.roomTileTopRow}>
                    <View style={[styles.roomTileDot, { backgroundColor: tone.dot }]} />
                    <Text style={[styles.roomTileNum, { color: tone.num }]}>{card.room.number}</Text>
                  </View>
                  <Text style={[styles.roomTileSub, { color: tone.sub }]} numberOfLines={1}>
                    {sub}
                  </Text>
                  {card.displayState === 'Occupied' && due > 0 ? (
                    <Text style={styles.roomTileDue} numberOfLines={1}>
                      Due {formatInr(due)}
                    </Text>
                  ) : card.stayBadge && card.displayState === 'Booked' ? (
                    <Text style={[styles.roomTileSub, { color: tone.sub, marginTop: 1 }]} numberOfLines={1}>
                      {card.stayBadge}
                    </Text>
                  ) : null}
                </TouchableOpacity>
              );
            };
            // Group by category so each room type reads as its own block
            const groups = metrics.rackByCategory
              .filter((g) => rackCategory === 'All' || g.category === rackCategory)
              .map((g) => ({ ...g, cards: g.cards.filter((c) => rackFilter === 'All' || c.displayState === rackFilter) }))
              .filter((g) => g.cards.length > 0);
            return groups.map((g) => (
              <View key={g.category} style={{ marginBottom: 10 }}>
                <View style={styles.rackCatHdr}>
                  <Text style={styles.rackCatTitle} numberOfLines={1}>
                    {g.category}
                  </Text>
                  <Text style={styles.rackCatMeta}>
                    {g.cards.filter((c) => c.displayState === 'Available').length} vacant · {g.cards.length} rooms
                    {g.baseTariff ? ` · ${formatInr(g.baseTariff)}` : ''}
                  </Text>
                </View>
                <View style={styles.roomGrid}>{g.cards.map(renderTile)}</View>
              </View>
            ));
          })()}

          {/* Compact Utility Row: Assign / Move Room */}
          {(metrics.unassignedBookings.length > 0 || metrics.inHouseStays.length > 0) ? (
            <View style={styles.rackTools}>
              {metrics.unassignedBookings.length > 0 ? (
                <TouchableOpacity
                  onPress={() => {
                    setAssignBookingId(metrics.unassignedBookings[0]?.id || '');
                    setAssignRoomNo(availableCleanRooms[0]?.number || '');
                    setAssignModalOpen(true);
                  }}
                  style={styles.rackToolBtn}
                >
                  <BedDouble size={14} color={COLORS.goldDark} />
                  <Text style={styles.rackToolText}>
                    Assign room ({metrics.unassignedBookings.length})
                  </Text>
                </TouchableOpacity>
              ) : null}
              {metrics.inHouseStays.length > 0 ? (
                <TouchableOpacity
                  onPress={() => {
                    setMoveBookingId(metrics.inHouseStays[0]?.id || '');
                    setMoveRoomNo(availableCleanRooms[0]?.number || '');
                    setMoveModalOpen(true);
                  }}
                  style={styles.rackToolBtn}
                >
                  <ArrowLeftRight size={14} color={COLORS.goldDark} />
                  <Text style={styles.rackToolText}>Shift room</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null}
        </View>
      </View>

      {/* Custom Date Range Bottom Sheet (Screen 007) */}
      <CustomDateRangeModal
        visible={calendarOpen}
        initialFrom={fromDate}
        initialTo={toDate}
        onApply={handleApplyCustomRange}
        onClose={() => setCalendarOpen(false)}
      />

      {/* Room Quick Status & Action Bottom Sheet (Screen 043) */}
      <Modal
        visible={Boolean(selectedRoomCard)}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedRoomCard(null)}
      >
        <View style={styles.sheetBackdrop}>
          <TouchableOpacity style={{ flex: 1 }} onPress={() => setSelectedRoomCard(null)} />
          {selectedRoomCard ? (
            <View style={styles.sheet}>
              <View style={styles.sheetHandle} />
              <View style={styles.sheetHdr}>
                <View>
                  <Text style={styles.sheetTitle}>
                    Room {selectedRoomCard.room.number} · {selectedRoomCard.room.category}
                  </Text>
                  <Text style={styles.sheetSub}>
                    {formatInr(selectedRoomCard.room.rate || 0)}/night ·{' '}
                    {selectedRoomCard.guestName || selectedRoomCard.displayState}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => setSelectedRoomCard(null)}
                  style={styles.sheetClose}
                >
                  <X size={16} color={COLORS.textPrimary} />
                </TouchableOpacity>
              </View>

              <View style={styles.sheetStatusRow}>
                {(['Available', 'Dirty', 'Blocked'] as const).map((st) => {
                  const active = selectedRoomCard.room.status === st;
                  return (
                    <TouchableOpacity
                      key={st}
                      onPress={async () => {
                        await updateRoomStatusOrRate(selectedRoomCard.room.id, st);
                        setSelectedRoomCard(null);
                      }}
                      style={[styles.statusActionChip, active && styles.statusActionChipActive]}
                    >
                      <Text
                        style={[
                          styles.statusActionText,
                          active && { color: COLORS.espresso, fontWeight: '700' },
                        ]}
                      >
                        {st === 'Available' ? 'Clean / Ready' : st === 'Blocked' ? 'Out of order' : 'Dirty'}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {selectedRoomCard.displayState === 'Occupied' && selectedRoomCard.activeStay ? (() => {
                const stay: any = selectedRoomCard.activeStay;
                const ci: any = selectedRoomCard.activeCheckin || {};
                const due = Number(selectedRoomCard.dueAmount || 0);
                let billTotal = Number(stay.totalAmount || ci.totalAmount || 0);
                let billPaid = Math.max(0, billTotal - due);
                try {
                  const sb = buildStayBill({
                    booking: stay,
                    checkin: selectedRoomCard.activeCheckin,
                    posOrders: state.posOrders,
                    waterBottles: state.waterBottles,
                    laundryOrders: state.laundryOrders,
                    hotelSettings: hotelProfile,
                  });
                  billTotal = sb.bill.grandTotal;
                  billPaid = sb.bill.receipts;
                } catch {}
                return (
                  <View style={{ borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: 10, marginBottom: 12, gap: 4 }}>
                    <Text style={{ fontSize: 13, fontWeight: '800', color: COLORS.textPrimary }}>
                      {selectedRoomCard.guestName || 'Guest'}
                      {stay.mobile || ci.mobile ? ` · ${stay.mobile || ci.mobile}` : ''}
                    </Text>
                    <Text style={{ fontSize: 11.5, color: COLORS.textSecondary }}>
                      Stay {selectedRoomCard.stayBadge || ''} · {formatInr(selectedRoomCard.rate || 0)}/night
                      {ci.grcNumber ? ` · ${ci.grcNumber}` : ''}
                    </Text>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
                      <Text style={{ fontSize: 11.5, color: COLORS.textSecondary }}>Total bill (room + food + extras)</Text>
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: COLORS.textPrimary }}>{formatInr(billTotal)}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text style={{ fontSize: 11.5, color: COLORS.textSecondary }}>Paid</Text>
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: COLORS.textPrimary }}>{formatInr(billPaid)}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                      <Text style={{ fontSize: 12, fontWeight: '800', color: due > 0 ? COLORS.rose : COLORS.textPrimary }}>Balance due</Text>
                      <Text style={{ fontSize: 12, fontWeight: '900', color: due > 0 ? COLORS.rose : COLORS.textPrimary }}>{formatInr(due)}</Text>
                    </View>
                    {due > 0 ? (
                      <TouchableOpacity
                        onPress={() => {
                          const card = selectedRoomCard;
                          setSelectedRoomCard(null);
                          setSettleTarget({
                            bookingId: stay.id,
                            guestName: card.guestName || '',
                            guestMobile: stay.mobile || ci.mobile,
                            roomNumber: card.room.number,
                            balanceDue: due,
                          });
                        }}
                        style={[styles.sheetGoldBtn, { width: undefined, marginTop: 6 }]}
                      >
                        <Text style={styles.sheetGoldText}>Settle now · {formatInr(due)}</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                );
              })() : null}

              {(() => {
                const card = selectedRoomCard;
                const stay = card.displayState === 'Occupied' ? card.activeStay : card.displayState === 'Booked' ? card.upcomingBooking : undefined;
                if (!stay?.id) return null;
                const go = (action: NonNullable<FrontDeskPrefill['stayAction']>['action']) => {
                  setSelectedRoomCard(null);
                  afterSheetClose(() =>
                    onNavigateModule('frontDesk', action === 'edit' || action === 'checkin' ? 'checkin' : 'inhouse', {
                      stayAction: { bookingId: stay.id, action },
                      nonce: Date.now(),
                    })
                  );
                };
                const acts: { label: string; action: NonNullable<FrontDeskPrefill['stayAction']>['action'] }[] =
                  card.displayState === 'Occupied'
                    ? [
                        { label: 'View / Edit', action: 'edit' },
                        { label: 'Print GRC', action: 'grc' },
                        { label: 'Transfer Room', action: 'transfer' },
                        { label: 'Extend Stay', action: 'extend' },
                        { label: 'Water', action: 'water' },
                      ]
                    : [{ label: `Check in ${(stay.guestName || 'reservation').split(' ')[0]}`, action: 'checkin' }];
                return (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
                    {acts.map((a) => (
                      <TouchableOpacity
                        key={a.action}
                        onPress={() => go(a.action)}
                        style={[styles.sheetSecBtn, { flex: 0, flexGrow: 1, flexBasis: '30%', paddingHorizontal: 6 }]}
                      >
                        <Text style={styles.sheetSecText}>{a.label}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                );
              })()}

              <View style={{ flexDirection: 'row', gap: 10 }}>
                {selectedRoomCard.displayState === 'Occupied' ? (
                  <>
                    <TouchableOpacity
                      onPress={() => {
                        const rm = selectedRoomCard.room.number;
                        const guest = selectedRoomCard.guestName;
                        const bkgId = selectedRoomCard.activeStay?.id;
                        setSelectedRoomCard(null);
                        afterSheetClose(() => {
                        if (onOpenPosRoomService) {
                          onOpenPosRoomService({
                            roomNumber: rm,
                            guestName: guest,
                            bookingId: bkgId,
                            nonce: Date.now(),
                          });
                        } else {
                          onNavigateModule('pos');
                        }
                        });
                      }}
                      style={styles.sheetSecBtn}
                    >
                      <Text style={styles.sheetSecText}>Add food bill</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => {
                        const stayId = selectedRoomCard.activeStay?.id;
                        setSelectedRoomCard(null);
                        afterSheetClose(() =>
                          onNavigateModule('frontDesk', 'inhouse', stayId ? { checkoutBookingId: stayId, nonce: Date.now() } : undefined)
                        );
                      }}
                      style={[styles.sheetGoldBtn, { flex: 1, width: undefined }]}
                    >
                      <Text style={styles.sheetGoldText}>Check-out</Text>
                    </TouchableOpacity>
                  </>
                ) : (
                  <TouchableOpacity
                    onPress={() => {
                      const rmNo = selectedRoomCard.room.number;
                      const rate = selectedRoomCard.room.rate;
                      setSelectedRoomCard(null);
                      afterSheetClose(() =>
                        onNavigateModule('frontDesk', 'checkin', {
                          roomNumber: rmNo,
                          rate,
                          nonce: Date.now(),
                        })
                      );
                    }}
                    style={[styles.sheetGoldBtn, { flex: 1, width: undefined }]}
                  >
                    <Text style={styles.sheetGoldText}>Walk-in check in · Room {selectedRoomCard.room.number}</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          ) : null}
        </View>
      </Modal>

      {/* Pending settlements list (opened from the KPI card) */}
      <Modal
        visible={pendingSheetOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setPendingSheetOpen(false)}
      >
        <View style={styles.sheetBackdrop}>
          <TouchableOpacity style={{ flex: 1 }} onPress={() => setPendingSheetOpen(false)} />
          <View style={[styles.sheet, { maxHeight: '80%' }]}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHdr}>
              <View>
                <Text style={styles.sheetTitle}>Pending settlements ({pendingDueItems.length})</Text>
                <Text style={styles.sheetSub}>{formatInr(serverPendingDue)} to collect · tap a guest to settle</Text>
              </View>
              <TouchableOpacity onPress={() => setPendingSheetOpen(false)} style={styles.sheetClose}>
                <X size={16} color={COLORS.textPrimary} />
              </TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              {pendingDueItems.length === 0 ? (
                <Text style={{ fontSize: 12.5, color: COLORS.textSecondary, paddingVertical: 14, textAlign: 'center' }}>
                  No pending settlements. All folios are clear.
                </Text>
              ) : (
                pendingDueItems.map((item: any, idx: number) => {
                  const matchedBkg = state.bookings.find((b) => b.id === item.id);
                  const rm = Array.isArray(item.roomNumbers) ? item.roomNumbers.join(', ') : '-';
                  return (
                    <EditorialListRow
                      key={item.id}
                      initials={(item.customerName || 'GS').slice(0, 2).toUpperCase()}
                      avatarTone="danger"
                      title={`${item.customerName || 'Guest'} · Rm ${rm}`}
                      subtitle={`${item.bookingNo || item.id} · ${item.stayStatus || 'Open'}`}
                      amount={formatInr(item.dueAmount || 0)}
                      amountTone="danger"
                      pillText="Settle"
                      pillTone="warning"
                      isFirst={idx === 0}
                      onPress={() => {
                        setPendingSheetOpen(false);
                        afterSheetClose(() =>
                          setSettleTarget({
                            bookingId: item.id,
                            guestName: item.customerName || 'Guest',
                            guestMobile: matchedBkg?.mobile,
                            roomNumber: rm,
                            balanceDue: Number(item.dueAmount || 0),
                          })
                        );
                      }}
                    />
                  );
                })
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Settle Now Payment Sheet (Connected to POST /api/payments/record) */}
      <SettlePaymentSheet
        visible={Boolean(settleTarget)}
        bookingId={settleTarget?.bookingId || ''}
        guestName={settleTarget?.guestName || ''}
        guestMobile={settleTarget?.guestMobile}
        roomNumber={settleTarget?.roomNumber}
        balanceDue={settleTarget?.balanceDue || 0}
        hotelName={hotelProfile?.name}
        onSubmit={recordStayPayment}
        onClose={() => setSettleTarget(null)}
      />

      {/* Assign Room Modal */}
      <Modal visible={assignModalOpen} transparent animationType="slide" onRequestClose={() => setAssignModalOpen(false)}>
        <View style={styles.sheetBackdrop}>
          <TouchableOpacity style={{ flex: 1 }} onPress={() => setAssignModalOpen(false)} />
          <View style={styles.sheet}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHdr}>
              <Text style={styles.sheetTitle}>Assign room to booking</Text>
              <TouchableOpacity onPress={() => setAssignModalOpen(false)} style={styles.sheetClose}>
                <X size={16} color={COLORS.textPrimary} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 240 }} contentContainerStyle={{ gap: 8 }}>
              <Text style={styles.fieldCaps}>SELECT BOOKING</Text>
              {metrics.unassignedBookings.map((b) => (
                <TouchableOpacity
                  key={b.id}
                  onPress={() => setAssignBookingId(b.id)}
                  style={[styles.pickRow, assignBookingId === b.id && styles.pickRowActive]}
                >
                  <Text style={styles.pickTitle}>{b.guestName || 'Guest'}</Text>
                  <Text style={styles.pickSub}>{b.checkInDate} → {b.checkOutDate}</Text>
                </TouchableOpacity>
              ))}
              <Text style={[styles.fieldCaps, { marginTop: 6 }]}>SELECT CLEAN ROOM</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {availableCleanRooms.map((r) => (
                  <TouchableOpacity
                    key={r.id}
                    onPress={() => setAssignRoomNo(r.number)}
                    style={[styles.rmPickPill, assignRoomNo === r.number && styles.rmPickPillActive]}
                  >
                    <Text style={[styles.rmPickTxt, assignRoomNo === r.number && { color: COLORS.activePillText }]}>
                      {r.number}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>
            <TouchableOpacity
              disabled={assignBusy}
              onPress={handleConfirmAssign}
              style={styles.sheetGoldBtn}
            >
              <Text style={styles.sheetGoldText}>{assignBusy ? 'Assigning...' : 'Confirm room assignment'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Move / Shift Room Modal */}
      <Modal visible={moveModalOpen} transparent animationType="slide" onRequestClose={() => setMoveModalOpen(false)}>
        <View style={styles.sheetBackdrop}>
          <TouchableOpacity style={{ flex: 1 }} onPress={() => setMoveModalOpen(false)} />
          <View style={styles.sheet}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHdr}>
              <Text style={styles.sheetTitle}>Shift in-house guest</Text>
              <TouchableOpacity onPress={() => setMoveModalOpen(false)} style={styles.sheetClose}>
                <X size={16} color={COLORS.textPrimary} />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 260 }} contentContainerStyle={{ gap: 8 }}>
              <Text style={styles.fieldCaps}>SELECT IN-HOUSE GUEST</Text>
              {metrics.inHouseStays.map((b) => (
                <TouchableOpacity
                  key={b.id}
                  onPress={() => setMoveBookingId(b.id)}
                  style={[styles.pickRow, moveBookingId === b.id && styles.pickRowActive]}
                >
                  <Text style={styles.pickTitle}>{b.guestName || 'Guest'} · Rm {b.roomNumber}</Text>
                  <Text style={styles.pickSub}>Out {b.checkOutDate}</Text>
                </TouchableOpacity>
              ))}
              <Text style={[styles.fieldCaps, { marginTop: 6 }]}>NEW ROOM</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {availableCleanRooms.map((r) => (
                  <TouchableOpacity
                    key={r.id}
                    onPress={() => setMoveRoomNo(r.number)}
                    style={[styles.rmPickPill, moveRoomNo === r.number && styles.rmPickPillActive]}
                  >
                    <Text style={[styles.rmPickTxt, moveRoomNo === r.number && { color: COLORS.activePillText }]}>
                      {r.number}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TouchableOpacity
                onPress={() => setKeepOriginalRate((v) => !v)}
                style={styles.rateCheckRow}
              >
                <CheckCircle2
                  size={16}
                  color={keepOriginalRate ? COLORS.emerald : COLORS.textSecondary}
                />
                <Text style={styles.pickSub}>Keep guest's original room tariff</Text>
              </TouchableOpacity>
            </ScrollView>
            <TouchableOpacity
              disabled={moveBusy}
              onPress={handleConfirmMove}
              style={styles.sheetGoldBtn}
            >
              <Text style={styles.sheetGoldText}>{moveBusy ? 'Shifting...' : 'Confirm room transfer'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
      <SupportChatModal visible={chatOpen} onClose={() => setChatOpen(false)} session={session} hotelName={hotelProfile?.name} />
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  content: {
    paddingBottom: 24,
    gap: 12,
  },
  actRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    borderTopWidth: 1,
    borderTopColor: COLORS.borderLight,
  },
  actDot: { width: 8, height: 8, borderRadius: 4 },
  actCount: { minWidth: 34, fontSize: 22, fontWeight: '900', color: COLORS.textPrimary },
  actLabel: { fontSize: 13.5, fontWeight: '800', color: COLORS.textPrimary },
  actSub: { fontSize: 11.5, color: COLORS.textSecondary, marginTop: 1 },
  actChevron: { fontSize: 22, color: COLORS.goldDark, fontWeight: '700' },
  pad: {
    paddingHorizontal: 16,
  },
  switchPill: {
    backgroundColor: COLORS.cream,
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  switchPillText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.goldDark,
  },
  heroCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: COLORS.goldBorder,
    borderRadius: RADII.card,
    padding: 16,
  },
  heroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  heroEyebrow: {
    flex: 1,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: COLORS.textSecondary,
  },
  heroDelta: {
    backgroundColor: COLORS.cream,
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: 999,
  },
  heroDeltaText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: COLORS.goldDark,
  },
  heroMoney: {
    fontSize: 32,
    fontWeight: '700',
    color: COLORS.textPrimary,
    letterSpacing: -0.7,
    marginTop: 6,
    fontVariant: ['tabular-nums'],
  },
  splitTrack: {
    height: 6,
    borderRadius: 99,
    backgroundColor: '#EFEAE0',
    flexDirection: 'row',
    gap: 2,
    overflow: 'hidden',
    marginTop: 12,
  },
  splitSeg: {
    height: '100%',
    borderRadius: 99,
  },
  splitMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 9,
  },
  splitItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  sdot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  splitTxt: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  expiryBanner: {
    backgroundColor: COLORS.cream,
    borderWidth: 1,
    borderColor: COLORS.amberBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  expiryText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.goldDark,
  },
  card: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.card,
    padding: 14,
  },
  cardHdr: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  secTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  secLink: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.goldDark,
  },
  scGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  scItem: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
  },
  scBox: {
    width: 48,
    height: 48,
    borderRadius: 13,
    backgroundColor: '#FBF8F1',
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scLbl: {
    fontSize: 11,
    fontWeight: '500',
    color: '#4A453E',
  },
  quickActionRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: COLORS.divider,
  },
  quickGoldBtn: {
    flex: 1.3,
    height: 40,
    borderRadius: 10,
    backgroundColor: COLORS.gold,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  quickGoldText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.espresso,
  },
  quickOutlineBtn: {
    flex: 1,
    height: 40,
    borderRadius: 10,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  quickOutlineText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  miniFilterChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  miniFilterChipActive: {
    backgroundColor: COLORS.cream,
    borderColor: COLORS.gold,
  },
  miniFilterText: {
    fontSize: 11,
    fontWeight: '500',
    color: COLORS.textSecondary,
  },
  miniFilterTextActive: {
    color: COLORS.goldDark,
    fontWeight: '600',
  },
  roomGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  roomTile: {
    width: '22.8%',
    minWidth: 68,
    borderRadius: 12,
    borderWidth: 1,
    paddingVertical: 9,
    paddingHorizontal: 6,
    alignItems: 'center',
  },
  roomTileTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  roomTileDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  roomTileNum: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  sumGroup: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.5,
    color: COLORS.textSecondary,
    textTransform: 'uppercase',
  },
  sumGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  sumTile: {
    width: '31.8%',
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 8,
    gap: 2,
  },
  sumVal: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  sumLbl: {
    fontSize: 10,
    color: COLORS.textSecondary,
  },
  roomTileDue: {
    fontSize: 9,
    fontWeight: '800',
    color: COLORS.rose,
    marginTop: 2,
  },
  rackCatHdr: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 6,
  },
  rackCatTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textPrimary,
    flexShrink: 1,
  },
  rackCatMeta: {
    fontSize: 10.5,
    color: COLORS.textSecondary,
  },
  roomTileSub: {
    fontSize: 9.5,
    fontWeight: '500',
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  rackTools: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.divider,
  },
  rackToolBtn: {
    flex: 1,
    height: 36,
    borderRadius: 10,
    backgroundColor: COLORS.cream,
    borderWidth: 1,
    borderColor: COLORS.amberBorder,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  rackToolText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.goldDark,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(30, 30, 30, 0.44)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.card,
    borderTopLeftRadius: RADII.sheet,
    borderTopRightRadius: RADII.sheet,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 24,
    gap: 12,
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 99,
    backgroundColor: '#DFD8CC',
    alignSelf: 'center',
  },
  sheetHdr: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  sheetSub: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  sheetClose: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetStatusRow: {
    flexDirection: 'row',
    gap: 8,
  },
  statusActionChip: {
    flex: 1,
    height: 40,
    borderRadius: 10,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusActionChipActive: {
    backgroundColor: COLORS.cream,
    borderColor: COLORS.gold,
  },
  statusActionText: {
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.textSecondary,
  },
  sheetGoldBtn: {
    width: '100%',
    height: 46,
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: RADII.button,
    backgroundColor: COLORS.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetGoldText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.espresso,
  },
  sheetSecBtn: {
    flex: 1,
    height: 46,
    borderRadius: RADII.button,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetSecText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  fieldCaps: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
    color: COLORS.textSecondary,
  },
  pickRow: {
    padding: 11,
    borderRadius: 12,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  pickRowActive: {
    backgroundColor: COLORS.cream,
    borderColor: COLORS.gold,
  },
  pickTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  pickSub: {
    fontSize: 11.5,
    color: COLORS.textSecondary,
  },
  rmPickPill: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  rmPickPillActive: {
    backgroundColor: COLORS.activePillBg,
    borderColor: COLORS.activePillBorder,
  },
  rmPickTxt: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  rateCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
});
