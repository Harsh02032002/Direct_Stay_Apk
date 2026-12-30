import AsyncStorage from '@react-native-async-storage/async-storage';
import { AdminSession, Invoice, PmsStateSnapshot } from '../types/pms';
import { unregisterDevicePush } from '../utils/pushNotifications';

// Live DirectStay Production Backend (1:1 same APIs used by https://directstay.online/admin)
export const LIVE_API_BASE_URL = 'https://directstay.online';
const SESSION_STORAGE_KEY = 'directstay_admin_mobile_session_v1';

export async function getStoredAdminSession(): Promise<AdminSession | null> {
  try {
    const raw = await AsyncStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AdminSession;
    if (!parsed?.token || !parsed?.hotelId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function saveAdminSession(session: AdminSession): Promise<void> {
  await AsyncStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
}

export async function clearAdminSession(): Promise<void> {
  await AsyncStorage.removeItem(SESSION_STORAGE_KEY);
}

export function buildAuthHeaders(session: AdminSession, includeJsonContentType = true): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'x-session-token': session.token,
    'x-user-role': session.rawRole || session.role || 'Admin',
    'x-hotel-id': session.hotelId,
    'x-target-hotel-id': session.hotelId,
    'x-user-name': session.username || 'Admin',
  };
  if (includeJsonContentType) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

export interface LoginApiResult {
  ok: boolean;
  session?: AdminSession;
  blockType?: 'Pending' | 'Expired' | 'Suspended' | string;
  blockedHotel?: any;
  error?: string;
}

export async function loginHotelAdminApi(
  usernameInput: string,
  passwordInput: string,
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<LoginApiResult> {
  const cleanUser = usernameInput.trim();
  const cleanPass = passwordInput.trim();
  if (!cleanUser || !cleanPass) {
    return { ok: false, error: 'Please enter both username/email and password.' };
  }

  try {
    const res = await fetch(`${apiBaseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        username: cleanUser,
        password: cleanPass,
        portalMode: 'admin',
      }),
    });

    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      return { ok: false, error: 'Unexpected server response from DirectStay API.' };
    }

    if (res.status === 403 && data?.blockType) {
      return {
        ok: false,
        blockType: data.blockType,
        blockedHotel: data.blockedHotel,
        error: data.error || `Property account is currently ${data.blockType}.`,
      };
    }

    if (!res.ok || !data?.success || !data?.token) {
      return {
        ok: false,
        error: data?.error || 'Invalid Hotel Admin or Staff credentials.',
      };
    }

    if (String(data.role).toLowerCase() === 'superadmin') {
      return {
        ok: false,
        error:
          'Super Admin credentials must use the web Super Admin Hub. Sign in with a Hotel Admin or Staff account.',
      };
    }

    const session: AdminSession = {
      token: data.token,
      role: 'Admin',
      rawRole: data.rawRole || data.role || 'Admin',
      hotelId: data.hotelId || data.hotel?.id || 'hotel-1',
      username: data.username || cleanUser,
      hotel: data.hotel || null,
      staff: data.staff || null,
    };

    await saveAdminSession(session);
    return { ok: true, session };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || 'Network error connecting to https://directstay.online',
    };
  }
}

export async function logoutHotelAdminApi(
  session: AdminSession | null,
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<void> {
  await unregisterDevicePush(session, apiBaseUrl);
  if (session?.token) {
    try {
      await fetch(`${apiBaseUrl}/api/auth/logout`, {
        method: 'POST',
        headers: buildAuthHeaders(session),
      });
    } catch {
      // Ignore network errors during logout
    }
  }
  await clearAdminSession();
}

export async function fetchLiveHotelStateApi(
  session: AdminSession,
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; data?: PmsStateSnapshot; unauthorized?: boolean; error?: string }> {
  try {
    const url = `${apiBaseUrl}/api/db/state?hotelId=${encodeURIComponent(session.hotelId)}&_t=${Date.now()}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: buildAuthHeaders(session, false),
    });

    if (res.status === 401) {
      return { ok: false, unauthorized: true, error: 'Session expired. Please sign in again.' };
    }

    const json = await res.json();
    const raw = json?.data || json || {};
    const hid = session.hotelId;
    const byHotel = <T extends { hotelId?: string }>(arr: any): T[] =>
      Array.isArray(arr)
        ? arr.filter((item) => item && (!item.hotelId || item.hotelId === hid))
        : [];

    const snapshot: PmsStateSnapshot = {
      hotels: Array.isArray(raw.hotels) ? raw.hotels : [],
      rooms: byHotel(raw.rooms),
      bookings: byHotel(raw.bookings),
      checkins: byHotel(raw.checkins),
      invoices: byHotel(raw.invoices),
      posItems: byHotel(raw.posItems),
      posCategories: byHotel(raw.posCategories),
      posTables: byHotel(raw.posTables),
      posOrders: byHotel(raw.posOrders),
      posAdvanceBookings: byHotel(raw.posAdvanceBookings),
      roomBlocks: byHotel(raw.roomBlocks),
      handovers: byHotel(raw.handovers),
      cleaningLogs: byHotel(raw.cleaningLogs),
      laundryOrders: byHotel(raw.laundryOrders),
      lostAndFound: byHotel(raw.lostAndFound || raw.lostAndFoundItems),
      inventoryProducts: byHotel(raw.inventoryProducts),
      inventoryPurchases: byHotel(raw.inventoryPurchases),
      vendors: byHotel(raw.vendors || raw.inventorySuppliers),
      otaChannels: byHotel(raw.otaChannels),
      travelAgents: byHotel(raw.travelAgents),
      expenses: byHotel(raw.expenses),
      pettyCash: byHotel(raw.pettyCash),
      cashBankAccounts: byHotel(raw.cashBankAccounts),
      vouchers: byHotel(raw.vouchers || raw.financeVouchers),
      ownerPayments: byHotel(raw.ownerPayments),
      reimbursements: byHotel(raw.reimbursements),
      dailyClosings: byHotel(raw.dailyClosings),
      waterBottles: byHotel(raw.waterBottles),
      staff: byHotel(raw.staff),
      rolePermissions: byHotel(raw.rolePermissions),
      auditLogs: byHotel(raw.auditLogs),
      notifications: byHotel(raw.notifications),
      packages: Array.isArray(raw.packages) ? raw.packages : [],
      systemWebsite: raw.systemWebsite || null,
    };

    return { ok: true, data: snapshot };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to load live hotel data.' };
  }
}

export async function syncLiveHotelDataApi(
  session: AdminSession,
  partialData: Partial<PmsStateSnapshot> & Record<string, any>,
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{
  ok: boolean;
  error?: string;
  /** Rows the server did not save because their room is already taken for those dates. */
  roomConflicts?: Array<{ recordId: string; guestName?: string; message?: string }>;
}> {
  try {
    const res = await fetch(`${apiBaseUrl}/api/db/sync`, {
      method: 'POST',
      headers: {
        ...buildAuthHeaders(session),
        'x-target-hotel-id': session.hotelId,
      },
      body: JSON.stringify({ data: partialData }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return { ok: false, error: json?.error || `Sync failed (${res.status})` };
    }
    return {
      ok: true,
      ...(Array.isArray(json?.roomConflicts) && json.roomConflicts.length ? { roomConflicts: json.roomConflicts } : {}),
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network sync error' };
  }
}

export async function allocateLiveGrcApi(
  session: AdminSession,
  payload: { checkinId?: string; bookingId?: string; prefix?: string },
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; grcNumber?: string; error?: string }> {
  try {
    const res = await fetch(`${apiBaseUrl}/api/grc/allocate`, {
      method: 'POST',
      headers: {
        ...buildAuthHeaders(session),
        'x-target-hotel-id': session.hotelId,
      },
      body: JSON.stringify({
        hotelId: session.hotelId,
        checkinId: payload.checkinId,
        bookingId: payload.bookingId,
        prefix: payload.prefix || 'GRC',
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok && json?.success && typeof json.grcNumber === 'string' && json.grcNumber.trim()) {
      return { ok: true, grcNumber: json.grcNumber.trim() };
    }
    return { ok: false, error: json?.error || 'Could not allocate atomic GRC number' };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error allocating GRC' };
  }
}

export async function submitRenewalRequestApi(
  session: AdminSession,
  payload: Record<string, any>,
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; renewalRequest?: any; error?: string }> {
  try {
    const res = await fetch(`${apiBaseUrl}/api/hotels/renewal-request`, {
      method: 'POST',
      headers: buildAuthHeaders(session),
      body: JSON.stringify({
        ...payload,
        hotelId: session.hotelId,
        requestedBy: payload.requestedBy || session.username || 'Hotel Admin',
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return { ok: false, error: json?.error || 'Failed to submit renewal payment reference' };
    }
    return { ok: true, renewalRequest: json.renewalRequest };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error submitting renewal' };
  }
}

export async function generateLiveInvoiceApi(
  session: AdminSession,
  payload: Record<string, any>,
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; invoice?: Invoice; error?: string }> {
  try {
    const res = await fetch(`${apiBaseUrl}/api/invoices/generate`, {
      method: 'POST',
      headers: buildAuthHeaders(session),
      body: JSON.stringify({
        ...payload,
        hotelId: session.hotelId,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return {
        ok: false,
        error: json?.error || json?.blockedReason || 'Invoice generation failed',
      };
    }
    return { ok: true, invoice: json.invoice };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error generating invoice' };
  }
}

// =========================================================================
// FORGOT PASSWORD VIA 6-DIGIT EMAIL OTP (SHARED WITH WEB PORTAL)
// =========================================================================

export async function requestForgotPasswordOtpApi(
  identifier: string,
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; maskedEmail?: string; expiresInMinutes?: number; message?: string; error?: string }> {
  const clean = identifier.trim();
  if (!clean) {
    return { ok: false, error: 'Please enter your Login Username.' };
  }
  try {
    const res = await fetch(`${apiBaseUrl}/api/auth/forgot-password/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ username: clean, identifier: clean, portalMode: 'mobile' }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success) {
      const msg =
        json?.error ||
        (res.status === 404
          ? 'Forgot Password API is not deployed on server yet (404). Please update & restart the live VPS server.'
          : `Could not send OTP (${res.status})`);
      return { ok: false, error: msg };
    }
    return {
      ok: true,
      maskedEmail: json.maskedEmail,
      expiresInMinutes: json.expiresInMinutes,
      message: json.message,
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error requesting password reset OTP' };
  }
}

export async function verifyForgotPasswordOtpApi(
  identifier: string,
  otp: string,
  newPassword: string,
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; message?: string; error?: string }> {
  try {
    const res = await fetch(`${apiBaseUrl}/api/auth/forgot-password/verify-reset`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        identifier: identifier.trim(),
        otp: otp.trim(),
        newPassword: newPassword.trim(),
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success) {
      return { ok: false, error: json?.error || `Password reset failed (${res.status})` };
    }
    return { ok: true, message: json.message };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error verifying OTP' };
  }
}

// =========================================================================
// AUTOMATED TRANSACTIONAL EMAIL DISPATCH (MATCHING WEB /ADMIN PORTAL)
// =========================================================================

const EMAIL_VALID_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export const isValidEmail = (e?: string | null): boolean => EMAIL_VALID_RE.test(String(e || '').trim());

async function postAuthedEmail(
  session: AdminSession,
  path: string,
  payload: Record<string, any>,
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; delivered: boolean; error?: string }> {
  try {
    const res = await fetch(`${apiBaseUrl}${path}`, {
      method: 'POST',
      headers: {
        ...buildAuthHeaders(session),
        'x-target-hotel-id': session.hotelId,
      },
      body: JSON.stringify({ hotelId: session.hotelId, ...payload }),
    });
    const json = await res.json().catch(() => ({}));
    const result = json?.result || json;
    if (!res.ok || json?.success === false) {
      return { ok: false, delivered: false, error: json?.error || result?.reason || `HTTP ${res.status}` };
    }
    const delivered = Boolean(json?.delivered ?? result?.delivered);
    const failed = result?.status === 'failed' || result?.status === 'skipped_unconfigured';
    return { ok: !failed, delivered, error: failed ? result?.reason : undefined };
  } catch (err: any) {
    return { ok: false, delivered: false, error: err?.message || 'Email network error' };
  }
}

export const sendBookingEmailApi = (session: AdminSession, payload: Record<string, any>) =>
  postAuthedEmail(session, '/api/bookings/send-email', payload);

export const sendCheckInWelcomeEmailApi = (session: AdminSession, payload: Record<string, any>) =>
  postAuthedEmail(session, '/api/email/checkin-welcome', payload);

export const sendGuestInvoiceEmailApi = (session: AdminSession, payload: Record<string, any>) =>
  postAuthedEmail(session, '/api/email/dispatch-invoice', payload);

export const sendCheckoutThankYouEmailApi = (session: AdminSession, payload: Record<string, any>) =>
  postAuthedEmail(session, '/api/email/checkout-thankyou', payload);

export const sendStaffCredentialsEmailApi = (session: AdminSession, payload: Record<string, any>) =>
  postAuthedEmail(session, '/api/email/staff-credentials', payload);

export const sendSalaryPayslipEmailApi = (session: AdminSession, payload: Record<string, any>) =>
  postAuthedEmail(session, '/api/email/salary-payslip', payload);

export const sendNightAuditSummaryEmailApi = (session: AdminSession, payload: Record<string, any>) =>
  postAuthedEmail(session, '/api/email/night-audit', payload);

export async function runNightAuditApi(
  session: AdminSession,
  payload: { date: string; actualCash: number; notes?: string },
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; data?: any; error?: string }> {
  try {
    const res = await fetch(`${apiBaseUrl}/api/reports/night-audit`, {
      method: 'POST',
      headers: {
        ...buildAuthHeaders(session),
        'x-target-hotel-id': session.hotelId,
      },
      body: JSON.stringify({
        hotelId: session.hotelId,
        date: payload.date,
        actualCash: payload.actualCash,
        notes: payload.notes || '',
        idempotencyKey: `NA-${session.hotelId}-${payload.date}-${Date.now()}`,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return { ok: false, error: json?.error || `HTTP ${res.status}` };
    }
    return { ok: true, data: json };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error' };
  }
}

// =========================================================================
// DIRECTSTAY V2 SERVER-AUTHORITATIVE APIS (1:1 PARITY WITH WEB /ADMIN)
// =========================================================================

export interface FinanceHubSummaryData {
  hotelId: string;
  stateRevision?: number;
  date?: string;
  fromDate?: string | null;
  toDate?: string | null;
  billingSummary?: {
    totalOperatingRevenue?: number;
    totalBillingGross?: number;
    totalPendingBalanceDue?: number;
    allDatesPendingBalanceDue?: number;
    allDatesPendingCount?: number;
    allDatesPendingDueItems?: Array<{
      id: string;
      bookingNo?: string;
      customerName?: string;
      roomNumbers?: string[];
      checkInDate?: string;
      checkOutDate?: string;
      stayStatus?: string;
      dueAmount?: number;
      billTotal?: number;
      paidAmount?: number;
    }>;
    gstBreakdown?: {
      outputTaxable?: number;
      outputCgst?: number;
      outputSgst?: number;
      totalOutputGst?: number;
      netGstPayable?: number;
    };
  };
  financialSummary?: {
    revenue?: {
      roomRevenue?: number;
      posDirectRevenue?: number;
      totalFnbRevenue?: number;
      totalRecognizedRevenue?: number;
    };
    expenses?: {
      totalOperatingExpensesAccrued?: number;
      totalOperatingExpensesPaidCash?: number;
      approvedPaidCount?: number;
    };
    profitability?: {
      netOperatingIncomeAccrual?: number;
      totalOperatingCashInflow?: number;
      totalOperatingCashOutflow?: number;
      netOperatingCashFlow?: number;
    };
    receivables?: {
      totalOutstanding?: number;
      openCount?: number;
      overdueCount?: number;
    };
  };
  dayFinancials?: {
    date?: string;
    nightlyRevenue?: number;
    nightlyRoomRevenue?: number;
    nightlyFnbRevenue?: number;
    adr?: number;
    revpar?: number;
    totalBilling?: number;
    roomRevenue?: number;
    posRevenue?: number;
    paymentReceived?: number;
    pendingDue?: number;
    cash?: number;
    upi?: number;
    card?: number;
    expenses?: number;
    openingCash?: number;
    expectedClosingCash?: number;
  };
  previousDayFinancials?: {
    date?: string;
    paymentReceived?: number;
    totalBilling?: number;
    expenses?: number;
    cash?: number;
    upi?: number;
    card?: number;
  };
  cashDrawer?: {
    openingCash?: number;
    cashInToday?: number;
    upiInToday?: number;
    iciciInToday?: number;
    cashExpensesOutToday?: number;
    expectedClosingCash?: number;
  };
}

export interface DailyCollectionReportData {
  hotelId: string;
  selectedDate?: string;
  fromDate?: string;
  toDate?: string;
  openingBalance?: number;
  expectedClosingCash?: number;
  totalExpenseAmt?: number;
  reportRows?: any[];
  dailyExpenses?: any[];
  totals?: {
    openingBalance?: number;
    roomTariff?: number;
    gst?: number;
    totalRoom?: number;
    food?: number;
    waterBottle?: number;
    laundry?: number;
    anyOthers?: number;
    totalExtra?: number;
    grandTotal?: number;
    cash?: number;
    upi?: number;
    icici?: number;
    totalPayment?: number;
    balanceDue?: number;
  };
}

export interface ManagedPropertySummary {
  id: string;
  name: string;
  ownerName?: string;
  gstNumber?: string;
  phoneNumber?: string;
  emailAddress?: string;
  address?: string;
  logoUrl?: string;
  subscriptionPlan?: string;
  status: 'Approved' | 'Pending' | 'Rejected' | 'Expired' | string;
  parentHotelId?: string;
  propertyRequestedAt?: string;
}

export async function fetchFinanceHubSummaryApi(
  session: AdminSession,
  params: { date?: string; fromDate?: string; toDate?: string; includePreviousDay?: boolean } = {},
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; data?: FinanceHubSummaryData; error?: string }> {
  try {
    const qs = new URLSearchParams();
    qs.set('hotelId', session.hotelId);
    if (params.fromDate && params.toDate) {
      qs.set('fromDate', params.fromDate);
      qs.set('toDate', params.toDate);
      if (params.toDate) qs.set('date', params.toDate);
    } else if (params.date) {
      qs.set('date', params.date);
    }
    if (params.includePreviousDay) qs.set('includePreviousDay', '1');

    const res = await fetch(`${apiBaseUrl}/api/finance/hub-summary?${qs.toString()}`, {
      method: 'GET',
      headers: buildAuthHeaders(session, false),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return { ok: false, error: json?.error || `HTTP ${res.status}` };
    }
    return { ok: true, data: json as FinanceHubSummaryData };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error loading finance hub summary' };
  }
}

export async function fetchDailyCollectionApi(
  session: AdminSession,
  params: { date?: string; fromDate?: string; toDate?: string; search?: string } = {},
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; data?: DailyCollectionReportData; error?: string }> {
  try {
    const qs = new URLSearchParams();
    qs.set('hotelId', session.hotelId);
    if (params.fromDate && params.toDate) {
      qs.set('fromDate', params.fromDate);
      qs.set('toDate', params.toDate);
    } else if (params.date) {
      qs.set('date', params.date);
    }
    if (params.search) qs.set('search', params.search);

    const res = await fetch(`${apiBaseUrl}/api/reports/daily-collection?${qs.toString()}`, {
      method: 'GET',
      headers: buildAuthHeaders(session, false),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return { ok: false, error: json?.error || `HTTP ${res.status}` };
    }
    return { ok: true, data: json as DailyCollectionReportData };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error loading daily collection' };
  }
}

export async function fetchMyPropertiesApi(
  session: AdminSession,
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{
  ok: boolean;
  currentHotelId?: string;
  canManage?: boolean;
  properties?: ManagedPropertySummary[];
  error?: string;
}> {
  try {
    const res = await fetch(`${apiBaseUrl}/api/hotels/my-properties`, {
      method: 'GET',
      headers: buildAuthHeaders(session, false),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return { ok: false, error: json?.error || `HTTP ${res.status}` };
    }
    return {
      ok: true,
      currentHotelId: json.currentHotelId,
      canManage: Boolean(json.canManage),
      properties: Array.isArray(json.properties) ? json.properties : [],
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Could not load properties' };
  }
}

export async function switchPropertyApi(
  session: AdminSession,
  targetHotelId: string,
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; session?: AdminSession; error?: string }> {
  try {
    const res = await fetch(`${apiBaseUrl}/api/hotels/switch-property`, {
      method: 'POST',
      headers: buildAuthHeaders(session),
      body: JSON.stringify({ hotelId: targetHotelId }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success || !json?.token) {
      return { ok: false, error: json?.error || `Could not switch property (${res.status})` };
    }
    const nextSession: AdminSession = {
      ...session,
      token: json.token,
      hotelId: json.hotelId || targetHotelId,
      hotel: json.hotel || session.hotel,
    };
    await saveAdminSession(nextSession);
    return { ok: true, session: nextSession };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error switching property' };
  }
}

export async function requestNewPropertyApi(
  session: AdminSession,
  payload: {
    name: string;
    phone: string;
    address: string;
    ownerName?: string;
    gstNumber?: string;
    email?: string;
  },
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; property?: ManagedPropertySummary; error?: string }> {
  try {
    const res = await fetch(`${apiBaseUrl}/api/hotels/property-request`, {
      method: 'POST',
      headers: buildAuthHeaders(session),
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success) {
      return { ok: false, error: json?.error || `Request failed (${res.status})` };
    }
    return { ok: true, property: json.property };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error requesting property' };
  }
}

export async function recordPaymentV2Api(
  session: AdminSession,
  payload: {
    bookingId?: string;
    checkinId?: string;
    invoiceId?: string;
    /** Pay the bill first; anything above its balance is kept on the stay for the final bill. */
    overflowToStay?: boolean;
    amount?: number;
    method?: string;
    reference?: string;
    notes?: string;
    isAdvance?: boolean;
    entries?: Array<{
      id?: string;
      amount: number;
      method: string;
      date?: string;
      reference?: string;
      notes?: string;
      paymentType?: string;
    }>;
  },
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; data?: any; error?: string; status?: number }> {
  try {
    const idem = `mob-pay-${session.hotelId}-${payload.bookingId || payload.invoiceId || 'stay'}-${Date.now()}`;
    const res = await fetch(`${apiBaseUrl}/api/payments/record`, {
      method: 'POST',
      headers: {
        ...buildAuthHeaders(session),
        'x-idempotency-key': idem,
      },
      body: JSON.stringify({
        hotelId: session.hotelId,
        idempotencyKey: idem,
        ...payload,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return { ok: false, status: res.status, error: json?.error || `Payment failed (${res.status})` };
    }
    return { ok: true, data: json };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error recording payment' };
  }
}

export async function authoritativeCheckInV2Api(
  session: AdminSession,
  payload: Record<string, any>,
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; data?: any; error?: string }> {
  try {
    const idem = `mob-ci-${session.hotelId}-${payload.id || payload.bookingId || Date.now()}`;
    const res = await fetch(`${apiBaseUrl}/api/billing/stays/checkin`, {
      method: 'POST',
      headers: {
        ...buildAuthHeaders(session),
        'x-idempotency-key': idem,
      },
      body: JSON.stringify({
        hotelId: session.hotelId,
        idempotencyKey: idem,
        ...payload,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return { ok: false, error: json?.error || `Check-in failed (${res.status})` };
    }
    return { ok: true, data: json };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error during check-in' };
  }
}

export async function authoritativeCheckoutFinalizeV2Api(
  session: AdminSession,
  payload: Record<string, any>,
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; data?: any; invoice?: Invoice; error?: string }> {
  try {
    const idem = `mob-co-${session.hotelId}-${payload.bookingId || payload.checkinId}-${Date.now()}`;
    const res = await fetch(`${apiBaseUrl}/api/billing/checkout/finalize`, {
      method: 'POST',
      headers: {
        ...buildAuthHeaders(session),
        'x-idempotency-key': idem,
      },
      body: JSON.stringify({
        hotelId: session.hotelId,
        idempotencyKey: idem,
        ...payload,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return { ok: false, error: json?.error || `Checkout failed (${res.status})` };
    }
    return {
      ok: true,
      data: json,
      invoice: json.invoice || json.primaryInvoice || (Array.isArray(json.invoices) ? json.invoices[0] : undefined),
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error finalizing checkout' };
  }
}

export async function authoritativeUndoCheckoutV2Api(
  session: AdminSession,
  payload: { stayId?: string; bookingId?: string; checkinId?: string; invoiceId?: string; reason?: string },
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; data?: any; error?: string }> {
  try {
    const res = await fetch(`${apiBaseUrl}/api/billing/checkout/undo`, {
      method: 'POST',
      headers: buildAuthHeaders(session),
      body: JSON.stringify({
        hotelId: session.hotelId,
        ...payload,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return { ok: false, error: json?.error || `Undo checkout failed (${res.status})` };
    }
    return { ok: true, data: json };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error undoing checkout' };
  }
}

export async function authoritativePosOrderV2Api(
  session: AdminSession,
  order: Record<string, any>,
  apiBaseUrl: string = LIVE_API_BASE_URL,
  idemSuffix?: string
): Promise<{ ok: boolean; data?: any; error?: string }> {
  try {
    // An edit must not reuse the create key, or the server replays the original save.
    const idem = `mob-pos-${session.hotelId}-${order.id || Date.now()}${idemSuffix ? `-${idemSuffix}` : ''}`;
    const res = await fetch(`${apiBaseUrl}/api/pos/orders`, {
      method: 'POST',
      headers: {
        ...buildAuthHeaders(session),
        'x-idempotency-key': idem,
      },
      body: JSON.stringify({
        hotelId: session.hotelId,
        idempotencyKey: idem,
        order,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return { ok: false, error: json?.error || `POS order failed (${res.status})` };
    }
    return { ok: true, data: json };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error saving POS order' };
  }
}

export async function createExpenseV2Api(
  session: AdminSession,
  payload: {
    category: string;
    description: string;
    amount: number;
    vendorName?: string;
    paymentMethod?: string;
    date?: string;
    taxRate?: number;
    notes?: string;
  },
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; data?: any; error?: string }> {
  try {
    const idem = `mob-exp-${session.hotelId}-${Date.now()}`;
    const res = await fetch(`${apiBaseUrl}/api/finance/expenses`, {
      method: 'POST',
      headers: {
        ...buildAuthHeaders(session),
        'x-idempotency-key': idem,
      },
      body: JSON.stringify({
        hotelId: session.hotelId,
        idempotencyKey: idem,
        paymentStatus: 'Paid',
        approvalStatus: 'Approved',
        ...payload,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return { ok: false, error: json?.error || `Expense save failed (${res.status})` };
    }
    return { ok: true, data: json };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error saving expense' };
  }
}

export async function markNotificationsReadV2Api(
  session: AdminSession,
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`${apiBaseUrl}/api/notifications/read-all`, {
      method: 'POST',
      headers: buildAuthHeaders(session),
      body: JSON.stringify({ hotelId: session.hotelId }),
    });
    return { ok: res.ok };
  } catch (err: any) {
    return { ok: false, error: err?.message };
  }
}

/** Same /admin endpoint: new check-out date and a rate for every added (or changed) night. */
export async function authoritativeExtendStayV2Api(
  session: AdminSession,
  payload: { stayId: string; newCheckOutDate: string; nightRates: Array<{ date: string; rate: number }> },
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; data?: any; error?: string; status?: number }> {
  try {
    const idem = `mob-ext-${session.hotelId}-${payload.stayId}-${Date.now()}`;
    const res = await fetch(`${apiBaseUrl}/api/billing/stays/extend`, {
      method: 'POST',
      headers: { ...buildAuthHeaders(session), 'x-idempotency-key': idem },
      body: JSON.stringify({ hotelId: session.hotelId, idempotencyKey: idem, ...payload }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return { ok: false, status: res.status, error: json?.error || `Extend stay failed (${res.status})` };
    }
    return { ok: true, data: json };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error extending the stay' };
  }
}

/** Same /admin endpoint: late check-out time and fee (policy fee when `charge` is left out). */
export async function authoritativeLateCheckoutV2Api(
  session: AdminSession,
  payload: { stayId: string; checkOutTime: string; charge?: number; remove?: boolean; reason?: string },
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; data?: any; error?: string; status?: number }> {
  try {
    const idem = `mob-lco-${session.hotelId}-${payload.stayId}-${Date.now()}`;
    const res = await fetch(`${apiBaseUrl}/api/billing/stays/late-checkout`, {
      method: 'POST',
      headers: { ...buildAuthHeaders(session), 'x-idempotency-key': idem },
      body: JSON.stringify({ hotelId: session.hotelId, idempotencyKey: idem, ...payload }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return { ok: false, status: res.status, error: json?.error || `Late check-out failed (${res.status})` };
    }
    return { ok: true, data: json };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error saving late check-out' };
  }
}

export async function authoritativeReviseCheckoutV2Api(
  session: AdminSession,
  payload: Record<string, any>,
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; data?: any; error?: string }> {
  try {
    const idem = `mob-co-rev-${session.hotelId}-${Date.now()}`;
    const res = await fetch(`${apiBaseUrl}/api/billing/checkout/revise`, {
      method: 'POST',
      headers: {
        ...buildAuthHeaders(session),
        'x-idempotency-key': idem,
      },
      body: JSON.stringify({
        hotelId: session.hotelId,
        idempotencyKey: idem,
        ...payload,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return { ok: false, error: json?.error || `Revise checkout failed (${res.status})` };
    }
    return { ok: true, data: json };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error revising checkout' };
  }
}

export async function sendDailySalesReportNowApi(
  session: AdminSession,
  date?: string,
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; message?: string; error?: string }> {
  try {
    const res = await fetch(`${apiBaseUrl}/api/reports/daily-sales-email/send-now`, {
      method: 'POST',
      headers: buildAuthHeaders(session),
      body: JSON.stringify({ hotelId: session.hotelId, date }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return { ok: false, error: json?.error || `Failed (${res.status})` };
    }
    return { ok: true, message: json?.message || 'Daily sales report emailed.' };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error' };
  }
}

// ---- Guest profiles (/api/custom-guests), same store as /admin Guest Profiles ----
const mobileKey = (m: unknown) => String(m || '').replace(/\D/g, '').slice(-10);

/** Absolute URL for a stored photo: server keeps ID photos as /api/media/<hash>. */
export function resolveMediaUri(uri?: string, apiBaseUrl: string = LIVE_API_BASE_URL): string {
  const u = String(uri || '').trim();
  if (!u) return '';
  if (u.startsWith('/')) return `${apiBaseUrl}${u}`;
  return u;
}

export async function fetchGuestProfilesApi(
  session: AdminSession,
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<any[]> {
  try {
    const res = await fetch(
      `${apiBaseUrl}/api/custom-guests?hotelId=${encodeURIComponent(session.hotelId)}&_ts=${Date.now()}`,
      { headers: buildAuthHeaders(session) }
    );
    const json = await res.json().catch(() => ({}));
    return res.ok && Array.isArray(json?.guests) ? json.guests : [];
  } catch {
    return [];
  }
}

/** Saved ID photos/number for a mobile number, from the guest profile. */
export async function findGuestIdFromProfileApi(
  session: AdminSession,
  mobile: string
): Promise<{ front?: string; back?: string; idType?: string; idNumber?: string } | null> {
  const key = mobileKey(mobile);
  if (key.length !== 10) return null;
  const list = await fetchGuestProfilesApi(session);
  const g = list.find((x) => mobileKey(x?.mobile) === key);
  if (!g) return null;
  return {
    front: g.idProofFileData || undefined,
    back: g.idProofBackFileData || undefined,
    idType: g.idType,
    idNumber: g.idNumber || g.aadhaarNumber,
  };
}

/**
 * Creates/updates the guest profile (matched by mobile) with name, contact and
 * ID details + photos, like /admin does after a check-in. Never wipes saved
 * fields with blanks. Returns false on failure; the stay itself is unaffected.
 */
export async function saveGuestIdToProfileApi(
  session: AdminSession,
  d: {
    name: string;
    mobile: string;
    email?: string;
    address?: string;
    companyName?: string;
    gstNumber?: string;
    idType?: string;
    idNumber?: string;
    idProofFileData?: string;
    idProofBackFileData?: string;
  },
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<boolean> {
  const key = mobileKey(d.mobile);
  if (key.length !== 10 || !String(d.name || '').trim()) return false;
  if (!String(d.idNumber || '').trim() && !d.idProofFileData && !d.idProofBackFileData) return false;
  try {
    const list = await fetchGuestProfilesApi(session, apiBaseUrl);
    const existing = list.find((x) => mobileKey(x?.mobile) === key) || null;
    const now = new Date().toISOString();
    const base: Record<string, any> = existing
      ? { ...existing }
      : {
          id: `custom_gst_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          nationality: 'Indian',
          isVip: false,
          notes: '',
          totalStays: 0,
          totalSpent: 0,
          pendingBalance: 0,
          currentStatus: 'Registered',
          idVerified: false,
          history: [],
          createdAt: now.slice(0, 10),
        };
    const set = (k: string, v: unknown) => {
      const t = typeof v === 'string' ? v.trim() : v;
      if (t !== undefined && t !== null && t !== '') base[k] = t;
    };
    set('name', d.name);
    set('mobile', d.mobile);
    set('email', d.email);
    set('address', d.address);
    set('companyName', d.companyName);
    set('gstNumber', d.gstNumber);
    const idNum = String(d.idNumber || '').trim();
    const idType = /aadhaar/i.test(String(d.idType || '')) ? 'Aadhaar' : String(d.idType || '').replace(/ Card$/i, '');
    if (idNum) {
      set('idType', idType);
      set('idNumber', idNum);
      if (idType === 'Aadhaar') set('aadhaarNumber', idNum);
      if (idType === 'Passport') set('passportNumber', idNum);
    }
    // Only send photos that are new (data URIs) or already stored media links
    if (d.idProofFileData) set('idProofFileData', d.idProofFileData);
    if (d.idProofBackFileData) set('idProofBackFileData', d.idProofBackFileData);
    if (idNum || d.idProofFileData) base.idVerified = true;
    base.updatedAt = now;
    const res = await fetch(`${apiBaseUrl}/api/custom-guests`, {
      method: 'POST',
      headers: buildAuthHeaders(session),
      body: JSON.stringify({ hotelId: session.hotelId, guests: [base] }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Hotel linen laundry, same server actions as /admin (Housekeeping → Laundry → Linen Stock):
 * setup | issue | collect | send | stage | receive | cost | adjust | writeoff.
 * The server moves the pieces under its lock and returns the changed rows.
 */
export async function linenLaundryActionApi(
  session: AdminSession,
  action: string,
  body: Record<string, any>,
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; data?: any; error?: string; status?: number }> {
  try {
    const idem = `mob-lin-${session.hotelId}-${action}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const res = await fetch(`${apiBaseUrl}/api/laundry/linen/${encodeURIComponent(action)}`, {
      method: 'POST',
      headers: { ...buildAuthHeaders(session), 'x-idempotency-key': idem },
      body: JSON.stringify({ hotelId: session.hotelId, idempotencyKey: idem, ...body }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) {
      return { ok: false, status: res.status, error: json?.error || `Laundry change failed (${res.status})` };
    }
    return { ok: true, data: json };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error saving the laundry change' };
  }
}

/** Same /admin endpoint: pay a laundry (or any approved) expense. */
export async function payExpenseV2Api(
  session: AdminSession,
  expenseId: string,
  body: { amount?: number; paymentMethod: string },
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; data?: any; error?: string }> {
  try {
    const requestId = `mob-lpay-${session.hotelId}-${Date.now()}`;
    const res = await fetch(`${apiBaseUrl}/api/finance/expenses/${encodeURIComponent(expenseId)}/pay`, {
      method: 'POST',
      headers: { ...buildAuthHeaders(session), 'x-idempotency-key': requestId },
      body: JSON.stringify({
        hotelId: session.hotelId,
        amount: body.amount,
        paymentMethod: body.paymentMethod,
        paymentSource: body.paymentMethod === 'Cash' ? 'Cash Drawer' : 'Bank Account',
        requestId,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json?.success === false) return { ok: false, error: json?.error || `Payment failed (${res.status})` };
    return { ok: true, data: json };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error saving the payment' };
  }
}

/** Next invoice number from the hotel's own series on the server (same endpoint /admin uses). */
export async function allocateInvoiceNumberApi(
  session: AdminSession,
  payload: { series: 'GST' | 'NON_GST'; invoiceId: string; bookingId: string; exemptionReason?: string },
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; invoiceNumber?: string; error?: string }> {
  try {
    const res = await fetch(`${apiBaseUrl}/api/invoices/allocate`, {
      method: 'POST',
      headers: { ...buildAuthHeaders(session), 'x-hotel-id': session.hotelId, 'x-target-hotel-id': session.hotelId },
      body: JSON.stringify({ hotelId: session.hotelId, ...payload }),
    });
    const json = await res.json().catch(() => ({}));
    const num = typeof json?.invoiceNumber === 'string' ? json.invoiceNumber.trim() : '';
    if (!res.ok || !json?.success || !num) return { ok: false, error: json?.error || `HTTP ${res.status}` };
    return { ok: true, invoiceNumber: num };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error' };
  }
}

/** Same /admin endpoint as Channel Manager → Rate Calendar: rooms left, Stop Sell, OTA rates and plans. */
export async function fetchOtaRateCalendarApi(
  session: AdminSession,
  startDate: string,
  days: number,
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; data?: any; error?: string }> {
  try {
    const q = `hotelId=${encodeURIComponent(session.hotelId)}&startDate=${encodeURIComponent(startDate)}&days=${days}`;
    const res = await fetch(`${apiBaseUrl}/api/ota/state?${q}`, {
      headers: { ...buildAuthHeaders(session), 'x-target-hotel-id': session.hotelId },
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success) return { ok: false, error: json?.error || `HTTP ${res.status}` };
    return { ok: true, data: json };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error' };
  }
}

/** Base rate per category and meal plan set on the Channel Manager rate calendar for one date. */
export async function fetchCalendarRatesForDateApi(
  session: AdminSession,
  date: string,
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<Record<string, Record<string, number>>> {
  try {
    const q = `hotelId=${encodeURIComponent(session.hotelId)}&date=${encodeURIComponent(date)}`;
    const res = await fetch(`${apiBaseUrl}/api/ota/calendar-rates?${q}`, {
      headers: { ...buildAuthHeaders(session), 'x-target-hotel-id': session.hotelId },
    });
    const json = await res.json().catch(() => ({}));
    return res.ok && json?.success && json.rates && typeof json.rates === 'object' ? json.rates : {};
  } catch {
    return {};
  }
}

/** Change OTA rates and/or Stop Sell for categories on dates (server checks and writes the audit log). */
export async function saveOtaRateCalendarApi(
  session: AdminSession,
  body: {
    categories: string[];
    startDate: string;
    endDate: string;
    weekdays?: number[];
    planCode?: string;
    values?: { base?: number; extraAdult?: number; extraChild?: number };
    stopSell?: boolean;
  },
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; data?: any; error?: string }> {
  try {
    const res = await fetch(`${apiBaseUrl}/api/ota/rate-calendar`, {
      method: 'POST',
      headers: { ...buildAuthHeaders(session), 'x-target-hotel-id': session.hotelId },
      body: JSON.stringify({ hotelId: session.hotelId, ...body }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success) return { ok: false, error: json?.error || `HTTP ${res.status}` };
    return { ok: true, data: json };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error' };
  }
}

/** Save the hotel's extra meal plans (EP, CP, MAP, AP always stay). */
export async function saveOtaRatePlansApi(
  session: AdminSession,
  plans: Array<{ code: string; name: string }>,
  apiBaseUrl: string = LIVE_API_BASE_URL
): Promise<{ ok: boolean; data?: any; error?: string }> {
  try {
    const res = await fetch(`${apiBaseUrl}/api/ota/rate-plans`, {
      method: 'POST',
      headers: { ...buildAuthHeaders(session), 'x-target-hotel-id': session.hotelId },
      body: JSON.stringify({ hotelId: session.hotelId, plans }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success) return { ok: false, error: json?.error || `HTTP ${res.status}` };
    return { ok: true, data: json };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error' };
  }
}
