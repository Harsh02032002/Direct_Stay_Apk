/**
 * DirectStay Dashboard Metrics Engine — 1:1 parity with Web /admin `dashboardMetrics.ts`.
 * Computes operational-date-aware KPIs, yesterday deltas, 4 operational cards,
 * category-grouped live room rack states, and Arrivals/Departures rows using IST dates.
 */
import type {
  Booking,
  GuestCheckIn,
  HotelProfile,
  HousekeepingLog,
  Invoice,
  PmsStateSnapshot,
  PosOrder,
  Room,
} from '../types/pms';
import {
  addDaysIst,
  diffDaysYmd,
  formatDashboardHeaderDate,
  getIstDateParts,
  getTodayIst,
  normalizeDateYmd,
} from './reportingDates';
import { normalizeBillSettings, r2 } from './billCalculator';
import { buildStayBill } from './stayBilling';

export interface MetricDelta {
  pctChange: number | null;
  direction: 'up' | 'down' | 'flat';
  label: string;
}

export interface DashboardArrivalRow {
  id: string;
  bookingNo: string;
  guestName: string;
  mobile: string;
  eta: string;
  roomLabel: string;
  roomType: string;
  status: 'Confirmed' | 'Checked In' | 'Checked Out' | 'VIP' | 'Pending';
  isVip: boolean;
  dueAmount: number;
  booking: Booking;
}

export interface DashboardDepartureRow {
  id: string;
  bookingNo: string;
  guestName: string;
  mobile: string;
  roomLabel: string;
  checkoutTime: string;
  status: 'Confirmed' | 'Checked In' | 'Checked Out' | 'Late';
  billStatus: 'Paid' | 'Pending';
  dueAmount: number;
  booking: Booking;
}

export type LiveRackFilter = 'All' | 'Available' | 'Occupied' | 'Booked' | 'Dirty' | 'Blocked';

export interface RoomRackCardInfo {
  room: Room;
  displayState: 'Available' | 'Occupied' | 'Booked' | 'Dirty' | 'Blocked';
  activeStay?: Booking;
  activeCheckin?: GuestCheckIn;
  upcomingBooking?: Booking;
  guestName?: string;
  stayBadge?: string;
  dueAmount: number;
  rate: number;
}

export interface DashboardMetricsResult {
  selectedDate: string;
  todayIst: string;
  yesterdayDate: string;
  tomorrowDate: string;
  formattedDateLabel: string;

  todaysRevenue: number;
  todaysRoomRevenue: number;
  todaysFnbRevenue: number;
  todaysOtherRevenue: number;
  revenueDelta: MetricDelta;

  adrToday: number;
  adrDelta: MetricDelta;

  revParToday: number;
  revParDelta: MetricDelta;

  occupancyPct: number;
  arrivalsTodayCount: number;
  arrivalsCheckedInCount: number;
  departuresTodayCount: number;
  departuresCompletedCount: number;

  inHouseRoomsCount: number;
  inHouseGuestsTotal: number;
  inHouseAdults: number;
  inHouseChildren: number;

  roomStatus: {
    vacant: number;
    occupied: number;
    dirty: number;
    clean: number;
    outOfOrder: number;
    inspected: number;
    totalRooms: number;
  };

  housekeepingStatus: {
    roomsToClean: number;
    cleaningInProgress: number;
    readyRooms: number;
    inspectionPending: number;
    totalRooms: number;
  };

  alertsAndTasks: {
    lateCheckouts: number;
    earlyArrivals: number;
    vipArrivals: number;
    pendingPayments: number;
    openMaintenance: number;
    overbookings: number;
  };

  reservationsSnapshot: {
    todaysBookings: number;
    walkIns: number;
    cancelled: number;
    noShows: number;
    expectedOccTomorrowPct: number;
    expectedOccTomorrowRooms: number;
  };

  todaysArrivals: DashboardArrivalRow[];
  todaysDepartures: DashboardDepartureRow[];
  inHouseStays: Booking[];
  unassignedBookings: Booking[];
  rackCards: RoomRackCardInfo[];
  rackCounts: Record<LiveRackFilter, number>;
  rackByCategory: Array<{ category: string; baseTariff: number; cards: RoomRackCardInfo[] }>;
}

function isCancelledStatus(status?: string | null): boolean {
  const s = String(status || '').trim().toLowerCase();
  return s === 'cancelled' || s === 'canceled' || s === 'rejected';
}

function isNoShowStatus(status?: string | null): boolean {
  const s = String(status || '').trim().toLowerCase();
  return s === 'no-show' || s === 'noshow' || s === 'no show';
}

function isCheckedOutStay(b: Booking, ci?: GuestCheckIn): boolean {
  const bs = String(b.status || '').trim().toLowerCase();
  const cs = String(ci?.status || '').trim().toLowerCase();
  return (
    Boolean(b.isCompleted) ||
    bs === 'checked out' ||
    bs === 'checkedout' ||
    bs === 'completed' ||
    Boolean(ci?.checkedOutDateTime) ||
    cs === 'checked out' ||
    cs === 'checkedout'
  );
}

