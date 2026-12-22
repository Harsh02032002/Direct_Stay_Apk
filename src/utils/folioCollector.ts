/**
 * DirectStay — Folio Collector.
 * Gathers EVERY chargeable item of ONE stay (from both the legacy data model — Booking + GuestCheckIn
 * + extraCharges + WaterBottleRecord — and the /admin hub model — BookingRecord.otherServices/payments)
 * into a clean, de-duplicated list of BillCharge + BillPayment for calculateBill().
 *
 * Framework-free: the identical file is used by the Mobile Admin App.
 */
import {
  BillCharge,
  BillChargeKind,
  BillPayment,
  BillSettings,
  r2,
  sourceKeyFromId,
} from './billCalculator';

type AnyRec = Record<string, any>;

export interface CollectStayInput {
  booking?: AnyRec | null;
  checkin?: AnyRec | null;
  posOrders?: AnyRec[];
  laundryOrders?: AnyRec[];
  waterBottles?: AnyRec[];
  rooms?: AnyRec[];
  settings: BillSettings;
  /** New charges added on the checkout screen (only NEW ones, never existing). */
  additionalCharges?: BillCharge[];
  /** New payments being collected right now. */
  additionalPayments?: BillPayment[];
  /** Force the "☑ GST Invoice" tick (true/false). Undefined => derive from booking/check-in. */
  gstEnabledOverride?: boolean;
  discountOverride?: number;
  /** POS order numbers already billed & finalized on an active separate food-only invoice (e.g. INV/2/2026-27-F). */
  excludeFoodOrderNumbers?: string[];
  /** When true (and no specific order numbers are recorded on the food invoice), exclude prior food charges up to billed amount. */
  excludeAllPriorFood?: boolean;
  /** Exclude dedicated food-bill settlement payments from the Room Folio balance (e.g. after Undo Room Check-Out while INV/...-F stays Paid). */
  excludeFoodSettlementPayments?: boolean;
  /** Specific payment transaction IDs already allocated to another finalized invoice (e.g. INV/...-F). */
  excludePaymentIds?: string[];
}

export interface CollectStayResult {
  charges: BillCharge[];
  payments: BillPayment[];
  gstEnabled: boolean;
  discount: number;
  roomNumbers: string[];
  nights: number;
  checkInDate: string;
  checkOutDate: string;
  stayIds: string[];
}

const n = (v: unknown): number => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

/** Hotel day changes at 6 AM: a guest arriving before 06:00 is billed from the previous date's night. */
export const NIGHT_AUDIT_HOUR = 6;

