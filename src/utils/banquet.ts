/**
 * Banquet halls and hall bookings.
 *
 * Halls are saved on the hotel's own record (`banquetHalls`), so every hotel only sees its own.
 * A hall booking is saved in `posAdvanceBookings` in the same shape the web PMS uses for
 * "Banquet / Party" advance bookings (so /admin -> POS -> Advance Food Booking lists it with
 * name, PAX, menu, total, GST and payments), plus the hall fields below.
 */
import { nextFoodAdvanceNumber } from './foodAdvance';

export type BanquetSlot = 'full' | 'half' | 'hourly';

export interface BanquetHall {
  id: string;
  name: string;
  capacity: number;
  floor?: string;
  fullDayRent: number;
  halfDayRent: number;
  hourlyRent: number;
  perPlateRate: number;
  gstRate: number;
  active: boolean;
  notes?: string;
}

export const SLOT_LABEL: Record<BanquetSlot, string> = {
  full: 'Full Day',
  half: 'Half Day',
  hourly: 'Per Hour',
};

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const num = (v: any) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

export function normalizeHall(h: any): BanquetHall {
  return {
    id: String(h?.id || `HALL-${Date.now()}`),
    name: String(h?.name || '').trim(),
    capacity: Math.max(0, Math.round(num(h?.capacity))),
    floor: h?.floor ? String(h.floor) : '',
    fullDayRent: num(h?.fullDayRent),
    halfDayRent: num(h?.halfDayRent),
    hourlyRent: num(h?.hourlyRent),
    perPlateRate: num(h?.perPlateRate),
    gstRate: Math.min(28, num(h?.gstRate)),
    active: h?.active !== false,
    notes: h?.notes ? String(h.notes) : '',
  };
}

export function hotelHalls(hotel: any): BanquetHall[] {
  return Array.isArray(hotel?.banquetHalls) ? hotel.banquetHalls.map(normalizeHall) : [];
}

/** "18:30" -> 1110 minutes; null when it is not a valid 24-hour time. */
export function timeToMin(t: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}

/** Hours between two times on the same day, rounded up to the next half hour. */
export function slotHours(start: string, end: string): number {
  const a = timeToMin(start);
  const b = timeToMin(end);
  if (a === null || b === null || b <= a) return 0;
  return Math.ceil((b - a) / 30) / 2;
}

export function hallRentFor(hall: BanquetHall, slot: BanquetSlot, hours: number): number {
  if (slot === 'full') return hall.fullDayRent;
  if (slot === 'half') return hall.halfDayRent;
  return r2(hall.hourlyRent * Math.max(0, hours));
}

export interface BanquetBill {
  hallRent: number;
  chargeablePax: number;
  foodAmount: number;
  discount: number;
  subtotal: number;
  gstRate: number;
  gstAmount: number;
  cgst: number;
  sgst: number;
  total: number;
}

/** Hall rent + (guests - FOC) x plate rate - discount, then GST on top. */
export function banquetBill(input: {
  hallRent: number;
  guests: number;
  focPax: number;
  plateRate: number;
  discount: number;
  gstRate: number;
  /** Function bookings: plates charged are never fewer than this. */
  minGuaranteePax?: number;
}): BanquetBill {
  const hallRent = r2(num(input.hallRent));
  const chargeablePax = Math.max(
    Math.max(0, Math.round(num(input.guests)) - Math.round(num(input.focPax))),
    Math.round(num(input.minGuaranteePax))
  );
  const foodAmount = r2(chargeablePax * num(input.plateRate));
  const gross = r2(hallRent + foodAmount);
  const discount = Math.min(gross, r2(num(input.discount)));
  const subtotal = r2(gross - discount);
  const gstRate = Math.min(28, num(input.gstRate));
  const gstAmount = r2((subtotal * gstRate) / 100);
  const cgst = r2(gstAmount / 2);
  const sgst = r2(gstAmount - cgst);
  return { hallRent, chargeablePax, foodAmount, discount, subtotal, gstRate, gstAmount, cgst, sgst, total: r2(subtotal + gstAmount) };
}

export function isHallBooking(b: any): boolean {
  return Boolean(b && b.hallId);
}