function isCheckedInStay(b: Booking, ci?: GuestCheckIn): boolean {
  if (isCheckedOutStay(b, ci)) return false;
  const bs = String(b.status || '').trim().toLowerCase();
  const cs = String(ci?.status || '').trim().toLowerCase();
  return (
    Boolean(b.isCheckedIn) ||
    bs === 'checked in' ||
    bs === 'checked-in' ||
    bs === 'in-house' ||
    (Boolean(ci) && cs !== 'checked out' && !ci?.checkedOutDateTime)
  );
}

function bookingRooms(b: Booking): string[] {
  if (Array.isArray(b.roomNumbers) && b.roomNumbers.length > 0) {
    return b.roomNumbers.map((r) => String(r || '').trim()).filter(Boolean);
  }
  const single = String(b.roomNumber || '')
    .split(',')
    .map((r) => r.trim())
    .filter(Boolean);
  return single;
}

function isStayCoveringNight(b: Booking, targetIso: string): boolean {
  if (isCancelledStatus(b.status) || isNoShowStatus(b.status)) return false;
  const inDate = normalizeDateYmd(b.checkInDate);
  const outDate = normalizeDateYmd(b.checkOutDate);
  if (!inDate) return false;
  if (!outDate || outDate <= inDate) return inDate === targetIso;
  return inDate <= targetIso && targetIso < outDate;
}

function parseTimeMinutes(timeStr?: string | null, fallbackMinutes = 720): number {
  if (!timeStr) return fallbackMinutes;
  const s = String(timeStr).trim().toUpperCase();
  const m12 = s.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/);
  if (m12) {
    let hr = Number(m12[1]);
    const mn = Number(m12[2]);
    if (m12[3] === 'PM' && hr < 12) hr += 12;
    if (m12[3] === 'AM' && hr === 12) hr = 0;
    return hr * 60 + mn;
  }
  const m24 = s.match(/^(\d{1,2}):(\d{2})/);
  if (m24) return Number(m24[1]) * 60 + Number(m24[2]);
  return fallbackMinutes;
}

function formatTime12h(raw?: string | null, fallback = '12:00 PM'): string {
  if (!raw) return fallback;
  const s = String(raw).trim();
  if (/AM|PM/i.test(s)) return s.toUpperCase();
  const m24 = s.match(/^(\d{1,2}):(\d{2})/);
  if (m24) {
    let hr = Number(m24[1]);
    const mn = m24[2];
    const mer = hr >= 12 ? 'PM' : 'AM';
    hr = hr % 12 || 12;
    return `${String(hr).padStart(2, '0')}:${mn} ${mer}`;
  }
  return fallback;
}

function buildDelta(todayVal: number, yesterdayVal: number): MetricDelta {
  const t = Number(todayVal || 0);
  const y = Number(yesterdayVal || 0);
  if (t === 0 && y === 0) return { pctChange: 0, direction: 'flat', label: "0% vs Y'day" };
  if (y <= 0 && t > 0) return { pctChange: 100, direction: 'up', label: "+100% vs Y'day" };
  const pct = Math.round(((t - y) / y) * 100);
  if (pct > 0) return { pctChange: pct, direction: 'up', label: `+${pct}% vs Y'day` };
  if (pct < 0) return { pctChange: pct, direction: 'down', label: `${pct}% vs Y'day` };
  return { pctChange: 0, direction: 'flat', label: "0% vs Y'day" };
}

function isCancelledOrHeldPos(o: PosOrder): boolean {
  const st = String(o.status || '').trim().toLowerCase();
  const ks = String((o as any).kotStatus || '').trim().toLowerCase();
  return (
    st === 'cancelled' ||
    st === 'voided' ||
    st === 'held' ||
    ks === 'cancelled' ||
    Boolean((o as any).isHeld) ||
    Boolean((o as any).voidedAt)
  );
}

