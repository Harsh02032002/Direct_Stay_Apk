/**
 * DirectStay Reports Engine & Catalog — 1:1 parity with Web /admin `ReportsHub` + `ReportsModule`.
 * Covers all 17 /admin reports using IST dates, canonical stay payment deduplication
 * (eliminating double-counting), Daily Collection Sheet (19-column format),
 * Night Audit Flash + Tariff/Food Deviations, GSTR-1 Tax, Police Sarai / C-Form,
 * OTA Reconciliation, Water Logs, HTML print export, and CSV builder.
 */
import type {
  AdminModuleId,
  Booking,
  GuestCheckIn,
  HotelProfile,
  Invoice,
  PmsStateSnapshot,
  PosOrder,
} from '../types/pms';
import {
  diffDaysYmd,
  formatDdmmyyyy,
  getTodayIst,
  isDateWithinRange,
  normalizeDateYmd,
} from './reportingDates';
import { formatMoney, normalizeBillSettings, r2 } from './billCalculator';
import { buildStayBill } from './stayBilling';
import { resolveOrderItemName, resolveOrderItemQty } from './posBilling';
import { withStandaloneCheckins } from './dashboardMetrics';
import { foodAdvanceView } from './foodAdvance';

export type ReportViewId =
  | 'daily_collection_sheet'
  | 'daily_sales'
  | 'daily_cash'
  | 'advance_reservations'
  | 'arrivals_departures'
  | 'inhouse_guests'
  | 'noshows_cancellations'
  | 'advance_collections'
  | 'pending_dues'
  | 'daily_checkouts'
  | 'revenue_journal'
  | 'housekeeping_pending'
  | 'night_audit'
  | 'ota_payments'
  | 'gst_tax'
  | 'police_sarai'
  | 'water_logs';

export type ReportCategory =
  | 'Front Office'
  | 'Occupancy'
  | 'Room Operations'
  | 'Guest Reports'
  | 'MIS'
  | 'Tax'
  | 'Cashier'
  | 'Night Audit'
  | 'Financial Reports';

export const REPORT_CATEGORIES: ReportCategory[] = [
  'Front Office',
  'Occupancy',
  'Room Operations',
  'Guest Reports',
  'MIS',
  'Tax',
  'Cashier',
  'Night Audit',
  'Financial Reports',
];

export interface ReportCatalogEntry {
  id: string;
  title: string;
  shortTitle: string;
  description: string;
  category: ReportCategory;
  isNew?: boolean;
  target:
    | { type: 'report'; reportId: ReportViewId }
    | { type: 'module'; moduleId: AdminModuleId; subTab?: string };
}

export const REPORT_TABS: Array<{ id: ReportViewId; label: string; shortLabel: string }> = [
  { id: 'daily_collection_sheet', label: 'Daily Collection Sheet (19-Col)', shortLabel: 'Collection Sheet' },
  { id: 'daily_sales', label: 'Daily Sales Report (GST & Payments)', shortLabel: 'Daily Sales' },
  { id: 'daily_cash', label: 'Daily Cash Book', shortLabel: 'Cash Book' },
  { id: 'advance_reservations', label: 'Advance Reservations', shortLabel: 'Advance Bookings' },
  { id: 'arrivals_departures', label: 'Arrivals & Departures', shortLabel: 'Arrivals / Dep' },
  { id: 'inhouse_guests', label: 'In-House Guests', shortLabel: 'In-House' },
  { id: 'noshows_cancellations', label: 'No-Shows & Cancellations', shortLabel: 'No-Shows' },
  { id: 'advance_collections', label: 'Advance Collections', shortLabel: 'Advances' },
  { id: 'pending_dues', label: 'Outstanding Payments', shortLabel: 'Pending Dues' },
  { id: 'daily_checkouts', label: 'Daily Checkouts', shortLabel: 'Checkouts' },
  { id: 'revenue_journal', label: 'Guest Bills & Revenue', shortLabel: 'Revenue Journal' },
  { id: 'housekeeping_pending', label: 'Housekeeping Pending', shortLabel: 'Housekeeping' },
  { id: 'night_audit', label: 'Night Audit Flash', shortLabel: 'Night Audit' },
  { id: 'ota_payments', label: 'OTA Payout Reconciliation', shortLabel: 'OTA Payouts' },
  { id: 'gst_tax', label: 'GSTR-1 Tax Register', shortLabel: 'GSTR-1 Tax' },
  { id: 'police_sarai', label: 'Police Sarai / C-Form', shortLabel: 'Police / C-Form' },
  { id: 'water_logs', label: 'Water Bottle Logs', shortLabel: 'Water Logs' },
];