function bookingRange(b: any): [number, number] {
  const s = timeToMin(b?.startTime);
  const e = timeToMin(b?.endTime);
  if (b?.slot === 'full' || s === null || e === null || e <= s) return [0, 24 * 60];
  return [s, e];
}

/** yyyy-mm-dd plus n days. */
export function addDaysIso(date: string, n: number): string {
  const d = new Date(`${String(date).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return String(date || '');
  d.setUTCDate(d.getUTCDate() + Math.round(n));
  return d.toISOString().slice(0, 10);
}

/** Last day a hall booking holds the hall (a multi-day booking keeps eventEndDate). */
export function hallBookingEndDate(b: any): string {
  const start = String(b?.eventDate || '').slice(0, 10);
  const end = String(b?.eventEndDate || '').slice(0, 10);
  return end && end > start ? end : start;
}

/**
 * The live booking that already holds this hall at an overlapping time, if any. A booking over
 * several days holds the hall all day on every one of those days. (Same rule as /admin.)
 */
/** Every hall a booking holds: its main hall, plus extra halls of a function booking (same date, own times). */
function hallHoldings(b: any): Array<{ hallId: string; slot: BanquetSlot; startTime: string; endTime: string }> {
  const main = { hallId: String(b?.hallId || ''), slot: (b?.slot as BanquetSlot) || 'full', startTime: b?.startTime, endTime: b?.endTime };
  const extra = (Array.isArray(b?.extraHalls) ? b.extraHalls : [])
    .filter((x: any) => x && x.hallId)
    .map((x: any) => {
      const ok = timeToMin(x.startTime) !== null && timeToMin(x.endTime) !== null;
      return { hallId: String(x.hallId), slot: (ok ? 'hourly' : 'full') as BanquetSlot, startTime: x.startTime, endTime: x.endTime };
    });
  return [main, ...extra];
}

export function findHallClash(
  bookings: any[],
  q: { hallId: string; date: string; endDate?: string; slot: BanquetSlot; start: string; end: string; ignoreId?: string }
): any | undefined {
  const mine = bookingRange({ slot: q.slot, startTime: q.start, endTime: q.end });
  const qEnd = q.endDate && q.endDate > q.date ? q.endDate : q.date;
  return (bookings || []).find((b) => {
    if (!isHallBooking(b) || b.id === q.ignoreId) return false;
    if (/cancel/i.test(String(b.status || ''))) return false;
    const holds = hallHoldings(b).filter((x) => x.hallId === q.hallId);
    if (!holds.length) return false;
    const bStart = String(b.eventDate || '').slice(0, 10);
    const bEnd = hallBookingEndDate(b);
    if (!(bStart <= qEnd && q.date <= bEnd)) return false;
    if (qEnd !== q.date || bEnd !== bStart) return true;
    return holds.some((x) => {
      const other = bookingRange(x);
      return mine[0] < other[1] && other[0] < mine[1];
    });
  });
}

export function buildHallBookingRecord(input: {
  hotelId: string;
  existing: any[];
  todayStr: string;
  nowIso: string;
  timeLabel: string;
  recordedBy: string;
  hall: BanquetHall;
  eventName: string;
  eventType: string;
  eventDate: string;
  slot: BanquetSlot;
  startTime: string;
  endTime: string;
  guests: number;
  focPax: number;
  plateRate: number;
  menu: string;
  bill: BanquetBill;
  hostName: string;
  mobile: string;
  companyName: string;
  gstNumber: string;
  notes: string;
  advanceAmount: number;
  paymentMethod: string;
}): any {
  const bookingNumber = nextFoodAdvanceNumber(input.existing);
  const advance = Math.min(input.bill.total, r2(num(input.advanceAmount)));
  const balance = r2(input.bill.total - advance);
  const timeText = input.slot === 'full' ? 'Full Day' : `${input.startTime} - ${input.endTime}`;
  const rentNote = `Hall rent ₹${input.bill.hallRent} (${SLOT_LABEL[input.slot]}${
    input.slot === 'hourly' ? `, ${slotHours(input.startTime, input.endTime)} hr` : ''
  })`;
  return {
    id: `FAB-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    bookingNumber,
    receiptNumber: `RCP-${bookingNumber.replace(/[^0-9A-Za-z]/g, '')}`,
    hotelId: input.hotelId,
    bookingDate: input.todayStr,
    guestOrGroupName: input.hostName,
    mobile: input.mobile,
    companyName: input.companyName || undefined,
    gstNumber: input.gstNumber || undefined,
    tableNumber: input.hall.name,
    bookingType: 'Banquet / Party',
    meals: [],
    eventDate: input.eventDate,
    eventTime: timeText,
    pax: input.guests,
    menuCuisine: input.menu,
    mealTypes: [],
    ratePerPax: input.plateRate,
    focPax: input.focPax,
    subtotal: input.bill.subtotal,
    gstEnabled: input.bill.gstRate > 0,
    gstRate: input.bill.gstRate,
    gstAmount: input.bill.gstAmount,
    cgst: input.bill.cgst,
    sgst: input.bill.sgst,
    discount: input.bill.discount,
    totalAmount: input.bill.total,
    advanceAmount: advance,
    balanceAmount: balance,
    paymentMethod: input.paymentMethod,
    paymentStatus: balance <= 0 ? 'Paid' : advance > 0 ? 'Partially Paid' : 'Pending',
    payments:
      advance > 0
        ? [
            {
              id: `FAP-${Date.now()}`,
              method: input.paymentMethod,
              amount: advance,
              date: input.todayStr,
              time: input.timeLabel,
              recordedBy: input.recordedBy,
              paymentType: 'Advance',
            },
          ]
        : [],
    status: 'Confirmed',
    specialRequest: [input.eventName ? `${input.eventType}: ${input.eventName}` : input.eventType, rentNote, input.notes]
      .filter(Boolean)
      .join(' • '),
    confirmedBy: input.recordedBy,
    createdAt: input.nowIso,
    updatedAt: input.nowIso,
    // Hall booking fields (read by the app's Banquet screens).
    hallId: input.hall.id,
    hallName: input.hall.name,
    eventName: input.eventName,
    eventType: input.eventType,
    slot: input.slot,
    startTime: input.slot === 'full' ? '00:00' : input.startTime,
    endTime: input.slot === 'full' ? '23:59' : input.endTime,
    hallRent: input.bill.hallRent,
    foodAmount: input.bill.foodAmount,
    chargeablePax: input.bill.chargeablePax,
    linkedRoomBookingIds: [] as string[],
    // Older app versions read these names.
    guestName: input.hostName,
    phone: input.mobile,
    guestsCount: input.guests,
    menuSummary: input.menu,
  };
}