function computeDayRevenue(
  targetIso: string,
  todayIso: string,
  state: PmsStateSnapshot,
  hotelProfile: HotelProfile | null,
  checkinByBookingId: Map<string, GuestCheckIn>
): {
  roomRevenue: number;
  fnbRevenue: number;
  otherRevenue: number;
  totalRevenue: number;
  occupiedRoomsForAdr: number;
} {
  const settings = normalizeBillSettings(hotelProfile);
  const stayingMap = new Map<string, Booking>();
  for (const b of state.bookings) {
    if (isCancelledStatus(b.status) || isNoShowStatus(b.status)) continue;
    const ci = checkinByBookingId.get(b.id);
    if (isStayCoveringNight(b, targetIso)) {
      stayingMap.set(b.id, b);
    } else if (targetIso === todayIso && isCheckedInStay(b, ci)) {
      // Currently occupied in-house stay (e.g. overdue / open stay still checked in today)
      stayingMap.set(b.id, b);
    }
  }
  const stayingBookings = Array.from(stayingMap.values());

  let roomRevenue = 0;
  let otherRevenue = 0;
  let occupiedRoomsForAdr = 0;

  for (const b of stayingBookings) {
    const rms = bookingRooms(b);
    const roomsCount = Math.max(1, rms.length);
    occupiedRoomsForAdr += roomsCount;

    const nights = Math.max(
      1,
      Number(b.nights) || diffDaysYmd(b.checkInDate, b.checkOutDate) || 1
    );
    const ci = checkinByBookingId.get(b.id);
    const inv = state.invoices.find(
      (i) =>
        i &&
        i.bookingId === b.id &&
        i.documentType !== 'CreditNote' &&
        i.invoiceType !== 'Credit Note' &&
        i.invoiceStatus !== 'Superseded' &&
        !i.supersededByCreditNoteId
    );

    // Compute room-only revenue + room-only GST (without double-counting POS F&B!)
    let stayRoomTotal = 0;
    let stayNonFoodOther = 0;
    if (inv) {
      const roomBase = r2(
        Number(inv.roomCharges || 0) +
          Number(inv.extraBedCharges || 0) +
          Number(inv.extraPersonCharges || 0) +
          Number(inv.earlyCheckInCharges || 0) +
          Number(inv.lateCheckOutCharges || 0)
      );
      const disc = Math.min(roomBase, Math.max(0, Number(inv.discount || 0)));
      const roomNet = Math.max(0, roomBase - disc);
      const roomRatePct = inv.isWithoutGst ? 0 : Number(inv.gstRate ?? settings.roomGstRate ?? 5);
      const roomTax =
        inv.isWithoutGst || Number(inv.gst || 0) <= 0
          ? 0
          : Number(inv.foodCharges || 0) <= 0 &&
            Number(inv.waterCharges || 0) <= 0 &&
            Number(inv.otherCharges || 0) <= 0
          ? Number(inv.gst || 0)
          : r2((roomNet * roomRatePct) / 100);
      stayRoomTotal = r2(roomNet + roomTax);
      stayNonFoodOther = r2(
        Number(inv.waterCharges || 0) +
          Number(inv.laundryCharges || 0) +
          Number(inv.serviceCharges || 0) +
          Number(inv.otherCharges || 0)
      );
    } else {
      const matchedRoom = state.rooms.find((r) => rms.includes(String(r.number)));
      const rate = Number(ci?.roomRate || 0) ||
        (Number(b.roomSubtotal || b.bookingAmount || 0) > 0
          ? Number(b.roomSubtotal || b.bookingAmount) / nights
          : Number(matchedRoom?.rate || 0));
      const roomBase = r2(rate * nights * (ci ? 1 : roomsCount));
      const disc = Math.min(roomBase, Math.max(0, Number(ci?.discount ?? b.discountAmount ?? b.discount ?? 0)));
      const roomNet = Math.max(0, roomBase - disc);
      const isNoGst = Boolean(ci?.isWithoutGst ?? b.isWithoutGst ?? hotelProfile?.isGstEnabled === false);
      const roomGstRate = isNoGst ? 0 : Number(ci?.gstRate ?? b.gstRate ?? settings.roomGstRate ?? 5);
      const roomTax = isNoGst
        ? 0
        : settings.roomRateIncludesGst
        ? 0
        : r2((roomNet * roomGstRate) / 100);
      stayRoomTotal = r2(roomNet + roomTax);
    }

    roomRevenue = r2(roomRevenue + stayRoomTotal / nights);
    otherRevenue = r2(otherRevenue + stayNonFoodOther / nights);
  }

  // F&B revenue strictly for targetIso (all active POS orders — Dine In, Takeaway, Room Service — counted ONCE)
  const fnbRevenue = r2(
    state.posOrders
      .filter((o) => {
        if (!o || isCancelledOrHeldPos(o)) return false;
        const d = normalizeDateYmd(o.date || o.dateTime || o.createdAt);
        return d === targetIso;
      })
      .reduce((sum, o) => sum + Math.max(0, Number(o.grandTotal ?? o.totalAmount ?? 0)), 0)
  );

  // Water & Laundry direct logs on targetIso (only if not already captured on finalized invoice above)
  const waterRevToday = r2(
    state.waterBottles
      .filter(
        (w) =>
          w &&
          w.recordType !== 'service_catalog' &&
          w.recordType !== 'service_allocation' &&
          normalizeDateYmd(w.date || w.dateTime || w.createdAt) === targetIso
      )
      .reduce(
        (s, w) =>
          s +
          Math.max(
            0,
            Number(w.totalAmount ?? w.totalCharge ?? w.chargeAmount ?? w.amount ?? 0)
          ),
        0
      )
  );

  const laundryRevToday = r2(
    state.laundryOrders
      .filter(
        (l) =>
          l &&
          String(l.status || '').toLowerCase() !== 'cancelled' &&
          normalizeDateYmd(l.date) === targetIso
      )
      .reduce((s, l) => s + Math.max(0, Number(l.totalAmount ?? l.amount ?? 0)), 0)
  );

  const combinedOther = r2(Math.max(otherRevenue, waterRevToday + laundryRevToday));
  const totalRevenue = r2(roomRevenue + fnbRevenue + combinedOther);

  return {
    roomRevenue: Math.round(roomRevenue),
    fnbRevenue: Math.round(fnbRevenue),
    otherRevenue: Math.round(combinedOther),
    totalRevenue: Math.round(totalRevenue),
    occupiedRoomsForAdr,
  };
}