export const REPORTS_CATALOG: ReportCatalogEntry[] = [
  // Front Office
  {
    id: 'arrivals_departures',
    title: 'Arrivals & Departures',
    shortTitle: 'Arrivals & Dep',
    description: 'Expected guest arrivals and scheduled departures with advance and dues.',
    category: 'Front Office',
    target: { type: 'report', reportId: 'arrivals_departures' },
  },
  {
    id: 'advance_reservations',
    title: 'Reservations',
    shortTitle: 'Reservations',
    description: 'Confirmed upcoming reservations with source, advance paid and balance.',
    category: 'Front Office',
    target: { type: 'report', reportId: 'advance_reservations' },
  },
  {
    id: 'noshows_cancellations',
    title: 'No-Show & Cancellations',
    shortTitle: 'No-Shows',
    description: 'Reservations marked no-show or cancelled with refunds and reasons.',
    category: 'Front Office',
    target: { type: 'report', reportId: 'noshows_cancellations' },
  },
  {
    id: 'daily_checkouts',
    title: 'Checked Out Rooms',
    shortTitle: 'Checkouts',
    description: 'Departures completed in the period with final bill and settlement.',
    category: 'Front Office',
    target: { type: 'report', reportId: 'daily_checkouts' },
  },
  {
    id: 'checkout_pending',
    title: 'Checkout Pending / Due Out',
    shortTitle: 'Due Out',
    description: 'In-house guests due to check out with bill clearance status.',
    category: 'Front Office',
    target: { type: 'module', moduleId: 'frontDesk', subTab: 'inhouse' },
  },

  // Occupancy
  {
    id: 'occupancy_forecast',
    title: 'Occupancy Forecast',
    shortTitle: 'Stay Timeline',
    description: 'Stay Overview timeline with occupied, available rooms and occupancy % per date.',
    category: 'Occupancy',
    target: { type: 'module', moduleId: 'stayOverview' },
  },
  {
    id: 'inhouse_guests',
    title: 'In-House Guests',
    shortTitle: 'In-House',
    description: 'Currently checked-in guests with room, running bill and balance due.',
    category: 'Occupancy',
    target: { type: 'report', reportId: 'inhouse_guests' },
  },

  // Room Operations
  {
    id: 'room_status',
    title: 'Room Status',
    shortTitle: 'Room Status',
    description: 'Real-time room occupancy and housekeeping status for every room.',
    category: 'Room Operations',
    target: { type: 'module', moduleId: 'rooms' },
  },
  {
    id: 'housekeeping_pending',
    title: 'Housekeeping Pending',
    shortTitle: 'Housekeeping',
    description: 'Open housekeeping tasks with assignee, cleaning type and status.',
    category: 'Room Operations',
    target: { type: 'report', reportId: 'housekeeping_pending' },
  },
  {
    id: 'water_logs',
    title: 'Water Bottle Logs',
    shortTitle: 'Water Logs',
    description: 'Water bottles delivered per room, chargeable and complimentary.',
    category: 'Room Operations',
    target: { type: 'report', reportId: 'water_logs' },
  },

  // Guest Reports
  {
    id: 'police_sarai',
    title: 'Police Sarai / C-Form',
    shortTitle: 'Police / C-Form',
    description: 'Guest register with Govt ID type, ID number and address for statutory filing.',
    category: 'Guest Reports',
    target: { type: 'report', reportId: 'police_sarai' },
  },
  {
    id: 'guest_profiles',
    title: 'Guest Profiles',
    shortTitle: 'Guests',
    description: 'Master directory of guests with stay history and documents.',
    category: 'Guest Reports',
    target: { type: 'module', moduleId: 'userList' },
  },

  // MIS
  {
    id: 'daily_sales',
    title: 'Daily Sales Report (GST & Payments)',
    shortTitle: 'Daily Sales',
    description: 'Day-wise Room + Counter POS sales with Cash, Online/UPI, GST and With/Without GST bill filter.',
    category: 'MIS',
    target: { type: 'report', reportId: 'daily_sales' },
  },
  {
    id: 'revenue_journal',
    title: 'Revenue & Guest Bills',
    shortTitle: 'Revenue Journal',
    description: 'Room tariff, add-ons, GST and collected vs balance for each booking.',
    category: 'MIS',
    target: { type: 'report', reportId: 'revenue_journal' },
  },
  {
    id: 'ota_payments',
    title: 'OTA Payout Reconciliation',
    shortTitle: 'OTA Payouts',
    description: 'OTA gross GMV, channel commission, 1% TDS/TCS and net receivable payout.',
    category: 'MIS',
    target: { type: 'report', reportId: 'ota_payments' },
  },

  // Tax
  {
    id: 'gst_tax',
    title: 'GSTR-1 Tax Register',
    shortTitle: 'GSTR-1 Tax',
    description: 'Invoice-wise taxable value with CGST / SGST split and slab summary for filing.',
    category: 'Tax',
    target: { type: 'report', reportId: 'gst_tax' },
  },

  // Cashier
  {
    id: 'daily_collection_sheet',
    title: 'Daily Collection Sheet (19-Col Format)',
    shortTitle: 'Collection Sheet',
    description:
      'Complete reception & food register: Opening Cash, Room Tariff, GST, Extra Services (Food, Water, Laundry, Others), Cash/UPI/Bank collections, Balance Due & Closing Cash.',
    category: 'Cashier',
    isNew: true,
    target: { type: 'report', reportId: 'daily_collection_sheet' },
  },
  {
    id: 'daily_cash',
    title: 'Daily Cash Book',
    shortTitle: 'Cash Book',
    description: 'All receipts by date and payment mode (Cash / UPI / Card & Bank) with references.',
    category: 'Cashier',
    target: { type: 'report', reportId: 'daily_cash' },
  },
  {
    id: 'advance_collections',
    title: 'Advance Collections',
    shortTitle: 'Advances',
    description: 'Advance deposits collected against bookings in the period.',
    category: 'Cashier',
    target: { type: 'report', reportId: 'advance_collections' },
  },
  {
    id: 'pending_dues',
    title: 'Pending Settlements',
    shortTitle: 'Pending Dues',
    description: 'Unpaid guest folios and outstanding receivables with live balance.',
    category: 'Cashier',
    target: { type: 'report', reportId: 'pending_dues' },
  },

  // Night Audit
  {
    id: 'night_audit',
    title: 'Night Audit Flash',
    shortTitle: 'Night Audit',
    description: 'Cash drawer reconciliation, occupancy snapshot, tariff & food deviations, and business day close.',
    category: 'Night Audit',
    target: { type: 'report', reportId: 'night_audit' },
  },

  // Financial Reports (shortcuts to Finance module)
  {
    id: 'fin_overview',
    title: 'Finance Overview & P&L',
    shortTitle: 'Finance Hub',
    description: 'Financial Hub dashboard with income, expenses, petty cash, vouchers and bank position.',
    category: 'Financial Reports',
    target: { type: 'module', moduleId: 'finance' },
  },
];

export type PayBucket = 'cash' | 'upi' | 'bank';

export function normalizePayBucket(raw?: unknown): PayBucket {
  const m = String(raw || 'Cash').trim().toLowerCase();
  if (m.includes('cash') || m.includes('petty')) return 'cash';
  if (m.includes('upi') || m.includes('gpay') || m.includes('phonepe') || m.includes('paytm') || m.includes('qr')) {
    return 'upi';
  }
  return 'bank';
}

export function isActiveInvoice(inv?: Invoice | null): boolean {
  if (!inv) return false;
  if (
    inv.documentType === 'CreditNote' ||
    inv.invoiceType === 'Credit Note' ||
    String(inv.invoiceNumber || '').toUpperCase().startsWith('CN/') ||
    inv.invoiceStatus === 'Superseded' ||
    inv.invoiceStatus === 'Cancelled' ||
    inv.paymentStatus === 'Cancelled' ||
    Boolean(inv.supersededByCreditNoteId)
  ) {
    return false;
  }
  return true;
}

export function isExcludedBookingStatus(status?: string): boolean {
  const s = String(status || '').trim().toLowerCase();
  return (
    s === 'cancelled' ||
    s === 'canceled' ||
    s === 'no-show' ||
    s === 'noshow' ||
    s === 'no show' ||
    s === 'draft' ||
    s === 'waiting' ||
    s === 'waitlist'
  );
}

