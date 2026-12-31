// Same rules as the mobile app (direct_stay_apk src/utils/functionMenu.ts). Keep the two in step.
/**
 * Function / Banquet Menu module: the hotel's banquet menu (categories and items), per-plate packages
 * with item limits, the function details saved on a hall booking, minimum-guarantee billing, and the
 * printed Function Prospectus and Kitchen Sheet.
 *
 * Only hotels switched ON by SuperAdmin (`functionMenuEnabled`) see this module. The menu, packages
 * and terms live on the hotel's own record; a function booking is a hall booking in
 * posAdvanceBookings with the extra fields below.
 */
import { hotelToPrintHotel } from './stayBilling';
import { hallBookingBill } from './hallOnly';
import { hallRentFor, slotHours, type BanquetHall, type BanquetSlot, SLOT_LABEL } from './banquet';

type AnyRec = Record<string, any>;

export type FunctionDiet = 'veg' | 'nonveg' | 'any';

export interface FunctionMenuItem {
  id: string;
  name: string;
  active: boolean;
}

export interface FunctionMenuCategory {
  id: string;
  name: string;
  diet: FunctionDiet;
  /** Served free with every plate (papad, chutney...). Not counted against package limits. */
  complimentary?: boolean;
  items: FunctionMenuItem[];
}

export interface FunctionPackage {
  id: string;
  name: string;
  menuType: 'Veg' | 'Non-Veg';
  ratePerPlate: number;
  /** categoryId -> how many items the guest may pick from that category (0 / missing = no limit). */
  limits: Record<string, number>;
  active: boolean;
  notes?: string;
}

export interface SelectedMenuItem {
  name: string;
  /** e.g. "2 pc" */
  note?: string;
}

export interface SelectedMenuCategory {
  categoryId: string;
  categoryName: string;
  items: SelectedMenuItem[];
}

/** One more hall used by the same function (e.g. ceremony in one hall, dinner in another). */
export interface ExtraHallUse {
  hallId: string;
  hallName: string;
  purpose: string;
  startTime: string;
  endTime: string;
  rent: number;
}

export const MEAL_TYPES = ['Breakfast', 'Lunch', 'Hi-Tea', 'Dinner', 'Lunch + Dinner'];
export const MENU_TYPES = ['Veg', 'Non-Veg', 'Veg + Non-Veg'];
export const DEFAULT_ADVANCE_PERCENT = 50;

const slug = (s: string) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'x';

const cat = (name: string, diet: FunctionDiet, items: string[], complimentary = false): FunctionMenuCategory => ({
  id: `fmc-${slug(name)}`,
  name,
  diet,
  complimentary: complimentary || undefined,
  items: items.map((n) => ({ id: `fmi-${slug(name)}-${slug(n)}`, name: n, active: true })),
});