/**
 * Walk-in check-ins are saved only as check-in records (no booking record). Web /admin adds
 * them to its booking list (hydrateBookingsRoomsInvoices → mapStandaloneCheckinToRecord), so
 * we do the same here; otherwise Arrivals, In-house, Departures and dues miss walk-in guests.
 * Money fields stay on the check-in record (found via checkinByBookingId by the same id), so
 * the synthetic booking carries no payments or services of its own and nothing is counted twice.
 */
function isCheckinCoveredByBooking(c: GuestCheckIn, bookings: Booking[]): boolean {
  return bookings.some(
    (b) =>
      b.id === c.id ||
      (c.bookingId && String(c.bookingId) === String(b.id)) ||
      (b.roomNumber === c.roomNumber &&
        b.checkInDate === c.checkInDate &&
        (b.guestName === c.guestName || b.customerName === c.guestName))
  );
}

function standaloneCheckinToBooking(c: GuestCheckIn): Booking {
  const checkedOut =
    String(c.status || '').trim().toLowerCase() === 'checked out' || Boolean(c.checkedOutDateTime);
  const nights = Math.max(1, Number(c.nights) || diffDaysYmd(c.checkInDate, c.checkOutDate) || 1);
  const rooms = Array.isArray(c.bookedRooms) && c.bookedRooms.length > 0
    ? c.bookedRooms.map((r: any) => String(r?.roomNumber ?? r?.number ?? r ?? '').trim()).filter(Boolean)
    : String(c.roomNumber || '').split(',').map((r) => r.trim()).filter(Boolean);
  return {
    id: c.id,
    bookingNo: c.grcNumber || c.id,
    grcNumber: c.grcNumber,
    guestName: c.guestName || 'Guest',
    mobile: c.mobile || c.phone || '',
    email: c.email || '',
    aadhaarNumber: c.aadhaarNumber || '',
    idType: c.idType,
    idNumber: c.idNumber,
    address: c.address || '',
    companyName: c.companyName,
    gstNumber: c.gstNumber,
    checkInDate: c.checkInDate,
    checkInTime: c.checkInTime,
    arrivalTime: c.arrivalTime,
    checkOutDate: c.checkOutDate,
    checkOutTime: c.checkOutTime,
    nights,
    adults: Math.max(1, Number(c.adults) || 1),
    children: Math.max(0, Number(c.children) || 0),
    roomNumber: c.roomNumber || rooms.join(', '),
    roomNumbers: rooms.length > 0 ? rooms : undefined,
    roomType: c.roomType || '',
    advanceAmount: 0,
    payments: [],
    otherServices: [],
    paymentMethod: c.paymentMethod || '',
    bookingSource: c.bookingSource || 'Walk-in',
    bookingType: c.bookingType,
    isSameDayStay: c.isSameDayStay,
    status: checkedOut ? 'Checked Out' : 'Checked In',
    isCheckedIn: !checkedOut,
    bookingDate: c.checkInDate,
  };
}

export function withStandaloneCheckins(state: PmsStateSnapshot): PmsStateSnapshot {
  const bookings = state.bookings || [];
  const extra = (state.checkins || [])
    .filter((c) => c && c.id && !isCheckinCoveredByBooking(c, bookings))
    .map(standaloneCheckinToBooking);
  return extra.length > 0 ? { ...state, bookings: [...bookings, ...extra] } : state;
}

