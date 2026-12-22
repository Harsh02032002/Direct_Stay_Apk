// Night-wise room tariff of one stay and the hotel's late check-out fee.
// Same rules as /admin (packages/shared/src/billing/stayTariff.ts and folioCollector.ts in directstay-v2):
// the server decides the bill; these helpers only show the desk what the server will charge.

type AnyRec = Record<string, any>;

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


const YMD = /^\d{4}-\d{2}-\d{2}$/;
const money = (v: number) => Math.round(v * 100) / 100;

export function addDaysYmd(ymd: string, days: number): string {
  const d = new Date(String(ymd).slice(0, 10) + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return String(ymd || '').slice(0, 10);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetweenYmd(from: string, to: string): number {
  const a = new Date(String(from).slice(0, 10) + 'T00:00:00Z').getTime();
  const b = new Date(String(to).slice(0, 10) + 'T00:00:00Z').getTime();
  return Math.round((b - a) / 86400000);
}

export interface NightRow {
  /** The night's date (the guest sleeps the night of this date). */
  date: string;
  rate: number;
}

export interface StayNightSchedule {
  /** First night (arrivals before 6 AM belong to the previous date's night). */
  firstNight: string;
  nights: number;
  baseRate: number;
  rows: NightRow[];
}

/** One row per billed night of a check-in, with the rate that night is billed at. */
export function stayNightSchedule(checkin: AnyRec | null | undefined, booking?: AnyRec | null): StayNightSchedule {
  const c = checkin || {};
  const b = booking || null;
  const checkIn = String(c.checkInDate || b?.checkInDate || '').slice(0, 10);
  const checkOut = String(c.checkOutDate || b?.checkOutDate || '').slice(0, 10);
  const clock = String(c.arrivalTime || c.checkInTime || b?.arrivalTime || b?.checkInTime || '');
  const firstNight = nightAuditCheckInDate(checkIn, clock);
  const nights = billableNightsOverrideOf(c, b) || stayNights(checkIn, checkOut, c.nights ?? b?.nights, clock);
  const baseRate = Math.max(0, Number(c.roomRate) || 0);
  const changes = nightRatesOf(c);
  const rows: NightRow[] = [];
  if (!YMD.test(firstNight)) return { firstNight, nights, baseRate, rows };
  for (let i = 0; i < nights; i++) {
    const date = addDaysYmd(firstNight, i);
    let rate = baseRate;
    for (const ch of changes) if (ch.from <= date) rate = ch.rate;
    rows.push({ date, rate: money(rate) });
  }
  return { firstNight, nights, baseRate, rows };
}

/** The `nightRates` change list that bills `rows` when the stay's agreed rate is `baseRate`. */
export function nightRatesFromRows(baseRate: number, rows: NightRow[]): NightRate[] {
  const out: NightRate[] = [];
  let prev = money(Math.max(0, Number(baseRate) || 0));
  for (const r of [...rows].sort((a, b) => a.date.localeCompare(b.date))) {
    const rate = money(Math.max(0, Number(r.rate) || 0));
    if (rate !== prev) out.push({ from: r.date, rate });
    prev = rate;
  }
  return out;
}

export type LateCheckOutMode = 'hourly' | 'fixed' | 'percent';

export interface LateCheckOutPolicy {
  enabled: boolean;
  mode: LateCheckOutMode;
  /** ₹ per started hour after the standard check-out time (mode "hourly"). */
  hourlyRate: number;
  /** Flat ₹ amount (mode "fixed"). */
  fixedRate: number;
  /** % of the last night's room rate (mode "percent"). */
  percentOfRate: number;
  /** Standard check-out time in minutes after midnight. */
  standardMinutes: number;
  standardLabel: string;
}

const DEFAULT_CHECKOUT_MINUTES = 11 * 60;

export function lateCheckOutPolicyOf(hotel: AnyRec | null | undefined): LateCheckOutPolicy {
  const h = hotel || {};
  const rawMode = String(h.lateCheckOutType || '').toLowerCase();
  const mode: LateCheckOutMode = rawMode === 'fixed' ? 'fixed' : rawMode === 'percent' ? 'percent' : 'hourly';
  const standardMinutes = checkInMinutesOfDay(String(h.checkOutTime || '')) ?? DEFAULT_CHECKOUT_MINUTES;
  return {
    enabled: h.lateCheckOutEnabled === true,
    mode,
    hourlyRate: Math.max(0, Number(h.lateCheckOutHourlyRate) || 0),
    fixedRate: Math.max(0, Number(h.lateCheckOutFixedRate) || 0),
    percentOfRate: Math.min(100, Math.max(0, Number(h.lateCheckOutPercent) || 0)),
    standardMinutes,
    standardLabel: minutesToClockLabel(standardMinutes),
  };
}

export function minutesToClockLabel(mins: number): string {
  const h24 = Math.floor(mins / 60) % 24;
  const m = mins % 60;
  const ap = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ap}`;
}

export interface LateCheckOutQuote {
  /** Minutes after the standard check-out time (0 when on time). */
  minutesLate: number;
  /** Started hours after the standard check-out time. */
  hoursLate: number;
  /** Fee from the hotel's policy; 0 when the policy is off or the guest is not late. */
  policyFee: number;
  actualLabel: string;
}

/** The policy fee for leaving at `actualTime` ("16:00", "4:00 PM"), given the last night's room rate. */
export function quoteLateCheckOut(policy: LateCheckOutPolicy, actualTime: string, lastNightRate: number): LateCheckOutQuote {
  const actual = checkInMinutesOfDay(actualTime);
  const minutesLate = actual === null ? 0 : Math.max(0, actual - policy.standardMinutes);
  const hoursLate = Math.ceil(minutesLate / 60);
  let policyFee = 0;
  if (policy.enabled && minutesLate > 0) {
    if (policy.mode === 'hourly') policyFee = hoursLate * policy.hourlyRate;
    else if (policy.mode === 'fixed') policyFee = policy.fixedRate;
    else policyFee = (Math.max(0, Number(lastNightRate) || 0) * policy.percentOfRate) / 100;
  }
  return {
    minutesLate,
    hoursLate,
    policyFee: money(policyFee),
    actualLabel: actual === null ? '' : minutesToClockLabel(actual),
  };
}

/** Roles that may change an agreed night rate or override the late check-out policy fee. */
export function canOverrideTariff(role: unknown): boolean {
  const r = String(role || '').toLowerCase();
  return r === 'gm' || ['admin', 'owner', 'manager'].some((x) => r.includes(x));
}