/** Starter menu every hotel gets until it saves its own (common Indian banquet dishes). */
export const DEFAULT_FUNCTION_MENU: FunctionMenuCategory[] = [
  cat('Snacks', 'veg', ['Golgappa', 'Potato Honey Chilli', 'Paneer Chilli', 'Veg Noodles', 'Veg Manchurian', 'Tikki Chat', 'Litti Chokha', 'Pao Bhaji', 'Veg Crispy', 'Paneer / Veg / Onion Pakoda', 'Cold Drinks']),
  cat('Moving Snacks', 'veg', ['Cheese / Paneer / Veg Ball', 'Mini Gulab Jamun']),
  cat('Salad', 'veg', ['Green Salad', 'Potato Salad', 'Hara Moong ka Chat', 'Bean Sprout Salad', 'Vinegar Salad', 'Aloo Chat', 'Papdi Chat']),
  cat('Soup', 'veg', ['Cream of Tomato Soup', 'Veg Sweet Corn Soup', 'Veg Clear Soup', 'Veg Manchow Soup', 'Cream of Mushroom Soup', 'Veg Hot-N-Sour Soup']),
  cat('Vegetarian (Paneer / Mushroom)', 'veg', ['Mutter Paneer', 'Palak Paneer', 'Kadhai Paneer', 'Paneer Makhani', 'Paneer Do Pyaza', 'Shahi Paneer', 'Paneer Pasanda', 'Afgani Paneer']),
  cat('Vegetarian (Green Veg)', 'veg', ['Mix Veg', 'Aloo Gobi / Patal / Kathal', 'Aloo Jeera', 'Veg Jhalfrezi', 'Veg Manchurian (Gravy)', 'Bhindi Masala', 'Aloo Dum Kashmiri', 'Baigan Bhaja', 'Gatta Curry', 'Baigan Bharta', 'Kaddu Chana', 'Garlic Curry']),
  cat('Dal', 'veg', ['Dal Fry', 'Dal Tadka', 'Dal Makhani', 'Dal Panchmel', 'Hariyali Dal', 'Rajma Masala', 'Punjabi Dal Tadka']),
  cat('Curd', 'veg', ['Bundi Raita', 'Cucumber Raita', 'Mixed Raita', 'Kaddu Raita', 'Dahi Vada']),
  cat('Rice', 'veg', ['Plain Rice', 'Zeera Rice', 'Veg Pulao', 'Peas Pulao', 'Veg Navratan Pulao', 'Veg Biryani', 'Kashmiri Pulao']),
  cat('Chapati', 'veg', ['Plain Puri / Palak Puri', 'Lachha Paratha', 'Missi Roti', 'Tandoori Naan / Roti']),
  cat('Dessert', 'veg', ['Hot Gulab Jamun', 'Rasgulla', 'Moong Dal Halwa', 'Gajar Halwa', 'Ice-Cream', 'Rasmalai']),
  cat('Non-Vegetarian (Chicken / Mutton)', 'nonveg', ['Chicken Curry / Masala', 'Chicken Do Pyaza / Kadhai Chicken', 'Chicken Kali Mirch', 'Chicken Butter Masala', 'Mutton Curry / Masala', 'Chicken Changezi / Afgani', 'Chicken / Mutton Rogan Josh']),
  cat('Non-Vegetarian (Fish)', 'nonveg', ['Fried Fish', 'Fish Bengali', 'Fish Curry']),
  cat('Complimentary', 'any', ['Papad', 'Chutney', 'Achar', 'Tea / Coffee'], true),
];

/** Terms printed on the Function Prospectus until the hotel writes its own. `{advance}` = advance percent. */
export const DEFAULT_FUNCTION_TERMS: string[] = [
  '{advance}% of the total estimated bill is to be paid as advance at the time of booking. The advance is non-refundable.',
  'The minimum guaranteed amount is to be paid 15 days before the function. The balance is to be paid on the day of the function by cash, card or UPI.',
  'Pandal, stage, decoration, sound, special lighting and other decoration are charged extra.',
  'Guests are responsible for their own valuables.',
  'Vehicles parked outside the hotel campus are at the owner’s risk.',
  'Alcohol, crackers, explosives and fire arms are not allowed in the hotel.',
  'Sharing of plates is not allowed. It is chargeable.',
];

const r2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const pos = (v: any) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** True when SuperAdmin has switched the Function / Banquet Menu module ON for this hotel. */
export function functionModuleEnabled(hotel: AnyRec | null | undefined): boolean {
  return Boolean(hotel && hotel.functionMenuEnabled === true);
}

