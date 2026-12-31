/**
 * Hall-only booking bill, same as /admin (directstay-v2 packages/shared/src/banquet/hallInvoice.ts):
 * the total here is what the hall invoice printed by /admin will show.
 */
import { calculateBill, normalizeBillSettings, type BillCharge, type BillResult } from './shared/billCalculator';
import { SLOT_LABEL, slotHours, type BanquetSlot, hallBookingEndDate } from './banquet';
import { buildInvoiceRecord } from './stayBilling';

type AnyRec = Record<string, any>;

export const HALL_RENT_SAC = '997212';
export const EVENT_CATERING_SAC = '996334';

function hallCharges(b: AnyRec): BillCharge[] {
  const slot = (b.slot as BanquetSlot) || 'full';
  const hours = slot === 'hourly' ? slotHours(b.startTime, b.endTime) : 0;
  const computed = Math.max(0, (Number(b.pax) || 0) - (Number(b.focPax) || 0));
  // A function booking with a minimum guarantee bills at least the guaranteed plates.
  const chargeable = Number(b.chargeablePax) > 0 ? Math.max(computed, Number(b.chargeablePax)) : computed;
  const plate = Number(b.ratePerPax) || 0;
  const explicitGstRate = Math.max(0, Number(b.gstRate) || 0);
  const date = String(b.eventDate || '').slice(0, 10);
  const days = Math.max(1, Math.round(Number(b.days) || 1));
  const daysText = days > 1 ? ` × ${days} days` : '';
  const charges: BillCharge[] = [
    {
      id: 'hall-rent',
      kind: 'service',
      description: `Banquet Hall: ${b.hallName} (${SLOT_LABEL[slot] || 'Full Day'}${hours ? `, ${hours} hr` : ''}${daysText})`,
      amount: Number(b.hallRent) || 0,
      roomNumber: String(b.hallName || ''),
      date,
      explicitGstRate,
    },
    {
      id: 'hall-food',
      kind: 'service',
      description: `Banquet Food: ${chargeable} × ₹${plate.toLocaleString('en-IN')}${daysText}`,
      amount: Number(b.foodAmount) || 0,
      roomNumber: String(b.hallName || ''),
      date,
      explicitGstRate,
    },
  ];
  // Add-ons and custom charges saved with a hall-only booking (pre-tax amounts).
  (Array.isArray(b.extraCharges) ? b.extraCharges : []).forEach((x: AnyRec, i: number) => {
    charges.push({
      id: `hall-extra-${i}`,
      kind: 'service',
      description: String(x?.description || 'Extra charge'),
      amount: Number(x?.amount) || 0,
      roomNumber: String(b.hallName || ''),
      date,
      explicitGstRate,
    });
  });
  return charges.filter((c) => Number(c.amount) > 0);
}

export type HallGstMode = 'non_gst' | 'gst_extra' | 'including_gst';

const r2h = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Bill of a hall-only booking from the check-in form. Amounts are entered as the staff types them;
 * with "Including GST" they are split back to pre-tax. The total comes from the same engine the hall
 * invoice uses, so the booking total and the printed invoice always match.
 */