export function computeDashboardMetrics(
  state: PmsStateSnapshot,
  hotelProfile: HotelProfile | null,
  selectedDateInput?: string
): DashboardMetricsResult {
  state = withStandaloneCheckins(state);
  const todayIst = getTodayIst();
  const effectiveDate =
    selectedDateInput && /^\d{4}-\d{2}-\d{2}$/.test(selectedDateInput)
      ? selectedDateInput
      : todayIst;
  const yesterdayDate = addDaysIst(effectiveDate, -1);
  const tomorrowDate = addDaysIst(effectiveDate, 1);

  const stdInTime = hotelProfile?.checkInTime || '12:00 PM';
  const stdOutTime = hotelProfile?.checkOutTime || '11:00 AM';
  const stdInMins = parseTimeMinutes(stdInTime, 12 * 60);
  const stdOutMins = parseTimeMinutes(stdOutTime, 11 * 60);

  const nowIst = getIstDateParts(new Date());
  const [hh, mm] = nowIst.hhmm.split(':').map(Number);
  const nowMins = hh * 60 + mm;

  const checkinByBookingId = new Map<string, GuestCheckIn>();
  for (const ci of state.checkins) {
    if (ci.bookingId) checkinByBookingId.set(String(ci.bookingId), ci);
    checkinByBookingId.set(String(ci.id), ci);
  }

  const getDueForBooking = (b: Booking): number => {
    const ci = checkinByBookingId.get(b.id);
    if (isCancelledStatus(b.status) || isNoShowStatus(b.status)) return 0;
    try {
      const stayBill = buildStayBill({
        booking: b,
        checkin: ci,
        posOrders: state.posOrders,
        waterBottles: state.waterBottles,
        laundryOrders: state.laundryOrders,
        hotelSettings: hotelProfile,
      });
      return Math.max(0, Math.round(stayBill.bill.balance));
    } catch {
      return Math.max(0, Math.round(Number(b.dueAmount || 0)));
    }
  };

  // Active blocks covering effectiveDate
  const blockedRoomNos = new Set<string>();
  for (const blk of state.roomBlocks || []) {
    const s = normalizeDateYmd(blk.startDate);
    const e = normalizeDateYmd(blk.endDate);
    if ((!s || s <= effectiveDate) && (!e || e >= effectiveDate)) {
      if (blk.roomNumber) blockedRoomNos.add(String(blk.roomNumber));
    }
  }

  // Occupied rooms on effectiveDate
  const occupiedRoomNosOnDate = new Set<string>();
  const activeStayByRoom = new Map<string, Booking>();
  const upcomingBookingByRoom = new Map<string, Booking>();

  for (const b of state.bookings) {
    if (isCancelledStatus(b.status) || isNoShowStatus(b.status)) continue;
    const ci = checkinByBookingId.get(b.id);
    const rms = bookingRooms(b);
    if (effectiveDate === todayIst) {
      if (isCheckedInStay(b, ci)) {
        rms.forEach((rn) => {
          occupiedRoomNosOnDate.add(rn);
          activeStayByRoom.set(rn, b);
        });
      } else if (!isCheckedOutStay(b, ci) && isStayCoveringNight(b, effectiveDate)) {
        rms.forEach((rn) => {
          if (!upcomingBookingByRoom.has(rn)) upcomingBookingByRoom.set(rn, b);
        });
      }
    } else if (isStayCoveringNight(b, effectiveDate)) {
      rms.forEach((rn) => {
        if (isCheckedInStay(b, ci)) {
          occupiedRoomNosOnDate.add(rn);
          activeStayByRoom.set(rn, b);
        } else {
          upcomingBookingByRoom.set(rn, b);
        }
      });
    }
  }

  const totalRooms = state.rooms.length;
  let vacantCount = 0;
  let occupiedCount = 0;
  let dirtyCount = 0;
  let cleanCount = 0;
  let outOfOrderCount = 0;
  let inspectedCount = 0;
  let cleaningInProgressCount = 0;
  let inspectionPendingCount = 0;

  const isClosedHkStatus = (s?: string) => {
    const l = String(s || '').trim().toLowerCase();
    return l === 'completed' || l === 'cleaned' || l === 'inspected' || l === 'done';
  };

  const rackCards: RoomRackCardInfo[] = [];

  for (const rm of state.rooms) {
    const rn = String(rm.number);
    const rawStatus = String(rm.status || '').trim();
    const rawHk = String(rm.cleaningStatus || '').trim();

    const isOutOfOrder =
      rawStatus === 'Out of Service' ||
      rawStatus === 'Blocked' ||
      rawStatus === 'Maintenance' ||
      blockedRoomNos.has(rn);

    const isOccupied =
      !isOutOfOrder &&
      (occupiedRoomNosOnDate.has(rn) || (effectiveDate === todayIst && rawStatus === 'Occupied'));

    const activeStay = activeStayByRoom.get(rn);
    const upcomingBooking = upcomingBookingByRoom.get(rn);
    const activeCheckin = activeStay ? checkinByBookingId.get(activeStay.id) : undefined;

    if (isOutOfOrder) outOfOrderCount += 1;
    else if (isOccupied) occupiedCount += 1;
    else vacantCount += 1;

    const activeRoomTasks = state.cleaningLogs.filter(
      (t: HousekeepingLog) => String(t.roomNumber) === rn && !isClosedHkStatus(t.status)
    );
    const hasInProgressTask = activeRoomTasks.some(
      (t) => String(t.status || '').trim().toLowerCase() === 'in progress'
    );

    const isDirty = !isOutOfOrder && (rawStatus === 'Dirty' || rawHk === 'Dirty');
    const isInspecting =
      !isOutOfOrder &&
      !isDirty &&
      (rawStatus === 'Inspection' || rawHk === 'Inspecting' || rawHk === 'Inspection Pending');
    const isInProgress = !isOutOfOrder && (rawHk === 'In Progress' || hasInProgressTask);

    if (isDirty) dirtyCount += 1;
    else if (isInspecting) inspectionPendingCount += 1;
    else if (isInProgress) cleaningInProgressCount += 1;
    else if (!isOutOfOrder) {
      cleanCount += 1;
      if (rawHk === 'Inspected') inspectedCount += 1;
    }

    let displayState: RoomRackCardInfo['displayState'] = 'Available';
    if (isOutOfOrder) displayState = 'Blocked';
    else if (isOccupied) displayState = 'Occupied';
    else if (isDirty) displayState = 'Dirty';
    else if (upcomingBooking || rawStatus === 'Reserved') displayState = 'Booked';

    const refBooking = activeStay || upcomingBooking;
    const dueAmount = activeStay ? getDueForBooking(activeStay) : 0;

    rackCards.push({
      room: rm,
      displayState,
      activeStay,
      activeCheckin,
      upcomingBooking,
      guestName: refBooking?.guestName || refBooking?.customerName,
      stayBadge: refBooking
        ? `${normalizeDateYmd(refBooking.checkInDate).slice(5)} → ${normalizeDateYmd(refBooking.checkOutDate).slice(5)}`
        : undefined,
      dueAmount,
      rate: Number(activeCheckin?.roomRate || rm.rate || 0),
    });
  }

  const rackCounts: Record<LiveRackFilter, number> = {
    All: rackCards.length,
    Available: rackCards.filter((c) => c.displayState === 'Available').length,
    Occupied: rackCards.filter((c) => c.displayState === 'Occupied').length,
    Booked: rackCards.filter((c) => c.displayState === 'Booked').length,
    Dirty: rackCards.filter((c) => c.displayState === 'Dirty').length,
    Blocked: rackCards.filter((c) => c.displayState === 'Blocked').length,
  };

  const catMap = new Map<string, RoomRackCardInfo[]>();
  rackCards.forEach((card) => {
    const cat = String(card.room.category || 'Standard').trim() || 'Standard';
    const arr = catMap.get(cat) || [];
    arr.push(card);
    catMap.set(cat, arr);
  });
  const rackByCategory = Array.from(catMap.entries()).map(([category, cards]) => ({
    category,
    baseTariff: Math.round(cards[0]?.room.rate || 0),
    cards: cards.sort((a, b) =>
      String(a.room.number).localeCompare(String(b.room.number), undefined, { numeric: true })
    ),
  }));

  const sellableRooms = Math.max(0, totalRooms - outOfOrderCount);
  const occupancyPct = totalRooms > 0 ? Math.round((occupiedCount / totalRooms) * 100) : 0;

  // Revenue, ADR, RevPAR (Today vs Yesterday)
  const todayRev = computeDayRevenue(effectiveDate, todayIst, state, hotelProfile, checkinByBookingId);
  const yesterdayRev = computeDayRevenue(yesterdayDate, todayIst, state, hotelProfile, checkinByBookingId);

  const adrToday =
    todayRev.occupiedRoomsForAdr > 0
      ? Math.round(todayRev.roomRevenue / todayRev.occupiedRoomsForAdr)
      : 0;
  const adrYesterday =
    yesterdayRev.occupiedRoomsForAdr > 0
      ? Math.round(yesterdayRev.roomRevenue / yesterdayRev.occupiedRoomsForAdr)
      : 0;

  const revParDenom = sellableRooms > 0 ? sellableRooms : totalRooms;
  const revParToday = revParDenom > 0 ? Math.round(todayRev.roomRevenue / revParDenom) : 0;
  const revParYesterday =
    revParDenom > 0 ? Math.round(yesterdayRev.roomRevenue / revParDenom) : 0;

  // In-House Guests
  const inHouseStays = state.bookings.filter((b) => {
    if (isCancelledStatus(b.status) || isNoShowStatus(b.status)) return false;
    const ci = checkinByBookingId.get(b.id);
    if (effectiveDate === todayIst) return isCheckedInStay(b, ci);
    return isStayCoveringNight(b, effectiveDate);
  });

  let inHouseRoomsCount = 0;
  let inHouseAdults = 0;
  let inHouseChildren = 0;
  for (const b of inHouseStays) {
    const ci = checkinByBookingId.get(b.id);
    inHouseRoomsCount += Math.max(1, bookingRooms(b).length);
    inHouseAdults += Math.max(1, Number(ci?.adults ?? b.adults) || 1);
    inHouseChildren += Math.max(0, Number(ci?.children ?? b.children) || 0);
  }
  const inHouseGuestsTotal = inHouseAdults + inHouseChildren;

  // Today's Arrivals
  const arrivalsBookings = state.bookings.filter((b) => {
    if (isCancelledStatus(b.status) || isNoShowStatus(b.status)) return false;
    return normalizeDateYmd(b.checkInDate) === effectiveDate;
  });

  let earlyArrivalsCount = 0;
  let vipArrivalsCount = 0;
  let arrivalsCheckedInCount = 0;

  const todaysArrivals: DashboardArrivalRow[] = arrivalsBookings.map((b) => {
    const ci = checkinByBookingId.get(b.id);
    const etaStr = formatTime12h(b.checkInTime || b.arrivalTime || ci?.arrivalTime, stdInTime);
    if (parseTimeMinutes(etaStr, stdInMins) < stdInMins) earlyArrivalsCount += 1;

    const rms = bookingRooms(b);
    const catLabel =
      b.roomType ||
      state.rooms.find((r) => rms.includes(String(r.number)))?.category ||
      'Standard';

    const notesLower = String(b.notes || '').toLowerCase();
    const isVip =
      notesLower.includes('vip') ||
      Boolean(b.companyName) ||
      /suite|presidential/i.test(catLabel);
    if (isVip) vipArrivalsCount += 1;

    const checkedOut = isCheckedOutStay(b, ci);
    const checkedIn = !checkedOut && isCheckedInStay(b, ci);
    if (checkedIn || checkedOut) arrivalsCheckedInCount += 1;

    let rowStatus: DashboardArrivalRow['status'] = 'Confirmed';
    if (checkedOut) rowStatus = 'Checked Out';
    else if (checkedIn) rowStatus = 'Checked In';
    else if (isVip) rowStatus = 'VIP';
    else if (String(b.status || '').toLowerCase() === 'pending') rowStatus = 'Pending';

    return {
      id: b.id,
      bookingNo: b.bookingNo || b.id,
      guestName: b.guestName || b.customerName || 'Guest',
      mobile: b.mobile || '',
      eta: etaStr,
      roomLabel: rms.length > 0 ? rms.join(', ') : 'Unassigned',
      roomType: catLabel,
      status: rowStatus,
      isVip,
      dueAmount: getDueForBooking(b),
      booking: b,
    };
  });

  // Today's Departures
  const departuresBookings = state.bookings.filter((b) => {
    if (isCancelledStatus(b.status) || isNoShowStatus(b.status)) return false;
    return normalizeDateYmd(b.checkOutDate) === effectiveDate;
  });

  let departuresCompletedCount = 0;
  const todaysDepartures: DashboardDepartureRow[] = departuresBookings.map((b) => {
    const ci = checkinByBookingId.get(b.id);
    const outTimeStr = formatTime12h(
      ci?.checkOutTime || ci?.departureTime || b.checkOutTime || b.departureTime,
      stdOutTime
    );
    const checkedOut = isCheckedOutStay(b, ci);
    if (checkedOut) departuresCompletedCount += 1;

    const isLateToday =
      !checkedOut &&
      isCheckedInStay(b, ci) &&
      effectiveDate === todayIst &&
      nowMins > stdOutMins + 30;

    let depStatus: DashboardDepartureRow['status'] = 'Confirmed';
    if (checkedOut) depStatus = 'Checked Out';
    else if (isLateToday) depStatus = 'Late';
    else if (isCheckedInStay(b, ci)) depStatus = 'Checked In';

    const dueAmt = getDueForBooking(b);
    const rms = bookingRooms(b);
    return {
      id: b.id,
      bookingNo: b.bookingNo || b.id,
      guestName: b.guestName || b.customerName || 'Guest',
      mobile: b.mobile || '',
      roomLabel: rms.length > 0 ? rms.join(', ') : 'Unassigned',
      checkoutTime: outTimeStr,
      status: depStatus,
      billStatus: dueAmt <= 0 ? 'Paid' : 'Pending',
      dueAmount: dueAmt,
      booking: b,
    };
  });

  // Alerts & Tasks
  const lateCheckoutsCount = state.bookings.filter((b) => {
    if (isCancelledStatus(b.status) || isNoShowStatus(b.status)) return false;
    const ci = checkinByBookingId.get(b.id);
    if (!isCheckedInStay(b, ci)) return false;
    const outIso = normalizeDateYmd(b.checkOutDate);
    if (!outIso) return false;
    if (outIso < effectiveDate) return true;
    if (outIso === effectiveDate && effectiveDate === todayIst && nowMins > stdOutMins + 30) {
      return true;
    }
    return false;
  }).length;

  const pendingPaymentsCount = state.bookings.filter((b) => {
    if (isCancelledStatus(b.status) || isNoShowStatus(b.status)) return false;
    return getDueForBooking(b) > 0;
  }).length;

  const maintRoomSet = new Set<string>();
  state.rooms.forEach((rm) => {
    if (
      rm.status === 'Out of Service' ||
      rm.status === 'Blocked' ||
      blockedRoomNos.has(String(rm.number))
    ) {
      maintRoomSet.add(String(rm.number));
    }
  });
  state.cleaningLogs
    .filter(
      (t) =>
        !isClosedHkStatus(t.status) &&
        /maint|repair|plumb|ac|electr/i.test(`${t.cleaningType || ''} ${t.notes || ''}`)
    )
    .forEach((t) => maintRoomSet.add(String(t.roomNumber)));
  const openMaintenanceCount = maintRoomSet.size;

  // Overbookings
  let overbookingsCount = 0;
  const roomAlloc = new Map<string, number>();
  state.bookings
    .filter((b) => isStayCoveringNight(b, effectiveDate))
    .forEach((b) => {
      bookingRooms(b).forEach((rn) => roomAlloc.set(rn, (roomAlloc.get(rn) || 0) + 1));
    });
  roomAlloc.forEach((cnt) => {
    if (cnt > 1) overbookingsCount += cnt - 1;
  });

  // Reservations Snapshot
  let todaysBookingsCount = 0;
  let walkInsCount = 0;
  let cancelledCount = 0;
  let noShowsCount = 0;

  for (const b of state.bookings) {
    const bookedIso =
      normalizeDateYmd(b.bookingDate) || normalizeDateYmd(b.checkInDate);
    const checkInIso = normalizeDateYmd(b.checkInDate);
    const touches = bookedIso === effectiveDate || checkInIso === effectiveDate;

    if (isCancelledStatus(b.status)) {
      if (touches) cancelledCount += 1;
      continue;
    }
    if (isNoShowStatus(b.status)) {
      if (touches) noShowsCount += 1;
      continue;
    }
    if (bookedIso === effectiveDate) todaysBookingsCount += 1;
    if (String(b.bookingSource || '').toLowerCase().includes('walk') && checkInIso === effectiveDate) {
      walkInsCount += 1;
    }
  }

  // Expected Occupancy Tomorrow
  const tomorrowStays = state.bookings.filter((b) => isStayCoveringNight(b, tomorrowDate));
  const tomorrowRoomsBooked = Math.min(
    totalRooms,
    tomorrowStays.reduce((sum, b) => sum + Math.max(1, bookingRooms(b).length), 0)
  );
  const expectedOccTomorrowPct =
    totalRooms > 0 ? Math.round((tomorrowRoomsBooked / totalRooms) * 100) : 0;

  // Unassigned / active bookings eligible for Assign Room quick modal
  const unassignedBookings = state.bookings.filter((b) => {
    if (isCancelledStatus(b.status) || isNoShowStatus(b.status)) return false;
    const ci = checkinByBookingId.get(b.id);
    if (isCheckedOutStay(b, ci)) return false;
    const rms = bookingRooms(b);
    return rms.length === 0 || !b.isCheckedIn;
  });

  return {
    selectedDate: effectiveDate,
    todayIst,
    yesterdayDate,
    tomorrowDate,
    formattedDateLabel: formatDashboardHeaderDate(effectiveDate, todayIst),

    todaysRevenue: todayRev.totalRevenue,
    todaysRoomRevenue: todayRev.roomRevenue,
    todaysFnbRevenue: todayRev.fnbRevenue,
    todaysOtherRevenue: todayRev.otherRevenue,
    revenueDelta: buildDelta(todayRev.totalRevenue, yesterdayRev.totalRevenue),

    adrToday,
    adrDelta: buildDelta(adrToday, adrYesterday),

    revParToday,
    revParDelta: buildDelta(revParToday, revParYesterday),

    occupancyPct,
    arrivalsTodayCount: todaysArrivals.length,
    arrivalsCheckedInCount,
    departuresTodayCount: todaysDepartures.length,
    departuresCompletedCount,

    inHouseRoomsCount,
    inHouseGuestsTotal,
    inHouseAdults,
    inHouseChildren,

    roomStatus: {
      vacant: vacantCount,
      occupied: occupiedCount,
      dirty: dirtyCount,
      clean: cleanCount,
      outOfOrder: outOfOrderCount,
      inspected: inspectedCount,
      totalRooms,
    },

    housekeepingStatus: {
      roomsToClean: dirtyCount,
      cleaningInProgress: cleaningInProgressCount,
      readyRooms: cleanCount,
      inspectionPending: inspectionPendingCount,
      totalRooms,
    },

    alertsAndTasks: {
      lateCheckouts: lateCheckoutsCount,
      earlyArrivals: earlyArrivalsCount,
      vipArrivals: vipArrivalsCount,
      pendingPayments: pendingPaymentsCount,
      openMaintenance: openMaintenanceCount,
      overbookings: overbookingsCount,
    },

    reservationsSnapshot: {
      todaysBookings: todaysBookingsCount,
      walkIns: walkInsCount,
      cancelled: cancelledCount,
      noShows: noShowsCount,
      expectedOccTomorrowPct,
      expectedOccTomorrowRooms: tomorrowRoomsBooked,
    },

    todaysArrivals,
    todaysDepartures,
    inHouseStays,
    unassignedBookings,
    rackCards,
    rackCounts,
    rackByCategory,
  };
}