export function normalizeFunctionMenu(raw: any): FunctionMenuCategory[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw
    .filter((c) => c && String(c.name || '').trim())
    .map((c, ci) => {
      let id = String(c.id || `fmc-${slug(c.name)}`);
      if (seen.has(id)) id = `${id}-${ci}`;
      seen.add(id);
      const itemIds = new Set<string>();
      return {
        id,
        name: String(c.name).trim(),
        diet: (['veg', 'nonveg', 'any'].includes(c.diet) ? c.diet : 'veg') as FunctionDiet,
        complimentary: c.complimentary ? true : undefined,
        items: (Array.isArray(c.items) ? c.items : [])
          .filter((it: any) => it && String(it.name || '').trim())
          .map((it: any, ii: number) => {
            let iid = String(it.id || `fmi-${slug(c.name)}-${slug(it.name)}`);
            if (itemIds.has(iid)) iid = `${iid}-${ii}`;
            itemIds.add(iid);
            return { id: iid, name: String(it.name).trim(), active: it.active !== false };
          }),
      };
    });
}

/** The hotel's banquet menu; the starter menu until the hotel saves its own. */
export function hotelFunctionMenu(hotel: AnyRec | null | undefined): FunctionMenuCategory[] {
  const saved = normalizeFunctionMenu(hotel?.functionMenu);
  return Array.isArray(hotel?.functionMenu) ? saved : normalizeFunctionMenu(DEFAULT_FUNCTION_MENU);
}

export function normalizeFunctionPackage(p: any): FunctionPackage {
  const limits: Record<string, number> = {};
  if (p && p.limits && typeof p.limits === 'object') {
    for (const [k, v] of Object.entries(p.limits)) {
      const n = Math.max(0, Math.round(Number(v) || 0));
      if (n > 0) limits[String(k)] = n;
    }
  }
  return {
    id: String(p?.id || `FPKG-${Date.now()}`),
    name: String(p?.name || '').trim(),
    menuType: p?.menuType === 'Non-Veg' ? 'Non-Veg' : 'Veg',
    ratePerPlate: pos(p?.ratePerPlate),
    limits,
    active: p?.active !== false,
    notes: p?.notes ? String(p.notes) : undefined,
  };
}

export function hotelFunctionPackages(hotel: AnyRec | null | undefined): FunctionPackage[] {
  return Array.isArray(hotel?.functionPackages) ? hotel!.functionPackages.map(normalizeFunctionPackage).filter((p: FunctionPackage) => p.name) : [];
}

export function hotelAdvancePercent(hotel: AnyRec | null | undefined): number {
  const n = Number(hotel?.functionAdvancePercent);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : DEFAULT_ADVANCE_PERCENT;
}

/** Terms with the advance percent filled in. */
export function hotelFunctionTerms(hotel: AnyRec | null | undefined): string[] {
  const own = Array.isArray(hotel?.functionTerms) ? hotel!.functionTerms.map((t: any) => String(t || '').trim()).filter(Boolean) : null;
  const pct = hotelAdvancePercent(hotel);
  return (own && own.length ? own : DEFAULT_FUNCTION_TERMS).map((t: string) => t.replace(/\{advance\}/g, String(pct)));
}

/** Items picked per category, in menu order, with categories that have nothing picked left out. */
export function buildSelectedMenu(
  menu: FunctionMenuCategory[],
  picked: Record<string, boolean>,
  notes: Record<string, string> = {}
): SelectedMenuCategory[] {
  return menu
    .map((c) => ({
      categoryId: c.id,
      categoryName: c.name,
      items: c.items
        .filter((it) => picked[it.id])
        .map((it) => {
          const note = String(notes[it.id] || '').trim();
          return note ? { name: it.name, note } : { name: it.name };
        }),
    }))
    .filter((c) => c.items.length > 0);
}

export function selectedItemCount(selected: SelectedMenuCategory[] | null | undefined): number {
  return (selected || []).reduce((s, c) => s + (c.items || []).length, 0);
}

/** "Snacks: Golgappa, Veg Noodles" per line (saved as the booking's menu text, so older screens show it too). */
export function selectedMenuText(selected: SelectedMenuCategory[] | null | undefined): string {
  return (selected || [])
    .filter((c) => c.items && c.items.length)
    .map((c) => `${c.categoryName}: ${c.items.map((it) => (it.note ? `${it.name} (${it.note})` : it.name)).join(', ')}`)
    .join('\n');
}