export function hallOnlyQuote(input: {
  hallName?: string;
  hallRent: number;
  foodAmount: number;
  extras: Array<{ description: string; amount: number }>;
  gstMode: HallGstMode;
  gstRate: number;
  /** Discount in the same terms as the entered amounts. */
  discount?: number;
  /** Guest pays this final amount (taxes included); the difference becomes a discount. */
  targetTotal?: number | null;
  nc?: boolean;
  hotel?: AnyRec | null;
}) {
  const rate = input.gstMode === 'non_gst' ? 0 : Math.max(0, Math.min(28, Number(input.gstRate) || 0));
  const f = input.gstMode === 'including_gst' && rate > 0 ? 1 / (1 + rate / 100) : 1;
  const hallRent = r2h(Math.max(0, Number(input.hallRent) || 0) * f);
  const foodAmount = r2h(Math.max(0, Number(input.foodAmount) || 0) * f);
  const extraCharges = (input.extras || [])
    .filter((x) => String(x?.description || '').trim() && Number(x?.amount) > 0)
    .map((x) => ({ description: String(x.description).trim(), amount: r2h(Number(x.amount) * f) }));
  const grossEntered = r2h(
    (Number(input.hallRent) || 0) + (Number(input.foodAmount) || 0) + (input.extras || []).reduce((s, x) => s + (Number(x?.amount) > 0 ? Number(x.amount) : 0), 0)
  );
  const grossNet = r2h(hallRent + foodAmount + extraCharges.reduce((s, x) => s + x.amount, 0));
  let discount: number;
  if (input.nc) discount = grossNet;
  else if (input.targetTotal !== null && input.targetTotal !== undefined && Number.isFinite(Number(input.targetTotal)) && Number(input.targetTotal) >= 0) {
    const sub = r2h(Number(input.targetTotal) / (1 + rate / 100));
    discount = Math.min(grossNet, Math.max(0, r2h(grossNet - sub)));
  } else discount = Math.min(grossNet, Math.max(0, r2h((Number(input.discount) || 0) * f)));
  // The total the guest should see: the "guest pays" amount, or with Including GST the amounts as typed.
  const hasTarget = input.targetTotal !== null && input.targetTotal !== undefined && Number.isFinite(Number(input.targetTotal)) && Number(input.targetTotal) >= 0;
  const wanted = input.nc
    ? 0
    : hasTarget
      ? Math.min(Number(input.targetTotal), Number.POSITIVE_INFINITY)
      : f !== 1
        ? r2h(Math.max(0, grossEntered - Math.max(0, Number(input.discount) || 0)))
        : null;
  const lines = [hallRent, foodAmount, ...extraCharges.map((x) => x.amount)];
  const lastIdx = lines.map((v, i) => (v > 0 ? i : -1)).filter((i) => i >= 0).pop() ?? 0;
  const make = (adj: number, disc: number) => {
    const l = lines.slice();
    l[lastIdx] = r2h(l[lastIdx] + adj);
    const ex = extraCharges.map((x, i) => ({ ...x, amount: l[2 + i] }));
    const d = { hallName: input.hallName || 'Banquet Hall', hallRent: l[0], foodAmount: l[1], extraCharges: ex, gstRate: rate, discount: disc, payments: [] };
    return { d, bill: hallBookingBill(d, input.hotel) };
  };
  let best = make(0, discount);
  if (wanted !== null && !input.nc && Math.abs(best.bill.grandTotal - wanted) > 0.001) {
    // Rounding to paise can leave a 1-2 paise gap; nudge the discount (or the last line) so the
    // printed invoice shows exactly the amount agreed with the guest.
    // Some totals cannot be hit exactly because GST is rounded to paise; then the closest one is kept.
    for (const step of [0.01, -0.01, 0.02, -0.02, 0.03, -0.03]) {
      const cand = discount > 0 ? make(0, Math.max(0, r2h(discount + step))) : make(-step, 0);
      const gap = Math.abs(cand.bill.grandTotal - wanted);
      if (gap + 0.0001 < Math.abs(best.bill.grandTotal - wanted)) best = cand;
      if (gap <= 0.001) break;
    }
  }
  const draft = best.d;
  const bill = best.bill;
  return {
    rate,
    hallRent: draft.hallRent,
    foodAmount: draft.foodAmount,
    extraCharges: draft.extraCharges,
    discount: draft.discount,
    grossEntered,
    subtotal: r2h(bill.subtotal - bill.discount),
    gstAmount: bill.totalTax,
    cgst: bill.cgst,
    sgst: bill.sgst,
    total: bill.grandTotal,
  };
}