/** Minutes after midnight for "03:00 AM", "3am", "15:30" or an ISO date-time; null when no time is given. */
export function checkInMinutesOfDay(time?: string): number | null {
  const raw = String(time || '').trim();
  if (!raw) return null;
  const iso = raw.match(/T(\d{2}):(\d{2})/);
  if (iso) return Number(iso[1]) * 60 + Number(iso[2]);
  const m = raw.match(/^(\d{1,2})(?::(\d{2}))?\s*([AaPp][Mm])?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  const ap = (m[3] || '').toUpperCase();
  if (ap === 'PM' && h < 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** The date whose night a check-in belongs to: arrivals before 6 AM count as the previous date's night. */
export function nightAuditCheckInDate(checkInDate?: string, checkInTime?: string): string {
  const d = String(checkInDate || '').slice(0, 10);
  const mins = checkInMinutesOfDay(checkInTime);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || mins === null || mins >= NIGHT_AUDIT_HOUR * 60) return d;
  const t = new Date(d + 'T00:00:00Z');
  t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
}

export function stayNights(checkIn?: string, checkOut?: string, fallback?: number, checkInTime?: string): number {
  if (checkIn && checkOut) {
    const a = new Date(nightAuditCheckInDate(String(checkIn).slice(0, 10), checkInTime) + 'T00:00:00');
    const b = new Date(String(checkOut).slice(0, 10) + 'T00:00:00');
    const d = Math.round((b.getTime() - a.getTime()) / 86400000);
    if (Number.isFinite(d) && d > 0) return d;
  }
  return Math.max(1, Math.floor(n(fallback)) || 1);
}

/** A nights count typed in by staff (e.g. 2 nights for a 6-7 AM early arrival); 0 when not set. */
export function billableNightsOverrideOf(...recs: Array<AnyRec | null | undefined>): number {
  for (const r of recs) {
    const v = Math.floor(Number(r?.billableNightsOverride));
    if (Number.isFinite(v) && v >= 1 && v <= 366) return v;
  }
  return 0;
}

export type NightRate = { from: string; rate: number };

/** Valid per-night rate changes ("from this date the rate is X"), oldest first. */
export function nightRatesOf(rec: AnyRec | null | undefined): NightRate[] {
  const list = Array.isArray(rec?.nightRates) ? rec!.nightRates : [];
  return list
    .map((x: AnyRec) => ({ from: String(x?.from || '').slice(0, 10), rate: Number(x?.rate) }))
    .filter((x: NightRate) => /^\d{4}-\d{2}-\d{2}$/.test(x.from) && Number.isFinite(x.rate) && x.rate >= 0)
    .sort((a: NightRate, b: NightRate) => a.from.localeCompare(b.from));
}

/**
 * Splits `nights` nights starting on `firstNight` into runs of equal rate: the base rate until a
 * nightRates entry starts, then that entry's rate. Returns one run when there are no rate changes.
 */
export function roomRateRuns(baseRate: number, nights: number, firstNight: string, changes: NightRate[]): Array<{ rate: number; nights: number }> {
  if (!changes.length || !/^\d{4}-\d{2}-\d{2}$/.test(firstNight)) return [{ rate: baseRate, nights }];
  const runs: Array<{ rate: number; nights: number }> = [];
  const day = new Date(firstNight + 'T00:00:00Z');
  for (let i = 0; i < nights; i++) {
    const iso = day.toISOString().slice(0, 10);
    let rate = baseRate;
    for (const ch of changes) if (ch.from <= iso) rate = ch.rate;
    const last = runs[runs.length - 1];
    if (last && last.rate === rate) last.nights += 1;
    else runs.push({ rate, nights: 1 });
    day.setUTCDate(day.getUTCDate() + 1);
  }
  return runs;
}

const splitRooms = (v: unknown): string[] =>
  String(v || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export function kindFromLabel(category?: string, sourceType?: string, serviceType?: string, desc?: string): BillChargeKind {
  const c = String(category || '').toLowerCase();
  const st = String(sourceType || '').toLowerCase();
  const sv = String(serviceType || '').toLowerCase();
  const d = String(desc || '').toLowerCase();
  if (st.includes('pos') || c === 'food' || sv.includes('room service') || sv.includes('food') || d.startsWith('pos ')) return 'food';
  if (st.includes('water') || c.includes('water') || sv.includes('water') || d.includes('water bottle')) return 'water';
  if (
    st.includes('laundry') ||
    c === 'laundry' ||
    sv.includes('laundry') ||
    d.includes('laundry') ||
    d.includes('dry clean') ||
    /\biron(ing)?\b/.test(d)
  ) return 'laundry';
  if (c === 'damage' || sv.includes('damage') || sv.includes('fine') || d.includes('fine')) return 'fine';
  if (c.includes('extra bed') || sv.includes('extra bed') || d.includes('extra bed')) return 'extra_bed';
  if (c.includes('extra person') || sv.includes('extra person') || d.includes('extra person')) return 'extra_person';
  if (c.includes('late') || d.includes('late check')) return 'late_checkout';
  if (d.includes('early check')) return 'early_checkin';
  if (st.includes('service') || sv.includes('service') || c === 'other') return 'service';
  return 'other';
}

/** POS order pre-tax amount (food enters the bill PRE-TAX; GST is applied once by the bill). */
function posPreTax(po: AnyRec, foodRate: number): number {
  const gross = n(po.grandTotal ?? po.totalAmount);
  const tax = n(po.taxAmount ?? po.gstAmount);
  if (po.settlement && gross > 0) {
    return tax > 0 ? r2(Math.max(0, gross - tax)) : foodRate > 0 ? r2(gross / (1 + foodRate / 100)) : r2(gross);
  }
  const sub = n(po.subtotal);
  const disc = n(po.discount);
  if (sub > 0) return r2(Math.max(0, sub - disc));
  if (gross > 0 && tax > 0) return r2(gross - tax);
  return foodRate > 0 ? r2(gross / (1 + foodRate / 100)) : r2(gross);
}

const isPaidAtCounter = (po: AnyRec): boolean => {
  const method = String(po.paymentMethod || '').toLowerCase();
  const paid = String(po.paymentStatus || '').toLowerCase() === 'paid';
  const toRoom = po.postToRoomBill === true || method.includes('room');
  return paid && !toRoom;
};

export function collectStayCharges(input: CollectStayInput): CollectStayResult {
  const b = input.booking || null;
  const c = input.checkin || null;
  const s = input.settings;

  const stayIds = Array.from(
    new Set([b?.id, b?.bookingNo, c?.id, c?.bookingId, (c as AnyRec)?.checkInId].filter(Boolean).map(String))
  );

  const checkInDate = String(c?.checkInDate || b?.checkInDate || '').slice(0, 10);
  const checkOutDate = String(c?.checkOutDate || b?.checkOutDate || '').slice(0, 10);
  const checkInClock = String((c as AnyRec)?.arrivalTime || (c as AnyRec)?.checkInTime || (b as AnyRec)?.arrivalTime || (b as AnyRec)?.checkInTime || '');
  // Staff can set the billable nights by hand (e.g. bill 2 nights for a 6-7 AM arrival); otherwise dates + 6 AM rule.
  const nights = billableNightsOverrideOf(c, b) || stayNights(checkInDate, checkOutDate, c?.nights ?? b?.nights, checkInClock);

  const roomNumbers: string[] = Array.from(
    new Set(
      [
        ...(Array.isArray(b?.roomNumbers) ? b!.roomNumbers : []),
        ...(Array.isArray(c?.bookedRooms) ? c!.bookedRooms.map((r: AnyRec) => r.roomNumber) : []),
        ...splitRooms(c?.roomNumber),
        ...splitRooms(b?.roomNumber),
      ]
        .filter(Boolean)
        .map(String)
    )
  );
  const primaryRoom = roomNumbers[0] || '';
  const roomRateOf = (rn: string) => n((input.rooms || []).find((r) => String(r.number) === rn)?.rate);

  const charges: BillCharge[] = [];
  const push = (ch: BillCharge) => {
    if (n(ch.amount) > 0) charges.push({ ...ch, amount: r2(ch.amount) });
  };

  // ---------------------------------------------------------------- 1. ROOM CHARGES & EXTRA PERSON / EXTRA BED
  const reqs: AnyRec[] = Array.isArray(b?.requirements) ? b!.requirements : [];
  const isNcStayRec = Boolean((c as AnyRec)?.isNc === true || (b as AnyRec)?.isNc === true);
  if (isNcStayRec) {
    // Complimentary / No-Charge stay: room & check-in tariff stays ₹0 (never fall back to catalog rack rate)
  } else if (c && Array.isArray(c.bookedRooms) && c.bookedRooms.length > 0 && c.isGroupCheckIn) {
    let groupRoomLevelExtraBedSum = 0;
    let groupRoomLevelExtraPaxSum = 0;
    c.bookedRooms.forEach((br: AnyRec, i: number) => {
      const hasExplicitRate =
        br?.rate !== undefined && br?.rate !== null && br?.rate !== '' && Number.isFinite(Number(br.rate));
      const rate = hasExplicitRate ? Math.max(0, n(br.rate)) : roomRateOf(String(br.roomNumber));
      push({ id: `room-${br.roomNumber || i}`, kind: 'room', description: 'Room Charges', amount: rate * nights, rate, nights, roomNumber: String(br.roomNumber || primaryRoom), sourceKey: `room:${br.roomNumber || i}` });
      if (br.hasExtraBed) {
        const cnt = Math.max(1, n(br.extraBedCount) || 1);
        const er = n(br.extraBedRate);
        const ebNights = Math.max(1, n(br.extraBedNights) || nights);
        const ebAmt = cnt * er * ebNights;
        groupRoomLevelExtraBedSum += ebAmt;
        push({ id: `xbed-${br.roomNumber || i}`, kind: 'extra_bed', description: `Extra Bed / Mattress (${cnt} × ₹${er} × ${ebNights}N)`, amount: ebAmt, roomNumber: String(br.roomNumber || primaryRoom), sourceKey: `xbed:${br.roomNumber || i}` });
      }
      if (br.hasExtraPerson || n(br.extraPersonChargeApplied) > 0) {
        const epAmt = n(br.extraPersonChargeApplied) > 0
          ? n(br.extraPersonChargeApplied)
          : Math.max(1, n(br.extraPersonCount) || 1) * n(br.extraPersonRate) * Math.max(1, n(br.extraPersonNights) || nights);
        if (epAmt > 0 && n(c.extraPersonChargeApplied) <= 0) {
          groupRoomLevelExtraPaxSum += epAmt;
          push({ id: `xpax-${br.roomNumber || i}`, kind: 'extra_person', description: 'Extra Person Charges', amount: epAmt, roomNumber: String(br.roomNumber || primaryRoom), sourceKey: `xpax:${br.roomNumber || i}` });
        }
      }
    });
    // Top-level group Extra Bed / Extra Person (only if not already emitted per room — prevents duplicate charges!)
    if (groupRoomLevelExtraBedSum <= 0 && c.hasExtraBed) {
      const cnt = Math.max(1, n(c.extraBedCount) || 1);
      const er = n(c.extraBedRate);
      const ebNights = Math.max(1, n(c.extraBedNights) || nights);
      push({ id: `xbed-${c.id}`, kind: 'extra_bed', description: `Extra Bed / Mattress (${cnt} × ₹${er} × ${ebNights}N)`, amount: cnt * er * ebNights, roomNumber: primaryRoom, sourceKey: `xbed:${c.id}` });
    }
    if (groupRoomLevelExtraPaxSum <= 0 && n(c.extraPersonChargeApplied) > 0) {
      const epCnt = n(c.extraPersonCount);
      const epRate = n(c.extraPersonRate);
      const epNights = n(c.extraPersonNights) || nights;
      const desc = epCnt > 0 && epRate > 0
        ? `Extra Person (${epCnt} × ₹${epRate} × ${epNights}N)`
        : 'Extra Person Charges';
      push({ id: `xpax-${c.id}`, kind: 'extra_person', description: desc, amount: n(c.extraPersonChargeApplied), roomNumber: primaryRoom, sourceKey: `xpax:${c.id}` });
    }
  } else if (
    c &&
    (n(c.roomRate) > 0 ||
      (c.roomRate !== undefined &&
        c.roomRate !== null &&
        c.roomRate !== '' &&
        Number(c.roomRate) === 0 &&
        (!b || n(b.roomSubtotal ?? b.bookingAmount) <= 0)))
  ) {
    const rate = Math.max(0, n(c.roomRate));
    const runs = roomRateRuns(rate, nights, nightAuditCheckInDate(checkInDate, checkInClock), nightRatesOf(c));
    runs.forEach((run, i) => {
      const suffix = i === 0 ? '' : `-r${i}`;
      push({
        id: `room-${primaryRoom}${suffix}`,
        kind: 'room',
        description: runs.length > 1 ? `Room Charges @ ₹${run.rate}` : 'Room Charges',
        amount: run.rate * run.nights,
        rate: run.rate,
        nights: run.nights,
        roomNumber: primaryRoom,
        sourceKey: `room:${primaryRoom}${suffix}`,
      });
    });
  } else if (reqs.length > 0) {
    let base = 0;
    reqs.forEach((r, i) => {
      const assigned: string[] = Array.isArray(r.assignedRooms) && r.assignedRooms.length ? r.assignedRooms : [primaryRoom];
      const perRoomCount = Math.max(1, assigned.length || n(r.qty));
      const rate = n(r.unitPrice);
      assigned.slice(0, perRoomCount).forEach((rn: string) => {
        base += rate * nights;
        push({ id: `room-${rn || i}`, kind: 'room', description: 'Room Charges', amount: rate * nights, rate, nights, roomNumber: String(rn || primaryRoom), sourceKey: `room:${rn || i}` });
      });
    });
    const hasExplicitExtras = Boolean(b?.hasExtraBed) || Boolean(b?.hasExtraPerson) || n(b?.extraPersonChargeApplied) > 0;
    if (hasExplicitExtras) {
      if (b?.hasExtraPerson || n(b?.extraPersonChargeApplied) > 0) {
        const epCnt = Math.max(1, n(b?.extraPersonCount) || 1);
        const epRate = n(b?.extraPersonRate);
        const epNights = Math.max(1, n(b?.extraPersonNights) || nights);
        const epAmt = n(b?.extraPersonChargeApplied) > 0 ? n(b?.extraPersonChargeApplied) : epCnt * epRate * epNights;
        push({ id: `xpax-${b?.id}`, kind: 'extra_person', description: epRate > 0 ? `Extra Person (${epCnt} × ₹${epRate} × ${epNights}N)` : 'Extra Person Charges', amount: epAmt, roomNumber: primaryRoom, sourceKey: `xpax:${b?.id}` });
      }
      if (b?.hasExtraBed) {
        const ebCnt = Math.max(1, n(b?.extraBedCount) || 1);
        const ebRate = n(b?.extraBedRate);
        const ebNights = Math.max(1, n(b?.extraBedNights) || nights);
        const ebAmt = n(b?.extraBedTotal) > 0 ? n(b?.extraBedTotal) : ebCnt * ebRate * ebNights;
        push({ id: `xbed-${b?.id}`, kind: 'extra_bed', description: ebRate > 0 ? `Extra Bed / Mattress (${ebCnt} × ₹${ebRate} × ${ebNights}N)` : 'Extra Bed Charges', amount: ebAmt, roomNumber: primaryRoom, sourceKey: `xbed:${b?.id}` });
      }
    } else {
      const recorded = n(b?.roomSubtotal);
      if (recorded > r2(base) + 0.5) {
        push({ id: `xpax-${b?.id}`, kind: 'extra_person', description: 'Extra Person / Extra Bed Charges', amount: recorded - base, roomNumber: primaryRoom, sourceKey: `xpax:${b?.id}` });
      }
    }
  } else if (b && Array.isArray(b.bookedRooms) && b.bookedRooms.length > 0) {
    let brExtraBedEmitted = 0;
    b.bookedRooms.forEach((br: AnyRec, i: number) => {
      const hasExplicitRate =
        br?.rate !== undefined && br?.rate !== null && br?.rate !== '' && Number.isFinite(Number(br.rate));
      const rate = hasExplicitRate ? Math.max(0, n(br.rate)) : roomRateOf(String(br.roomNumber));
      push({ id: `room-${br.roomNumber || i}`, kind: 'room', description: 'Room Charges', amount: rate * nights, rate, nights, roomNumber: String(br.roomNumber || primaryRoom), sourceKey: `room:${br.roomNumber || i}` });
      if (br.hasExtraBed) {
        const cnt = Math.max(1, n(br.extraBedCount) || 1);
        const er = n(br.extraBedRate);
        const ebNights = Math.max(1, n(br.extraBedNights) || nights);
        const ebAmt = cnt * er * ebNights;
        brExtraBedEmitted += ebAmt;
        push({ id: `xbed-${br.roomNumber || i}`, kind: 'extra_bed', description: `Extra Bed / Mattress (${cnt} × ₹${er} × ${ebNights}N)`, amount: ebAmt, roomNumber: String(br.roomNumber || primaryRoom), sourceKey: `xbed:${br.roomNumber || i}` });
      }
    });
    if (brExtraBedEmitted <= 0 && b.hasExtraBed) {
      const cnt = Math.max(1, n(b.extraBedCount) || 1);
      const er = n(b.extraBedRate);
      const ebNights = Math.max(1, n(b.extraBedNights) || nights);
      push({ id: `xbed-${b.id}`, kind: 'extra_bed', description: `Extra Bed / Mattress (${cnt} × ₹${er} × ${ebNights}N)`, amount: cnt * er * ebNights, roomNumber: primaryRoom, sourceKey: `xbed:${primaryRoom}` });
    }
    if (b.hasExtraPerson || n(b.extraPersonChargeApplied) > 0) {
      const epCnt = n(b.extraPersonCount);
      const epRate = n(b.extraPersonRate);
      const epNights = n(b.extraPersonNights) || nights;
      const epAmt = n(b.extraPersonChargeApplied) > 0 ? n(b.extraPersonChargeApplied) : Math.max(1, epCnt || 1) * epRate * epNights;
      push({ id: `xpax-${b.id}`, kind: 'extra_person', description: epCnt > 0 && epRate > 0 ? `Extra Person (${epCnt} × ₹${epRate} × ${epNights}N)` : 'Extra Person Charges', amount: epAmt, roomNumber: primaryRoom, sourceKey: `xpax:${b.id}` });
    }
  } else if (b) {
    const hasExplicitBookingTotal =
      (b.roomSubtotal !== undefined && b.roomSubtotal !== null && b.roomSubtotal !== '' && Number.isFinite(Number(b.roomSubtotal))) ||
      (b.bookingAmount !== undefined && b.bookingAmount !== null && b.bookingAmount !== '' && Number.isFinite(Number(b.bookingAmount)));
    const total = hasExplicitBookingTotal
      ? Math.max(0, n(b.roomSubtotal ?? b.bookingAmount))
      : roomRateOf(primaryRoom) * nights;
    push({ id: `room-${primaryRoom}`, kind: 'room', description: 'Room Charges', amount: total, rate: r2(total / nights), nights, roomNumber: primaryRoom, sourceKey: `room:${primaryRoom}` });
  }

  // Extra bed / extra person / early check-in (single-room check-in or pre-arrival single booking without bookedRooms)
  if (c && !c.isGroupCheckIn) {
    if (c.hasExtraBed) {
      const cnt = Math.max(1, n(c.extraBedCount) || 1);
      const er = n(c.extraBedRate);
      const ebNights = Math.max(1, n(c.extraBedNights) || nights);
      push({ id: `xbed-${c.id}`, kind: 'extra_bed', description: `Extra Bed / Mattress (${cnt} × ₹${er} × ${ebNights}N)`, amount: cnt * er * ebNights, roomNumber: primaryRoom, sourceKey: `xbed:${primaryRoom}` });
    }
    const cEpApplied = n(c.extraPersonChargeApplied ?? c.extraPersonChargesApplied);
    const cEpCnt = n(c.extraPersonCount);
    const cEpRate = n(c.extraPersonRate);
    const cEpNights = Math.max(1, n(c.extraPersonNights) || nights);
    const cEpAmt =
      cEpApplied > 0
        ? cEpApplied
        : c.hasExtraPerson === true && cEpRate > 0
        ? r2(Math.max(1, cEpCnt || 1) * cEpRate * cEpNights)
        : 0;
    if (c.hasExtraPerson !== false && cEpAmt > 0) {
      const resolvedCnt = cEpCnt > 0 ? cEpCnt : (cEpRate > 0 ? Math.max(1, Math.round(cEpAmt / (cEpRate * cEpNights))) : 1);
      const desc = resolvedCnt > 0 && cEpRate > 0
        ? `Extra Person (${resolvedCnt} × ₹${cEpRate} × ${cEpNights}N)`
        : 'Extra Person Charges';
      push({ id: `xpax-${c.id}`, kind: 'extra_person', description: desc, amount: cEpAmt, quantity: resolvedCnt, rate: cEpRate || undefined, nights: cEpNights, roomNumber: primaryRoom, sourceKey: `xpax:${c.id}` });
    }
  } else if (!c && b && (!Array.isArray(b.bookedRooms) || b.bookedRooms.length === 0) && reqs.length === 0) {
    if (b.hasExtraBed) {
      const cnt = Math.max(1, n(b.extraBedCount) || 1);
      const er = n(b.extraBedRate);
      const ebNights = Math.max(1, n(b.extraBedNights) || nights);
      push({ id: `xbed-${b.id}`, kind: 'extra_bed', description: `Extra Bed / Mattress (${cnt} × ₹${er} × ${ebNights}N)`, amount: cnt * er * ebNights, roomNumber: primaryRoom, sourceKey: `xbed:${primaryRoom}` });
    }
    const bEpApplied = n(b.extraPersonChargeApplied ?? b.extraPersonChargesApplied);
    const bEpCnt = n(b.extraPersonCount);
    const bEpRate = n(b.extraPersonRate);
    const bEpNights = Math.max(1, n(b.extraPersonNights) || nights);
    const bEpAmt =
      bEpApplied > 0
        ? bEpApplied
        : b.hasExtraPerson === true && bEpRate > 0
        ? r2(Math.max(1, bEpCnt || 1) * bEpRate * bEpNights)
        : 0;
    if (b.hasExtraPerson !== false && bEpAmt > 0) {
      const resolvedCnt = bEpCnt > 0 ? bEpCnt : (bEpRate > 0 ? Math.max(1, Math.round(bEpAmt / (bEpRate * bEpNights))) : 1);
      const desc = resolvedCnt > 0 && bEpRate > 0
        ? `Extra Person (${resolvedCnt} × ₹${bEpRate} × ${bEpNights}N)`
        : 'Extra Person Charges';
      push({ id: `xpax-${b.id}`, kind: 'extra_person', description: desc, amount: bEpAmt, quantity: resolvedCnt, rate: bEpRate || undefined, nights: bEpNights, roomNumber: primaryRoom, sourceKey: `xpax:${b.id}` });
    }
  }
  const early = isNcStayRec ? 0 : n(c?.earlyCheckInCharge ?? b?.earlyCheckInCharge);
  if (early > 0) {
    push({ id: `early-${c?.id || b?.id}`, kind: 'early_checkin', description: 'Early Check-In Charges', amount: early, roomNumber: primaryRoom, sourceKey: `early:${c?.id || b?.id}` });
  }
  const hasExplicitLateLine =
    (Array.isArray(c?.extraCharges) && c!.extraCharges.some((ec: AnyRec) => kindFromLabel(ec?.category, ec?.sourceType, undefined, ec?.description) === 'late_checkout')) ||
    (Array.isArray(b?.otherServices) && b!.otherServices.some((sv: AnyRec) => kindFromLabel(undefined, undefined, sv?.serviceType, sv?.description) === 'late_checkout')) ||
    // A late check-out fee typed in on the checkout screen replaces the recorded one: one late line only.
    (input.additionalCharges || []).some((ch) => ch?.kind === 'late_checkout');
  const late = isNcStayRec || hasExplicitLateLine ? 0 : n((c as AnyRec)?.lateCheckOutCharge ?? (b as AnyRec)?.lateCheckOutCharge);
  if (late > 0) {
    push({ id: `late-${c?.id || b?.id}`, kind: 'late_checkout', description: 'Late Check-Out Charges', amount: late, roomNumber: primaryRoom, sourceKey: `late:${c?.id || b?.id}` });
  }

  // ---------------------------------------------------------------- 2. FOLIO ITEMS
  const belongsToStay = (rec: AnyRec): boolean => {
    const ids = [rec.bookingId, rec.checkInId, rec.checkinId].filter(Boolean).map(String);
    if (ids.length > 0) return ids.some((id) => stayIds.includes(id));
    // No explicit link: same room AND date inside the stay window AND (if both known) same guest
    const rn = String(rec.roomNumber || '');
    if (!rn || !roomNumbers.includes(rn)) return false;
    // Some screens saved the date as "23/12/2026, 11:18:31 am"; compare it as 2026-12-23.
    const d = folioDayIso(rec.date || rec.createdAt || rec.dateTime);
    if (d && checkInDate && d < checkInDate) return false;
    if (d && checkOutDate && d > checkOutDate) return false;
    const g = String(rec.guestName || rec.customerName || '').toLowerCase().trim();
    const stayGuest = String(c?.guestName || b?.guestName || b?.customerName || '').toLowerCase().trim();
    if (g && stayGuest && g.length > 1 && !g.includes(stayGuest) && !stayGuest.includes(g)) return false;
    return true;
  };

  // 2a. POS orders (accurate pre-tax) — first, so they win de-dup
  const isCancelledPosOrder = (po: AnyRec): boolean =>
    String(po?.status || '').toLowerCase() === 'cancelled' ||
    String(po?.status || '').toLowerCase() === 'voided' ||
    String(po?.kotStatus || '').toLowerCase() === 'cancelled' ||
    String(po?.kitchenStatus || '').toLowerCase() === 'cancelled';

  // Cancelled / voided POS orders AND POS orders already billed on an active finalized separate
  // food-only invoice (e.g. INV/2/2026-27-F) must NEVER be re-billed on the reopened Room Folio.
  const deadPosKeys = new Set<string>();
  const deadPosOrderNos: string[] = [];
  const excludedFoodOrderNosNorm = new Set(
    (input.excludeFoodOrderNumbers || []).map((x) => String(x || '').trim().toLowerCase()).filter(Boolean)
  );
  (input.posOrders || []).forEach((po) => {
    if (!po) return;
    const orderNoLower = String(po.orderNumber || '').trim().toLowerCase();
    const isAlreadyInvoicedFood =
      Boolean(input.excludeAllPriorFood) ||
      (orderNoLower !== '' && excludedFoodOrderNosNorm.has(orderNoLower));
    if (!isCancelledPosOrder(po) && !isAlreadyInvoicedFood) return;
    if (po.id) deadPosKeys.add(`pos:${po.id}`);
    if (po.orderNumber) {
      deadPosKeys.add(`pos:${po.orderNumber}`);
      deadPosOrderNos.push(String(po.orderNumber));
    }
  });
  (input.excludeFoodOrderNumbers || []).forEach((no) => {
    const clean = String(no || '').trim();
    if (!clean) return;
    deadPosKeys.add(`pos:${clean}`);
    if (!deadPosOrderNos.includes(clean)) deadPosOrderNos.push(clean);
  });
  const isDeadPosCharge = (key: string | undefined, description: unknown): boolean => {
    if (deadPosKeys.size === 0 && !input.excludeAllPriorFood) return false;
    if (key && deadPosKeys.has(key)) return true;
    const d = String(description || '');
    return deadPosOrderNos.some((no) => {
      if (!no) return false;
      const esc = no.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`#${esc}(?![\\w-])`, 'i').test(d);
    });
  };

  const emittedPosKeys = new Set<string>();
  const emittedPosOrderNos: string[] = [];
  const isAlreadyEmittedPosCharge = (key: string | undefined, description: unknown): boolean => {
    if (emittedPosKeys.size === 0) return false;
    if (key && emittedPosKeys.has(key)) return true;
    const d = String(description || '');
    return emittedPosOrderNos.some((no) => {
      if (!no) return false;
      const esc = no.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`#${esc}(?![\\w-])`, 'i').test(d);
    });
  };

  (input.posOrders || []).forEach((po) => {
    if (!po || isPaidAtCounter(po) || !belongsToStay(po) || po.isHeld) return;
    if (isCancelledPosOrder(po)) {
      return;
    }
    const orderNoCheck = String(po.orderNumber || '').trim().toLowerCase();
    if (input.excludeAllPriorFood || (orderNoCheck && excludedFoodOrderNosNorm.has(orderNoCheck))) {
      return;
    }
    const orderNo = String(po.orderNumber || po.id || '').trim();
    const poDeclaredGstRate = Number(po.gstRate ?? po.taxRate ?? 0);
    const poDeclaredTax = n(po.taxAmount ?? po.gstAmount);
    const poExplicitlyWithGst =
      po.isWithoutGst === false && (poDeclaredGstRate > 0 || poDeclaredTax > 0);
    const poEffectiveFoodRate = po.isWithoutGst
      ? 0
      : poDeclaredGstRate > 0
      ? poDeclaredGstRate
      : s.foodGstRate > 0
      ? s.foodGstRate
      : poExplicitlyWithGst
      ? 5
      : 0;
    const orderPreTax = posPreTax(po, poEffectiveFoodRate);
    if (orderPreTax <= 0) return;

    if (po.id) emittedPosKeys.add(`pos:${po.id}`);
    if (po.orderNumber) {
      emittedPosKeys.add(`pos:${po.orderNumber}`);
      emittedPosOrderNos.push(String(po.orderNumber));
    }

    const poDate = String(po.date || po.createdAt || po.dateTime || '').slice(0, 10);
    const poRoom = String(po.roomNumber || primaryRoom);

    // Client rule: Combined Room + Food folio carries ONLY a clean Food summary line
    // (Food Bill / Order # + pre-tax amount), NEVER individual dishes. Full item-wise dishes
    // are expanded exclusively on Separate Food Bills (food_only / -F).
    push({
      id: String(po.id || po.orderNumber),
      kind: 'food',
      description: `Food Bill — Order #${orderNo}${po.isWithoutGst ? ' [GST Exempt]' : ''}`,
      orderNo: orderNo || undefined,
      amount: orderPreTax,
      date: poDate,
      roomNumber: poRoom,
      sourceKey: `pos:${po.id || po.orderNumber}`,
      gstExempt: Boolean(po.isWithoutGst),
      ...(po.isWithoutGst
        ? { explicitGstRate: 0 }
        : poExplicitlyWithGst
        ? { explicitGstRate: poEffectiveFoodRate }
        : {}),
    });
  });

  // 2b. Water bottles & service allocations (record = source of truth, so edits reflect)
  (input.waterBottles || []).forEach((wb) => {
    if (!wb || wb.recordType === 'service_catalog' || !belongsToStay(wb)) return;
    if (wb.recordType === 'service_allocation') {
      if (wb.isChargeable === false) return;
      const amt = n(wb.chargeAmount ?? wb.configuredAmount);
      push({ id: String(wb.id), kind: 'service', description: String(wb.serviceName || 'Extra Service'), amount: amt, date: String(wb.date || '').slice(0, 10), roomNumber: String(wb.roomNumber || primaryRoom), sourceKey: `service:${wb.id}` });
      return;
    }
    const qty = n(wb.quantity) || n(wb.extraChargeableCount);
    const chargeable = wb.isChargeable === true || n(wb.extraChargeableCount) > 0;
    if (!chargeable) return;
    const amt = n(wb.chargeAmount ?? wb.totalAmount ?? wb.totalCharge);
    const rate = n(wb.unitPrice ?? wb.ratePerBottle) || (qty > 0 ? r2(amt / qty) : 0);
    push({
      id: String(wb.id),
      kind: 'water',
      description: `Water Bottles (${qty} x ${rate})`,
      amount: amt,
      quantity: qty,
      rate,
      date: String(wb.date || '').slice(0, 10),
      roomNumber: String(wb.roomNumber || primaryRoom),
      sourceKey: `water:${wb.id}`,
    });
  });

  // 2c. Guest laundry billed to room
  // Laundry orders of this stay, so the copy a laundry screen also wrote into the booking's services
  // (SRV-LND-*) is billed once, under the order's key. Same rule as the web PMS.
  const emittedLaundry: Array<{ key: string; id: string; orderNumber: string; ts: number; amount: number; room: string; used: boolean }> = [];
  const laundryKeyByServiceId = new Map<string, string>();
  const pairedLaundryKeyFor = (rec: AnyRec, recId: string): string | undefined => {
    if (!recId) return undefined;
    if (laundryKeyByServiceId.has(recId)) return laundryKeyByServiceId.get(recId);
    const k = pairLaundryService(emittedLaundry, rec, recId, n(rec.amount));
    if (k) laundryKeyByServiceId.set(recId, k);
    return k;
  };
  (input.laundryOrders || []).forEach((lo) => {
    if (!lo || lo.orderType === 'Hotel Linen Laundry' || !belongsToStay(lo)) return;
    if (String(lo.paymentStatus || '').toLowerCase() === 'paid' && !String(lo.paymentStatus).toLowerCase().includes('room')) return;
    if (String(lo.paymentStatus || '').toLowerCase().includes('complimentary')) return;
    const tsMatch = String(lo.id || '').match(/^LND-(\d{13})$/);
    emittedLaundry.push({
      key: `laundry:${lo.id || lo.orderNumber}`,
      id: String(lo.id || ''),
      orderNumber: String(lo.orderNumber || ''),
      ts: tsMatch ? Number(tsMatch[1]) : 0,
      amount: n(lo.totalAmount),
      room: String(lo.roomNumber || ''),
      used: false,
    });
    push({
      id: String(lo.id || lo.orderNumber),
      kind: 'laundry',
      description: `Laundry — Order #${lo.orderNumber || lo.id}`,
      amount: n(lo.totalAmount),
      date: folioDayIso(lo.date),
      roomNumber: String(lo.roomNumber || primaryRoom),
      sourceKey: `laundry:${lo.id || lo.orderNumber}`,
    });
  });

  // 2d. Legacy check-in folio extraCharges
  (Array.isArray(c?.extraCharges) ? c!.extraCharges : []).forEach((ec: AnyRec) => {
    if (!ec) return;
    const kind = kindFromLabel(ec.category, ec.sourceType, undefined, ec.description);
    const key =
      (kind === 'laundry' ? pairedLaundryKeyFor(ec, String(ec.id || '')) : undefined) ||
      sourceKeyFromId(ec.id, ec.sourceType, ec.sourceId) ||
      `id:${ec.id}`;
    if (isDeadPosCharge(key, ec.description)) return;
    if (kind === 'food' && (input.excludeAllPriorFood || isAlreadyEmittedPosCharge(key, ec.description))) return;
    const ecNoGst = Boolean(ec.isWithoutGst || ec.gstExempt || /\[GST Exempt\]/i.test(String(ec.description || '')));
    const ecExplicitRate =
      kind === 'food'
        ? ecNoGst
          ? 0
          : n(ec.gstRate ?? ec.taxRate) > 0
          ? n(ec.gstRate ?? ec.taxRate)
          : n(ec.taxAmount) > 0
          ? s.foodGstRate || 5
          : ec.isWithoutGst === false
          ? s.foodGstRate || 5
          : undefined
        : undefined;
    const ecEffectiveRate = ecExplicitRate ?? s.foodGstRate;
    // POS folio lines carry GST-inclusive grand total unless explicitly pre-tax or marked GST-exempt
    const amount =
      kind === 'food' && !ecNoGst && ecEffectiveRate > 0
        ? ec.preTaxAmount !== undefined
          ? r2(Math.max(0, n(ec.preTaxAmount)))
          : n(ec.taxAmount) > 0
          ? r2(Math.max(0, n(ec.amount) - n(ec.taxAmount)))
          : ec.amountIncludesGst === false
          ? n(ec.amount)
          : r2(n(ec.amount) / (1 + ecEffectiveRate / 100))
        : n(ec.amount);
    push({
      id: String(ec.id),
      kind,
      description: String(ec.description || ec.category || 'Charge'),
      amount,
      date: String(ec.date || ec.dateTime || '').slice(0, 10),
      roomNumber: primaryRoom,
      sourceKey: key,
      gstExempt: ecNoGst,
      ...(ecExplicitRate !== undefined ? { explicitGstRate: ecExplicitRate } : {}),
    });
  });

  // 2e. /admin hub booking services (deduped by id, so the old C1 double entries collapse)
  (Array.isArray(b?.otherServices) ? b!.otherServices : []).forEach((sv: AnyRec) => {
    if (!sv) return;
    const kind = kindFromLabel(undefined, undefined, sv.serviceType, sv.description);
    const id = String(sv.id || sv.orderNumber || '');
    const fromEc = sourceKeyFromId(id);
    const pairedLaundryKey = kind === 'laundry' ? pairedLaundryKeyFor(sv, id) : undefined;
    const key =
      pairedLaundryKey ||
      fromEc ||
      (kind === 'food' ? `pos:${id}` : kind === 'laundry' ? `laundry:${id}` : kind === 'water' ? `water:${id}` : `id:${id}`);
    if (isDeadPosCharge(key, sv.description || sv.itemsSummary)) return;
    if (kind === 'food' && (input.excludeAllPriorFood || isAlreadyEmittedPosCharge(key, sv.description || sv.itemsSummary))) return;
    const svNoGst = Boolean(sv.isWithoutGst || sv.gstExempt || /\[GST Exempt\]/i.test(String(sv.description || '')));
    const svExplicitRate =
      kind === 'food'
        ? svNoGst
          ? 0
          : n(sv.gstRate ?? sv.taxRate) > 0
          ? n(sv.gstRate ?? sv.taxRate)
          : n(sv.taxAmount) > 0
          ? s.foodGstRate || 5
          : sv.isWithoutGst === false
          ? s.foodGstRate || 5
          : undefined
        : undefined;
    const svEffectiveRate = svExplicitRate ?? s.foodGstRate;
    const amount =
      kind === 'food'
        ? n(sv.taxAmount) > 0
          ? r2(n(sv.amount) - n(sv.taxAmount))
          : svEffectiveRate > 0 && /^POS|ORD|KOT/i.test(String(sv.orderNumber || ''))
          ? r2(n(sv.amount) / (1 + svEffectiveRate / 100))
          : n(sv.amount)
        : n(sv.amount);
    push({
      id,
      kind,
      description: String(sv.description || sv.itemsSummary || sv.serviceType || 'Service'),
      amount,
      date: String(sv.dateTime || '').slice(0, 10),
      roomNumber: String(sv.roomNumber || primaryRoom),
      sourceKey: key,
      gstExempt: svNoGst,
      ...(svExplicitRate !== undefined ? { explicitGstRate: svExplicitRate } : {}),
    });
  });

  // 2f. Brand-new checkout charges
  (input.additionalCharges || []).forEach((ch) => push(ch));

  // ---------------------------------------------------------------- 3. PAYMENTS
  const payments: BillPayment[] = [];
  const seenPay = new Set<string>();
  const excludedPayIdsSet = new Set(
    (input.excludePaymentIds || []).map((x) => String(x || '').trim()).filter(Boolean)
  );
  const isExcludedFoodPayment = (p: BillPayment): boolean => {
    if (p.id && excludedPayIdsSet.has(p.id)) return true;
    if (!input.excludeFoodSettlementPayments) return false;
    const pid = String(p.id || '').toLowerCase();
    const note = String(p.note || '').toLowerCase();
    return (
      pid.includes('-food-') ||
      pid.startsWith('pay-food-') ||
      note.includes('food bill') ||
      note.includes('pos food')
    );
  };
  const addPay = (p: BillPayment) => {
    if (!p || n(p.amount) === 0) return;
    if (isExcludedFoodPayment(p)) return;
    const key = p.id || `${p.date}|${p.amount}|${p.method}`;
    if (seenPay.has(key)) return;
    seenPay.add(key);
    payments.push({ ...p, amount: r2(p.amount) });
  };
  const hubPayments: AnyRec[] = Array.isArray(b?.payments) ? b!.payments : [];
  const allCheckinPosPays: AnyRec[] = (Array.isArray(c?.payments) ? c!.payments : []).filter(
    (p: AnyRec) => p && n(p.amount) !== 0 && !String(p.notes || '').toLowerCase().includes('marked as due')
  );

  if (hubPayments.length > 0) {
    const hubAdvPays = hubPayments.filter(
      (p) =>
        p?.paymentType === 'Advance Deposit' ||
        String(p?.id || '').toLowerCase().includes('adv') ||
        String(p?.id || '').toLowerCase().includes('checkin') ||
        String(p?.notes || '').toLowerCase().includes('advance')
    );
    const hubAdvSum = r2(hubAdvPays.reduce((s, p) => s + n(p.amount), 0));
    const hubHasAdvance = hubAdvPays.length > 0;
    hubPayments.forEach((p, i) =>
      addPay({
        id: String(p.id || `bp-${i}`),
        amount: n(p.amount),
        method: String(p.paymentMethod || p.method || 'Cash'),
        date: String(p.date || p.dateTime || '').slice(0, 10),
        reference: p.transactionId || p.reference,
        note: p.notes,
      })
    );
    // Include any check-in payments not already represented in booking.payments (deduped by ID / exact or split advance mirror)
    const checkinAdvSum = r2(
      allCheckinPosPays
        .filter((p: AnyRec) => p?.paymentType === 'Advance Deposit')
        .reduce((s: number, p: AnyRec) => s + n(p.amount), 0)
    );
    allCheckinPosPays.forEach((p: AnyRec, i: number) => {
      if (p.paymentType === 'Advance Deposit' && hubHasAdvance) {
        // Suppress mirrored Advance Deposit whether single or split hybrid (sum of checkin advances matches hubAdvSum)
        if (Math.abs(hubAdvSum - n(p.amount)) < 0.01 || Math.abs(hubAdvSum - checkinAdvSum) < 0.01) return;
      }
      addPay({
        id: String(p.id || `cp-${i}`),
        amount: n(p.amount),
        method: String(p.paymentMethod || p.method || 'Cash'),
        date: String(p.date || p.dateTime || '').slice(0, 10),
        reference: p.referenceNo || p.reference,
        note: p.notes,
      });
    });
  } else if (allCheckinPosPays.length > 0) {
    // Structured checkin.payments[] is authoritative (includes Advance Deposit, Partial Payment, Final Settlement, Hybrid splits)
    // Never silently drop 'Advance Deposit' rows and never double-count scalar cashAmountPaid/onlineAmountPaid (BUG-P2-01)
    allCheckinPosPays.forEach((p: AnyRec, i: number) => {
      addPay({
        id: String(p.id || `cp-${i}`),
        amount: n(p.amount),
        method: String(p.paymentMethod || p.method || 'Cash'),
        date: String(p.date || p.dateTime || b?.bookingDate || checkInDate || '').slice(0, 10),
        reference: p.referenceNo || p.reference,
        note: p.notes,
      });
    });
    // Include a separate pre-arrival booking.advanceAmount ONLY if it is not already covered by checkin.payments[]
    const bAdv = n(b?.advanceAmount);
    if (bAdv > 0) {
      const ciSum = r2(allCheckinPosPays.reduce((s, p) => s + n(p.amount), 0));
      const ciHasAdvOrCheckin = allCheckinPosPays.some(
        (p) =>
          p.paymentType === 'Advance Deposit' ||
          String(p.id || '').toLowerCase().includes('adv') ||
          String(p.id || '').toLowerCase().includes('checkin') ||
          String(p.notes || '').toLowerCase().includes('advance')
      );
      if (!ciHasAdvOrCheckin && Math.abs(ciSum - bAdv) >= 0.01) {
        addPay({
          id: `adv-${b?.id || c?.id}`,
          amount: bAdv,
          method: String(b?.paymentMethod || 'Cash'),
          date: String(b?.bookingDate || checkInDate || '').slice(0, 10),
          note: 'Advance',
        });
      }
    }
    const ciHasExplicitRefund = allCheckinPosPays.some(
      (p) => n(p.amount) < 0 || String(p.paymentType || '').toLowerCase().includes('refund') || String(p.id || '').toLowerCase().startsWith('ref-')
    );
    if (n(b?.refundAmount) > 0 && !ciHasExplicitRefund) {
      addPay({ id: `ref-${b?.id}`, amount: -n(b?.refundAmount), method: String(b?.paymentMethod || 'Cash'), date: checkOutDate, note: 'Refund' });
    }
  } else {
    const deskPaid = (n(c?.cashAmountPaid) + n(c?.onlineAmountPaid)) > 0
      ? n(c?.cashAmountPaid) + n(c?.onlineAmountPaid)
      : undefined;
    const advance = n(
      c?.advanceAmount && n(c.advanceAmount) > 0
        ? c.advanceAmount
        : c?.advancePayment && n(c.advancePayment) > 0
        ? c.advancePayment
        : c?.advancePaid && n(c.advancePaid) > 0
        ? c.advancePaid
        : deskPaid !== undefined
        ? deskPaid
        : b?.advanceAmount
    );
    const resolvedMethod = String(
      c?.paymentMethod ||
      (n(c?.onlineAmountPaid) > 0 ? 'UPI' : n(c?.cashAmountPaid) > 0 ? 'Cash' : b?.paymentMethod || 'Cash')
    );
    if (advance > 0) {
      addPay({
        id: `adv-${c?.id || b?.id}`,
        amount: advance,
        method: resolvedMethod,
        date: String(b?.bookingDate || checkInDate || '').slice(0, 10),
        note: 'Advance',
      });
    }
    if (n(b?.refundAmount) > 0) {
      addPay({ id: `ref-${b?.id}`, amount: -n(b?.refundAmount), method: String(b?.paymentMethod || 'Cash'), date: checkOutDate, note: 'Refund' });
    }
  }
  (input.additionalPayments || []).forEach(addPay);

  // ---------------------------------------------------------------- 4. GST TICK & DISCOUNT
  const explicitNoGst =
    b?.isWithoutGst === true ||
    c?.isWithoutGst === true ||
    b?.gstInvoice === false ||
    (b?.gstRate !== undefined && b?.gstRate !== null && n(b.gstRate) <= 0 && b?.gstInvoice !== true) ||
    (c?.gstRate !== undefined && c?.gstRate !== null && n(c.gstRate) <= 0);
  const gstEnabled = input.gstEnabledOverride !== undefined ? input.gstEnabledOverride : !explicitNoGst && s.roomGstRate > 0;

  const discount =
    input.discountOverride !== undefined
      ? n(input.discountOverride)
      : n(b?.discountAmount ?? c?.discount ?? c?.discountAmount ?? b?.discount);

  return {
    charges,
    payments,
    gstEnabled,
    discount: Math.max(0, r2(discount)),
    roomNumbers,
    nights,
    checkInDate,
    checkOutDate,
    stayIds,
  };
}

/** A folio date as YYYY-MM-DD; also reads the Indian "DD/MM/YYYY, hh:mm am" form some screens saved. */
export function folioDayIso(v: unknown): string {
  const raw = String(v ?? '').trim();
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  const m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return raw.slice(0, 10);
}

/**
 * The booking-services copy of a laundry order (written by the same click) is the same charge. It is
 * recognised by an explicit link, or, for older records, by the same room and amount and an id stamped
 * within two seconds of the order's (LND-<ms> and SRV-LND-<ms>). Returns the order's key, or undefined.
 */
function pairLaundryService(
  emitted: Array<{ key: string; id: string; orderNumber: string; ts: number; amount: number; room: string; used: boolean }>,
  sv: AnyRec,
  svId: string,
  svAmount: number
): string | undefined {
  if (emitted.length === 0) return undefined;
  const linkIds = [sv.sourceId, sv.laundryOrderId].filter(Boolean).map(String);
  const svOrderNo = String(sv.orderNumber || '');
  let hit = emitted.find(
    (e) =>
      !e.used &&
      ((e.id && (linkIds.includes(e.id) || svId === `SRV-${e.id}`)) ||
        (e.orderNumber && svOrderNo && svOrderNo === e.orderNumber))
  );
  if (!hit) {
    const m = svId.match(/^SRV-LND-(\d{13})$/);
    if (m) {
      const ts = Number(m[1]);
      const room = String(sv.roomNumber || '');
      hit = emitted.find(
        (e) =>
          !e.used &&
          e.ts > 0 &&
          Math.abs(e.ts - ts) <= 2000 &&
          Math.abs(e.amount - svAmount) < 0.01 &&
          (!room || !e.room || room === e.room)
      );
    }
  }
  if (!hit) return undefined;
  hit.used = true;
  return hit.key;
}

/**
 * Apply a manual "billable nights" choice from a checkout payload onto stay
 * records (in place). `undefined` leaves records untouched; 0/null/'' clears
 * the override so nights fall back to the date-based 6 AM rule.
 */
export function applyBillableNightsOverride(
  value: unknown,
  ...recs: Array<AnyRec | null | undefined>
): void {
  if (value === undefined) return;
  const n = Math.floor(Number(value));
  const valid = Number.isFinite(n) && n >= 1 && n <= 366;
  for (const r of recs) {
    if (!r) continue;
    if (valid) r.billableNightsOverride = n;
    else delete r.billableNightsOverride;
  }
}