/** Warnings when the picked items break the package limits (more than allowed in a category). */
export function packageLimitIssues(pkg: FunctionPackage | null | undefined, menu: FunctionMenuCategory[], selected: SelectedMenuCategory[]): string[] {
  if (!pkg) return [];
  const issues: string[] = [];
  for (const c of menu) {
    if (c.complimentary) continue;
    const limit = pkg.limits[c.id] || 0;
    const count = selected.find((s) => s.categoryId === c.id)?.items.length || 0;
    if (limit > 0 && count > limit) issues.push(`${c.name}: ${count} picked, package allows ${limit}.`);
  }
  if (pkg.menuType === 'Veg') {
    const nonVeg = selected.filter((s) => menu.find((c) => c.id === s.categoryId)?.diet === 'nonveg');
    if (nonVeg.length) issues.push(`${pkg.name} is a Veg package but non-veg items are picked (${nonVeg.map((s) => s.categoryName).join(', ')}).`);
  }
  return issues;
}

/** Plates to charge: guests minus FOC, but never fewer than the minimum guarantee. */
export function chargeablePlates(guests: number, focPax: number, minGuarantee: number): number {
  const actual = Math.max(0, Math.round(pos(guests)) - Math.round(pos(focPax)));
  return Math.max(actual, Math.round(pos(minGuarantee)));
}

/** Suggested advance (e.g. 50% of the total), rounded to the rupee. */
export function suggestedAdvance(total: number, percent: number): number {
  return Math.round((pos(total) * Math.max(0, Math.min(100, Number(percent) || 0))) / 100);
}

/** Rent of one extra hall for the same date, from its own prices (hourly when times are set and it has an hourly rate). */
export function extraHallRent(hall: BanquetHall, slot: BanquetSlot, start: string, end: string): number {
  const hours = slotHours(start, end);
  if (hours > 0 && hall.hourlyRent > 0) return hallRentFor(hall, 'hourly', hours);
  return hallRentFor(hall, slot === 'hourly' ? 'half' : slot, hours) || hall.fullDayRent;
}

/**
 * Final bill after the function, with the guest count that actually came. Plates are still at least the
 * minimum guarantee. Payments already received stay; the balance is worked out again.
 */
export function finalizeFunctionGuestCount(booking: AnyRec, actualGuests: number, nowIso: string, by: string, hotel?: AnyRec | null): AnyRec {
  const actual = Math.max(0, Math.round(pos(actualGuests)));
  const plates = chargeablePlates(actual, pos(booking.focPax), pos(booking.minGuaranteePax));
  const foodAmount = r2(plates * pos(booking.ratePerPax));
  const draft = { ...booking, pax: actual, chargeablePax: plates, foodAmount };
  // Same engine as the hall invoice, so the booking total and the printed invoice match.
  const bill = hallBookingBill(draft, hotel);
  const paid = r2((Array.isArray(booking.payments) ? booking.payments : []).reduce((s: number, p: AnyRec) => s + (Number(p?.amount) || 0), 0));
  const total = r2(bill.grandTotal);
  const balance = r2(Math.max(0, total - paid));
  return {
    ...draft,
    guestsCount: actual,
    actualGuests: actual,
    expectedGuests: booking.expectedGuests ?? booking.pax,
    guestCountFinalizedAt: nowIso,
    guestCountFinalizedBy: by,
    subtotal: r2(bill.subtotal - bill.discount),
    gstAmount: r2(bill.totalTax),
    cgst: r2(bill.cgst),
    sgst: r2(bill.sgst),
    totalAmount: total,
    advanceAmount: paid,
    balanceAmount: balance,
    paymentStatus: balance <= 0 ? 'Paid' : paid > 0 ? 'Partially Paid' : 'Pending',
    updatedAt: nowIso,
  };
}

// ------------------------------------------------------------------ printing