export function hallBookingBill(booking: AnyRec, hotel?: AnyRec | null): BillResult {
  const gstRate = Math.max(0, Number(booking.gstRate) || 0);
  const bill = calculateBill({
    charges: hallCharges(booking),
    payments: (Array.isArray(booking.payments) ? booking.payments : []).map((p: AnyRec, i: number) => ({
      id: String(p.id || `hall-pay-${i}`),
      amount: Number(p.amount) || 0,
      method: String(p.method || p.paymentMethod || 'Cash'),
      date: String(p.date || booking.bookingDate || '').slice(0, 10),
      note: p.paymentType ? String(p.paymentType) : undefined,
    })),
    discount: Number(booking.discount) || 0,
    gstEnabled: gstRate > 0,
    // The hall has its own GST rate; there is no room on this bill.
    settings: { ...normalizeBillSettings(null, hotel || {}), roomGstRate: gstRate },
  });
  const withSac = <T extends { type?: string; description?: string; sac?: string }>(l: T): T =>
    l.type === 'charge'
      ? { ...l, sac: String(l.description || '').startsWith('Banquet Food') ? EVENT_CATERING_SAC : HALL_RENT_SAC }
      : l;
  return { ...bill, lines: bill.lines.map(withSac), chargeLines: bill.chargeLines.map(withSac) };
}


/** Copy of /admin buildHallInvoiceRecord: the tax invoice of a hall booking with its own bill. */
export function buildHallInvoiceRecord(params: {
  booking: AnyRec;
  hotel?: AnyRec | null;
  hotelId: string;
  id: string;
  invoiceNumber: string;
  dateCreated?: string;
}): AnyRec {
  const b = params.booking;
  const bill = hallBookingBill(b, params.hotel);
  const eventDate = String(b.eventDate || '').slice(0, 10);
  const timing = b.slot === 'full' || !b.slot ? 'Full Day' : `${b.startTime} - ${b.endTime}`;
  const eventEndDate = hallBookingEndDate(b);
  const days = Math.max(1, Math.round(Number(b.days) || 1));
  const eventBill = {
    hallName: [b.hallName || 'Banquet Hall', ...(Array.isArray(b.extraHalls) ? b.extraHalls.map((x: AnyRec) => x?.hallName).filter(Boolean) : [])].join(' + '),
    eventLabel: [b.eventType, b.eventName].map((x: any) => String(x || '').trim()).filter(Boolean).join(' - '),
    eventDate,
    ...(eventEndDate > eventDate ? { eventEndDate, days } : {}),
    timing,
    guests: Number(b.pax) || 0,
  };
  const paid = bill.paymentStatus === 'Paid';
  return buildInvoiceRecord({
    id: params.id,
    invoiceNumber: params.invoiceNumber,
    hotelId: params.hotelId,
    bookingId: String(b.id),
    guestName: String(b.guestOrGroupName || b.guestName || 'Guest'),
    guestMobile: String(b.mobile || b.phone || ''),
    guestAddress: String(b.guestAddress || ''),
    companyName: String(b.companyName || ''),
    guestGstNumber: String(b.gstNumber || ''),
    roomNumbers: [eventBill.hallName],
    checkInDate: eventDate,
    checkOutDate: eventEndDate > eventDate ? eventEndDate : eventDate,
    nights: days,
    bill: bill as any,
    paymentMethod: String(b.paymentMethod || 'Cash'),
    dateCreated: params.dateCreated,
    invoiceStatus: paid ? 'Finalized' : 'Generated',
    extra: {
      isFinalInvoice: paid,
      bookingNo: String(b.bookingNumber || b.id),
      banquetBookingId: String(b.id),
      banquetBookingNumber: String(b.bookingNumber || ''),
      eventBill,
    },
  });
}

/** The live (not cancelled) invoice already made for this hall booking, if any. */
export function findHallInvoice(invoices: AnyRec[] | null | undefined, bookingId: string): AnyRec | undefined {
  return (invoices || []).find(
    (i) => i && i.banquetBookingId === bookingId && i.invoiceStatus !== 'Cancelled' && !i.isSuperseded
  );
}

/** Own bill (hall-only or a hall booking not added to a room bill): these get their own invoice. */
export function hasOwnHallBill(b: AnyRec): boolean {
  return Boolean(b) && !b.billedOnStay && !/cancel/i.test(String(b.status || '')) && Number(b.totalAmount) > 0;
}
