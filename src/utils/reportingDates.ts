/**
 * DirectStay IST (Asia/Kolkata, UTC+05:30) Reporting Date Utilities.
 * Ported 1:1 from Web /admin `@directstay/shared/dates/reportingDates` so
 * Dashboard, POS, and Reports never drift to UTC between 00:00 and 05:30 IST.
 */

export const IST_TIMEZONE = 'Asia/Kolkata';
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export interface IstDateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  ymd: string; // YYYY-MM-DD
  hhmm: string; // HH:mm
}

export function getIstDateParts(input: Date = new Date()): IstDateParts {
  // Deterministic UTC+5:30 arithmetic (safe on Hermes/Android/iOS/Web without Intl timezone gaps)
  const ms = input.getTime() + IST_OFFSET_MS;
  const shifted = new Date(ms);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const ymd = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const hhmm = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  return { year, month, day, ymd, hhmm };
}

export function getTodayIst(now: Date = new Date()): string {
  return getIstDateParts(now).ymd;
}

export function getIstNowTime(now: Date = new Date()): string {
  return getIstDateParts(now).hhmm;
}

export function getIstTimestamp(now: Date = new Date()): string {
  const parts = getIstDateParts(now);
  return `${parts.ymd} ${parts.hhmm}`;
}

export function addDaysIst(ymd: string, deltaDays: number): string {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return getTodayIst();
  const utcMs = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays);
  const d = new Date(utcMs);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

export function getYesterdayIst(now: Date = new Date()): string {
  return addDaysIst(getTodayIst(now), -1);
}

export function getTomorrowIst(now: Date = new Date()): string {
  return addDaysIst(getTodayIst(now), 1);
}

export function normalizeDateYmd(raw?: unknown): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  // Convert explicit UTC ISO timestamps (ending in Z or offset) to IST YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const dt = new Date(s);
    if (!Number.isNaN(dt.getTime())) return getIstDateParts(dt).ymd;
  }
  const typoYmd = s.match(/^(\d{4})-(\d{1,3})-(\d{1,3})(?:$|[T ])/);
  if (typoYmd) {
    const y = Number(typoYmd[1]);
    const m = Number(typoYmd[2]);
    const d = Number(typoYmd[3]);
    if (y >= 2000 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }
  if (/^\d{4}-\d{2}-\d{2}[T ]/.test(s)) return s.slice(0, 10);
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }
  const dt = new Date(s);
  if (!Number.isNaN(dt.getTime())) return getIstDateParts(dt).ymd;
  return s.slice(0, 10);
}

export function formatDdmmyyyy(ymd?: string | null): string {
  const clean = normalizeDateYmd(ymd);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return String(ymd || '--');
  const [y, m, d] = clean.split('-');
  return `${d}/${m}/${y}`;
}

export function formatReadableDate(ymd?: string | null): string {
  const clean = normalizeDateYmd(ymd);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return String(ymd || '--');
  const [y, m, d] = clean.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(d).padStart(2, '0')} ${months[m - 1] || ''} ${y}`;
}

export function formatDashboardHeaderDate(selectedIso: string, todayIso: string = getTodayIst()): string {
  const clean = normalizeDateYmd(selectedIso) || todayIso;
  const [y, m, d] = clean.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const label = `${days[utc.getUTCDay()]}, ${months[m - 1]} ${d}, ${y}`;
  if (clean === todayIso) return `Today • ${label}`;
  if (clean === addDaysIst(todayIso, -1)) return `Yesterday • ${label}`;
  if (clean === addDaysIst(todayIso, 1)) return `Tomorrow • ${label}`;
  return label;
}

export type ReportDatePreset =
  | 'today'
  | 'yesterday'
  | 'last7days'
  | 'thisWeek'
  | 'thisMonth'
  | 'allTime';

export function getPresetDateRange(
  preset: ReportDatePreset,
  now: Date = new Date()
): { from: string; to: string } {
  const today = getTodayIst(now);
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday': {
      const y = addDaysIst(today, -1);
      return { from: y, to: y };
    }
    case 'last7days':
      return { from: addDaysIst(today, -6), to: today };
    case 'thisWeek': {
      const [yr, mo, dy] = today.split('-').map(Number);
      const dow = new Date(Date.UTC(yr, mo - 1, dy)).getUTCDay();
      const offsetToMon = dow === 0 ? -6 : 1 - dow;
      return { from: addDaysIst(today, offsetToMon), to: today };
    }
    case 'thisMonth': {
      const [yr, mo] = today.split('-');
      return { from: `${yr}-${mo}-01`, to: today };
    }
    case 'allTime':
    default:
      return { from: '2020-01-01', to: '2030-12-31' };
  }
}

export function isDateWithinRange(rawDate: unknown, fromDate?: string, toDate?: string): boolean {
  const ymd = normalizeDateYmd(rawDate);
  if (!ymd) return false;
  if (fromDate && ymd < fromDate) return false;
  if (toDate && ymd > toDate) return false;
  return true;
}

export function diffDaysYmd(fromYmd: string, toYmd: string): number {
  const a = normalizeDateYmd(fromYmd);
  const b = normalizeDateYmd(toYmd);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b)) return 1;
  const msA = Date.UTC(Number(a.slice(0, 4)), Number(a.slice(5, 7)) - 1, Number(a.slice(8, 10)));
  const msB = Date.UTC(Number(b.slice(0, 4)), Number(b.slice(5, 7)) - 1, Number(b.slice(8, 10)));
  return Math.round((msB - msA) / 86400000);
}