const esc = (s: any) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const inr = (n: any) => `₹${r2(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
const ddmmyyyy = (ymd: any) => {
  const s = String(ymd || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : s;
};
const time12 = (t: any) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || ''));
  if (!m) return String(t || '');
  const h = Number(m[1]);
  return `${String(((h + 11) % 12) + 1).padStart(2, '0')}:${m[2]} ${h < 12 ? 'AM' : 'PM'}`;
};

function functionTimeText(b: AnyRec): string {
  if (b.slot === 'full' || !b.startTime || b.startTime === '00:00') return SLOT_LABEL[(b.slot as BanquetSlot) || 'full'] || 'Full Day';
  return `${time12(b.startTime)} to ${time12(b.endTime)}`;
}

/** Halls used by the function with their purpose, e.g. "Engagement – New Hall (04:00 PM to 07:00 PM)". */
export function functionHallLines(b: AnyRec): string[] {
  const main = `${b.mainHallPurpose ? `${b.mainHallPurpose} – ` : ''}${b.hallName || ''} (${functionTimeText(b)})`;
  const extra = (Array.isArray(b.extraHalls) ? b.extraHalls : []).map(
    (x: AnyRec) => `${x.purpose ? `${x.purpose} – ` : ''}${x.hallName}${x.startTime ? ` (${time12(x.startTime)} to ${time12(x.endTime)})` : ''}`
  );
  return [main, ...extra];
}

const PRINT_CSS = `
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #111827; font-size: 12px; margin: 0; }
  .hdr { display: flex; align-items: center; gap: 14px; border: 2px solid #1f2937; padding: 10px 14px; }
  .hdr img { max-height: 64px; max-width: 120px; object-fit: contain; }
  .hdr .nm { font-size: 22px; font-weight: 800; letter-spacing: 1px; text-transform: uppercase; }
  .hdr .sub { font-size: 11px; color: #374151; margin-top: 2px; }
  .contact { margin: 8px 0 4px; font-size: 11.5px; line-height: 1.5; }
  h1 { text-align: center; font-size: 20px; letter-spacing: 1px; margin: 10px 0 8px; text-decoration: underline; }
  table.kv { width: 100%; border-collapse: collapse; }
  table.kv td { padding: 5px 6px; vertical-align: top; border-bottom: 1px dotted #9ca3af; }
  table.kv td.k { font-weight: 700; width: 22%; white-space: nowrap; }
  .menu { columns: 2; column-gap: 18px; margin-top: 4px; }
  .mc { break-inside: avoid; margin: 0 0 8px; border: 1px solid #d1d5db; border-radius: 6px; padding: 6px 8px; }
  .mc b { display: block; font-size: 11px; text-transform: uppercase; letter-spacing: .5px; color: #374151; margin-bottom: 3px; }
  .mc div { padding: 1px 0; }
  .mc div:before { content: '\\2713  '; font-weight: 800; color: #065f46; }
  .sec { font-weight: 800; font-size: 13px; margin: 12px 0 4px; border-bottom: 1.5px solid #1f2937; padding-bottom: 2px; }
  ol { margin: 4px 0 0 18px; padding: 0; } ol li { margin: 2px 0; line-height: 1.45; }
  .sign { display: flex; justify-content: space-between; margin-top: 42px; font-weight: 700; }
  .sign div { border-top: 1px solid #111; padding-top: 4px; min-width: 180px; text-align: center; }
  .bill td { padding: 3px 6px; } .bill td.r { text-align: right; } .bill tr.t td { font-weight: 800; border-top: 1px solid #111; }
  .note { font-size: 11px; color: #4b5563; }
`;

function headerHtml(hotel: AnyRec | null | undefined): string {
  const h = hotelToPrintHotel(hotel);
  const lines = [
    h.address ? `<b>Address:</b> ${esc(h.address)}` : '',
    h.phone ? `<b>Phone:</b> ${esc(h.phone)}` : '',
    h.email ? `<b>Email:</b> ${esc(h.email)}` : '',
    h.website ? `<b>Website:</b> ${esc(h.website)}` : '',
    h.gstNumber ? `<b>GSTIN:</b> ${esc(h.gstNumber)}` : '',
  ].filter(Boolean);
  return `<div class="hdr">${h.logoUrl ? `<img src="${esc(h.logoUrl)}" alt="">` : ''}<div><div class="nm">${esc(h.name)}</div>${
    (h as any).tagline ? `<div class="sub">${esc((h as any).tagline)}</div>` : ''
  }</div></div><div class="contact">${lines.join('<br>')}</div>`;
}

function menuHtml(selected: SelectedMenuCategory[]): string {
  if (!selected.length) return '<div class="note">No menu items selected yet.</div>';
  return `<div class="menu">${selected
    .map((c) => `<div class="mc"><b>${esc(c.categoryName)}</b>${c.items.map((it) => `<div>${esc(it.name)}${it.note ? ` – ${esc(it.note)}` : ''}</div>`).join('')}</div>`)
    .join('')}</div>`;
}

export function bookingSelectedMenu(b: AnyRec): SelectedMenuCategory[] {
  return Array.isArray(b?.selectedMenu)
    ? b.selectedMenu
        .filter((c: AnyRec) => c && Array.isArray(c.items) && c.items.length)
        .map((c: AnyRec) => ({
          categoryId: String(c.categoryId || ''),
          categoryName: String(c.categoryName || ''),
          items: c.items.map((it: AnyRec) => ({ name: String(it?.name || ''), note: it?.note ? String(it.note) : undefined })),
        }))
    : [];
}

/** The signed Function Prospectus (A4): hotel header, function details, picked menu, bill, terms, signatures. */
export function renderFunctionProspectusHtml(input: { hotel: AnyRec | null | undefined; booking: AnyRec }): string {
  const b = input.booking || {};
  const menu = bookingSelectedMenu(b);
  const terms = hotelFunctionTerms(input.hotel);
  const plates = Number(b.chargeablePax) || chargeablePlates(b.pax, b.focPax, b.minGuaranteePax);
  const rows: Array<[string, string]> = [
    ['Name', esc(b.guestOrGroupName || b.guestName || '')],
    ['Address', esc(b.guestAddress || '')],
    ['Contact', esc(b.mobile || b.phone || '')],
    ['Company / GSTIN', esc([b.companyName, b.gstNumber].filter(Boolean).join(' / '))],
    ['Booking No.', esc(b.bookingNumber || '')],
    ['Date of Booking', ddmmyyyy(b.bookingDate)],
    ['Date of Function', ddmmyyyy(b.eventDate) + (b.eventEndDate && b.eventEndDate !== b.eventDate ? ` to ${ddmmyyyy(b.eventEndDate)}` : '')],
    ['Nature of Function', esc([b.eventType, b.eventName].filter(Boolean).join(' – '))],
    ['Type of Meal', esc(b.mealType || '')],
    ['Type of Menu', esc([b.menuType, b.packageName ? `Package: ${b.packageName}` : ''].filter(Boolean).join(' · '))],
    ['Expected Guests', `${Number(b.pax) || 0}${b.focPax ? ` (${b.focPax} FOC)` : ''}`],
    ['Minimum Guarantee', b.minGuaranteePax ? `${b.minGuaranteePax} Pax` : '-'],
    ['Rate', `${inr(b.ratePerPax)} per plate${Number(b.gstRate) > 0 ? ` + GST ${b.gstRate}%` : ''}`],
    ['Hall / Time', functionHallLines(b).map(esc).join('<br>')],
    ['Advance', `${inr(b.advanceAmount)}${Number(b.balanceAmount) > 0 ? ` &nbsp;·&nbsp; Balance ${inr(b.balanceAmount)}` : ''}`],
    ['Remarks', esc(b.eventRemarks || '').replace(/\n/g, '<br>')],
  ];
  const billRows: Array<[string, string]> = [
    [`Hall rent${b.hallRentIncluded ? ' (included in plate rate)' : ''}`, inr(b.hallRent)],
    [`Food: ${plates} plates × ${inr(b.ratePerPax)}${b.minGuaranteePax && plates > Math.max(0, (Number(b.pax) || 0) - (Number(b.focPax) || 0)) ? ' (minimum guarantee)' : ''}`, inr(b.foodAmount)],
    ...((Array.isArray(b.extraCharges) ? b.extraCharges : []).map((x: AnyRec) => [esc(x.description), inr(x.amount)]) as Array<[string, string]>),
    ...(Number(b.discount) > 0 ? ([['Discount', `− ${inr(b.discount)}`]] as Array<[string, string]>) : []),
    ...(Number(b.gstAmount) > 0 ? ([[`GST (${b.gstRate}%)`, inr(b.gstAmount)]] as Array<[string, string]>) : []),
  ];
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Function Prospectus ${esc(b.bookingNumber || '')}</title><style>${PRINT_CSS}</style></head><body>
${headerHtml(input.hotel)}
<h1>FUNCTION PROSPECTUS</h1>
<table class="kv">${rows.map(([k, v]) => `<tr><td class="k">${k}:</td><td>${v || '&nbsp;'}</td></tr>`).join('')}</table>
<div class="sec">Menu Selected (${selectedItemCount(menu)} items)</div>
${menuHtml(menu)}
<div class="sec">Estimated Bill</div>
<table class="bill" style="width:60%">${billRows.map(([k, v]) => `<tr><td>${k}</td><td class="r">${v}</td></tr>`).join('')}<tr class="t"><td>Estimated Total</td><td class="r">${inr(b.totalAmount)}</td></tr></table>
<div class="sec">Terms and Conditions</div>
<ol>${terms.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>
<div class="sign"><div>Guest Signature</div><div>Hotel Representative</div></div>
</body></html>`;
}

/** Kitchen sheet: what to cook, for how many, when and where. No prices. */
export function renderKitchenSheetHtml(input: { hotel: AnyRec | null | undefined; booking: AnyRec }): string {
  const b = input.booking || {};
  const menu = bookingSelectedMenu(b);
  const plates = Math.max(Number(b.pax) || 0, Number(b.minGuaranteePax) || 0);
  const h = hotelToPrintHotel(input.hotel);
  const rows: Array<[string, string]> = [
    ['Booking No.', esc(b.bookingNumber || '')],
    ['Function', esc([b.eventType, b.eventName].filter(Boolean).join(' – '))],
    ['Date', ddmmyyyy(b.eventDate)],
    ['Hall / Time', functionHallLines(b).map(esc).join('<br>')],
    ['Meal', esc([b.mealType, b.menuType].filter(Boolean).join(' · '))],
    ['Plates to prepare', `<b style="font-size:15px">${plates}</b>${b.minGuaranteePax ? ` (expected ${Number(b.pax) || 0}, guarantee ${b.minGuaranteePax})` : ''}`],
    ['Host', esc([b.guestOrGroupName, b.mobile].filter(Boolean).join(' · '))],
    ['Remarks', esc(b.eventRemarks || '').replace(/\n/g, '<br>')],
  ];
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Kitchen Sheet ${esc(b.bookingNumber || '')}</title><style>${PRINT_CSS}</style></head><body>
<div style="display:flex;justify-content:space-between;align-items:baseline;border-bottom:2px solid #111;padding-bottom:4px"><div style="font-size:18px;font-weight:800">${esc(h.name)}</div><div style="font-weight:800;font-size:16px">KITCHEN SHEET</div></div>
<table class="kv" style="margin-top:8px">${rows.map(([k, v]) => `<tr><td class="k">${k}:</td><td>${v || '&nbsp;'}</td></tr>`).join('')}</table>
<div class="sec">Menu (${selectedItemCount(menu)} items)</div>
${menuHtml(menu)}
<div class="sign"><div>Prepared by (Chef)</div><div>Checked by</div></div>
</body></html>`;
}