export function isCancelledOrHeldPos(o?: PosOrder | null): boolean {
  if (!o) return true;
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

export interface CanonicalPaymentEntry {
  id: string;
  date: string;
  guestName: string;
  roomLabel: string;
  bookingNo: string;
  method: string;
  bucket: PayBucket;
  amount: number;
  source: 'Stay' | 'POS' | 'Food Advance';
  notes?: string;
}

/**
 * Single canonical stay payment extractor — avoids double counting booking.advanceAmount + checkin.payments!
 */
export function extractCanonicalStayPayments(
  booking: Booking,
  checkin?: GuestCheckIn,
  invoice?: Invoice
): Array<{ id: string; date: string; method: string; bucket: PayBucket; amount: number; notes?: string }> {
  const out: Array<{ id: string; date: string; method: string; bucket: PayBucket; amount: number; notes?: string }> = [];
  const seen = new Set<string>();
  const fallbackDate = normalizeDateYmd(
    checkin?.checkInDate || booking.bookingDate || booking.checkInDate || invoice?.dateCreated
  );

  const push = (idRaw: unknown, methodRaw: unknown, amtRaw: unknown, dateRaw: unknown, notesRaw?: unknown) => {
    const amt = r2(Number(amtRaw) || 0);
    if (amt <= 0) return;
    const notes = String(notesRaw || '').trim();
    if (notes.toLowerCase().includes('marked as due')) return;
    const id = String(idRaw || '').trim() || `pay-${booking.id}-${out.length + 1}`;
    if (seen.has(id)) return;
    seen.add(id);
    const method = String(methodRaw || 'Cash').trim() || 'Cash';
    out.push({
      id,
      date: normalizeDateYmd(dateRaw) || fallbackDate,
      method,
      bucket: normalizePayBucket(method),
      amount: amt,
      notes: notes || undefined,
    });
  };

  const ciPays = Array.isArray(checkin?.payments) ? checkin!.payments : [];
  if (ciPays.length > 0) {
    ciPays.forEach((p: any, idx: number) =>
      push(p.id || `ci-${checkin?.id}-${idx}`, p.paymentMethod || p.method, p.amount, p.date || p.dateTime, p.notes)
    );
    return out;
  }

  const invPays = Array.isArray((invoice as any)?.paymentHistory) ? (invoice as any).paymentHistory : [];
  if (invPays.length > 0) {
    invPays.forEach((p: any, idx: number) =>
      push(p.id || `inv-${invoice?.id}-${idx}`, p.paymentMethod || p.method || p.mode, p.amount, p.date || p.dateTime, p.notes)
    );
    return out;
  }

  const bkPays = Array.isArray(booking.payments) ? booking.payments : [];
  if (bkPays.length > 0) {
    bkPays.forEach((p: any, idx: number) =>
      push(p.id || `bk-${booking.id}-${idx}`, p.paymentMethod || p.method, p.amount, p.date || p.dateTime, p.notes)
    );
    return out;
  }

  // Scalar fallback only when no structured payments exist anywhere
  const scalarPaid = r2(
    Number(invoice?.paidAmount ?? checkin?.advanceAmount ?? booking.amountPaid ?? booking.advanceAmount ?? 0)
  );
  if (scalarPaid > 0) {
    push(
      `scalar-${booking.id}`,
      invoice?.paymentMethod || checkin?.paymentMethod || booking.paymentMethod || 'Cash',
      scalarPaid,
      invoice?.dateCreated || checkin?.checkInDate || booking.bookingDate || booking.checkInDate,
      'Stay Payment'
    );
  }
  return out;
}

export interface DailyCollectionRow {
  id: string;
  srNo: number;
  roomNumber: string;
  guestName: string;
  sourceType: 'Stay' | 'Counter POS' | 'Food Advance';
  checkInDate: string;
  checkOutDate: string;
  nights: number;
  openingBalance: number;
  roomTariff: number;
  gstAmount: number;
  foodAmount: number;
  waterAmount: number;
  laundryAmount: number;
  otherAmount: number;
  discountAmount: number;
  totalBill: number;
  cashPaid: number;
  upiPaid: number;
  bankCardPaid: number;
  totalCollected: number;
  balanceDue: number;
  /** Paid more than the bill (to refund or adjust); 0 when the guest paid the bill or less. */
  excessPaid: number;
  statusLabel: string;
}

export interface DailyCollectionSummary {
  rows: DailyCollectionRow[];
  openingCash: number;
  cashExpenses: number;
  cashHandovers: number;
  cashOwnerOut: number;
  totalExpensesAllModes: number;
  expectedClosingCash: number;
  totals: {
    roomTariff: number;
    gst: number;
    food: number;
    water: number;
    laundry: number;
    other: number;
    totalBill: number;
    cash: number;
    upi: number;
    bankCard: number;
    totalCollected: number;
    balanceDue: number;
    excessPaid: number;
  };
}

export function computeReportsBundle(params: {
  state: PmsStateSnapshot;
  hotelProfile: HotelProfile | null;
  fromDate: string;
  toDate: string;
  searchQuery?: string;
  gstBillFilter?: 'ALL' | 'WITH_GST' | 'WITHOUT_GST';
}) {
  const { hotelProfile, fromDate, toDate } = params;
  // Walk-in check-ins have no booking record; add them so every report sees them (same as web /admin).
  const state = withStandaloneCheckins(params.state);
  const q = String(params.searchQuery || '').trim().toLowerCase();
  const gstFilter = params.gstBillFilter || 'ALL';
  const billSettings = normalizeBillSettings(hotelProfile);

  const checkinByBookingId = new Map<string, GuestCheckIn>();
  state.checkins.forEach((c) => {
    if (c.bookingId) checkinByBookingId.set(String(c.bookingId), c);
    checkinByBookingId.set(String(c.id), c);
  });

  const primaryInvByBookingId = new Map<string, Invoice>();
  state.invoices.forEach((inv) => {
    if (!isActiveInvoice(inv)) return;
    if (inv.isSeparateInvoice || String(inv.invoiceNumber || '').toUpperCase().endsWith('-F')) return;
    if (inv.bookingId) primaryInvByBookingId.set(String(inv.bookingId), inv);
  });

  const matchesSearch = (...parts: Array<string | number | undefined>) => {
    if (!q) return true;
    return parts.join(' ').toLowerCase().includes(q);
  };

  const bookingInStayRange = (b: Booking): boolean => {
    const ci = normalizeDateYmd(b.checkInDate);
    const co = normalizeDateYmd(b.checkOutDate) || ci;
    if (!ci) return false;
    return (!toDate || ci <= toDate) && (!fromDate || co >= fromDate);
  };

  // Enriched Bookings with live bill + canonical payments
  const enrichedBookings = state.bookings
    .filter((b) =>
      matchesSearch(b.guestName, b.customerName, b.bookingNo, b.id, b.mobile, b.roomNumber, (b.roomNumbers || []).join(' '))
    )
    .map((b) => {
      const ci = checkinByBookingId.get(b.id);
      const inv = primaryInvByBookingId.get(b.id);
      const stayBill = buildStayBill({
        booking: b,
        checkin: ci,
        posOrders: state.posOrders,
        waterBottles: state.waterBottles,
        laundryOrders: state.laundryOrders,
        hotelSettings: hotelProfile,
      });
      const bill = stayBill.bill;
      const canonicalPays = extractCanonicalStayPayments(b, ci, inv);
      const totalCollected = r2(canonicalPays.reduce((s, p) => s + p.amount, 0));
      const grandTotal = inv ? r2(Number(inv.finalAmount ?? inv.totalAmount ?? bill.grandTotal)) : r2(bill.grandTotal);
      const taxAmount = inv ? r2(Number(inv.gst ?? inv.taxAmount ?? bill.totalTax)) : r2(bill.totalTax);
      const roomSubtotal = inv ? r2(Number(inv.roomCharges ?? bill.legacy.roomCharges)) : r2(bill.legacy.roomCharges);
      const otherServicesTotal = inv
        ? r2(
            Number(inv.foodCharges || 0) +
              Number(inv.waterCharges || 0) +
              Number(inv.laundryCharges || 0) +
              Number(inv.serviceCharges || 0) +
              Number(inv.otherCharges || 0)
          )
        : r2(
            bill.legacy.foodCharges +
              bill.legacy.waterCharges +
              bill.legacy.laundryCharges +
              bill.legacy.serviceCharges +
              bill.legacy.otherCharges
          );
      const discountAmount = inv ? r2(Number(inv.discount || 0)) : r2(bill.discount);
      const dueAmount = r2(Math.max(0, grandTotal - totalCollected));
      const roomNumbers =
        Array.isArray(b.roomNumbers) && b.roomNumbers.length > 0
          ? b.roomNumbers.map(String)
          : String(b.roomNumber || '')
              .split(',')
              .map((r) => r.trim())
              .filter(Boolean);
      const isCheckedOut =
        Boolean(b.isCompleted) ||
        String(b.status || '').toLowerCase() === 'checked out' ||
        String(b.status || '').toLowerCase() === 'checkedout' ||
        Boolean(ci?.checkedOutDateTime) ||
        String(ci?.status || '').toLowerCase() === 'checked out';
      const isCheckedIn =
        !isCheckedOut &&
        (Boolean(b.isCheckedIn) ||
          String(b.status || '').toLowerCase() === 'checked in' ||
          String(b.status || '').toLowerCase() === 'checked-in' ||
          Boolean(ci && !ci.checkedOutDateTime));

      return {
        booking: b,
        checkin: ci,
        invoice: inv,
        bill,
        canonicalPays,
        id: b.id,
        bookingNo: b.bookingNo || b.id,
        customerName: b.guestName || b.customerName || 'Guest',
        mobile: b.mobile || ci?.mobile || '',
        email: b.email || ci?.email || '',
        address: b.address || ci?.address || '',
        idType: b.idType || ci?.idType || 'Aadhaar Card',
        idNumber: b.idNumber || b.aadhaarNumber || ci?.idNumber || ci?.aadhaarNumber || '--',
        companyName: b.companyName || ci?.companyName || '',
        companyGst: b.gstNumber || ci?.gstNumber || '',
        source: b.bookingSource || 'Direct',
        roomNumbers,
        roomLabel: roomNumbers.length > 0 ? roomNumbers.join(', ') : 'Unassigned',
        checkInDate: normalizeDateYmd(b.checkInDate),
        checkOutDate: normalizeDateYmd(b.checkOutDate),
        bookedOn: normalizeDateYmd(b.bookingDate || b.checkInDate),
        nights: Math.max(1, Number(b.nights) || diffDaysYmd(b.checkInDate, b.checkOutDate) || 1),
        adults: Math.max(1, Number(ci?.adults ?? b.adults) || 1),
        children: Math.max(0, Number(ci?.children ?? b.children) || 0),
        status: b.status || (isCheckedOut ? 'Checked Out' : isCheckedIn ? 'Checked In' : 'Confirmed'),
        isCheckedIn,
        isCheckedOut,
        roomSubtotal,
        otherServicesTotal,
        discountAmount,
        taxAmount,
        grandTotal,
        amountPaid: totalCollected,
        dueAmount,
        invoiceNumber: inv?.invoiceNumber || b.bookingNo || b.id,
      };
    });

  // =========================================================================
  // 1. ALL CANONICAL PAYMENTS (Daily Cash Book) — Stays + Counter POS + Food Advances
  // =========================================================================
  const allPayments: CanonicalPaymentEntry[] = [];
  enrichedBookings.forEach((eb) => {
    if (isExcludedBookingStatus(eb.status)) return;
    eb.canonicalPays.forEach((p) => {
      allPayments.push({
        id: p.id,
        date: p.date,
        guestName: eb.customerName,
        roomLabel: `Rm ${eb.roomLabel}`,
        bookingNo: eb.bookingNo,
        method: p.method,
        bucket: p.bucket,
        amount: p.amount,
        source: 'Stay',
        notes: p.notes,
      });
    });
  });

  // Counter-paid POS orders (NOT posted to room folio)
  state.posOrders.forEach((po) => {
    if (isCancelledOrHeldPos(po)) return;
    const toRoom = po.postToRoomBill === true || String(po.paymentMethod || '').toLowerCase().includes('room');
    if (toRoom) return;
    const guest = po.guestName || (po as any).customerName || 'Walk-in Diner';
    const roomLbl = po.tableNumber || (po as any).tableNo ? `Tbl ${po.tableNumber || (po as any).tableNo}` : po.orderType || 'POS';
    if (!matchesSearch(guest, po.orderNumber, po.id, roomLbl)) return;
    const poDate = normalizeDateYmd(po.date || po.dateTime || po.createdAt);
    const splits: any[] = Array.isArray((po as any).payments) && (po as any).payments.length > 0 ? (po as any).payments : [];
    if (splits.length > 0) {
      splits.forEach((sp, i) => {
        const amt = r2(Number(sp.amount || 0));
        if (amt <= 0) return;
        const m = String(sp.method || sp.paymentMethod || po.paymentMethod || 'Cash');
        allPayments.push({
          id: sp.id || `pos-${po.id}-${i}`,
          date: normalizeDateYmd(sp.date) || poDate,
          guestName: guest,
          roomLabel: roomLbl,
          bookingNo: po.orderNumber || po.id,
          method: m,
          bucket: normalizePayBucket(m),
          amount: amt,
          source: 'POS',
          notes: `POS ${po.orderType}`,
        });
      });
    } else if (String(po.paymentStatus || '').toLowerCase() === 'paid') {
      const amt = r2(Number((po as any).amountPaid ?? po.grandTotal ?? po.totalAmount ?? 0));
      if (amt > 0) {
        const m = po.paymentMethod || 'Cash';
        allPayments.push({
          id: `pos-${po.id}`,
          date: poDate,
          guestName: guest,
          roomLabel: roomLbl,
          bookingNo: po.orderNumber || po.id,
          method: m,
          bucket: normalizePayBucket(m),
          amount: amt,
          source: 'POS',
          notes: `POS ${po.orderType}`,
        });
      }
    }
  });

  // Food Advance Bookings deposits (not cancelled, not converted)
  (state.posAdvanceBookings || []).forEach((adv: any) => {
    if (!adv || adv.status === 'Cancelled' || adv.convertedPosOrderId || String(adv.status || '').toLowerCase() === 'converted') return;
    const advAmt = r2(Number(adv.advanceAmount || 0));
    if (advAmt <= 0) return;
    const v = foodAdvanceView(adv);
    if (!matchesSearch(v.name, v.phone, v.menu, v.bookingNo)) return;
    const m = adv.paymentMethod || 'UPI';
    allPayments.push({
      id: `fadv-${adv.id}`,
      date: normalizeDateYmd(adv.bookingDate || adv.eventDate),
      guestName: v.name,
      roomLabel: 'Advance Food',
      bookingNo: v.bookingNo || adv.id,
      method: m,
      bucket: normalizePayBucket(m),
      amount: advAmt,
      source: 'Food Advance',
      notes: v.menu || 'Advance Food Deposit',
    });
  });

  const filteredPayments = allPayments
    .filter((p) => isDateWithinRange(p.date, fromDate, toDate))
    .sort((a, b) => b.date.localeCompare(a.date));

  // =========================================================================
  // 2. DAILY SALES REPORT (Rooms + Counter POS, With/Without GST Filter)
  // =========================================================================
  const staySalesRows = enrichedBookings
    .filter((eb) => {
      if (isExcludedBookingStatus(eb.status)) return false;
      const d = eb.checkInDate || eb.bookedOn;
      return isDateWithinRange(d, fromDate, toDate);
    })
    .map((eb) => {
      const cashPaid = r2(eb.canonicalPays.filter((p) => p.bucket === 'cash').reduce((s, p) => s + p.amount, 0));
      const onlinePaid = r2(eb.canonicalPays.filter((p) => p.bucket !== 'cash').reduce((s, p) => s + p.amount, 0));
      return {
        id: eb.id,
        date: eb.checkInDate,
        customerName: eb.customerName,
        roomNumbers: `Rm ${eb.roomLabel}`,
        mobile: eb.mobile || '--',
        itemsList: eb.otherServicesTotal > 0 ? 'Room Stay + Add-Ons' : 'Room Stay',
        cashPaid,
        onlinePaid,
        gstAmount: eb.taxAmount,
        hasGst: eb.taxAmount > 0,
        totalAmount: eb.grandTotal,
        balanceDue: eb.dueAmount,
        invoiceId: eb.invoiceNumber,
      };
    });

  const walkInPosSalesRows = state.posOrders
    .filter((po) => {
      if (isCancelledOrHeldPos(po)) return false;
      const toRoom = po.postToRoomBill === true || String(po.paymentMethod || '').toLowerCase().includes('room');
      if (toRoom) return false;
      const d = normalizeDateYmd(po.date || po.dateTime || po.createdAt);
      if (!isDateWithinRange(d, fromDate, toDate)) return false;
      const name = po.guestName || (po as any).customerName || 'Walk-in Diner';
      if (!matchesSearch(name, po.orderNumber, po.tableNumber)) return false;
      return Number(po.grandTotal ?? po.totalAmount ?? 0) > 0;
    })
    .map((po) => {
      const gross = r2(Number(po.grandTotal ?? po.totalAmount ?? 0));
      const gstAmt = r2(Number(po.taxAmount ?? po.gstAmount ?? 0));
      const isPaid = String(po.paymentStatus || '').toLowerCase() === 'paid';
      const paidAmt = isPaid ? gross : r2(Number((po as any).amountPaid || 0));
      const bkt = normalizePayBucket(po.paymentMethod);
      const itemsList = (po.items || [])
        .map((it) => `${resolveOrderItemQty(it)}x ${resolveOrderItemName(it)}`)
        .join(', ') || 'POS Food';
      return {
        id: `POS-${po.id}`,
        date: normalizeDateYmd(po.date || po.dateTime || po.createdAt),
        customerName: po.guestName || (po as any).customerName || 'Walk-In Diner',
        roomNumbers: po.tableNumber || (po as any).tableNo ? `TBL ${po.tableNumber || (po as any).tableNo}` : po.orderType || 'POS',
        mobile: (po as any).customerPhone || '--',
        itemsList,
        cashPaid: bkt === 'cash' ? paidAmt : 0,
        onlinePaid: bkt !== 'cash' ? paidAmt : 0,
        gstAmount: gstAmt,
        hasGst: gstAmt > 0,
        totalAmount: gross,
        balanceDue: r2(Math.max(0, gross - paidAmt)),
        invoiceId: po.orderNumber || po.id,
      };
    });

  const dailySalesRecords = [...staySalesRows, ...walkInPosSalesRows]
    .filter((r) => {
      if (gstFilter === 'WITH_GST') return r.hasGst;
      if (gstFilter === 'WITHOUT_GST') return !r.hasGst;
      return true;
    })
    .sort((a, b) => b.date.localeCompare(a.date));

  const salesTotals = (() => {
    const totalTransactions = dailySalesRecords.length;
    const totalSales = r2(dailySalesRecords.reduce((s, r) => s + r.totalAmount, 0));
    const totalCash = r2(dailySalesRecords.reduce((s, r) => s + r.cashPaid, 0));
    const totalOnline = r2(dailySalesRecords.reduce((s, r) => s + r.onlinePaid, 0));
    const totalGst = r2(dailySalesRecords.reduce((s, r) => s + r.gstAmount, 0));
    const totalDue = r2(dailySalesRecords.reduce((s, r) => s + r.balanceDue, 0));
    const cashPct = totalSales > 0 ? Math.round((totalCash / totalSales) * 100) : 0;
    const onlinePct = totalSales > 0 ? Math.round((totalOnline / totalSales) * 100) : 0;
    return { totalTransactions, totalSales, totalCash, totalOnline, totalGst, totalDue, cashPct, onlinePct };
  })();

  // =========================================================================
  // 3. DAILY COLLECTION SHEET (19-Column Reception & Food Register + Cash Drawer)
  // =========================================================================
  const dailyCollectionSheet: DailyCollectionSummary = (() => {
    const rows: DailyCollectionRow[] = [];

    // Stay rows active or receiving payment in [fromDate, toDate]
    enrichedBookings.forEach((eb) => {
      if (isExcludedBookingStatus(eb.status)) return;
      const hasPayInRange = eb.canonicalPays.some((p) => isDateWithinRange(p.date, fromDate, toDate));
      const inStay = bookingInStayRange(eb.booking);
      const checkedOutInRange = isDateWithinRange(eb.checkin?.checkedOutDateTime, fromDate, toDate);
      if (!hasPayInRange && !inStay && !checkedOutInRange) return;

      const rangePays = eb.canonicalPays.filter((p) => isDateWithinRange(p.date, fromDate, toDate));
      const priorPays = eb.canonicalPays.filter((p) => p.date < fromDate);
      const priorPaidTotal = r2(priorPays.reduce((s, p) => s + p.amount, 0));
      const openingBalance =
        eb.checkInDate < fromDate ? r2(Math.max(0, eb.grandTotal - priorPaidTotal)) : 0;

      const cashPaid = r2(rangePays.filter((p) => p.bucket === 'cash').reduce((s, p) => s + p.amount, 0));
      const upiPaid = r2(rangePays.filter((p) => p.bucket === 'upi').reduce((s, p) => s + p.amount, 0));
      const bankCardPaid = r2(rangePays.filter((p) => p.bucket === 'bank').reduce((s, p) => s + p.amount, 0));
      const totalCollected = r2(cashPaid + upiPaid + bankCardPaid);

      rows.push({
        id: eb.id,
        srNo: rows.length + 1,
        roomNumber: eb.roomLabel,
        guestName: eb.customerName,
        sourceType: 'Stay',
        checkInDate: eb.checkInDate,
        checkOutDate: eb.checkOutDate,
        nights: eb.nights,
        openingBalance,
        roomTariff: eb.roomSubtotal,
        gstAmount: eb.taxAmount,
        foodAmount: r2(eb.invoice?.foodCharges ?? eb.bill.legacy.foodCharges),
        waterAmount: r2(eb.invoice?.waterCharges ?? eb.bill.legacy.waterCharges),
        laundryAmount: r2(eb.invoice?.laundryCharges ?? eb.bill.legacy.laundryCharges),
        otherAmount: r2(eb.invoice?.otherCharges ?? (eb.bill.legacy.serviceCharges + eb.bill.legacy.otherCharges)),
        discountAmount: eb.discountAmount,
        totalBill: eb.grandTotal,
        cashPaid,
        upiPaid,
        bankCardPaid,
        totalCollected,
        balanceDue: eb.dueAmount,
        excessPaid: r2(Math.max(0, totalCollected - eb.grandTotal)),
        statusLabel: eb.isCheckedOut ? 'Checked Out' : eb.isCheckedIn ? 'In-House' : 'Booked',
      });
    });

    // Counter POS rows in range (non-room-billed)
    walkInPosSalesRows.forEach((po) => {
      const cashPaid = po.cashPaid;
      const isUpi = allPayments.some((p) => p.bookingNo === po.invoiceId && p.bucket === 'upi');
      const upiPaid = isUpi ? po.onlinePaid : 0;
      const bankCardPaid = !isUpi ? po.onlinePaid : 0;
      rows.push({
        id: po.id,
        srNo: rows.length + 1,
        roomNumber: po.roomNumbers,
        guestName: po.customerName,
        sourceType: 'Counter POS',
        checkInDate: po.date,
        checkOutDate: po.date,
        nights: 0,
        openingBalance: 0,
        roomTariff: 0,
        gstAmount: po.gstAmount,
        foodAmount: r2(Math.max(0, po.totalAmount - po.gstAmount)),
        waterAmount: 0,
        laundryAmount: 0,
        otherAmount: 0,
        discountAmount: 0,
        totalBill: po.totalAmount,
        cashPaid,
        upiPaid,
        bankCardPaid,
        totalCollected: r2(cashPaid + upiPaid + bankCardPaid),
        balanceDue: po.balanceDue,
        excessPaid: r2(Math.max(0, cashPaid + upiPaid + bankCardPaid - po.totalAmount)),
        statusLabel: po.balanceDue <= 0 ? 'Paid' : 'Open',
      });
    });

    // Opening Cash from latest DailyClosing strictly before fromDate
    const priorClosings = (state.dailyClosings || [])
      .filter((dc) => {
        const d = normalizeDateYmd(dc.date);
        return Boolean(d && d < fromDate);
      })
      .sort((a, b) => normalizeDateYmd(b.date).localeCompare(normalizeDateYmd(a.date)));
    const openingCash =
      priorClosings.length > 0
        ? r2(Number((priorClosings[0] as any).closingCashActual ?? priorClosings[0].cashCollected ?? 0))
        : 0;

    // Expenses & Outflows in [fromDate, toDate]
    const rangeExpenses = (state.expenses || []).filter((e) => {
      const d = normalizeDateYmd(e.date);
      if (!isDateWithinRange(d, fromDate, toDate)) return false;
      return String(e.approvalStatus || '').toLowerCase() !== 'rejected';
    });
    const totalExpensesAllModes = r2(rangeExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0));
    const cashExpenses = r2(
      rangeExpenses
        .filter((e) => normalizePayBucket(e.paymentMethod) === 'cash')
        .reduce((s, e) => s + (Number(e.amount) || 0), 0)
    );
    const cashHandovers = r2(
      (state.handovers || [])
        .filter((h) => isDateWithinRange(h.date, fromDate, toDate) && normalizePayBucket(h.paymentMethod) === 'cash')
        .reduce((s, h) => s + (Number(h.amount) || 0), 0)
    );
    const cashOwnerOut = r2(
      (state.ownerPayments || [])
        .filter(
          (op: any) =>
            isDateWithinRange(op.date, fromDate, toDate) &&
            String(op.status || '').toLowerCase() !== 'cancelled' &&
            normalizePayBucket(op.paymentMethod || op.paymentMode) === 'cash'
        )
        .reduce((s: number, op: any) => s + (Number(op.amount) || 0), 0)
    );

    const totals = {
      roomTariff: r2(rows.reduce((s, r) => s + r.roomTariff, 0)),
      gst: r2(rows.reduce((s, r) => s + r.gstAmount, 0)),
      food: r2(rows.reduce((s, r) => s + r.foodAmount, 0)),
      water: r2(rows.reduce((s, r) => s + r.waterAmount, 0)),
      laundry: r2(rows.reduce((s, r) => s + r.laundryAmount, 0)),
      other: r2(rows.reduce((s, r) => s + r.otherAmount, 0)),
      totalBill: r2(rows.reduce((s, r) => s + r.totalBill, 0)),
      cash: r2(rows.reduce((s, r) => s + r.cashPaid, 0)),
      upi: r2(rows.reduce((s, r) => s + r.upiPaid, 0)),
      bankCard: r2(rows.reduce((s, r) => s + r.bankCardPaid, 0)),
      totalCollected: r2(rows.reduce((s, r) => s + r.totalCollected, 0)),
      balanceDue: r2(rows.reduce((s, r) => s + r.balanceDue, 0)),
      excessPaid: r2(rows.reduce((s, r) => s + (r.excessPaid || 0), 0)),
    };

    const expectedClosingCash = r2(openingCash + totals.cash - cashExpenses - cashHandovers - cashOwnerOut);

    return {
      rows,
      openingCash,
      cashExpenses,
      cashHandovers,
      cashOwnerOut,
      totalExpensesAllModes,
      expectedClosingCash,
      totals,
    };
  })();

  // =========================================================================
  // 4. GUEST LIFECYCLE & OPERATIONAL VIEWS
  // =========================================================================
  const rangeBookings = enrichedBookings.filter(
    (eb) => !isExcludedBookingStatus(eb.status) && bookingInStayRange(eb.booking)
  );

  const advanceBookings = enrichedBookings.filter(
    (eb) => !eb.isCheckedIn && !eb.isCheckedOut && !isExcludedBookingStatus(eb.status) && bookingInStayRange(eb.booking)
  );

  const expectedArrivals = enrichedBookings.filter(
    (eb) =>
      !eb.isCheckedIn &&
      !eb.isCheckedOut &&
      !isExcludedBookingStatus(eb.status) &&
      isDateWithinRange(eb.checkInDate, fromDate, toDate)
  );

  const scheduledDepartures = enrichedBookings.filter(
    (eb) => eb.isCheckedIn && isDateWithinRange(eb.checkOutDate, fromDate, toDate)
  );

  const inhouseBookings = enrichedBookings.filter(
    (eb) => eb.isCheckedIn && !eb.isCheckedOut && bookingInStayRange(eb.booking)
  );

  const checkedOutBookings = enrichedBookings.filter(
    (eb) =>
      eb.isCheckedOut &&
      (isDateWithinRange(eb.checkOutDate, fromDate, toDate) ||
        isDateWithinRange(eb.checkin?.checkedOutDateTime, fromDate, toDate))
  );

  const cancelledOrNoShow = enrichedBookings.filter((eb) => {
    const s = String(eb.status || '').trim().toLowerCase();
    return (s === 'cancelled' || s === 'canceled' || s === 'no-show' || s === 'no show' || s === 'noshow') && bookingInStayRange(eb.booking);
  });

  const advanceCollections = enrichedBookings.filter(
    (eb) =>
      !isExcludedBookingStatus(eb.status) &&
      eb.amountPaid > 0 &&
      (isDateWithinRange(eb.bookedOn, fromDate, toDate) || isDateWithinRange(eb.checkInDate, fromDate, toDate))
  );

  const pendingDuesBookings = enrichedBookings.filter(
    (eb) =>
      !isExcludedBookingStatus(eb.status) &&
      eb.dueAmount > 0.5 &&
      (eb.isCheckedIn || bookingInStayRange(eb.booking))
  );

  const pendingHousekeeping = state.cleaningLogs.filter((t) => {
    const s = String(t.status || '').trim().toLowerCase();
    if (s === 'completed' || s === 'cleaned' || s === 'inspected' || s === 'done') return false;
    return matchesSearch(t.roomNumber, t.assignedStaff, t.cleaningType, t.notes);
  });

  const filteredWaterLogs = state.waterBottles
    .filter((w) => {
      if (w.recordType === 'service_catalog' || w.recordType === 'service_allocation') return false;
      if (!isDateWithinRange(w.date || w.dateTime || w.createdAt, fromDate, toDate)) return false;
      return matchesSearch(w.roomNumber, w.guestName, w.suppliedBy, w.staffName);
    })
    .map((w) => {
      const free = Number(w.complimentaryQty ?? w.complimentaryCount ?? 0);
      const paid = Number(w.chargeableQty ?? w.extraChargeableCount ?? 0);
      const total = Number(w.totalBottles ?? w.quantity ?? free + paid) || free + paid;
      const amt = r2(Number(w.totalAmount ?? w.totalCharge ?? w.chargeAmount ?? w.amount ?? 0));
      return {
        id: w.id,
        date: normalizeDateYmd(w.date || w.dateTime || w.createdAt),
        roomNumber: w.roomNumber,
        guestName: w.guestName || 'Guest',
        totalBottles: total,
        freeQty: free,
        paidQty: paid,
        isChargeable: paid > 0 || amt > 0,
        deliveredBy: w.suppliedBy || w.staffName || w.loggedBy || 'Housekeeping',
        amount: amt,
      };
    });

  // =========================================================================
  // 5. GSTR-1 TAX REGISTER (Excludes Credit Notes, Superseded & Non-GST)
  // =========================================================================
  const gstInvoices = state.invoices
    .filter((inv) => {
      if (!isActiveInvoice(inv)) return false;
      if (inv.isWithoutGst) return false;
      const tax = r2(Number(inv.gst ?? inv.taxAmount ?? 0));
      if (tax <= 0) return false;
      const d = normalizeDateYmd(inv.dateCreated || inv.date);
      if (!isDateWithinRange(d, fromDate, toDate)) return false;
      return matchesSearch(inv.invoiceNumber, inv.guestName, inv.companyName, inv.roomNumber, inv.gstNumber);
    })
    .map((inv) => {
      const tax = r2(Number(inv.gst ?? inv.taxAmount ?? 0));
      const cgst = r2(Number(inv.cgst ?? tax / 2));
      const sgst = r2(Number(inv.sgst ?? tax - cgst));
      const total = r2(Number(inv.finalAmount ?? inv.totalAmount ?? 0));
      const taxable = r2(Number(inv.taxableAmount ?? Math.max(0, total - tax)));
      return {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        date: normalizeDateYmd(inv.dateCreated || inv.date),
        customerName: inv.companyName || inv.guestName,
        gstin: inv.gstNumber || inv.guestGstNumber || '',
        roomNumber: inv.roomNumber,
        gstRate: Number(inv.gstRate ?? billSettings.roomGstRate ?? 5),
        taxable,
        cgst,
        sgst,
        tax,
        total,
      };
    });

  // Fallback GST rows from bookings that have taxAmount > 0 but no finalized invoice yet
  const gstInvoiceBookingIds = new Set(state.invoices.filter(isActiveInvoice).map((i) => i.bookingId));
  const gstBookingFallbackRows = rangeBookings
    .filter((eb) => !gstInvoiceBookingIds.has(eb.id) && eb.taxAmount > 0)
    .map((eb) => {
      const cgst = r2(eb.taxAmount / 2);
      const sgst = r2(eb.taxAmount - cgst);
      return {
        id: `BKG-GST-${eb.id}`,
        invoiceNumber: eb.invoiceNumber,
        date: eb.checkInDate,
        customerName: eb.companyName || eb.customerName,
        gstin: eb.companyGst || '',
        roomNumber: eb.roomLabel,
        gstRate: Number(eb.booking.gstRate ?? billSettings.roomGstRate ?? 5),
        taxable: r2(Math.max(0, eb.grandTotal - eb.taxAmount)),
        cgst,
        sgst,
        tax: eb.taxAmount,
        total: eb.grandTotal,
      };
    });

  const gstRegisterRows = [...gstInvoices, ...gstBookingFallbackRows];
  const creditNotesInRange = state.invoices.filter(
    (inv) =>
      (inv.documentType === 'CreditNote' || inv.invoiceType === 'Credit Note') &&
      isDateWithinRange(inv.dateCreated || inv.date, fromDate, toDate)
  );

  // =========================================================================
  // 6. OTA PAYOUT RECONCILIATION
  // =========================================================================
  const otaChannelRows = (() => {
    const channels =
      state.otaChannels.length > 0
        ? state.otaChannels
        : [
            { id: 'ota-mmt', name: 'MakeMyTrip', commissionPct: 15, status: 'Connected' },
            { id: 'ota-goibibo', name: 'Goibibo', commissionPct: 15, status: 'Connected' },
            { id: 'ota-booking', name: 'Booking.com', commissionPct: 15, status: 'Connected' },
            { id: 'ota-agoda', name: 'Agoda', commissionPct: 15, status: 'Connected' },
            { id: 'ota-oyo', name: 'OYO', commissionPct: 20, status: 'Connected' },
          ];
    return channels.map((ch) => {
      const token = ch.name.toLowerCase().slice(0, 4);
      const matched = rangeBookings.filter((eb) => eb.source.toLowerCase().includes(token));
      const gmv = r2(matched.reduce((s, eb) => s + eb.grandTotal, 0));
      const commPct = Number(ch.commissionPct ?? 15);
      const comm = Math.round((gmv * commPct) / 100);
      const tds = Math.round(gmv * 0.01);
      const netPayout = Math.max(0, gmv - comm - tds);
      return {
        id: ch.id,
        name: ch.name,
        status: ch.status,
        bookingsCount: matched.length,
        gmv,
        commissionPct: commPct,
        commissionAmt: comm,
        tdsAmt: tds,
        netPayout,
      };
    });
  })();

  // =========================================================================
  // 7. NIGHT AUDIT FLASH & TARIFF / FOOD DEVIATIONS
  // =========================================================================
  const tariffDeviations = state.checkins
    .filter((c) => {
      if (isExcludedBookingStatus(c.status)) return false;
      const ci = normalizeDateYmd(c.checkInDate);
      const co = normalizeDateYmd(c.checkedOutDateTime || c.checkOutDate) || ci;
      return (!toDate || ci <= toDate) && (!fromDate || co >= fromDate);
    })
    .map((c) => {
      const rm = state.rooms.find((r) => String(r.number) === String(c.roomNumber));
      const standardRate = Number(rm?.rate || 0);
      const chargedRate = Number(c.roomRate || 0);
      const nights = Math.max(1, Number(c.nights) || diffDaysYmd(c.checkInDate, c.checkOutDate) || 1);
      const disc = r2(Number(c.discount ?? c.discountAmount ?? 0));
      const perNightDiff = standardRate > 0 ? chargedRate - standardRate : 0;
      const netVariance = r2(perNightDiff * nights - disc);
      return {
        id: c.id,
        date: normalizeDateYmd(c.checkInDate),
        guestName: c.guestName,
        roomNumber: c.roomNumber,
        nights,
        standardRate,
        chargedRate,
        discountAmount: disc,
        netVariance,
      };
    })
    .filter((d) => Math.abs(d.chargedRate - d.standardRate) >= 1 || d.discountAmount > 0);

  const posOrdersInRange = state.posOrders.filter(
    (o) => !isCancelledOrHeldPos(o) && isDateWithinRange(o.date || o.dateTime || o.createdAt, fromDate, toDate)
  );
  const gstExcludedKots = posOrdersInRange.filter((o) => Boolean((o as any).isWithoutGst));
  const foodDeviations = posOrdersInRange.flatMap((o) =>
    (o.items || [])
      .map((it: any) => {
        const name = resolveOrderItemName(it);
        const catItem = state.posItems.find(
          (p) => p.id === it.itemId || p.name.trim().toLowerCase() === name.toLowerCase()
        );
        const menuPrice = Number(it.menuPrice ?? catItem?.price ?? it.price ?? 0);
        const chargedPrice = Number(it.price ?? 0);
        const qty = resolveOrderItemQty(it);
        const lineDiff = r2((chargedPrice - menuPrice) * qty);
        return {
          orderNumber: o.orderNumber || o.id,
          label: o.roomNumber ? `Rm ${o.roomNumber}` : o.tableNumber ? `Tbl ${o.tableNumber}` : o.guestName || 'Walk-in',
          itemName: name,
          qty,
          menuPrice,
          chargedPrice,
          lineDiff,
        };
      })
      .filter((f) => Math.abs(f.chargedPrice - f.menuPrice) >= 1)
  );

  // Category inventory breakdown for Night Audit
  const categoryInventory = (() => {
    const map = new Map<string, { category: string; total: number; occupied: number; available: number; dirty: number; blocked: number }>();
    state.rooms.forEach((r) => {
      const cat = r.category || 'Standard';
      const cur = map.get(cat) || { category: cat, total: 0, occupied: 0, available: 0, dirty: 0, blocked: 0 };
      cur.total += 1;
      if (r.status === 'Occupied') cur.occupied += 1;
      else if (r.status === 'Dirty') cur.dirty += 1;
      else if (r.status === 'Blocked' || r.status === 'Out of Service') cur.blocked += 1;
      else cur.available += 1;
      map.set(cat, cur);
    });
    return Array.from(map.values());
  })();

  return {
    todayIst: getTodayIst(),
    billSettings,
    enrichedBookings,
    allPayments,
    filteredPayments,
    dailySalesRecords,
    salesTotals,
    dailyCollectionSheet,
    rangeBookings,
    advanceBookings,
    expectedArrivals,
    scheduledDepartures,
    inhouseBookings,
    checkedOutBookings,
    cancelledOrNoShow,
    advanceCollections,
    pendingDuesBookings,
    pendingHousekeeping,
    filteredWaterLogs,
    gstRegisterRows,
    creditNotesInRange,
    otaChannelRows,
    tariffDeviations,
    foodDeviations,
    gstExcludedKots,
    categoryInventory,
  };
}