/**
 * Rooms that are free for [checkIn, checkOut) and not blocked. A guest still checked in holds the
 * room even after their check-out date has passed (the server refuses those rooms too).
 */
export function freeRoomsFor(rooms: any[], bookings: any[], checkIn: string, checkOut: string, todayIso = ''): any[] {
  const busy = new Set<string>();
  for (const b of bookings || []) {
    const st = String(b?.status || '').toLowerCase().replace(/[\s_-]/g, '');
    if (st.includes('cancel') || st.includes('checkedout') || st.includes('noshow') || st.includes('completed')) continue;
    if (b?.isCheckedOut || b?.isCompleted) continue;
    const bIn = String(b?.checkInDate || '');
    const bOut = String(b?.checkOutDate || bIn);
    if (!bIn) continue;
    const inHouse = st.includes('checkedin') || st.includes('inhouse') || Boolean(b?.isCheckedIn);
    const overlap = inHouse
      ? bIn < checkOut
      : bIn < checkOut && (bOut > checkIn || (bOut === bIn && bIn >= checkIn));
    if (!overlap) continue;
    const nums = Array.isArray(b?.roomNumbers) && b.roomNumbers.length ? b.roomNumbers : [b?.roomNumber];
    nums.forEach((n: any) => n && busy.add(String(n)));
  }
  return (rooms || []).filter(
    (r) =>
      !busy.has(String(r.number)) &&
      r.status !== 'Blocked' &&
      r.status !== 'Out of Service' &&
      !(todayIso && checkIn <= todayIso && r.status === 'Occupied')
  );
}