/**
 * Generates clean printable A4 HTML for any of the 17 reports (for mobilePrint PDF/Print/Share).
 */
export function buildReportPrintHtml(params: {
  hotelName: string;
  hotelAddress?: string;
  hotelGst?: string;
  reportTitle: string;
  fromDate: string;
  toDate: string;
  kpis: Array<{ label: string; value: string }>;
  headers: string[];
  rows: string[][];
  footerNote?: string;
}): string {
  const esc = (s: string) =>
    String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>${esc(params.reportTitle)}</title>
<style>
  @page { size: A4 landscape; margin: 12mm; }
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; color: #17120F; margin: 0; font-size: 11px; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #C49A3A; padding-bottom: 10px; margin-bottom: 12px; }
  .hotel { font-size: 18px; font-weight: 800; color: #17120F; }
  .sub { font-size: 11px; color: #57534E; margin-top: 2px; }
  .title { font-size: 14px; font-weight: 800; color: #8A6518; text-align: right; }
  .kpis { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
  .kpi { flex: 1; min-width: 120px; border: 1px solid #E8DEC8; background: #FAF7F0; border-radius: 8px; padding: 8px 10px; }
  .kpi-l { font-size: 9px; text-transform: uppercase; color: #78716C; font-weight: 700; }
  .kpi-v { font-size: 14px; font-weight: 800; color: #17120F; margin-top: 3px; }
  table { width: 100%; border-collapse: collapse; margin-top: 6px; }
  th { background: #17120F; color: #F5D88A; font-size: 10px; text-transform: uppercase; padding: 7px 6px; text-align: left; }
  td { border-bottom: 1px solid #E7E5E4; padding: 6px; font-size: 10.5px; }
  tr:nth-child(even) td { background: #FAFAF9; }
  .footer { margin-top: 14px; font-size: 10px; color: #78716C; display: flex; justify-content: space-between; border-top: 1px solid #E7E5E4; padding-top: 8px; }
</style>
</head>
<body>
  <div class="header">
    <div>
      <div class="hotel">${esc(params.hotelName)}</div>
      ${params.hotelAddress ? `<div class="sub">${esc(params.hotelAddress)}</div>` : ''}
      ${params.hotelGst ? `<div class="sub">GSTIN: ${esc(params.hotelGst)}</div>` : ''}
    </div>
    <div>
      <div class="title">${esc(params.reportTitle)}</div>
      <div class="sub" style="text-align:right">Period: ${esc(formatDdmmyyyy(params.fromDate))} to ${esc(formatDdmmyyyy(params.toDate))}</div>
    </div>
  </div>
  <div class="kpis">
    ${params.kpis
      .map((k) => `<div class="kpi"><div class="kpi-l">${esc(k.label)}</div><div class="kpi-v">${esc(k.value)}</div></div>`)
      .join('')}
  </div>
  <table>
    <thead>
      <tr>${params.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>
    </thead>
    <tbody>
      ${
        params.rows.length === 0
          ? `<tr><td colspan="${params.headers.length}" style="text-align:center;padding:18px;color:#78716C;">No records found for this period.</td></tr>`
          : params.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')
      }
    </tbody>
  </table>
  <div class="footer">
    <span>Generated by DirectStay Admin Mobile • IST ${esc(formatDdmmyyyy(getTodayIst()))}</span>
    <span>${esc(params.footerNote || '')}</span>
  </div>
</body>
</html>`;
}

export function buildReportCsv(headers: string[], rows: string[][]): string {
  const escCsv = (val: string) => {
    const s = String(val ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.map(escCsv).join(','), ...rows.map((r) => r.map(escCsv).join(','))].join('\n');
}

export { formatMoney };
