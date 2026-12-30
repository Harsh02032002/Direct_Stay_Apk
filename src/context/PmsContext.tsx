import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  AdminSession,
  AppNotificationItem,
  BookedServiceSelection,
  Booking,
  DailyClosing,
  Expense,
  FinanceVoucher,
  GuestCheckIn,
  HotelProfile,
  HousekeepingLog,
  InventoryProduct,
  InventoryPurchase,
  Invoice,
  LaundryOrder,
  LostFoundItem,
  OtaChannel,
  PettyCashRecord,
  PmsStateSnapshot,
  PosCategory,
  PosItem,
  PosOrder,
  PosOrderItem,
  PosTable,
  Room,
  RoomStatus,
  StaffMember,
  SupplierRecord,
  TravelAgent,
  WaterBottleLog,
} from '../types/pms';
import {
  allocateLiveGrcApi,
  authoritativeCheckInV2Api,
  authoritativeCheckoutFinalizeV2Api,
  authoritativePosOrderV2Api,
  authoritativeReviseCheckoutV2Api,
  authoritativeExtendStayV2Api,
  linenLaundryActionApi,
  payExpenseV2Api,
  authoritativeLateCheckoutV2Api,
  authoritativeUndoCheckoutV2Api,
  createExpenseV2Api,
  DailyCollectionReportData,
  fetchDailyCollectionApi,
  fetchFinanceHubSummaryApi,
  fetchLiveHotelStateApi,
  FinanceHubSummaryData,
  generateLiveInvoiceApi,
  getStoredAdminSession,
  isValidEmail,
  LIVE_API_BASE_URL,
  logoutHotelAdminApi,
  markNotificationsReadV2Api,
  recordPaymentV2Api,
  sendBookingEmailApi,
  sendCheckInWelcomeEmailApi,
  sendCheckoutThankYouEmailApi,
  sendGuestInvoiceEmailApi,
  sendNightAuditSummaryEmailApi,
  sendStaffCredentialsEmailApi,
  submitRenewalRequestApi,
  syncLiveHotelDataApi,
  allocateInvoiceNumberApi,
  runNightAuditApi,
} from '../api/directStayApi';
import { buildHallInvoiceRecord, findHallInvoice, hasOwnHallBill } from '../utils/hallOnly';
import { getIstTimestamp, getTodayIst } from '../utils/reportingDates';
import { nextFoodAdvanceNumber } from '../utils/foodAdvance';
import {
  BillCharge,
  BillPayment,
  calculateBill,
  normalizeBillSettings,
  r2,
} from '../utils/billCalculator';
import {
  allocateInvoiceNumber,
  buildInvoiceRecord,
  buildStayBill,
} from '../utils/stayBilling';

interface PmsContextValue {
  session: AdminSession | null;
  bootstrapping: boolean;
  syncing: boolean;
  lastSyncedAt: string | null;
  syncError: string | null;
  hotelProfile: HotelProfile | null;
  state: PmsStateSnapshot;
  hubSummary: FinanceHubSummaryData | null;
  dailyCollection: DailyCollectionReportData | null;
  financeLoading: boolean;
  loadFinanceWindow: (params: { date?: string; fromDate?: string; toDate?: string }) => Promise<void>;
  setAuthenticatedSession: (sess: AdminSession) => void;
  logout: () => Promise<void>;
  refreshLiveState: () => Promise<void>;
  createAdvanceBooking: (input: {
    /** Update this existing reservation instead of creating a new one. */
    editBookingId?: string;
    guestName: string;
    mobile: string;
    email: string;
    aadhaarNumber: string;
    /** ID proof photos as data URIs; the server stores them as media files. */
    idProofFileData?: string;
    idProofBackFileData?: string;
    address: string;
    companyName?: string;
    gstNumber?: string;
    roomNumber: string;
    roomNumbers?: string[];
    checkInDate: string;
    arrivalTime?: string;
    checkOutDate: string;
    departureTime?: string;
    adults: number;
    ratePerNight: number;
    discount: number;
    withGst: boolean;
    gstMode?: 'non_gst' | 'gst_extra' | 'including_gst';
    gstRate?: number;
    advanceAmount: number;
    paymentMethod: string;
    payments?: Array<{ amount: number; method: string; reference?: string }>;
    bookingSource: string;
    bookingType?: string;
    bookingCategory?: 'individual' | 'group' | 'corporate' | 'event';
    groupName?: string;
    eventVenueName?: string;
    isSameDayStay?: boolean;
    stayHours?: number;
    travelAgentId?: string;
    travelAgentName?: string;
    agentCommission?: number;
    bookedServices?: BookedServiceSelection[];
  }) => Promise<{ ok: boolean; bookingId?: string; error?: string }>;
  performCheckIn: (input: {
    linkedBookingId?: string;
    guestName: string;
    mobile: string;
    email?: string;
    idType?: string;
    aadhaarNumber: string;
    /** ID proof photos as data URIs; the server stores them as media files. */
    idProofFileData?: string;
    idProofBackFileData?: string;
    address: string;
    nationality?: string;
    comingFrom?: string;
    goingTo?: string;
    purposeOfVisit?: string;
    mealPlan?: string;
    companyName?: string;
    gstNumber?: string;
    roomNumber: string;
    roomNumbers?: string[];
    checkInDate: string;
    arrivalTime?: string;
    checkOutDate: string;
    departureTime?: string;
    earlyCheckInCharge?: number;
    lateCheckOutCharge?: number;
    extraBedCharge?: number;
    adults: number;
    children?: number;
    ratePerNight: number;
    discount: number;
    withGst: boolean;
    gstMode?: 'non_gst' | 'gst_extra' | 'including_gst';
    gstRate?: number;
    advanceAmount: number;
    paymentMethod: string;
    payments?: Array<{ amount: number; method: string; reference?: string }>;
    bookingSource?: string;
    bookingType?: string;
    bookingCategory?: 'individual' | 'group' | 'corporate' | 'event';
    groupName?: string;
    eventVenueName?: string;
    isSameDayStay?: boolean;
    stayHours?: number;
    travelAgentId?: string;
    travelAgentName?: string;
    agentCommission?: number;
    isCFormRequired?: boolean;
    cFormData?: GuestCheckIn['cFormData'];
    guestSignature?: string;
    bookedServices?: BookedServiceSelection[];
  }) => Promise<{ ok: boolean; checkInId?: string; grcNumber?: string; error?: string }>;
  performCheckout: (input: {
    bookingOrCheckInId: string;
    extraChargeDesc?: string;
    extraChargeAmt?: number;
    damageDesc?: string;
    damageChargeAmt?: number;
    lateCheckOutCharge?: number;
    discount: number;
    withGst: boolean;
    gstMode?: 'non_gst' | 'gst_extra' | 'including_gst';
    gstRate?: number;
    collectedNow: number;
    paymentMethod: string;
    payments?: Array<{ amount: number; method: string; reference?: string; note?: string }>;
    splitRoomAndFood?: boolean;
    splitRoomPayments?: Array<{ amount: number; method: string; reference?: string; note?: string }>;
    splitFoodPayments?: Array<{ amount: number; method: string; reference?: string; note?: string }>;
    foodGstEnabled?: boolean;
    allowCreditCheckout?: boolean;
    /** Nights to bill, set on the check-out screen (same as /admin). */
    billableNightsOverride?: number;
    /** Guest name, company, GSTIN, address and times changed on the check-out screen. */
    guestEdits?: { guestName?: string; companyName?: string; gstNumber?: string; address?: string; checkInTime?: string; checkOutTime?: string };
  }) => Promise<{ ok: boolean; invoice?: Invoice; foodInvoice?: Invoice; error?: string }>;
  reviseCheckoutFull: (payload: Record<string, any>) => Promise<{ ok: boolean; error?: string }>;
  /** Hotel linen laundry action on the server (same as /admin). */
  runLinenAction: (action: string, body: Record<string, any>) => Promise<{ ok: boolean; data?: any; error?: string }>;
  payLaundryExpense: (expenseId: string, amount: number, paymentMethod: string) => Promise<{ ok: boolean; error?: string }>;
  extendStay: (input: {
    stayId: string;
    newCheckOutDate: string;
    nightRates: Array<{ date: string; rate: number }>;
  }) => Promise<{ ok: boolean; data?: any; error?: string }>;
  setLateCheckOut: (input: {
    stayId: string;
    checkOutTime: string;
    charge?: number;
    remove?: boolean;
    reason?: string;
  }) => Promise<{ ok: boolean; data?: any; error?: string }>;
  reviseCheckout: (input: {
    stayId: string;
    discount: number;
    extraChargeAmt?: number;
    extraChargeDesc?: string;
    payments: Array<{ amount: number; method: string; reference?: string }>;
    reason?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  generateSeparateOrNewInvoice: (input: {
    bookingId: string;
    withGst: boolean;
    gstRate?: number;
    includeServices: boolean;
  }) => Promise<{ ok: boolean; invoice?: Invoice; error?: string }>;
  undoCheckout: (
    invoiceOrStayId: string,
    reason?: string
  ) => Promise<{ ok: boolean; creditNote?: Invoice; error?: string }>;
  updateRoomStatusOrRate: (roomId: string, status: RoomStatus, newRate?: number) => Promise<void>;
  addRoomEntity: (input: {
    number: string;
    category: string;
    floor: string;
    bedType: string;
    rate: number;
  }) => Promise<void>;
  addBulkRooms: (
    roomsToAdd: Array<{
      number: string;
      category: string;
      floor: string;
      bedType?: string;
      rate: number;
    }>
  ) => Promise<{ createdCount: number; skippedDuplicates: string[] }>;
  createPosOrder: (input: {
    orderType?: 'Dine In' | 'Takeaway' | 'Room Service' | string;
    roomNumber?: string;
    tableNumber?: string;
    bookingId?: string;
    checkInId?: string;
    pax?: number;
    waiterName?: string;
    guestName?: string;
    customerPhone?: string;
    packagingCharge?: number;
    pickupTime?: string;
    items: Array<{
      itemId: string;
      name: string;
      quantity: number;
      price: number;
      menuPrice?: number;
      taxRate?: number;
      variant?: string;
      addons?: string[];
      notes?: string;
      kitchenStation?: string;
    }>;
    subtotal?: number;
    discount?: number;
    discountType?: 'Percent' | 'Fixed';
    discountValue?: number;
    taxAmount?: number;
    gstRate?: number;
    isWithoutGst?: boolean;
    grandTotal?: number;
    postToRoom: boolean;
    paymentMethod: string;
    paymentStatus?: string;
    amountPaid?: number;
    balanceDue?: number;
    payments?: PosOrder['payments'];
    kotStatus?: PosOrder['kotStatus'];
    isOpenCheck?: boolean;
    isHeld?: boolean;
    instructions?: string;
    priceOverrides?: PosOrder['priceOverrides'];
    orderDate?: string;
    orderTime?: string;
  }) => Promise<{ ok: boolean; order?: PosOrder; error?: string }>;
  updatePosOrder: (orderId: string, patch: Partial<PosOrder>) => Promise<{ ok: boolean; error?: string }>;
  deletePosOrder: (orderId: string) => Promise<{ ok: boolean; error?: string }>;
  addPosMenuItem: (input: {
    name: string;
    category: string;
    subcategory?: string;
    price: number;
  }) => Promise<void>;
  upsertPosMenuItem: (item: PosItem) => Promise<{ ok: boolean; error?: string }>;
  deletePosMenuItem: (itemId: string) => Promise<{ ok: boolean; error?: string }>;
  updateAllPosMenuItems: (items: PosItem[]) => Promise<{ ok: boolean; error?: string }>;
  savePosCategories: (categories: PosCategory[]) => Promise<{ ok: boolean; error?: string }>;
  savePosTables: (tables: PosTable[]) => Promise<{ ok: boolean; error?: string }>;
  savePosAdvanceBookings: (bookings: any[]) => Promise<{ ok: boolean; error?: string }>;
  /** Tax invoice of a hall booking (own bill): made once with the hotel's next number, then kept in step with the booking. */
  ensureHallInvoice: (booking: any) => Promise<{ ok: boolean; invoice?: any; error?: string }>;
  assignRoomToBooking: (bookingId: string, roomNumber: string) => Promise<{ ok: boolean; error?: string }>;
  recordStayPayment: (input: {
    bookingId: string;
    amount: number;
    paymentMethod: string;
    notes?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  saveNightAuditClosing: (input: {
    date: string;
    actualCash: number;
    expectedCash: number;
    upiCollected?: number;
    expensesTotal?: number;
    notes?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  markHousekeepingTaskStatus: (logId: string, status: string, roomNumber: string) => Promise<void>;
  addHousekeepingTask: (input: {
    roomNumber: string;
    assignedStaff: string;
    cleaningType: string;
  }) => Promise<void>;
  addLaundryOrder: (input: {
    roomNumber: string;
    guestName: string;
    itemsSummary: string;
    amount: number;
  }) => Promise<void>;
  addLostFoundItem: (input: {
    itemName: string;
    roomNumber: string;
    foundBy: string;
  }) => Promise<void>;
  addInventoryProduct: (input: {
    name: string;
    category: string;
    unit: string;
    currentStock: number;
    minStockLevel: number;
    unitPrice: number;
  }) => Promise<void>;
  adjustInventoryStock: (productId: string, delta: number) => Promise<void>;
  addInventoryPurchase: (input: {
    supplierName: string;
    itemName: string;
    quantity: number;
    totalAmount: number;
  }) => Promise<void>;
  addVendorRecord: (input: { name: string; phone: string; category: string }) => Promise<void>;
  addTravelAgent: (input: {
    name: string;
    agencyName: string;
    phone: string;
    commissionRate: number;
  }) => Promise<void>;
  upsertOtaChannel: (input: { name: string; commissionPct: number; status: string }) => Promise<void>;
  addExpenseEntry: (input: {
    category: string;
    vendorName: string;
    description: string;
    amount: number;
    paymentMethod: string;
  }) => Promise<void>;
  addPettyCashEntry: (input: {
    type: 'Cash In' | 'Cash Out';
    description: string;
    amount: number;
  }) => Promise<void>;
  addFinanceVoucher: (input: {
    voucherType: 'Payment' | 'Receipt';
    partyName: string;
    amount: number;
    paymentMode: string;
    narration: string;
  }) => Promise<void>;
  addDailyClosing: (input: {
    shift: string;
    cashCollected: number;
    upiCollected: number;
    notes: string;
  }) => Promise<void>;
  addWaterBottleLog: (input: {
    roomNumber: string;
    totalBottles?: number;
    complimentaryQty: number;
    chargeableQty?: number;
    ratePerBottle?: number;
    bookingId?: string;
    checkInId?: string;
    guestName?: string;
    notes?: string;
  }) => Promise<void>;
  addExtraServiceCatalogItem: (serviceName: string, amount: number) => Promise<void>;
  addStaffMember: (input: {
    name: string;
    mobile: string;
    email?: string;
    department: string;
    designation: string;
    username: string;
    password: string;
    salary: number;
  }) => Promise<void>;
  toggleStaffStatus: (staffId: string) => Promise<void>;
  updateStaffMember: (staffId: string, patch: Record<string, any>) => Promise<void>;
  cancelOrNoShowBooking: (
    bookingId: string,
    nextStatus: 'Cancelled' | 'No Show',
    reason?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  transferGuestRoom: (
    bookingId: string,
    newRoomNumber: string,
    newRate?: number,
    keepOriginalRate?: boolean
  ) => Promise<{ ok: boolean; error?: string }>;
  extendGuestStay: (
    bookingId: string,
    newCheckOutDate: string
  ) => Promise<{ ok: boolean; error?: string }>;
  addCashBankAccount: (input: {
    accountName: string;
    accountType: string;
    bankName?: string;
    accountNumber?: string;
    balance: number;
  }) => Promise<void>;
  addOwnerPayment: (input: {
    recipientName: string;
    category: string;
    amount: number;
    paymentMode: string;
    notes?: string;
  }) => Promise<void>;
  addStaffReimbursement: (input: {
    staffName: string;
    title: string;
    amount: number;
    paymentMode: string;
  }) => Promise<void>;
  updatePosOrderStatus: (orderId: string, status: string) => Promise<void>;
  addPosAdvanceBooking: (input: {
    guestName: string;
    phone: string;
    eventDate: string;
    eventTime?: string;
    guestsCount: number;
    focPax?: number;
    ratePerPax?: number;
    menuSummary: string;
    subtotal?: number;
    gstEnabled?: boolean;
    gstRate?: number;
    gstAmount?: number;
    cgst?: number;
    sgst?: number;
    totalAmount: number;
    advanceAmount: number;
    paymentMethod: string;
    recordedBy?: string;
  }) => Promise<{ ok: boolean; bookingNumber?: string; error?: string }>;
  updateRoomAmenities: (roomId: string, amenities: string[]) => Promise<void>;
  updateHotelProfileSettings: (patch: Partial<HotelProfile>) => Promise<void>;
  submitMembershipRenewal: (payload: Record<string, any>) => Promise<{ ok: boolean; renewalRequest?: any; error?: string }>;
  markAllNotificationsRead: () => Promise<void>;
}

const EMPTY_STATE: PmsStateSnapshot = {
  hotels: [],
  rooms: [],
  bookings: [],
  checkins: [],
  invoices: [],
  posItems: [],
  posCategories: [],
  posTables: [],
  posOrders: [],
  posAdvanceBookings: [],
  roomBlocks: [],
  handovers: [],
  cleaningLogs: [],
  laundryOrders: [],
  lostAndFound: [],
  inventoryProducts: [],
  inventoryPurchases: [],
  vendors: [],
  otaChannels: [],
  travelAgents: [],
  expenses: [],
  pettyCash: [],
  cashBankAccounts: [],
  vouchers: [],
  ownerPayments: [],
  reimbursements: [],
  dailyClosings: [],
  waterBottles: [],
  staff: [],
  auditLogs: [],
  notifications: [],
};

const PmsContext = createContext<PmsContextValue | undefined>(undefined);

function calcNights(checkIn: string, checkOut: string): number {
  const d1 = new Date(`${checkIn}T00:00:00`);
  const d2 = new Date(`${checkOut}T00:00:00`);
  const diff = Math.round((d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24));
  return Number.isFinite(diff) && diff > 0 ? diff : 1;
}

export const PmsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<AdminSession | null>(null);
  const [bootstrapping, setBootstrapping] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [state, setState] = useState<PmsStateSnapshot>(EMPTY_STATE);
  const [hubSummary, setHubSummary] = useState<FinanceHubSummaryData | null>(null);
  const [dailyCollection, setDailyCollection] = useState<DailyCollectionReportData | null>(null);
  const [financeLoading, setFinanceLoading] = useState(false);

  const loadFinanceForSession = useCallback(
    async (
      activeSess: AdminSession,
      params: { date?: string; fromDate?: string; toDate?: string } = {}
    ) => {
      setFinanceLoading(true);
      const today = getTodayIst();
      const targetDate = params.date || params.toDate || today;
      const [hubRes, dcRes] = await Promise.all([
        fetchFinanceHubSummaryApi(activeSess, {
          date: params.fromDate && params.toDate ? params.toDate : targetDate,
          fromDate: params.fromDate,
          toDate: params.toDate,
          includePreviousDay: true,
        }),
        fetchDailyCollectionApi(activeSess, {
          date: params.fromDate && params.toDate ? undefined : targetDate,
          fromDate: params.fromDate,
          toDate: params.toDate,
        }),
      ]);
      setFinanceLoading(false);
      if (hubRes.ok && hubRes.data) setHubSummary(hubRes.data);
      if (dcRes.ok && dcRes.data) setDailyCollection(dcRes.data);
    },
    []
  );

  const loadStateForSession = useCallback(async (activeSess: AdminSession) => {
    setSyncing(true);
    setSyncError(null);
    const res = await fetchLiveHotelStateApi(activeSess, LIVE_API_BASE_URL);
    setSyncing(false);
    if (res.unauthorized) {
      await logoutHotelAdminApi(activeSess, LIVE_API_BASE_URL);
      setSession(null);
      setState(EMPTY_STATE);
      setHubSummary(null);
      setDailyCollection(null);
      return;
    }
    if (res.ok && res.data) {
      setState(res.data);
      setLastSyncedAt(
        new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
      );
      void loadFinanceForSession(activeSess, { date: getTodayIst() });
    } else if (res.error) {
      setSyncError(res.error);
    }
  }, [loadFinanceForSession]);

  const loadFinanceWindow = useCallback(
    async (params: { date?: string; fromDate?: string; toDate?: string }) => {
      if (!session) return;
      await loadFinanceForSession(session, params);
    },
    [session, loadFinanceForSession]
  );

  useEffect(() => {
    (async () => {
      const stored = await getStoredAdminSession();
      if (stored) {
        setSession(stored);
        await loadStateForSession(stored);
      }
      setBootstrapping(false);
    })();
  }, [loadStateForSession]);

  const setAuthenticatedSession = useCallback(
    (sess: AdminSession) => {
      setSession(sess);
      loadStateForSession(sess);
    },
    [loadStateForSession]
  );

  const logout = useCallback(async () => {
    await logoutHotelAdminApi(session, LIVE_API_BASE_URL);
    setSession(null);
    setState(EMPTY_STATE);
  }, [session]);

  const refreshLiveState = useCallback(async () => {
    if (!session) return;
    await loadStateForSession(session);
  }, [session, loadStateForSession]);

  const hotelProfile: HotelProfile | null =
    state.hotels.find((h) => h.id === session?.hotelId) ||
    session?.hotel ||
    (session
      ? {
          id: session.hotelId,
          name: 'DirectStay Property',
        }
      : null);

  const createAdvanceBooking: PmsContextValue['createAdvanceBooking'] = async (input) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    const baseSettings = normalizeBillSettings(hotelProfile);
    const settings = {
      ...baseSettings,
      roomRateIncludesGst:
        input.gstMode === 'including_gst'
          ? true
          : input.gstMode === 'gst_extra'
          ? false
          : baseSettings.roomRateIncludesGst,
    };
    const selectedRooms =
      input.roomNumbers && input.roomNumbers.length > 0
        ? Array.from(new Set(input.roomNumbers.filter(Boolean)))
        : [input.roomNumber];
    const nights = calcNights(input.checkInDate, input.checkOutDate);
    const todayStr = getTodayIst();
    const totalRoomsCount = Math.max(1, selectedRooms.length);
    const totalDiscount = r2(Math.max(0, Number(input.discount) || 0));
    const selectedServices = Array.isArray(input.bookedServices) ? input.bookedServices : [];

    const cleanPayments: Array<{
      id: string;
      amount: number;
      method: string;
      reference?: string;
      date: string;
    }> =
      Array.isArray(input.payments) && input.payments.length > 0
        ? input.payments
            .filter((p) => Number(p.amount) > 0)
            .map((p, idx) => ({
              id: `ADV-${Date.now()}-${idx}`,
              amount: r2(Number(p.amount)),
              method: p.method || input.paymentMethod || 'UPI',
              reference: p.reference,
              date: todayStr,
            }))
        : Number(input.advanceAmount) > 0
        ? [
            {
              id: `ADV-${Date.now()}`,
              amount: r2(Number(input.advanceAmount)),
              method: input.paymentMethod || 'UPI',
              reference: undefined,
              date: todayStr,
            },
          ]
        : [];
    // Editing: keep the saved payment records (ids, dates) when the advance total
    // was not changed in the form; otherwise the form's list replaces them.
    const editingBkg = input.editBookingId
      ? state.bookings.find((b) => b.id === input.editBookingId)
      : undefined;
    if (editingBkg) {
      const prevPays = (Array.isArray((editingBkg as any).payments) ? (editingBkg as any).payments : [])
        .filter((p: any) => Number(p?.amount) > 0)
        .map((p: any, idx: number) => ({
          id: String(p.id || `ADV-${editingBkg.id}-${idx}`),
          amount: r2(Number(p.amount)),
          method: p.paymentMethod || p.method || editingBkg.paymentMethod || 'UPI',
          reference: p.reference,
          date: String(p.date || p.dateTime || editingBkg.bookingDate || todayStr).slice(0, 10),
        }));
      const prevTotal = r2(prevPays.reduce((s: number, p: any) => s + p.amount, 0));
      const formTotal = r2(cleanPayments.reduce((s, p) => s + p.amount, 0));
      if (prevPays.length > 0 && Math.abs(prevTotal - formTotal) < 0.5) {
        cleanPayments.splice(0, cleanPayments.length, ...prevPays);
      }
    }
    const totalAdvance = r2(cleanPayments.reduce((s, p) => s + p.amount, 0));
    const effectivePayMethod =
      cleanPayments.length > 1
        ? cleanPayments.map((p) => p.method).join(' + ')
        : cleanPayments[0]?.method || input.paymentMethod || 'UPI';

    const roomChargesList: BillCharge[] = selectedRooms.map((rmNo) => {
      const matchedRoom = state.rooms.find((r) => r.number === rmNo);
      const unitRate =
        totalRoomsCount > 1 && matchedRoom?.rate
          ? Number(matchedRoom.rate)
          : Number(input.ratePerNight) || Number(matchedRoom?.rate || 2000);
      return {
        id: `room-${rmNo}`,
        kind: 'room',
        description: `Room ${rmNo} Charges`,
        amount: r2(unitRate * nights),
        rate: unitRate,
        nights,
        roomNumber: rmNo,
      };
    });
    const roomGrossTotal = r2(roomChargesList.reduce((s, c) => s + c.amount, 0));
    const charges: BillCharge[] = [
      ...roomChargesList,
      ...selectedServices.map((srv, sIdx) => ({
        id: `srv-${sIdx}`,
        kind: 'service' as const,
        description: srv.serviceName,
        amount: Number(srv.amount) || 0,
        roomNumber: selectedRooms[0],
      })),
    ];

    const previewBill = calculateBill({
      charges,
      payments: cleanPayments.map((p) => ({
        id: p.id,
        amount: p.amount,
        method: p.method,
        date: p.date,
      })),
      discount: totalDiscount,
      gstEnabled: Boolean(input.withGst),
      settings,
    });
    const effRate = previewBill.headlineGstRate;
    const gstAmt = previewBill.totalTax;
    const totalPayable = previewBill.grandTotal;
    const due = previewBill.balance;

    const idPrefix =
      input.bookingCategory === 'group'
        ? 'GRP-BKG'
        : input.bookingCategory === 'event'
        ? 'EVT-BKG'
        : input.bookingCategory === 'corporate'
        ? 'CRP-BKG'
        : 'BKG';
    const bkgId = editingBkg?.id || `${idPrefix}-${Date.now().toString().slice(-6)}`;
    const primaryRoom = state.rooms.find((r) => r.number === selectedRooms[0]);

    const createdBooking: Booking = {
      id: bkgId,
      bookedServices: selectedServices,
      otherServices: selectedServices.map((srv, sIdx) => ({
        id: `ALLOC-BKG-${bkgId}-${sIdx}`,
        serviceType: 'Extra Service',
        description: srv.serviceName,
        amount: Number(srv.amount) || 0,
        dateTime: todayStr,
        roomNumber: selectedRooms[0],
      })),
      bookingNo: bkgId,
      hotelId: session.hotelId,
      guestName: input.guestName.trim(),
      customerName: input.guestName.trim(),
      mobile: input.mobile.trim(),
      email: input.email.trim(),
      aadhaarNumber: input.aadhaarNumber.trim(),
      ...(input.idProofFileData ? { idProofFileData: input.idProofFileData } : {}),
      ...(input.idProofBackFileData ? { idProofBackFileData: input.idProofBackFileData } : {}),
      address: input.address.trim(),
      companyName: input.companyName?.trim() || '',
      gstNumber: input.withGst ? input.gstNumber?.trim() || '' : '',
      checkInDate: input.checkInDate,
      arrivalTime: input.arrivalTime || '',
      checkOutDate: input.checkOutDate,
      departureTime: input.departureTime || '',
      nights,
      adults: Math.max(1, Number(input.adults) || 1),
      children: 0,
      roomNumber: selectedRooms.join(', '),
      roomNumbers: selectedRooms,
      roomType: primaryRoom?.category || 'Deluxe',
      bookingAmount: roomGrossTotal,
      roomSubtotal: roomGrossTotal,
      discountAmount: totalDiscount,
      gstRate: effRate,
      gstAmount: gstAmt,
      isWithoutGst: !input.withGst,
      gstInvoice: Boolean(input.withGst),
      taxRate: effRate,
      taxAmount: gstAmt,
      totalPayable,
      advanceAmount: totalAdvance,
      amountPaid: totalAdvance,
      dueAmount: due,
      paymentMethod: effectivePayMethod,
      payments: cleanPayments.map((p) => ({
        id: p.id,
        amount: p.amount,
        paymentMethod: p.method,
        date: p.date,
        notes: p.reference ? `Ref: ${p.reference}` : 'Advance Payment',
      })),
      paymentStatus:
        due <= 0 && totalAdvance > 0
          ? 'Fully Paid'
          : totalAdvance > 0
          ? 'Partially Paid'
          : 'Unpaid',
      bookingSource: input.bookingSource || 'Direct',
      bookingType:
        input.bookingType ||
        (input.bookingCategory === 'group'
          ? 'Group'
          : input.bookingCategory === 'corporate'
          ? 'Corporate'
          : input.bookingCategory === 'event'
          ? 'Event'
          : 'Individual'),
      bookingCategory: input.bookingCategory || 'individual',
      groupName: input.groupName?.trim() || undefined,
      eventVenueName: input.eventVenueName?.trim() || undefined,
      isSameDayStay: Boolean(input.isSameDayStay),
      stayHours: input.isSameDayStay ? input.stayHours : undefined,
      travelAgentId: input.travelAgentId || undefined,
      travelAgentName: input.travelAgentName || undefined,
      agentCommission: input.agentCommission || undefined,
      status: 'Confirmed',
      isCheckedIn: false,
      isCompleted: false,
      bookingDate: todayStr,
      notes: [
        input.groupName?.trim() ? `Group/Event: ${input.groupName.trim()}` : '',
        input.eventVenueName?.trim() ? `Venue: ${input.eventVenueName.trim()}` : '',
        totalRoomsCount > 1 ? `Multi-Room (${selectedRooms.join(', ')})` : '',
      ]
        .filter(Boolean)
        .join(' • '),
    };

    if (editingBkg) {
      // Keep what the form does not own: status, booking date, notes, source ids.
      Object.assign(createdBooking, {
        ...Object.fromEntries(
          Object.entries(editingBkg).filter(([k]) => !(k in createdBooking))
        ),
        status: editingBkg.status || createdBooking.status,
        bookingDate: editingBkg.bookingDate || createdBooking.bookingDate,
        bookingNo: (editingBkg as any).bookingNo || createdBooking.bookingNo,
        notes: (editingBkg as any).notes || createdBooking.notes,
        ...((createdBooking as any).idProofFileData ? {} : (editingBkg as any).idProofFileData ? { idProofFileData: (editingBkg as any).idProofFileData } : {}),
        ...((createdBooking as any).idProofBackFileData ? {} : (editingBkg as any).idProofBackFileData ? { idProofBackFileData: (editingBkg as any).idProofBackFileData } : {}),
      });
    }
    const nextBookings = editingBkg
      ? state.bookings.map((b) => (b.id === editingBkg.id ? createdBooking : b))
      : [createdBooking, ...state.bookings];
    const nextRooms = state.rooms.map((rm) =>
      selectedRooms.includes(rm.number) && rm.status === 'Available' && input.checkInDate === todayStr
        ? { ...rm, status: 'Reserved' as RoomStatus }
        : rm
    );

    const bookingsBefore = state.bookings;
    const roomsBefore = state.rooms;
    setState((prev) => ({ ...prev, bookings: nextBookings, rooms: nextRooms }));
    setSyncing(true);
    const res = await syncLiveHotelDataApi(session, {
      bookings: nextBookings,
      rooms: nextRooms,
    });
    setSyncing(false);
    // The server drops a reservation whose room is already taken for those dates (and says so).
    const clash = (res.roomConflicts || []).find((c) => c.recordId === createdBooking.id);
    if (clash) {
      setState((prev) => ({ ...prev, bookings: bookingsBefore, rooms: roomsBefore }));
      return { ok: false, error: clash.message || 'This room is already taken for these dates.' };
    }

    const guestEmail = String(input.email || createdBooking.email || '').trim();
    if (res.ok && !editingBkg && isValidEmail(guestEmail)) {
      void sendBookingEmailApi(session, {
        hotelName: hotelProfile?.name || 'DirectStay Hotel',
        eventType: 'booking_confirmation',
        bookingId: createdBooking.id,
        guestName: createdBooking.guestName,
        recipientEmail: guestEmail,
        mobile: createdBooking.mobile,
        roomNumber: selectedRooms.join(', '),
        roomType: createdBooking.roomType,
        checkInDate: createdBooking.checkInDate,
        checkOutDate: createdBooking.checkOutDate,
        nights,
        totalAmount: totalPayable,
        advanceAmount: totalAdvance,
        pendingAmount: due,
        status: 'Confirmed',
      });
    }
    return res.ok ? { ok: true, bookingId: createdBooking.id } : { ok: false, error: res.error };
  };

  const performCheckIn: PmsContextValue['performCheckIn'] = async (input) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    const baseSettings = normalizeBillSettings(hotelProfile);
    const settings = {
      ...baseSettings,
      roomRateIncludesGst:
        input.gstMode === 'including_gst'
          ? true
          : input.gstMode === 'gst_extra'
          ? false
          : baseSettings.roomRateIncludesGst,
    };
    const nights = calcNights(input.checkInDate, input.checkOutDate);
    const occupiedTargetRooms =
      input.roomNumbers && input.roomNumbers.length > 0
        ? Array.from(new Set(input.roomNumbers.filter(Boolean)))
        : [input.roomNumber];
    const roomChargesList: BillCharge[] = occupiedTargetRooms.map((rmNo) => {
      const rm = state.rooms.find((r) => r.number === rmNo);
      const unitRate =
        occupiedTargetRooms.length > 1 && rm?.rate
          ? Number(rm.rate)
          : Number(input.ratePerNight) || Number(rm?.rate || 2000);
      return {
        id: `room-${rmNo}`,
        kind: 'room',
        description: `Room ${rmNo} Charges`,
        amount: r2(unitRate * nights),
        rate: unitRate,
        nights,
        roomNumber: rmNo,
      };
    });
    const roomGross = r2(roomChargesList.reduce((s, c) => s + c.amount, 0));
    const selectedServices = Array.isArray(input.bookedServices) ? input.bookedServices : [];
    const disc = Math.max(0, Number(input.discount) || 0);
    const todayStr = getTodayIst();
    const cleanPayments: Array<{
      id: string;
      amount: number;
      method: string;
      reference?: string;
      date: string;
    }> =
      Array.isArray(input.payments) && input.payments.length > 0
        ? input.payments
            .filter((p) => Number(p.amount) > 0)
            .map((p, idx) => ({
              id: `CI-PAY-${Date.now()}-${idx}`,
              amount: r2(Number(p.amount)),
              method: p.method || input.paymentMethod || 'Cash',
              reference: p.reference,
              date: todayStr,
            }))
        : Number(input.advanceAmount) > 0
        ? [
            {
              id: `CI-PAY-${Date.now()}`,
              amount: r2(Number(input.advanceAmount)),
              method: input.paymentMethod || 'Cash',
              reference: undefined,
              date: todayStr,
            },
          ]
        : [];
    const adv = r2(cleanPayments.reduce((s, p) => s + p.amount, 0));
    const effectivePayMethod =
      cleanPayments.length > 1
        ? cleanPayments.map((p) => p.method).join(' + ')
        : cleanPayments[0]?.method || input.paymentMethod || 'Cash';
    const existingInv = input.linkedBookingId
      ? state.invoices.find((inv) => inv.bookingId === input.linkedBookingId && !inv.isSeparateInvoice)
      : undefined;
    const linkedBkg = input.linkedBookingId
      ? state.bookings.find((b) => b.id === input.linkedBookingId)
      : undefined;

    const matchedRoom = state.rooms.find((r) => r.number === occupiedTargetRooms[0]);
    const idPrefix =
      input.bookingCategory === 'group'
        ? 'GRP-CHK'
        : input.bookingCategory === 'event'
        ? 'EVT-CHK'
        : 'CHK';
    const checkInId = input.linkedBookingId || `${idPrefix}-${Date.now().toString().slice(-6)}`;
    let grcNumber = String(linkedBkg?.grcNumber || '').trim();
    if (!grcNumber) {
      const alloc = await allocateLiveGrcApi(session, {
        checkinId: checkInId,
        bookingId: input.linkedBookingId,
        prefix: settings.grcPrefix,
      });
      if (alloc.ok && alloc.grcNumber) {
        grcNumber = alloc.grcNumber;
      }
    }

    const extraList = [];
    if (Number(input.lateCheckOutCharge) > 0) {
      extraList.push({
        id: `EXT-LATE-${Date.now()}`,
        category: 'Late Check-Out',
        description: `Late Check-Out (${input.departureTime || ''})`,
        amount: Number(input.lateCheckOutCharge),
        date: input.checkInDate,
      });
    }
    if (Number(input.extraBedCharge) > 0) {
      extraList.push({
        id: `EXT-BED-${Date.now()}`,
        category: 'Extra Bed',
        description: 'Extra Bed Charge',
        amount: Number(input.extraBedCharge),
        date: input.checkInDate,
      });
    }
    selectedServices.forEach((srv, idx) => {
      if (Number(srv.amount) > 0) {
        extraList.push({
          id: `ALLOC-CHK-${checkInId}-${idx}`,
          category: 'Extra Service',
          description: srv.serviceName,
          amount: Number(srv.amount),
          date: input.checkInDate,
        });
      }
    });

    const previewCharges: BillCharge[] = [
      ...roomChargesList,
      ...(Number(input.earlyCheckInCharge) > 0
        ? [
            {
              id: `early-${checkInId}`,
              kind: 'early_checkin' as const,
              description: 'Early Check-In Charges',
              amount: Number(input.earlyCheckInCharge),
              roomNumber: occupiedTargetRooms[0],
            },
          ]
        : []),
      ...(Number(input.lateCheckOutCharge) > 0
        ? [
            {
              id: `late-${checkInId}`,
              kind: 'late_checkout' as const,
              description: 'Late Check-Out Charges',
              amount: Number(input.lateCheckOutCharge),
              roomNumber: occupiedTargetRooms[0],
            },
          ]
        : []),
      ...(Number(input.extraBedCharge) > 0
        ? [
            {
              id: `xbed-${checkInId}`,
              kind: 'extra_bed' as const,
              description: 'Extra Bed Charges',
              amount: Number(input.extraBedCharge),
              roomNumber: occupiedTargetRooms[0],
            },
          ]
        : []),
      ...selectedServices.map((srv, idx) => ({
        id: `srv-${idx}`,
        kind: 'service' as const,
        description: srv.serviceName,
        amount: Number(srv.amount) || 0,
        roomNumber: occupiedTargetRooms[0],
      })),
    ];

    const previewBill = calculateBill({
      charges: previewCharges,
      payments: cleanPayments.map((p) => ({
        id: p.id,
        amount: p.amount,
        method: p.method,
        date: p.date,
      })),
      discount: disc,
      gstEnabled: Boolean(input.withGst),
      settings,
    });
    const effRate = previewBill.headlineGstRate;
    const gstAmt = previewBill.totalTax;
    const totalPayable = previewBill.grandTotal;
    const due = previewBill.balance;

    const mappedPayments = cleanPayments.map((p) => ({
      id: p.id,
      amount: p.amount,
      paymentMethod: p.method,
      date: p.date,
      notes: p.reference ? `Ref: ${p.reference}` : 'Check-In Payment',
    }));

    const newCheckin: GuestCheckIn = {
      id: checkInId,
      hotelId: session.hotelId,
      bookingId: input.linkedBookingId || checkInId,
      grcNumber,
      guestName: input.guestName.trim(),
      mobile: input.mobile.trim(),
      phone: input.mobile.trim(),
      email: input.email?.trim() || '',
      aadhaarNumber: input.aadhaarNumber.trim(),
      idType: input.idType || 'Aadhaar Card',
      idNumber: input.aadhaarNumber.trim(),
      ...(input.idProofFileData ? { idProofFileData: input.idProofFileData } : {}),
      ...(input.idProofBackFileData ? { idProofBackFileData: input.idProofBackFileData } : {}),
      address: input.address.trim(),
      nationality: input.nationality || 'Indian',
      comingFrom: input.comingFrom?.trim() || '',
      goingTo: input.goingTo?.trim() || '',
      purposeOfVisit: input.purposeOfVisit || 'Leisure',
      mealPlan: input.mealPlan || 'EP',
      companyName: input.companyName?.trim() || '',
      gstNumber: input.withGst ? input.gstNumber?.trim() || '' : '',
      bookingType:
        input.bookingType ||
        (input.bookingCategory === 'group'
          ? 'Group'
          : input.bookingCategory === 'corporate'
          ? 'Corporate'
          : input.bookingCategory === 'event'
          ? 'Event'
          : 'Individual'),
      bookingCategory: input.bookingCategory || 'individual',
      bookingSource: input.bookingSource || 'Walk-in',
      groupName: input.groupName?.trim() || undefined,
      eventVenueName: input.eventVenueName?.trim() || undefined,
      isSameDayStay: Boolean(input.isSameDayStay),
      stayHours: input.isSameDayStay ? input.stayHours : undefined,
      travelAgentId: input.travelAgentId || undefined,
      travelAgentName: input.travelAgentName || undefined,
      agentCommission: input.agentCommission || undefined,
      isGroupCheckIn: Boolean(
        occupiedTargetRooms.length > 1 || input.bookingCategory === 'group'
      ),
      roomNumber: occupiedTargetRooms.join(', '),
      roomType: matchedRoom?.category || 'Deluxe',
      roomRate: occupiedTargetRooms.length > 1 ? r2(roomGross / Math.max(1, nights)) : input.ratePerNight,
      nights,
      checkInDate: input.checkInDate,
      arrivalTime: input.arrivalTime || '',
      checkOutDate: input.checkOutDate,
      departureTime: input.departureTime || '',
      earlyCheckInCharge: Number(input.earlyCheckInCharge) || 0,
      lateCheckOutCharge: Number(input.lateCheckOutCharge) || 0,
      extraBedCharge: Number(input.extraBedCharge) || 0,
      adults: Math.max(1, Number(input.adults) || 1),
      children: Math.max(0, Number(input.children) || 0),
      discount: disc,
      discountAmount: disc,
      advanceAmount: adv,
      paymentMethod: effectivePayMethod,
      payments: mappedPayments,
      gstRate: effRate,
      gstAmount: gstAmt,
      isWithoutGst: !input.withGst,
      isCFormRequired: Boolean(input.isCFormRequired),
      cFormData: input.isCFormRequired ? input.cFormData : undefined,
      guestSignature: input.guestSignature || '',
      checkedInBy: session.username,
      bookedServices: selectedServices,
      extraCharges: extraList,
      status: 'Active',
    };

    let nextBookings = [...state.bookings];
    if (input.linkedBookingId) {
      nextBookings = nextBookings.map((b) =>
        b.id === input.linkedBookingId
          ? {
              ...b,
              grcNumber: b.grcNumber || grcNumber,
              status: 'Checked In',
              isCheckedIn: true,
              roomNumber: occupiedTargetRooms.join(', '),
              roomNumbers: occupiedTargetRooms,
              otherServices: [],
              ...(existingInv
                ? {}
                : {
                    discountAmount: disc,
                    gstRate: effRate,
                    gstAmount: gstAmt,
                    isWithoutGst: !input.withGst,
                    gstInvoice: Boolean(input.withGst),
                    taxRate: effRate,
                    taxAmount: gstAmt,
                    totalPayable,
                    advanceAmount: adv,
                    amountPaid: adv,
                    dueAmount: due,
                    paymentMethod: effectivePayMethod,
                    payments: mappedPayments,
                  }),
            }
          : b
      );
    } else {
      const walkinBooking: Booking = {
        id: checkInId,
        bookingNo: checkInId,
        grcNumber,
        hotelId: session.hotelId,
        guestName: input.guestName.trim(),
        customerName: input.guestName.trim(),
        mobile: input.mobile.trim(),
        email: input.email?.trim() || '',
        idType: input.idType || 'Aadhaar Card',
        idNumber: input.aadhaarNumber.trim(),
        aadhaarNumber: input.aadhaarNumber.trim(),
        address: input.address.trim(),
        nationality: input.nationality || 'Indian',
        companyName: input.companyName?.trim() || '',
        gstNumber: input.withGst ? input.gstNumber?.trim() || '' : '',
        checkInDate: input.checkInDate,
        arrivalTime: input.arrivalTime || '',
        checkOutDate: input.checkOutDate,
        departureTime: input.departureTime || '',
        nights,
        adults: Math.max(1, Number(input.adults) || 1),
        children: Math.max(0, Number(input.children) || 0),
        roomNumber: occupiedTargetRooms.join(', '),
        roomNumbers: occupiedTargetRooms,
        roomType: matchedRoom?.category || 'Deluxe',
        bookingAmount: roomGross,
        roomSubtotal: roomGross,
        discountAmount: disc,
        gstRate: effRate,
        gstAmount: gstAmt,
        isWithoutGst: !input.withGst,
        gstInvoice: Boolean(input.withGst),
        taxRate: effRate,
        taxAmount: gstAmt,
        totalPayable,
        advanceAmount: adv,
        amountPaid: adv,
        dueAmount: due,
        paymentMethod: effectivePayMethod,
        payments: mappedPayments,
        paymentStatus: due <= 0 && adv > 0 ? 'Fully Paid' : adv > 0 ? 'Partially Paid' : 'Unpaid',
        bookingSource: input.bookingSource || 'Walk-in',
        bookingType:
          input.bookingType ||
          (input.bookingCategory === 'group'
            ? 'Group'
            : input.bookingCategory === 'corporate'
            ? 'Corporate'
            : input.bookingCategory === 'event'
            ? 'Event'
            : 'Individual'),
        bookingCategory: input.bookingCategory || 'individual',
        groupName: input.groupName?.trim() || undefined,
        eventVenueName: input.eventVenueName?.trim() || undefined,
        isSameDayStay: Boolean(input.isSameDayStay),
        stayHours: input.isSameDayStay ? input.stayHours : undefined,
        travelAgentId: input.travelAgentId || undefined,
        travelAgentName: input.travelAgentName || undefined,
        agentCommission: input.agentCommission || undefined,
        status: 'Checked In',
        isCheckedIn: true,
        isCompleted: false,
        bookingDate: input.checkInDate,
      };
      nextBookings = [walkinBooking, ...nextBookings];
    }

    const nextCheckins = [newCheckin, ...state.checkins.filter((c) => c.id !== checkInId)];
    const nextRooms = state.rooms.map((rm) =>
      occupiedTargetRooms.includes(rm.number) ? { ...rm, status: 'Occupied' as RoomStatus } : rm
    );

    setState((prev) => ({
      ...prev,
      bookings: nextBookings,
      checkins: nextCheckins,
      rooms: nextRooms,
    }));

    setSyncing(true);
    const v2Res = await authoritativeCheckInV2Api(session, {
      bookingId: input.linkedBookingId || checkInId,
      checkin: {
        ...newCheckin,
        bookedRooms: occupiedTargetRooms.map((rmNo) => {
          const rm = state.rooms.find((r) => r.number === rmNo);
          const unitRate =
            occupiedTargetRooms.length > 1 && rm?.rate
              ? Number(rm.rate)
              : Number(input.ratePerNight) || Number(rm?.rate || 2000);
          return {
            roomNumber: rmNo,
            roomType: rm?.category || 'Deluxe',
            rate: unitRate,
            ratePerNight: unitRate,
          };
        }),
      },
      roomNumber: occupiedTargetRooms.join(', '),
      roomNumbers: occupiedTargetRooms,
      checkInDate: input.checkInDate,
      checkOutDate: input.checkOutDate,
      ratePerNight: occupiedTargetRooms.length > 1 ? r2(roomGross / Math.max(1, nights)) : input.ratePerNight,
      discount: disc,
      advanceAmount: adv,
      paymentMethod: effectivePayMethod,
      payments: cleanPayments,
      gstMode: input.gstMode || (!input.withGst ? 'non_gst' : undefined),
    });
    let res: { ok: boolean; error?: string } = v2Res;
    if (v2Res.ok) {
      await loadStateForSession(session);
    } else {
      const isNetworkErr = String(v2Res.error || '').toLowerCase().includes('network');
      if (isNetworkErr) {
        res = await syncLiveHotelDataApi(session, {
          bookings: nextBookings,
          checkins: nextCheckins,
          rooms: nextRooms,
        });
      }
    }
    setSyncing(false);

    const ciEmail = String(input.email || linkedBkg?.email || '').trim();
    if (res.ok && isValidEmail(ciEmail)) {
      void sendCheckInWelcomeEmailApi(session, {
        bookingId: checkInId,
        hotelName: hotelProfile?.name || 'DirectStay Hotel',
        hotelPhone: hotelProfile?.phoneNumber || hotelProfile?.phone || '',
        hotelAddress: hotelProfile?.address || '',
        guestName: input.guestName.trim(),
        roomNumber: occupiedTargetRooms.join(', '),
        roomType: matchedRoom?.category || 'Deluxe',
        checkInDate: input.checkInDate,
        checkOutDate: input.checkOutDate,
        checkOutTime: String((hotelProfile as any)?.checkOutTime || '11:00 AM'),
        wifiName: String((hotelProfile as any)?.wifiName || ''),
        wifiPassword: String((hotelProfile as any)?.wifiPassword || ''),
        recipientEmail: ciEmail,
      });
    }
    return res.ok ? { ok: true, checkInId, grcNumber } : { ok: false, error: res.error };
  };

  const performCheckout: PmsContextValue['performCheckout'] = async (input) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    const bkg = state.bookings.find((b) => b.id === input.bookingOrCheckInId);
    const chk = state.checkins.find(
      (c) =>
        c.id === input.bookingOrCheckInId ||
        c.bookingId === input.bookingOrCheckInId ||
        (bkg && c.bookingId === bkg.id)
    );
    if (!bkg && !chk) return { ok: false, error: 'Stay record not found' };

    const settings = normalizeBillSettings(hotelProfile);
    const targetId = bkg?.id || chk!.bookingId || chk!.id;
    const roomNumber = chk?.roomNumber || bkg?.roomNumber || '';
    const guestName = chk?.guestName || bkg?.guestName || 'Guest';
    const todayStr = getTodayIst();

    const existingPrimaryInv = state.invoices.find(
      (inv) => inv.bookingId === targetId && !inv.isSeparateInvoice
    );
    const lockedExistingNoGst = existingPrimaryInv
      ? existingPrimaryInv.isWithoutGst === true ||
        (existingPrimaryInv.gstRate !== undefined && Number(existingPrimaryInv.gstRate) <= 0) ||
        (existingPrimaryInv.gstRate === undefined && Number(existingPrimaryInv.gst || 0) <= 0)
      : false;
    const effectiveWithGst = existingPrimaryInv ? !lockedExistingNoGst : Boolean(input.withGst);

    const additionalCharges: BillCharge[] = [];
    if (Number(input.extraChargeAmt) > 0) {
      additionalCharges.push({
        id: `EXT-CO-${Date.now()}`,
        kind: 'other',
        description: input.extraChargeDesc?.trim() || 'Checkout Additional Charges',
        amount: Number(input.extraChargeAmt),
        date: todayStr,
        roomNumber,
      });
    }
    if (Number(input.lateCheckOutCharge) > 0) {
      additionalCharges.push({
        id: `EXT-LATE-CO-${Date.now()}`,
        kind: 'late_checkout',
        description: 'Late Check-Out Charges',
        amount: Number(input.lateCheckOutCharge),
        date: todayStr,
        roomNumber,
      });
    }

    if (Number(input.damageChargeAmt) > 0) {
      additionalCharges.push({
        id: `EXT-DMG-CO-${Date.now()}`,
        kind: 'fine',
        description: input.damageDesc?.trim() || 'Room Damage / Fine Charge',
        amount: Number(input.damageChargeAmt),
        date: todayStr,
        roomNumber,
      });
    }

    const additionalPayments: BillPayment[] =
      Array.isArray(input.payments) && input.payments.length > 0
        ? input.payments
            .filter((p) => Number(p.amount) > 0)
            .map((p, idx) => ({
              id: `PAY-CO-${Date.now()}-${idx}`,
              amount: r2(Number(p.amount)),
              method: p.method || input.paymentMethod || 'UPI',
              reference: p.reference,
              date: todayStr,
              note: p.note || 'Checkout Settlement',
            }))
        : Number(input.collectedNow) > 0
        ? [
            {
              id: `PAY-CO-${Date.now()}`,
              amount: r2(Number(input.collectedNow)),
              method: input.paymentMethod || 'UPI',
              date: todayStr,
              note: 'Checkout Settlement',
            },
          ]
        : [];
    const effectivePayMethodLabel =
      additionalPayments.length > 1
        ? additionalPayments.map((p) => p.method).join(' + ')
        : additionalPayments[0]?.method || input.paymentMethod || 'UPI';

    // The GST mode and billable nights picked on the check-out screen (the server applies the same).
    const coInclusive = input.gstMode ? input.gstMode === 'including_gst' : undefined;
    const coPatch = <T extends Record<string, any> | undefined>(r: T): T =>
      r
        ? ({
            ...r,
            ...(coInclusive !== undefined ? { roomRateIncludesGst: coInclusive } : {}),
            ...(input.billableNightsOverride ? { billableNightsOverride: input.billableNightsOverride } : {}),
          } as T)
        : r;
    const { folio, bill } = buildStayBill({
      booking: coPatch(bkg as any),
      checkin: coPatch(chk as any),
      posOrders: state.posOrders,
      laundryOrders: state.laundryOrders,
      waterBottles: state.waterBottles,
      rooms: state.rooms,
      settings,
      additionalCharges,
      additionalPayments,
      gstEnabledOverride: effectiveWithGst,
      discountOverride: Number(input.discount) || 0,
    });

    const allocated = existingPrimaryInv?.invoiceNumber
      ? { invoiceNumber: existingPrimaryInv.invoiceNumber, sequence: settings.nextInvoiceSequence }
      : allocateInvoiceNumber(state.invoices, settings);
    const invId = existingPrimaryInv?.id || `INV-${Date.now().toString().slice(-6)}`;

    const localInvoice = buildInvoiceRecord({
      id: invId,
      invoiceNumber: allocated.invoiceNumber,
      hotelId: session.hotelId,
      bookingId: targetId,
      checkInId: chk?.id,
      guestName,
      guestMobile: chk?.mobile || chk?.phone || bkg?.mobile || '',
      guestAddress: chk?.address || bkg?.address || '',
      companyName: chk?.companyName || bkg?.companyName || '',
      guestGstNumber: chk?.gstNumber || bkg?.gstNumber || '',
      roomNumbers: folio.roomNumbers.length ? folio.roomNumbers : [roomNumber],
      checkInDate: folio.checkInDate || bkg?.checkInDate || chk?.checkInDate || todayStr,
      checkOutDate: folio.checkOutDate || bkg?.checkOutDate || chk?.checkOutDate || todayStr,
      nights: folio.nights,
      bill,
      paymentMethod: input.paymentMethod || bkg?.paymentMethod || 'UPI',
      isSeparateInvoice: false,
      invoiceScope: 'Booking + Other Services',
      dateCreated: todayStr,
      invoiceStatus: 'Finalized',
    }) as Invoice;

    const apiGen = await generateLiveInvoiceApi(session, {
      id: localInvoice.id,
      invoiceNumber: localInvoice.invoiceNumber,
      bookingId: targetId,
      checkInId: chk?.id,
      guestName: localInvoice.guestName,
      guestMobile: localInvoice.guestMobile,
      companyName: localInvoice.companyName,
      guestGstNumber: localInvoice.guestGstNumber,
      gstNumber: localInvoice.gstNumber,
      roomNumber: localInvoice.roomNumber,
      checkInDate: localInvoice.checkInDate,
      checkOutDate: localInvoice.checkOutDate,
      nights: localInvoice.nights,
      roomCharges: localInvoice.roomCharges,
      overrideRoomCharges: localInvoice.roomCharges,
      extraBedCharges: localInvoice.extraBedCharges,
      extraPersonCharges: localInvoice.extraPersonCharges,
      earlyCheckInCharges: localInvoice.earlyCheckInCharges,
      lateCheckOutCharges: localInvoice.lateCheckOutCharges,
      foodCharges: localInvoice.foodCharges,
      overrideFoodCharges: localInvoice.foodCharges,
      waterCharges: localInvoice.waterCharges,
      laundryCharges: localInvoice.laundryCharges,
      serviceCharges: localInvoice.serviceCharges,
      fineCharges: localInvoice.fineCharges,
      otherCharges: localInvoice.otherCharges,
      discount: localInvoice.discount,
      overrideDiscount: localInvoice.discount,
      gstRate: localInvoice.gstRate,
      overrideGstRate: localInvoice.gstRate,
      foodGstRate: settings.foodGstRate,
      isWithoutGst: localInvoice.isWithoutGst,
      finalAmount: localInvoice.finalAmount,
      advancePaid: localInvoice.advancePaid,
      overrideAdvancePaid: localInvoice.advancePaid,
      ledgerLines: localInvoice.ledgerLines,
      taxRows: localInvoice.taxRows,
      overridePaymentMethod: localInvoice.paymentMethod,
      overrideInvoiceType: localInvoice.invoiceType,
      createSeparateInvoice: false,
      isSeparateInvoice: false,
    });

    const builtInvoice: Invoice =
      apiGen.ok && apiGen.invoice
        ? {
            ...localInvoice,
            ...apiGen.invoice,
            invoiceStatus: 'Finalized',
            dateCreated: localInvoice.dateCreated,
            guestAddress: localInvoice.guestAddress,
            roomNumbers: localInvoice.roomNumbers,
            ledgerLines: localInvoice.ledgerLines,
            taxRows: apiGen.invoice.taxRows || localInvoice.taxRows,
            amountInWords: apiGen.invoice.amountInWords || localInvoice.amountInWords,
          }
        : localInvoice;

    const effGstRate = bill.headlineGstRate;
    const gstAmt = bill.totalTax;
    const finalAmt = bill.grandTotal;
    const totalPaid = bill.receipts;
    const pending = bill.balance;
    const dirtyRoomList = folio.roomNumbers.length ? folio.roomNumbers : [roomNumber];

    const nextBookings = state.bookings.map((b) =>
      b.id === targetId
        ? {
            ...b,
            status: 'Checked Out',
            isCompleted: true,
            discountAmount: bill.discount,
            gstRate: effGstRate,
            gstAmount: gstAmt,
            isWithoutGst: !bill.isGstInvoice,
            gstInvoice: bill.isGstInvoice,
            taxRate: effGstRate,
            taxAmount: gstAmt,
            totalPayable: finalAmt,
            amountPaid: totalPaid,
            advanceAmount: totalPaid,
            dueAmount: pending,
            paymentMethod: input.paymentMethod || b.paymentMethod || 'UPI',
            paymentStatus: (
              pending <= 0 ? 'Fully Paid' : totalPaid > 0 ? 'Partially Paid' : 'Unpaid'
            ) as Booking['paymentStatus'],
            ...(Array.isArray(b.payments) && additionalPayments.length > 0
              ? {
                  payments: [
                    ...b.payments,
                    ...additionalPayments.map((p) => ({
                      id: p.id,
                      amount: p.amount,
                      paymentMethod: p.method,
                      date: p.date,
                      notes: p.note,
                    })),
                  ],
                }
              : {}),
          }
        : b
    );

    const nextCheckins = state.checkins.map((c) =>
      c.id === chk?.id || c.bookingId === targetId
        ? {
            ...c,
            status: 'Checked Out',
            checkedOutDateTime: new Date().toISOString(),
            discount: bill.discount,
            discountAmount: bill.discount,
            extraCharges: [
              ...(c.extraCharges || []),
              ...additionalCharges.map((ac) => ({
                id: ac.id,
                category: ac.kind === 'late_checkout' ? 'Late Check-Out' : 'Other',
                description: ac.description,
                amount: ac.amount,
                date: ac.date,
              })),
            ],
            payments: [
              ...(c.payments || []),
              ...additionalPayments.map((p) => ({
                id: p.id,
                amount: p.amount,
                paymentMethod: p.method,
                date: p.date,
                notes: p.note,
              })),
            ],
          }
        : c
    );

    const nextRooms = state.rooms.map((rm) =>
      dirtyRoomList.includes(rm.number) ? { ...rm, status: 'Dirty' as RoomStatus } : rm
    );

    const newHkTask: HousekeepingLog = {
      id: `HK-${Date.now().toString().slice(-6)}`,
      hotelId: session.hotelId,
      roomNumber: dirtyRoomList.join(', '),
      date: todayStr,
      assignedStaff: 'Housekeeping Team',
      cleaningType: 'Checkout Turnaround',
      status: 'Pending',
      notes: `Checkout cleaning after ${guestName}`,
    };

    const newNotif: AppNotificationItem = {
      id: `NTF-${Date.now().toString().slice(-6)}`,
      hotelId: session.hotelId,
      title: `Room ${dirtyRoomList.join(', ')} Checked Out — Dirty Alert`,
      message: `Housekeeping Alert: Room ${dirtyRoomList.join(', ')} (${guestName}) checked out and is now marked DIRTY for immediate turnaround cleaning.`,
      type: 'housekeeping',
      read: false,
      createdAt: new Date().toISOString(),
    };

    const nextCleaningLogs = [newHkTask, ...state.cleaningLogs];
    const nextNotifications = [newNotif, ...state.notifications];
    const nextInvoices = existingPrimaryInv
      ? state.invoices.map((i) => (i.id === existingPrimaryInv.id ? builtInvoice : i))
      : [builtInvoice, ...state.invoices.filter((i) => i.id !== builtInvoice.id)];

    setState((prev) => ({
      ...prev,
      bookings: nextBookings,
      checkins: nextCheckins,
      rooms: nextRooms,
      cleaningLogs: nextCleaningLogs,
      notifications: nextNotifications,
      invoices: nextInvoices,
    }));

    setSyncing(true);
    const v2Checkout = await authoritativeCheckoutFinalizeV2Api(session, {
      bookingId: targetId,
      checkinId: chk?.id || targetId,
      checkOutDate: todayStr,
      discountOverride: bill.discount,
      discount: bill.discount,
      lateCheckOutCharge: Number(input.lateCheckOutCharge || 0),
      extraChargeDesc: input.extraChargeDesc,
      extraChargeAmt: Number(input.extraChargeAmt || 0),
      additionalCharges,
      // Split Room & Food: settlements go ONLY via splitRoomPayments/splitFoodPayments (exact web parity);
      // sending them again in additionalPayments double-counts receipts on the stay folio.
      additionalPayments: input.splitRoomAndFood ? [] : additionalPayments,
      withGst: bill.isGstInvoice,
      gstMode:
        input.gstMode ||
        (!bill.isGstInvoice ? 'non_gst' : settings.roomRateIncludesGst ? 'including_gst' : 'gst_extra'),
      overrideGstRate: bill.isGstInvoice ? input.gstRate ?? settings.roomGstRate : 0,
      overrideFoodGstRate: settings.foodGstRate,
      paymentMethod: effectivePayMethodLabel,
      splitRoomAndFood: Boolean(input.splitRoomAndFood),
      splitRoomPayments: input.splitRoomAndFood
        ? (input.splitRoomPayments || []).map((p, idx) => ({
            id: `MOB-CO-${Date.now()}-room-${idx + 1}`,
            amount: r2(Number(p.amount) || 0),
            method: p.method,
            date: todayStr,
            reference: p.reference,
            note: p.note || 'Room Bill Settlement',
          }))
        : undefined,
      splitFoodPayments: input.splitRoomAndFood
        ? (input.splitFoodPayments || []).map((p, idx) => ({
            id: `MOB-CO-${Date.now()}-food-${idx + 1}`,
            amount: r2(Number(p.amount) || 0),
            method: p.method,
            date: todayStr,
            reference: p.reference,
            note: p.note || 'Food Bill Settlement',
          }))
        : undefined,
      foodGstEnabled: input.foodGstEnabled,
      allowCreditCheckout: Boolean(input.allowCreditCheckout),
      ...(input.billableNightsOverride ? { billableNightsOverride: input.billableNightsOverride } : {}),
      ...(input.guestEdits && Object.keys(input.guestEdits).length ? { guestEdits: input.guestEdits } : {}),
    });
    let res: { ok: boolean; error?: string } = v2Checkout;
    if (v2Checkout.ok) {
      await loadStateForSession(session);
    } else {
      res = await syncLiveHotelDataApi(session, {
        bookings: nextBookings,
        checkins: nextCheckins,
        rooms: nextRooms,
        cleaningLogs: nextCleaningLogs,
        notifications: nextNotifications,
        invoices: nextInvoices,
      });
    }
    setSyncing(false);

    // Auto-dispatch #6 Guest Tax Invoice & #9 Checkout Thank You Emails from Mobile App
    const coEmail = String(chk?.email || bkg?.email || '').trim();
    if (res.ok && isValidEmail(coEmail)) {
      const hName = hotelProfile?.name || 'DirectStay Hotel';
      const hPhone = hotelProfile?.phoneNumber || hotelProfile?.phone || '';
      const hAddr = hotelProfile?.address || '';
      const invNo = String(builtInvoice.invoiceNumber || builtInvoice.id);
      void sendGuestInvoiceEmailApi(session, {
        hotelName: hName,
        hotelGstin: hotelProfile?.gstNumber || '',
        hotelAddress: hAddr,
        hotelPhone: hPhone,
        guestName,
        invoiceNumber: invNo,
        roomNumber: dirtyRoomList.join(', ') || roomNumber,
        checkInDate: String(builtInvoice.checkInDate || chk?.checkInDate || bkg?.checkInDate || todayStr),
        checkOutDate: String(builtInvoice.checkOutDate || todayStr),
        tariffAmount: bill.legacy.roomCharges,
        foodCharges: bill.legacy.foodCharges,
        otherCharges: r2(
          bill.legacy.waterCharges +
            bill.legacy.laundryCharges +
            bill.legacy.serviceCharges +
            bill.legacy.otherCharges +
            bill.legacy.fineCharges
        ),
        discount: bill.discount,
        cgst: bill.cgst,
        sgst: bill.sgst,
        totalAmount: bill.grandTotal,
        amountPaid: bill.receipts,
        balanceDue: bill.balance,
        isWithoutGst: !bill.isGstInvoice,
        paymentMode: String(input.paymentMethod || builtInvoice.paymentMethod || 'UPI'),
        recipientEmail: coEmail,
      });
      void sendCheckoutThankYouEmailApi(session, {
        bookingId: targetId,
        hotelName: hName,
        hotelPhone: hPhone,
        hotelAddress: hAddr,
        guestName,
        roomNumber: dirtyRoomList.join(', ') || roomNumber,
        checkInDate: String(builtInvoice.checkInDate || chk?.checkInDate || bkg?.checkInDate || todayStr),
        checkOutDate: String(builtInvoice.checkOutDate || todayStr),
        invoiceNumber: invNo,
        totalAmount: bill.grandTotal,
        reviewUrl: String((hotelProfile as any)?.googleReviewUrl || ''),
        recipientEmail: coEmail,
      });
    }
    return res.ok
      ? {
          ok: true,
          invoice: v2Checkout.data?.invoice || builtInvoice,
          foodInvoice: v2Checkout.data?.foodInvoice,
        }
      : { ok: false, error: res.error };
  };

  const generateSeparateOrNewInvoice: PmsContextValue['generateSeparateOrNewInvoice'] = async (
    input
  ) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    const bkg = state.bookings.find((b) => b.id === input.bookingId);
    const chk = state.checkins.find(
      (c) => c.bookingId === input.bookingId || c.id === input.bookingId
    );
    if (!bkg && !chk) return { ok: false, error: 'Booking not found' };

    const targetId = bkg?.id || chk!.bookingId || chk!.id;
    const settings = normalizeBillSettings(hotelProfile);
    const existingForBooking = state.invoices.filter((inv) => inv.bookingId === targetId);
    const isSeparate = existingForBooking.length > 0;
    const todayStr = getTodayIst();

    const scopedBkg = !input.includeServices && bkg ? { ...bkg, otherServices: [] } : bkg;
    const scopedChk =
      !input.includeServices && chk
        ? {
            ...chk,
            extraCharges: (chk.extraCharges || []).filter((ec) => {
              const cat = String(ec.category || '').toLowerCase();
              return (
                cat.includes('extra bed') ||
                cat.includes('early check') ||
                cat.includes('late check')
              );
            }),
          }
        : chk;

    const { folio, bill } = buildStayBill({
      booking: scopedBkg,
      checkin: scopedChk,
      posOrders: input.includeServices ? state.posOrders : [],
      laundryOrders: input.includeServices ? state.laundryOrders : [],
      waterBottles: input.includeServices ? state.waterBottles : [],
      rooms: state.rooms,
      settings,
      gstEnabledOverride: Boolean(input.withGst),
    });

    const allocated = allocateInvoiceNumber(state.invoices, settings);
    const newInvId = isSeparate
      ? `INV-SEP-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`
      : `INV-${Date.now().toString().slice(-6)}`;
    const primaryRoom = chk?.roomNumber || bkg?.roomNumber || '';

    const localInvoice = buildInvoiceRecord({
      id: newInvId,
      invoiceNumber: allocated.invoiceNumber,
      hotelId: session.hotelId,
      bookingId: targetId,
      checkInId: chk?.id,
      guestName: chk?.guestName || bkg?.guestName || 'Guest',
      guestMobile: chk?.mobile || chk?.phone || bkg?.mobile || '',
      guestAddress: chk?.address || bkg?.address || '',
      companyName: chk?.companyName || bkg?.companyName || '',
      guestGstNumber: chk?.gstNumber || bkg?.gstNumber || '',
      roomNumbers: folio.roomNumbers.length ? folio.roomNumbers : [primaryRoom],
      checkInDate: folio.checkInDate || bkg?.checkInDate || chk?.checkInDate || todayStr,
      checkOutDate: folio.checkOutDate || bkg?.checkOutDate || chk?.checkOutDate || todayStr,
      nights: folio.nights,
      bill,
      paymentMethod: bkg?.paymentMethod || chk?.paymentMethod || 'UPI',
      isSeparateInvoice: isSeparate,
      parentInvoiceId: existingForBooking[0]?.id,
      invoiceScope: input.includeServices ? 'Booking + Other Services' : 'Only Booking',
      dateCreated: todayStr,
      invoiceStatus: 'Generated',
    }) as Invoice;

    const apiGen = await generateLiveInvoiceApi(session, {
      id: localInvoice.id,
      invoiceNumber: localInvoice.invoiceNumber,
      bookingId: targetId,
      checkInId: chk?.id,
      guestName: localInvoice.guestName,
      guestMobile: localInvoice.guestMobile,
      companyName: localInvoice.companyName,
      guestGstNumber: localInvoice.guestGstNumber,
      gstNumber: localInvoice.gstNumber,
      roomNumber: localInvoice.roomNumber,
      checkInDate: localInvoice.checkInDate,
      checkOutDate: localInvoice.checkOutDate,
      nights: localInvoice.nights,
      roomCharges: localInvoice.roomCharges,
      overrideRoomCharges: localInvoice.roomCharges,
      extraBedCharges: localInvoice.extraBedCharges,
      extraPersonCharges: localInvoice.extraPersonCharges,
      earlyCheckInCharges: localInvoice.earlyCheckInCharges,
      lateCheckOutCharges: localInvoice.lateCheckOutCharges,
      foodCharges: localInvoice.foodCharges,
      overrideFoodCharges: localInvoice.foodCharges,
      waterCharges: localInvoice.waterCharges,
      laundryCharges: localInvoice.laundryCharges,
      serviceCharges: localInvoice.serviceCharges,
      fineCharges: localInvoice.fineCharges,
      otherCharges: localInvoice.otherCharges,
      discount: localInvoice.discount,
      overrideDiscount: localInvoice.discount,
      gstRate: localInvoice.gstRate,
      overrideGstRate: localInvoice.gstRate,
      foodGstRate: settings.foodGstRate,
      isWithoutGst: localInvoice.isWithoutGst,
      finalAmount: localInvoice.finalAmount,
      advancePaid: localInvoice.advancePaid,
      overrideAdvancePaid: localInvoice.advancePaid,
      ledgerLines: localInvoice.ledgerLines,
      taxRows: localInvoice.taxRows,
      createSeparateInvoice: isSeparate,
      isSeparateInvoice: isSeparate,
      parentInvoiceId: existingForBooking[0]?.id,
      overridePaymentMethod: localInvoice.paymentMethod,
      overrideInvoiceType: localInvoice.invoiceType,
    });

    const finalInvoice: Invoice =
      apiGen.ok && apiGen.invoice
        ? {
            ...localInvoice,
            ...apiGen.invoice,
            isWithoutGst: localInvoice.isWithoutGst,
            isSeparateInvoice: isSeparate,
            gstRate: localInvoice.gstRate,
            dateCreated: localInvoice.dateCreated,
            guestAddress: localInvoice.guestAddress,
            roomNumbers: localInvoice.roomNumbers,
            invoiceScope: localInvoice.invoiceScope,
            ledgerLines: localInvoice.ledgerLines,
            taxRows: apiGen.invoice.taxRows || localInvoice.taxRows,
            amountInWords: apiGen.invoice.amountInWords || localInvoice.amountInWords,
          }
        : localInvoice;

    const nextInvoices = [
      finalInvoice,
      ...state.invoices.filter((i) => i.id !== finalInvoice.id),
    ];
    setState((prev) => ({ ...prev, invoices: nextInvoices }));
    await syncLiveHotelDataApi(session, { invoices: nextInvoices });
    return { ok: true, invoice: finalInvoice };
  };

  const updateRoomStatusOrRate: PmsContextValue['updateRoomStatusOrRate'] = async (
    roomId,
    status,
    newRate
  ) => {
    if (!session) return;
    const nextRooms = state.rooms.map((r) =>
      r.id === roomId
        ? {
            ...r,
            status,
            rate: newRate !== undefined && newRate > 0 ? newRate : r.rate,
          }
        : r
    );
    setState((prev) => ({ ...prev, rooms: nextRooms }));
    await syncLiveHotelDataApi(session, { rooms: nextRooms });
  };

  const addRoomEntity: PmsContextValue['addRoomEntity'] = async (input) => {
    if (!session) return;
    const newRoom: Room = {
      id: `RM-${Date.now().toString().slice(-6)}`,
      hotelId: session.hotelId,
      number: input.number.trim(),
      category: input.category.trim() || 'Deluxe',
      floor: input.floor.trim() || '1st Floor',
      bedType: input.bedType.trim() || 'King Bed',
      rate: Number(input.rate) || 2000,
      status: 'Available',
      maxOccupancy: 3,
      amenities: ['AC', 'Wi-Fi', 'TV'],
    };
    const nextRooms = [...state.rooms, newRoom];
    setState((prev) => ({ ...prev, rooms: nextRooms }));
    await syncLiveHotelDataApi(session, { rooms: nextRooms });
  };

  const addBulkRooms: PmsContextValue['addBulkRooms'] = async (roomsToAdd) => {
    if (!session) return { createdCount: 0, skippedDuplicates: [] };
    const existingNums = new Set(
      state.rooms.map((r) => String(r.number || '').trim().toLowerCase())
    );
    const seenBatch = new Set<string>();
    const skippedDuplicates: string[] = [];
    const created: Room[] = [];
    const baseTs = Date.now();

    roomsToAdd.forEach((item, idx) => {
      const cleanNum = String(item.number || '').trim();
      if (!cleanNum) return;
      const key = cleanNum.toLowerCase();
      if (existingNums.has(key) || seenBatch.has(key)) {
        skippedDuplicates.push(cleanNum);
        return;
      }
      seenBatch.add(key);
      created.push({
        id: `RM-${baseTs}-${idx}`,
        hotelId: session.hotelId,
        number: cleanNum,
        category: String(item.category || 'Deluxe').trim() || 'Deluxe',
        floor: String(item.floor || '1st Floor').trim() || '1st Floor',
        bedType: String(item.bedType || 'Queen').trim() || 'Queen',
        rate: Math.max(0, Number(item.rate) || 2000),
        status: 'Available',
        maxOccupancy: 3,
        amenities: ['AC', 'Wi-Fi', 'TV'],
      });
    });

    if (created.length > 0) {
      const nextRooms = [...state.rooms, ...created];
      setState((prev) => ({ ...prev, rooms: nextRooms }));
      await syncLiveHotelDataApi(session, { rooms: nextRooms });
    }
    return { createdCount: created.length, skippedDuplicates };
  };

  const createPosOrder: PmsContextValue['createPosOrder'] = async (input) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    if (input.items.length === 0) return { ok: false, error: 'Cart is empty' };
    const settings = normalizeBillSettings(hotelProfile);
    const itemsSubtotal = r2(input.items.reduce((s, i) => s + i.price * i.quantity, 0));
    const packaging = r2(Math.max(0, Number(input.packagingCharge || 0)));
    const subtotal = input.subtotal !== undefined ? r2(input.subtotal) : r2(itemsSubtotal + packaging);
    const discount = r2(Math.max(0, Number(input.discount || 0)));
    const isWithoutGst = Boolean(input.isWithoutGst);
    const gstRate = isWithoutGst ? 0 : Number(input.gstRate ?? settings.foodGstRate ?? 5);
    const taxAmt =
      input.taxAmount !== undefined
        ? r2(input.taxAmount)
        : isWithoutGst
        ? 0
        : r2((Math.max(0, subtotal - discount) * gstRate) / 100);
    const totalAmount =
      input.grandTotal !== undefined
        ? r2(input.grandTotal)
        : r2(Math.max(0, subtotal - discount) + taxAmt);

    const resolvedOrderType =
      input.orderType || (input.postToRoom ? 'Room Service' : input.tableNumber ? 'Dine In' : 'Takeaway');
    const rmTrim = (input.roomNumber || '').trim();
    const activeChk =
      resolvedOrderType === 'Room Service' && rmTrim
        ? state.checkins.find(
            (c) =>
              (input.checkInId && c.id === input.checkInId) ||
              (String(c.roomNumber) === rmTrim && c.status !== 'Checked Out')
          )
        : undefined;
    const activeBkg =
      resolvedOrderType === 'Room Service'
        ? state.bookings.find(
            (b) =>
              (input.bookingId && b.id === input.bookingId) ||
              (activeChk && b.id === activeChk.bookingId) ||
              (rmTrim &&
                String(b.roomNumber) === rmTrim &&
                (b.isCheckedIn || b.status === 'Checked In') &&
                !b.isCompleted &&
                b.status !== 'Checked Out')
          )
        : undefined;

    const nowIso = new Date().toISOString();
    const todayStr = input.orderDate && /^\d{4}-\d{2}-\d{2}$/.test(input.orderDate)
      ? input.orderDate
      : getTodayIst();
    const istTime = input.orderTime || getIstTimestamp().slice(11, 16);
    const seqSuffix = Date.now().toString().slice(-5);
    const amountPaid =
      input.amountPaid !== undefined
        ? r2(input.amountPaid)
        : input.postToRoom || input.isHeld || input.isOpenCheck
        ? 0
        : totalAmount;
    const balanceDue =
      input.balanceDue !== undefined
        ? r2(Math.max(0, input.balanceDue))
        : input.postToRoom
        ? totalAmount
        : r2(Math.max(0, totalAmount - amountPaid));
    const payStatus =
      input.paymentStatus ||
      (input.postToRoom
        ? 'Unpaid (Room Folio)'
        : input.isHeld || input.isOpenCheck
        ? amountPaid > 0
          ? 'Partially Paid'
          : 'Unpaid'
        : balanceDue <= 0.5
        ? 'Paid'
        : amountPaid > 0.5
        ? 'Partially Paid'
        : 'Unpaid');

    const orderItems: PosOrderItem[] = input.items.map((it) => ({
      itemId: it.itemId,
      name: it.name,
      itemName: it.name,
      quantity: it.quantity,
      qty: it.quantity,
      price: r2(it.price),
      menuPrice: it.menuPrice !== undefined ? r2(it.menuPrice) : r2(it.price),
      total: r2(it.price * it.quantity),
      taxRate: it.taxRate ?? gstRate,
      variant: it.variant,
      addons: it.addons,
      notes: it.notes,
      kitchenStation: it.kitchenStation || 'Main Kitchen',
      itemStatus: 'Pending',
    }));

    const newOrder: PosOrder = {
      id: `POS-${Date.now().toString().slice(-6)}`,
      orderNumber: `KOT-${seqSuffix}`,
      kotNumber: `KOT-${seqSuffix}`,
      hotelId: session.hotelId,
      bookingId: input.bookingId || activeBkg?.id || activeChk?.bookingId || undefined,
      checkInId: input.checkInId || activeChk?.id || undefined,
      checkinId: input.checkInId || activeChk?.id || undefined,
      orderType: resolvedOrderType,
      roomNumber: rmTrim || undefined,
      tableNumber: input.tableNumber?.trim() || undefined,
      tableNo: input.tableNumber?.trim() || undefined,
      pax: input.pax,
      waiterName: input.waiterName?.trim() || undefined,
      guestName:
        input.guestName?.trim() ||
        activeChk?.guestName ||
        activeBkg?.guestName ||
        (resolvedOrderType === 'Takeaway' ? 'Takeaway Guest' : 'Walk-in Diner'),
      customerName:
        input.guestName?.trim() || activeChk?.guestName || activeBkg?.guestName || 'Walk-in Diner',
      customerPhone: input.customerPhone?.trim() || undefined,
      items: orderItems,
      subtotal,
      discount,
      discountType: input.discountType,
      discountValue: input.discountValue,
      packagingCharge: packaging > 0 ? packaging : undefined,
      pickupTime: input.pickupTime?.trim() || undefined,
      taxAmount: taxAmt,
      gstAmount: taxAmt,
      gstRate,
      isWithoutGst,
      totalAmount,
      grandTotal: totalAmount,
      postToRoomBill: input.postToRoom,
      isPaid: payStatus === 'Paid',
      amountPaid,
      balanceDue,
      paymentStatus: payStatus,
      paymentMethod: input.postToRoom ? 'Room Charge' : input.paymentMethod || 'Cash',
      payments:
        input.payments ||
        (!input.postToRoom && amountPaid > 0
          ? [{ id: `PPAY-${Date.now()}`, method: input.paymentMethod || 'Cash', amount: amountPaid, date: todayStr }]
          : []),
      status: input.isHeld
        ? 'Held'
        : input.isOpenCheck
        ? 'Open'
        : input.kotStatus === 'Served'
        ? 'Completed'
        : 'KOT Sent',
      kotStatus: input.isHeld ? undefined : input.kotStatus || 'KOT Sent',
      isOpenCheck: Boolean(input.isOpenCheck),
      isHeld: Boolean(input.isHeld),
      instructions: input.instructions?.trim() || undefined,
      priceOverrides: input.priceOverrides,
      date: todayStr,
      createdAt: nowIso,
      dateTime: `${todayStr} ${istTime}`,
    };

    const nextOrders = [newOrder, ...state.posOrders];
    setState((prev) => ({ ...prev, posOrders: nextOrders }));
    const v2Pos = await authoritativePosOrderV2Api(session, newOrder);
    if (v2Pos.ok) {
      void loadStateForSession(session);
      return { ok: true, order: v2Pos.data?.order || newOrder };
    }
    const res = await syncLiveHotelDataApi(session, { posOrders: nextOrders });
    return res.ok ? { ok: true, order: newOrder } : { ok: false, error: res.error };
  };

  const updatePosOrder: PmsContextValue['updatePosOrder'] = async (orderId, patch) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    const nextOrders = state.posOrders.map((o) =>
      o.id === orderId ? { ...o, ...patch } : o
    );
    setState((prev) => ({ ...prev, posOrders: nextOrders }));
    // Item edits go through the authoritative POS API (same as /admin): it
    // recomputes the bill, updates the room folio and stores the order, so the
    // next live refresh does not bring the old order back.
    const edited = nextOrders.find((o) => o.id === orderId);
    if (edited && Array.isArray((patch as any).items)) {
      const v2 = await authoritativePosOrderV2Api(session, edited as any, undefined, `edit-${Date.now()}`);
      if (v2.ok) {
        await loadStateForSession(session);
        return { ok: true };
      }
      return { ok: false, error: v2.error || 'Could not update order on server.' };
    }
    const res = await syncLiveHotelDataApi(session, { posOrders: nextOrders });
    return res.ok ? { ok: true } : { ok: false, error: res.error };
  };

  const deletePosOrder: PmsContextValue['deletePosOrder'] = async (orderId) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    const nextOrders = state.posOrders.filter((o) => o.id !== orderId);
    setState((prev) => ({ ...prev, posOrders: nextOrders }));
    const res = await syncLiveHotelDataApi(session, { posOrders: nextOrders });
    return res.ok ? { ok: true } : { ok: false, error: res.error };
  };

  const addPosMenuItem: PmsContextValue['addPosMenuItem'] = async (input) => {
    if (!session) return;
    const item: PosItem = {
      id: `ITEM-${Date.now().toString().slice(-6)}`,
      hotelId: session.hotelId,
      name: input.name.trim(),
      category: input.category.trim() || 'Main Course',
      subcategory: input.subcategory?.trim() || undefined,
      subCategory: input.subcategory?.trim() || undefined,
      price: Number(input.price) || 150,
      isVeg: true,
      isAvailable: true,
      available: true,
      isActive: true,
      kitchenStation: 'Main Kitchen',
      prepTime: 15,
    };
    const nextItems = [...state.posItems, item];
    setState((prev) => ({ ...prev, posItems: nextItems }));
    await syncLiveHotelDataApi(session, { posItems: nextItems });
  };

  const upsertPosMenuItem: PmsContextValue['upsertPosMenuItem'] = async (item) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    const normalized: PosItem = {
      ...item,
      hotelId: item.hotelId || session.hotelId,
      subcategory: item.subCategory || item.subcategory,
      subCategory: item.subCategory || item.subcategory,
      isAvailable: item.available !== false && item.isAvailable !== false,
      available: item.available !== false && item.isAvailable !== false,
      isActive: item.isActive !== false,
    };
    const exists = state.posItems.some((m) => m.id === normalized.id);
    const nextItems = exists
      ? state.posItems.map((m) => (m.id === normalized.id ? normalized : m))
      : [normalized, ...state.posItems];
    setState((prev) => ({ ...prev, posItems: nextItems }));
    const res = await syncLiveHotelDataApi(session, { posItems: nextItems });
    return res.ok ? { ok: true } : { ok: false, error: res.error };
  };

  const deletePosMenuItem: PmsContextValue['deletePosMenuItem'] = async (itemId) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    const nextItems = state.posItems.filter((m) => m.id !== itemId);
    setState((prev) => ({ ...prev, posItems: nextItems }));
    const res = await syncLiveHotelDataApi(session, { posItems: nextItems });
    return res.ok ? { ok: true } : { ok: false, error: res.error };
  };

  const updateAllPosMenuItems: PmsContextValue['updateAllPosMenuItems'] = async (items) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    const nextItems = items.map((m) => ({ ...m, hotelId: m.hotelId || session.hotelId }));
    setState((prev) => ({ ...prev, posItems: nextItems }));
    const res = await syncLiveHotelDataApi(session, { posItems: nextItems });
    return res.ok ? { ok: true } : { ok: false, error: res.error };
  };

  const savePosCategories: PmsContextValue['savePosCategories'] = async (categories) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    const nextCats = categories.map((c) => ({ ...c, hotelId: c.hotelId || session.hotelId }));
    setState((prev) => ({ ...prev, posCategories: nextCats }));
    const res = await syncLiveHotelDataApi(session, { posCategories: nextCats });
    return res.ok ? { ok: true } : { ok: false, error: res.error };
  };

  const savePosTables: PmsContextValue['savePosTables'] = async (tables) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    const nextTables = tables.map((t) => ({ ...t, hotelId: t.hotelId || session.hotelId }));
    setState((prev) => ({ ...prev, posTables: nextTables }));
    const res = await syncLiveHotelDataApi(session, { posTables: nextTables });
    return res.ok ? { ok: true } : { ok: false, error: res.error };
  };

  const savePosAdvanceBookings: PmsContextValue['savePosAdvanceBookings'] = async (bookingsList) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    const next = bookingsList.map((b) => ({ ...b, hotelId: b.hotelId || session.hotelId }));
    setState((prev) => ({ ...prev, posAdvanceBookings: next }));
    const res = await syncLiveHotelDataApi(session, { posAdvanceBookings: next });
    return res.ok ? { ok: true } : { ok: false, error: res.error };
  };

  const ensureHallInvoice: PmsContextValue['ensureHallInvoice'] = async (booking) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    if (!hasOwnHallBill(booking)) return { ok: false, error: 'This hall booking has no own bill (it is on a room bill or cancelled).' };
    const current = (state.invoices || []) as any[];
    const old = findHallInvoice(current, String(booking.id));
    let invoiceNumber = old?.invoiceNumber;
    const id = old?.id || `INV-HALL-${booking.id}`;
    if (!invoiceNumber) {
      const gst = Number(booking.gstRate) > 0;
      const num = await allocateInvoiceNumberApi(session, {
        series: gst ? 'GST' : 'NON_GST',
        invoiceId: id,
        bookingId: String(booking.id),
        exemptionReason: gst ? undefined : 'Hall booking without GST',
      });
      if (!num.ok || !num.invoiceNumber) return { ok: false, error: num.error || 'Could not get an invoice number.' };
      invoiceNumber = num.invoiceNumber;
    }
    const made = buildHallInvoiceRecord({
      booking,
      hotel: hotelProfile as any,
      hotelId: session.hotelId,
      id,
      invoiceNumber,
      dateCreated: old?.dateCreated,
    });
    const next = [made, ...current.filter((i: any) => i.id !== id)];
    setState((prev) => ({ ...prev, invoices: next as any }));
    const res = await syncLiveHotelDataApi(session, { invoices: next as any });
    if (!res.ok) return { ok: false, error: res.error || 'The invoice was not saved.' };
    return { ok: true, invoice: made };
  };

  // Full /admin-parity revision: the server treats payments and extraCharges
  // as complete lists, so the caller sends every row (old + new), never a delta.
  const reviseCheckoutFull: PmsContextValue['reviseCheckoutFull'] = async (payload) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    setSyncing(true);
    const res = await authoritativeReviseCheckoutV2Api(session, payload);
    if (res.ok) {
      await loadStateForSession(session);
      setSyncing(false);
      return { ok: true };
    }
    setSyncing(false);
    return { ok: false, error: res.error || 'Could not revise checkout on server.' };
  };

  // Linen laundry: the server owns the counts. Merge the rows it changed (by id) so the screen updates at once.
  const upsertById = (prev: any[], changed: any) => {
    if (!Array.isArray(changed) || !changed.length) return prev;
    const map = new Map(changed.filter((x: any) => x && x.id).map((x: any) => [String(x.id), x]));
    const out = prev.map((x: any) => (map.has(String(x.id)) ? map.get(String(x.id)) : x));
    const have = new Set(prev.map((x: any) => String(x.id)));
    for (const x of changed) if (x && x.id && !have.has(String(x.id))) out.unshift(x);
    return out;
  };
  const runLinenAction: PmsContextValue['runLinenAction'] = async (action, body) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    const res = await linenLaundryActionApi(session, action, body);
    if (!res.ok) return { ok: false, error: res.error || 'Could not save the laundry change.' };
    const d = res.data || {};
    setState((prev) => ({
      ...prev,
      inventoryProducts: upsertById(prev.inventoryProducts, d.inventoryProducts),
      laundryOrders: upsertById(prev.laundryOrders, d.laundryOrders),
      expenses: upsertById(prev.expenses, d.expenses),
    }));
    return { ok: true, data: d };
  };
  const payLaundryExpense: PmsContextValue['payLaundryExpense'] = async (expenseId, amount, paymentMethod) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    const res = await payExpenseV2Api(session, expenseId, { amount: amount > 0 ? amount : undefined, paymentMethod });
    if (!res.ok) return { ok: false, error: res.error };
    const exp = res.data?.expense;
    if (exp) setState((prev) => ({ ...prev, expenses: upsertById(prev.expenses, [exp]) }));
    return { ok: true };
  };

  // Continue / Extend Stay and Late Check-Out use the same server endpoints as /admin. The server checks the
  // room is free, keeps the booking and payments, writes the audit log; the app then reloads from the server.
  const extendStay: PmsContextValue['extendStay'] = async (input) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    setSyncing(true);
    const res = await authoritativeExtendStayV2Api(session, input);
    if (res.ok) await loadStateForSession(session);
    setSyncing(false);
    return res.ok ? { ok: true, data: res.data } : { ok: false, error: res.error || 'Could not extend the stay.' };
  };

  const setLateCheckOut: PmsContextValue['setLateCheckOut'] = async (input) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    setSyncing(true);
    const res = await authoritativeLateCheckoutV2Api(session, input);
    if (res.ok) await loadStateForSession(session);
    setSyncing(false);
    return res.ok ? { ok: true, data: res.data } : { ok: false, error: res.error || 'Could not save late check-out.' };
  };

  const reviseCheckout: PmsContextValue['reviseCheckout'] = async (input) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    const todayStr = getTodayIst();
    const mappedPays = (input.payments || [])
      .filter((p) => Number(p.amount) > 0)
      .map((p, idx) => ({
        id: `REV-PAY-${Date.now()}-${idx}`,
        amount: r2(Number(p.amount)),
        method: p.method || 'UPI',
        paymentMethod: p.method || 'UPI',
        reference: p.reference,
        date: todayStr,
      }));
    setSyncing(true);
    const v2Rev = await authoritativeReviseCheckoutV2Api(session, {
      stayId: input.stayId,
      bookingId: input.stayId,
      checkinId: input.stayId,
      discountOverride: r2(Math.max(0, Number(input.discount) || 0)),
      extraCharges:
        Number(input.extraChargeAmt) > 0
          ? [
              {
                id: `REV-EXT-${Date.now()}`,
                kind: 'other',
                description: input.extraChargeDesc?.trim() || 'Revised Extra Charge',
                amount: r2(Number(input.extraChargeAmt)),
                date: todayStr,
              },
            ]
          : undefined,
      payments: mappedPays,
      reason: input.reason?.trim() || 'Checkout revised from mobile app',
    });
    if (v2Rev.ok) {
      await loadStateForSession(session);
      setSyncing(false);
      return { ok: true };
    }
    setSyncing(false);
    return { ok: false, error: v2Rev.error || 'Could not revise checkout on server.' };
  };

  const undoCheckout: PmsContextValue['undoCheckout'] = async (invoiceOrStayId, reason) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    const orig =
      state.invoices.find((i) => i.id === invoiceOrStayId) ||
      state.invoices.find(
        (i) =>
          !i.isSeparateInvoice &&
          i.invoiceStatus !== 'Superseded' &&
          i.invoiceType !== 'Credit Note' &&
          (i.bookingId === invoiceOrStayId || i.checkInId === invoiceOrStayId)
      );
    const matchedStayBkg = state.bookings.find(
      (b) => b.id === invoiceOrStayId || (orig && b.id === orig.bookingId)
    );
    const matchedStayChk = state.checkins.find(
      (c) =>
        c.id === invoiceOrStayId ||
        c.bookingId === invoiceOrStayId ||
        (orig && (c.id === orig.checkInId || c.bookingId === orig.bookingId))
    );
    const stayId = matchedStayBkg?.id || matchedStayChk?.bookingId || matchedStayChk?.id || orig?.bookingId || orig?.checkInId || invoiceOrStayId;

    if (orig && (orig.documentType === 'CreditNote' || orig.invoiceType === 'Credit Note')) {
      return { ok: false, error: 'Cannot undo a Credit Note.' };
    }
    if (orig && (orig.invoiceStatus === 'Superseded' || orig.supersededByCreditNoteId)) {
      return { ok: false, error: 'Checkout was already reversed for this invoice.' };
    }

    setSyncing(true);
    const v2Undo = await authoritativeUndoCheckoutV2Api(session, {
      stayId,
      bookingId: matchedStayBkg?.id || orig?.bookingId || stayId,
      checkinId: matchedStayChk?.id || orig?.checkInId || stayId,
      invoiceId: orig?.id,
      reason: reason?.trim() || 'Undo Checkout — Stay reopened to In-House',
    });
    if (v2Undo.ok) {
      await loadStateForSession(session);
      setSyncing(false);
      return { ok: true, creditNote: v2Undo.data?.creditNote };
    }
    setSyncing(false);
    if (!orig) {
      return { ok: false, error: v2Undo.error || 'Could not undo checkout on server.' };
    }

    const nowIso = new Date().toISOString();
    const todayStr = getTodayIst();
    const nowDate = new Date();
    const fyStart = nowDate.getMonth() >= 3 ? nowDate.getFullYear() : nowDate.getFullYear() - 1;
    const fyLabel = `${fyStart}-${String((fyStart + 1) % 100).padStart(2, '0')}`;
    const existingCnCount = state.invoices.filter(
      (i) => i.documentType === 'CreditNote' || i.invoiceType === 'Credit Note'
    ).length;
    const cnNumber = `CN/${existingCnCount + 1}/${fyLabel}`;
    const cnId = `CN-${Date.now().toString().slice(-6)}`;
    const origTotal = r2(orig.finalAmount ?? orig.totalAmount ?? 0);

    const creditNote: Invoice = {
      ...orig,
      id: cnId,
      invoiceNumber: cnNumber,
      creditNoteNumber: cnNumber,
      documentType: 'CreditNote',
      invoiceType: 'Credit Note',
      originalInvoiceId: orig.id,
      originalInvoiceNumber: orig.invoiceNumber,
      creditNoteReason: reason?.trim() || 'Undo Checkout — Stay reopened to In-House',
      roomCharges: -Math.abs(r2(orig.roomCharges)),
      foodCharges: -Math.abs(r2(orig.foodCharges)),
      waterCharges: -Math.abs(r2(orig.waterCharges)),
      otherCharges: -Math.abs(r2(orig.otherCharges)),
      subtotal: -Math.abs(r2(orig.subtotal)),
      taxableAmount: -Math.abs(r2(orig.taxableAmount ?? orig.subtotal)),
      gst: -Math.abs(r2(orig.gst)),
      cgst: -Math.abs(r2(orig.cgst ?? r2(orig.gst) / 2)),
      sgst: -Math.abs(r2(orig.sgst ?? r2(orig.gst) / 2)),
      taxAmount: -Math.abs(r2(orig.taxAmount ?? orig.gst)),
      finalAmount: -Math.abs(origTotal),
      totalAmount: -Math.abs(origTotal),
      advancePaid: 0,
      paidAmount: 0,
      pendingAmount: 0,
      refundDue: 0,
      isPaid: true,
      paymentStatus: 'Reversed',
      invoiceStatus: 'Finalized',
      dateCreated: todayStr,
      date: todayStr,
    };

    const nextInvoices: Invoice[] = [
      creditNote,
      ...state.invoices.map((inv) =>
        inv.id === orig.id
          ? {
              ...inv,
              invoiceStatus: 'Superseded' as const,
              paymentStatus: 'Settled' as const,
              pendingAmount: 0,
              isPaid: true,
              supersededByCreditNoteId: cnId,
              supersededAt: nowIso,
            }
          : inv
      ),
    ];

    const targetRooms =
      Array.isArray(orig.roomNumbers) && orig.roomNumbers.length > 0
        ? orig.roomNumbers
        : String(orig.roomNumber || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);

    const nextBookings = state.bookings.map((b) =>
      b.id === orig.bookingId
        ? { ...b, isCheckedIn: true, isCompleted: false, status: 'Checked-In' }
        : b
    );
    const nextCheckins = state.checkins.map((c) =>
      c.id === orig.checkInId || c.bookingId === orig.bookingId
        ? { ...c, isCheckedOut: false, status: 'Checked-In' }
        : c
    );
    const nextRooms = state.rooms.map((r) =>
      targetRooms.includes(r.number) ? { ...r, status: 'Occupied' as RoomStatus } : r
    );
    const nextAudit = [
      {
        id: `AUD-${Date.now().toString().slice(-6)}`,
        hotelId: session.hotelId,
        action: 'Undo Checkout & Credit Note',
        performedBy: session.username || 'Admin',
        details: `Issued ${cnNumber} reversing ${orig.invoiceNumber}; reopened Room ${targetRooms.join(', ')} to In-House.`,
        dateTime: nowIso,
      },
      ...state.auditLogs,
    ];

    setState((prev) => ({
      ...prev,
      invoices: nextInvoices,
      bookings: nextBookings,
      checkins: nextCheckins,
      rooms: nextRooms,
      auditLogs: nextAudit,
    }));

    const res = await syncLiveHotelDataApi(session, {
      invoices: nextInvoices,
      bookings: nextBookings,
      checkins: nextCheckins,
      rooms: nextRooms,
      auditLogs: nextAudit,
    });
    return res.ok ? { ok: true, creditNote } : { ok: false, error: res.error };
  };

  const submitMembershipRenewal: PmsContextValue['submitMembershipRenewal'] = async (payload) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    const res = await submitRenewalRequestApi(session, payload);
    if (res.ok && res.renewalRequest) {
      setState((prev) => ({
        ...prev,
        hotels: prev.hotels.map((h) =>
          h.id === session.hotelId ? { ...h, renewalRequest: res.renewalRequest } : h
        ),
      }));
    }
    return res;
  };

  const markHousekeepingTaskStatus: PmsContextValue['markHousekeepingTaskStatus'] = async (
    logId,
    status,
    roomNumber
  ) => {
    if (!session) return;
    const nextLogs = state.cleaningLogs.map((l) => (l.id === logId ? { ...l, status } : l));
    const nextRooms =
      status === 'Cleaned' || status === 'Inspected'
        ? state.rooms.map((r) =>
            r.number === roomNumber && (r.status === 'Dirty' || r.status === 'Clean')
              ? { ...r, status: 'Available' as RoomStatus }
              : r
          )
        : state.rooms;
    setState((prev) => ({ ...prev, cleaningLogs: nextLogs, rooms: nextRooms }));
    await syncLiveHotelDataApi(session, { cleaningLogs: nextLogs, rooms: nextRooms });
  };

  const addHousekeepingTask: PmsContextValue['addHousekeepingTask'] = async (input) => {
    if (!session) return;
    const todayStr = getTodayIst();
    const task: HousekeepingLog = {
      id: `HK-${Date.now().toString().slice(-6)}`,
      hotelId: session.hotelId,
      roomNumber: input.roomNumber.trim(),
      date: todayStr,
      assignedStaff: input.assignedStaff.trim() || 'Housekeeping Team',
      cleaningType: input.cleaningType.trim() || 'Deep Cleaning',
      status: 'Pending',
    };
    const nextLogs = [task, ...state.cleaningLogs];
    setState((prev) => ({ ...prev, cleaningLogs: nextLogs }));
    await syncLiveHotelDataApi(session, { cleaningLogs: nextLogs });
  };

  const addLaundryOrder: PmsContextValue['addLaundryOrder'] = async (input) => {
    if (!session) return;
    const todayStr = getTodayIst();
    const rmTrim = input.roomNumber.trim();
    const activeChk = state.checkins.find(
      (c) => String(c.roomNumber) === rmTrim && c.status !== 'Checked Out'
    );
    const activeBkg = state.bookings.find(
      (b) =>
        (activeChk && b.id === activeChk.bookingId) ||
        (String(b.roomNumber) === rmTrim &&
          (b.isCheckedIn || b.status === 'Checked In') &&
          !b.isCompleted &&
          b.status !== 'Checked Out')
    );
    const amt = r2(Number(input.amount) || 0);
    const orderId = `LND-${Date.now().toString().slice(-6)}`;
    const order: LaundryOrder = {
      id: orderId,
      orderNumber: orderId,
      hotelId: session.hotelId,
      bookingId: activeBkg?.id || activeChk?.bookingId || undefined,
      checkInId: activeChk?.id || undefined,
      orderType: 'Guest Laundry',
      roomNumber: rmTrim,
      guestName:
        input.guestName.trim() || activeChk?.guestName || activeBkg?.guestName || 'Room Guest',
      itemsSummary: input.itemsSummary.trim(),
      amount: amt,
      totalAmount: amt,
      paymentStatus: 'Post to Room',
      status: 'In Wash',
      date: todayStr,
    };
    const next = [order, ...state.laundryOrders];
    setState((prev) => ({ ...prev, laundryOrders: next }));
    await syncLiveHotelDataApi(session, { laundryOrders: next });
  };

  const addLostFoundItem: PmsContextValue['addLostFoundItem'] = async (input) => {
    if (!session) return;
    const todayStr = getTodayIst();
    const rec: LostFoundItem = {
      id: `LF-${Date.now().toString().slice(-6)}`,
      hotelId: session.hotelId,
      itemName: input.itemName.trim(),
      roomNumber: input.roomNumber.trim(),
      foundBy: input.foundBy.trim() || session.username,
      status: 'Stored at Desk',
      date: todayStr,
    };
    const next = [rec, ...state.lostAndFound];
    setState((prev) => ({ ...prev, lostAndFound: next }));
    await syncLiveHotelDataApi(session, { lostAndFound: next });
  };

  const addInventoryProduct: PmsContextValue['addInventoryProduct'] = async (input) => {
    if (!session) return;
    const prod: InventoryProduct = {
      id: `INV-PRD-${Date.now().toString().slice(-6)}`,
      hotelId: session.hotelId,
      name: input.name.trim(),
      sku: `SKU-${Date.now().toString().slice(-4)}`,
      category: input.category.trim() || 'Amenities',
      unit: input.unit.trim() || 'pcs',
      currentStock: Number(input.currentStock) || 0,
      minStockLevel: Number(input.minStockLevel) || 5,
      unitPrice: Number(input.unitPrice) || 0,
    };
    const next = [prod, ...state.inventoryProducts];
    setState((prev) => ({ ...prev, inventoryProducts: next }));
    await syncLiveHotelDataApi(session, { inventoryProducts: next });
  };

  const adjustInventoryStock: PmsContextValue['adjustInventoryStock'] = async (
    productId,
    delta
  ) => {
    if (!session) return;
    const next = state.inventoryProducts.map((p) =>
      p.id === productId
        ? { ...p, currentStock: Math.max(0, (Number(p.currentStock) || 0) + delta) }
        : p
    );
    setState((prev) => ({ ...prev, inventoryProducts: next }));
    await syncLiveHotelDataApi(session, { inventoryProducts: next });
  };

  const addInventoryPurchase: PmsContextValue['addInventoryPurchase'] = async (input) => {
    if (!session) return;
    const todayStr = getTodayIst();
    const po: InventoryPurchase = {
      id: `PO-${Date.now().toString().slice(-6)}`,
      poNumber: `PO-${Date.now().toString().slice(-4)}`,
      hotelId: session.hotelId,
      supplierName: input.supplierName.trim(),
      itemName: input.itemName.trim(),
      quantity: Number(input.quantity) || 1,
      totalAmount: Number(input.totalAmount) || 0,
      status: 'Received',
      date: todayStr,
    };
    const next = [po, ...state.inventoryPurchases];
    setState((prev) => ({ ...prev, inventoryPurchases: next }));
    await syncLiveHotelDataApi(session, { inventoryPurchases: next });
  };

  const addVendorRecord: PmsContextValue['addVendorRecord'] = async (input) => {
    if (!session) return;
    const v: SupplierRecord = {
      id: `VND-${Date.now().toString().slice(-6)}`,
      hotelId: session.hotelId,
      name: input.name.trim(),
      phone: input.phone.trim(),
      category: input.category.trim() || 'General Supplies',
    };
    const next = [v, ...state.vendors];
    setState((prev) => ({ ...prev, vendors: next }));
    await syncLiveHotelDataApi(session, { vendors: next });
  };

  const addTravelAgent: PmsContextValue['addTravelAgent'] = async (input) => {
    if (!session) return;
    const agent: TravelAgent = {
      id: `AGT-${Date.now().toString().slice(-6)}`,
      hotelId: session.hotelId,
      name: input.name.trim(),
      agencyName: input.agencyName.trim() || input.name.trim(),
      phone: input.phone.trim(),
      commissionRate: Number(input.commissionRate) || 10,
      status: 'Active',
    };
    const next = [agent, ...state.travelAgents];
    setState((prev) => ({ ...prev, travelAgents: next }));
    await syncLiveHotelDataApi(session, { travelAgents: next });
  };

  const upsertOtaChannel: PmsContextValue['upsertOtaChannel'] = async (input) => {
    if (!session) return;
    const ch: OtaChannel = {
      id: `OTA-${Date.now().toString().slice(-6)}`,
      hotelId: session.hotelId,
      name: input.name.trim(),
      commissionPct: Number(input.commissionPct) || 15,
      status: input.status || 'Connected',
      lastSyncedAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
    };
    const next = [ch, ...state.otaChannels.filter((c) => c.name !== ch.name)];
    setState((prev) => ({ ...prev, otaChannels: next }));
    await syncLiveHotelDataApi(session, { otaChannels: next });
  };

  const addExpenseEntry: PmsContextValue['addExpenseEntry'] = async (input) => {
    if (!session) return;
    const todayStr = getTodayIst();
    const v2Exp = await createExpenseV2Api(session, {
      category: input.category,
      vendorName: input.vendorName,
      description: input.description,
      amount: Number(input.amount) || 0,
      paymentMethod: input.paymentMethod,
      date: todayStr,
    });
    if (v2Exp.ok) {
      await loadStateForSession(session);
      return;
    }
    const newExp: Expense = {
      id: `EXP-${Date.now().toString().slice(-6)}`,
      expenseNo: `EXP-${Date.now().toString().slice(-5)}`,
      hotelId: session.hotelId,
      category: input.category,
      department: 'Operations',
      vendorName: input.vendorName,
      date: todayStr,
      description: input.description,
      amount: Number(input.amount) || 0,
      paymentMethod: input.paymentMethod,
      paymentStatus: 'Paid',
      approvalStatus: 'Approved',
    };
    const nextExpenses = [newExp, ...state.expenses];
    setState((prev) => ({ ...prev, expenses: nextExpenses }));
    await syncLiveHotelDataApi(session, { expenses: nextExpenses });
  };

  const addPettyCashEntry: PmsContextValue['addPettyCashEntry'] = async (input) => {
    if (!session) return;
    const todayStr = getTodayIst();
    const entry: PettyCashRecord = {
      id: `PC-${Date.now().toString().slice(-6)}`,
      hotelId: session.hotelId,
      type: input.type,
      description: input.description.trim(),
      amount: Number(input.amount) || 0,
      date: todayStr,
      handledBy: session.username,
    };
    const next = [entry, ...state.pettyCash];
    setState((prev) => ({ ...prev, pettyCash: next }));
    await syncLiveHotelDataApi(session, { pettyCash: next });
  };

  const addFinanceVoucher: PmsContextValue['addFinanceVoucher'] = async (input) => {
    if (!session) return;
    const todayStr = getTodayIst();
    const v: FinanceVoucher = {
      id: `VCH-${Date.now().toString().slice(-6)}`,
      voucherNo: `VCH-${Date.now().toString().slice(-4)}`,
      hotelId: session.hotelId,
      voucherType: input.voucherType,
      partyName: input.partyName.trim(),
      amount: Number(input.amount) || 0,
      paymentMode: input.paymentMode || 'UPI',
      narration: input.narration.trim(),
      date: todayStr,
    };
    const next = [v, ...state.vouchers];
    setState((prev) => ({ ...prev, vouchers: next }));
    await syncLiveHotelDataApi(session, { vouchers: next });
  };

  const addDailyClosing: PmsContextValue['addDailyClosing'] = async (input) => {
    if (!session) return;
    const todayStr = getTodayIst();
    const dc: DailyClosing = {
      id: `CLS-${Date.now().toString().slice(-6)}`,
      hotelId: session.hotelId,
      date: todayStr,
      shift: input.shift || 'Day Shift',
      cashCollected: Number(input.cashCollected) || 0,
      upiCollected: Number(input.upiCollected) || 0,
      closedBy: session.username,
      notes: input.notes.trim(),
    };
    const next = [dc, ...state.dailyClosings];
    setState((prev) => ({ ...prev, dailyClosings: next }));
    await syncLiveHotelDataApi(session, { dailyClosings: next });

    // Auto-dispatch #12 Daily Night Audit / Shift Closing Summary to Hotel Owner
    const ownerEmail = String(hotelProfile?.emailAddress || hotelProfile?.email || '').trim();
    if (isValidEmail(ownerEmail)) {
      const occRooms = state.rooms.filter((r) => r.status === 'Occupied').length;
      const totRooms = Math.max(1, state.rooms.length);
      void sendNightAuditSummaryEmailApi(session, {
        hotelName: hotelProfile?.name || 'DirectStay Hotel',
        date: todayStr,
        closedBy: session.username,
        occupancyPct: Math.round((occRooms / totRooms) * 100),
        occupiedRooms: occRooms,
        totalRooms: state.rooms.length,
        openingCash: 0,
        roomCashIn: dc.cashCollected,
        posCashIn: 0,
        cashExpensesOut: 0,
        expectedClosing: dc.cashCollected,
        physicalCounted: dc.cashCollected,
        discrepancy: 0,
        upiCollected: dc.upiCollected,
        status: `${dc.shift} Closed`,
        recipientEmail: ownerEmail,
      });
    }
  };

  const addWaterBottleLog: PmsContextValue['addWaterBottleLog'] = async (input) => {
    if (!session) return;
    const settings = normalizeBillSettings(hotelProfile);
    const rmTrim = input.roomNumber.trim();
    const nowIso = new Date().toISOString();
    const todayStr = getTodayIst();

    const activeChk = input.checkInId
      ? state.checkins.find((c) => c.id === input.checkInId)
      : state.checkins.find((c) => String(c.roomNumber) === rmTrim && c.status !== 'Checked Out');
    const activeBkg = input.bookingId
      ? state.bookings.find((b) => b.id === input.bookingId)
      : state.bookings.find(
          (b) =>
            (activeChk && b.id === activeChk.bookingId) ||
            (String(b.roomNumber) === rmTrim &&
              (b.isCheckedIn || b.status === 'Checked In') &&
              !b.isCompleted &&
              b.status !== 'Checked Out')
        );

    const freeCount = Math.max(0, Math.floor(Number(input.complimentaryQty) || 0));
    const hasExplicitTotal = input.totalBottles !== undefined && input.totalBottles !== null;
    const totalBottles = hasExplicitTotal
      ? Math.max(0, Math.floor(Number(input.totalBottles) || 0))
      : freeCount + Math.max(0, Math.floor(Number(input.chargeableQty) || 0));
    // Total Bottles − Free Complimentary Bottles = Chargeable Bottles × Rate
    const chargeableCount = hasExplicitTotal
      ? Math.max(0, totalBottles - freeCount)
      : Math.max(0, Math.floor(Number(input.chargeableQty) || 0));
    const rate =
      input.ratePerBottle !== undefined && Number(input.ratePerBottle) >= 0
        ? Number(input.ratePerBottle)
        : settings.waterBottleRate || 20;
    const totalCharge = r2(chargeableCount * rate);

    const wb: WaterBottleLog = {
      id: `WB-${Date.now().toString().slice(-6)}`,
      hotelId: session.hotelId,
      recordType: 'water',
      bookingId: activeBkg?.id || activeChk?.bookingId || undefined,
      checkInId: activeChk?.id || undefined,
      roomNumber: rmTrim,
      guestName:
        input.guestName?.trim() || activeChk?.guestName || activeBkg?.guestName || 'Guest',
      quantity: chargeableCount,
      totalBottles,
      complimentaryQty: freeCount,
      complimentaryCount: freeCount,
      chargeableQty: chargeableCount,
      extraChargeableCount: chargeableCount,
      unitPrice: rate,
      ratePerBottle: rate,
      totalAmount: totalCharge,
      chargeAmount: totalCharge,
      totalCharge,
      amount: totalCharge,
      isChargeable: chargeableCount > 0,
      date: todayStr,
      dateTime: nowIso,
      createdAt: nowIso,
      suppliedBy: session.username,
      loggedBy: session.username,
      staffName: session.username,
      notes: input.notes?.trim() || '',
    };
    const next = [wb, ...state.waterBottles];
    setState((prev) => ({ ...prev, waterBottles: next }));
    await syncLiveHotelDataApi(session, { waterBottles: next });
  };

  const addExtraServiceCatalogItem: PmsContextValue['addExtraServiceCatalogItem'] = async (
    serviceName,
    amount
  ) => {
    if (!session || !serviceName.trim()) return;
    const todayStr = getTodayIst();
    const cleanAmt = Math.max(0, Number(amount) || 0);
    const item: WaterBottleLog = {
      id: `SRV-${Date.now().toString().slice(-6)}`,
      hotelId: session.hotelId,
      recordType: 'service_catalog',
      serviceName: serviceName.trim(),
      configuredAmount: cleanAmt,
      chargeAmount: cleanAmt,
      isChargeable: cleanAmt > 0,
      roomNumber: 'CATALOG',
      complimentaryQty: 0,
      chargeableQty: 0,
      amount: cleanAmt,
      date: todayStr,
    };
    const next = [item, ...state.waterBottles];
    setState((prev) => ({ ...prev, waterBottles: next }));
    await syncLiveHotelDataApi(session, { waterBottles: next });
  };

  const addStaffMember: PmsContextValue['addStaffMember'] = async (input) => {
    if (!session) return;
    const st: StaffMember = {
      id: `STF-${Date.now().toString().slice(-6)}`,
      hotelId: session.hotelId,
      name: input.name.trim(),
      mobile: input.mobile.trim(),
      email: input.email?.trim() || '',
      department: input.department.trim() || 'Reception',
      designation: input.designation.trim() || 'Receptionist',
      role: input.department.trim() || 'Reception',
      username: input.username.trim(),
      password: input.password.trim(),
      plainPassword: input.password.trim(),
      salary: Number(input.salary) || 15000,
      shift: 'Morning',
      status: 'Active',
    };
    const next = [st, ...state.staff];
    setState((prev) => ({ ...prev, staff: next }));
    await syncLiveHotelDataApi(session, { staff: next });

    // Auto-dispatch #10 New Staff Login Credentials Email from Mobile App
    if (st.email && isValidEmail(st.email)) {
      void sendStaffCredentialsEmailApi(session, {
        hotelName: hotelProfile?.name || 'DirectStay Hotel',
        staffName: st.name,
        role: st.designation,
        department: st.department,
        shift: st.shift,
        loginUrl: 'https://directstay.online/admin',
        username: st.username,
        password: input.password.trim(),
        recipientEmail: st.email,
      });
    }
  };

  const toggleStaffStatus: PmsContextValue['toggleStaffStatus'] = async (staffId) => {
    if (!session) return;
    const next = state.staff.map((s) =>
      s.id === staffId ? { ...s, status: s.status === 'Active' ? 'Inactive' : 'Active' } : s
    );
    setState((prev) => ({ ...prev, staff: next }));
    await syncLiveHotelDataApi(session, { staff: next });
  };

  const updateStaffMember: PmsContextValue['updateStaffMember'] = async (staffId, patch) => {
    if (!session) return;
    const next = state.staff.map((s) => (s.id === staffId ? { ...s, ...patch } : s));
    setState((prev) => ({ ...prev, staff: next }));
    await syncLiveHotelDataApi(session, { staff: next });
  };

  const cancelOrNoShowBooking: PmsContextValue['cancelOrNoShowBooking'] = async (
    bookingId,
    nextStatus,
    reason
  ) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    const target = state.bookings.find((b) => b.id === bookingId);
    if (!target) return { ok: false, error: 'Booking not found' };
    const nextBookings = state.bookings.map((b) =>
      b.id === bookingId
        ? {
            ...b,
            status: nextStatus,
            notes: reason ? `${b.notes ? `${b.notes} | ` : ''}${nextStatus}: ${reason}` : b.notes,
          }
        : b
    );
    const affectedRooms = new Set(
      (Array.isArray(target.roomNumbers) && target.roomNumbers.length > 0
        ? target.roomNumbers
        : [target.roomNumber]
      ).map(String)
    );
    const nextRooms = state.rooms.map((r) =>
      affectedRooms.has(String(r.number)) && r.status === 'Reserved'
        ? { ...r, status: 'Available' as RoomStatus }
        : r
    );
    const nextAudits = [
      {
        id: `AUD-${Date.now()}`,
        hotelId: session.hotelId,
        action: `Booking ${nextStatus}`,
        performedBy: session.username,
        details: `${target.guestName} (Rm ${target.roomNumber}) marked ${nextStatus}${reason ? ` — ${reason}` : ''}`,
        dateTime: new Date().toISOString(),
      },
      ...state.auditLogs,
    ];
    setState((prev) => ({
      ...prev,
      bookings: nextBookings,
      rooms: nextRooms,
      auditLogs: nextAudits,
    }));
    await syncLiveHotelDataApi(session, {
      bookings: nextBookings,
      rooms: nextRooms,
      auditLogs: nextAudits,
    });
    return { ok: true };
  };

  const assignRoomToBooking: PmsContextValue['assignRoomToBooking'] = async (
    bookingId,
    roomNumber
  ) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    const target = state.bookings.find((b) => b.id === bookingId);
    if (!target) return { ok: false, error: 'Booking not found' };
    const destRoom = state.rooms.find((r) => String(r.number) === String(roomNumber));
    if (!destRoom) return { ok: false, error: `Room ${roomNumber} not found` };

    const nextBookings = state.bookings.map((b) =>
      b.id === bookingId
        ? {
            ...b,
            roomNumber: destRoom.number,
            roomNumbers: [destRoom.number],
            roomType: destRoom.category || b.roomType,
          }
        : b
    );
    const nextRooms = state.rooms.map((r) =>
      String(r.number) === String(destRoom.number) && r.status === 'Available'
        ? { ...r, status: 'Reserved' as RoomStatus }
        : r
    );
    const nextAudits = [
      {
        id: `AUD-${Date.now()}`,
        hotelId: session.hotelId,
        action: 'Room Assigned',
        performedBy: session.username,
        details: `Assigned Room ${destRoom.number} to ${target.guestName} (${target.bookingNo || target.id})`,
        dateTime: new Date().toISOString(),
      },
      ...state.auditLogs,
    ];
    setState((prev) => ({
      ...prev,
      bookings: nextBookings,
      rooms: nextRooms,
      auditLogs: nextAudits,
    }));
    const res = await syncLiveHotelDataApi(session, {
      bookings: nextBookings,
      rooms: nextRooms,
      auditLogs: nextAudits,
    });
    return res.ok ? { ok: true } : { ok: false, error: res.error };
  };

  const recordStayPayment: PmsContextValue['recordStayPayment'] = async (input) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    const amt = r2(Math.max(0, Number(input.amount) || 0));
    if (amt <= 0) return { ok: false, error: 'Enter a valid amount greater than ₹0.' };
    const matchedChk = state.checkins.find(
      (c) => c.bookingId === input.bookingId || c.id === input.bookingId
    );
    // A bill already made for this stay (e.g. before a late check-out): collect the balance against that bill.
    const finalizedInv = state.invoices.find(
      (i: any) =>
        i &&
        !i.isSuperseded &&
        !i.isSeparateInvoice &&
        i.invoiceStatus !== 'Cancelled' &&
        i.invoiceStatus !== 'Superseded' &&
        (i.isFinalInvoice === true || i.invoiceStatus === 'Finalized') &&
        (i.bookingId === input.bookingId || i.checkInId === input.bookingId || (matchedChk && i.checkInId === matchedChk.id))
    ) as any;
    // If the stay grew after that bill (extra nights, late check-out, food), the guest can pay it all now:
    // the bill takes its balance and the rest is kept on the stay for the final bill at checkout.
    let overflowToStay = false;
    if (finalizedInv) {
      const invTotal = Number(finalizedInv.grandTotal ?? finalizedInv.totalAmount ?? 0) || 0;
      const invPaid = Number(finalizedInv.paidAmount ?? finalizedInv.amountPaid ?? 0) || 0;
      const invBal = r2(Math.max(0, Number(finalizedInv.pendingAmount ?? finalizedInv.outstandingAmount ?? invTotal - invPaid) || 0));
      const stayBkg: any = state.bookings.find((b: any) => b.id === input.bookingId || b.bookingNo === input.bookingId);
      const stayDue = Math.max(0, Number(stayBkg?.dueAmount) || 0);
      if (invBal <= 0.01 && stayDue <= 0.01) {
        return { ok: false, error: `Bill ${finalizedInv.invoiceNumber || ''} is already fully paid and nothing more is due on this stay.` };
      }
      overflowToStay = amt > invBal + 0.01;
    }
    const v2Pay = await recordPaymentV2Api(session, {
      bookingId: input.bookingId,
      ...(finalizedInv?.id ? { invoiceId: String(finalizedInv.id) } : {}),
      ...(overflowToStay ? { overflowToStay: true } : {}),
      checkinId: matchedChk?.id,
      amount: amt,
      method: input.paymentMethod || 'UPI',
      reference: input.notes?.trim() || undefined,
      notes: input.notes?.trim() || 'Mobile Settlement',
    });
    if (v2Pay.ok) {
      await loadStateForSession(session);
      return { ok: true };
    }
    // The server answered and refused (e.g. more than the bill's balance): show why, never save around it.
    if (v2Pay.status) return { ok: false, error: v2Pay.error || 'Payment was not accepted.' };
    const todayStr = getTodayIst();
    const payEntry = {
      id: `PAY-MAN-${Date.now()}`,
      amount: amt,
      paymentMethod: input.paymentMethod || 'UPI',
      method: input.paymentMethod || 'UPI',
      date: todayStr,
      dateTime: getIstTimestamp(),
      notes: input.notes?.trim() || 'Bill Receipt',
    };
    const nextBookings = state.bookings.map((b) => {
      if (b.id !== input.bookingId) return b;
      const nextPaid = r2(Number(b.amountPaid ?? b.advanceAmount ?? 0) + amt);
      const nextDue = r2(Math.max(0, Number(b.totalPayable || 0) - nextPaid));
      return {
        ...b,
        amountPaid: nextPaid,
        dueAmount: nextDue,
        payments: [...(Array.isArray(b.payments) ? b.payments : []), payEntry],
      };
    });
    const nextCheckins = state.checkins.map((c) => {
      if (c.bookingId !== input.bookingId && c.id !== input.bookingId) return c;
      return {
        ...c,
        payments: [...(Array.isArray(c.payments) ? c.payments : []), payEntry],
      };
    });
    setState((prev) => ({ ...prev, bookings: nextBookings, checkins: nextCheckins }));
    const res = await syncLiveHotelDataApi(session, {
      bookings: nextBookings,
      checkins: nextCheckins,
    });
    return res.ok ? { ok: true } : { ok: false, error: v2Pay.error || res.error };
  };

  const saveNightAuditClosing: PmsContextValue['saveNightAuditClosing'] = async (input) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    const auditDate = input.date || getTodayIst();
    const dispatchNightEmail = () => {
      const ownerEmail = String(hotelProfile?.emailAddress || hotelProfile?.email || '').trim();
      if (!isValidEmail(ownerEmail)) return;
      const occRooms = state.rooms.filter((r) => r.status === 'Occupied').length;
      const totRooms = Math.max(1, state.rooms.length);
      const diff = r2(input.actualCash - input.expectedCash);
      void sendNightAuditSummaryEmailApi(session, {
        hotelName: hotelProfile?.name || 'DirectStay Hotel',
        date: auditDate,
        closedBy: session.username,
        occupancyPct: Math.round((occRooms / totRooms) * 100),
        occupiedRooms: occRooms,
        totalRooms: state.rooms.length,
        openingCash: 0,
        roomCashIn: r2(input.actualCash),
        posCashIn: 0,
        cashExpensesOut: r2(input.expensesTotal || 0),
        expectedClosing: r2(input.expectedCash),
        physicalCounted: r2(input.actualCash),
        discrepancy: diff,
        upiCollected: r2(input.upiCollected || 0),
        status: Math.abs(diff) < 1 ? 'Balanced' : diff > 0 ? 'Excess Cash' : 'Cash Shortage',
        recipientEmail: ownerEmail,
      });
    };
    const apiRes = await runNightAuditApi(session, {
      date: auditDate,
      actualCash: r2(input.actualCash),
      notes: input.notes,
    });
    if (apiRes.ok && Array.isArray(apiRes.data?.dailyClosings)) {
      setState((prev) => ({
        ...prev,
        dailyClosings: apiRes.data.dailyClosings,
      }));
      dispatchNightEmail();
      return { ok: true };
    }
    const closing: DailyClosing & Record<string, any> = {
      id: `NA-${Date.now().toString().slice(-6)}`,
      hotelId: session.hotelId,
      date: auditDate,
      shift: 'Night Audit',
      cashCollected: r2(input.actualCash),
      closingCashActual: r2(input.actualCash),
      closingCashSystem: r2(input.expectedCash),
      discrepancy: r2(input.actualCash - input.expectedCash),
      upiCollected: r2(input.upiCollected || 0),
      expensesTotal: r2(input.expensesTotal || 0),
      closedBy: session.username || 'Admin',
      notes: input.notes?.trim() || 'Night Audit Business Day Closed',
    };
    const nextClosings = [
      closing,
      ...state.dailyClosings.filter((dc) => !(dc.date === auditDate && dc.shift === 'Night Audit')),
    ];
    setState((prev) => ({ ...prev, dailyClosings: nextClosings }));
    const res = await syncLiveHotelDataApi(session, { dailyClosings: nextClosings });
    if (res.ok) dispatchNightEmail();
    return res.ok ? { ok: true } : { ok: false, error: res.error };
  };

  const transferGuestRoom: PmsContextValue['transferGuestRoom'] = async (
    bookingId,
    newRoomNumber,
    newRate,
    keepOriginalRate = true
  ) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    const target = state.bookings.find((b) => b.id === bookingId);
    if (!target) return { ok: false, error: 'Active stay not found' };
    const destRoom = state.rooms.find((r) => String(r.number) === String(newRoomNumber));
    if (!destRoom) return { ok: false, error: `Room ${newRoomNumber} not found` };
    const oldRoomNo = String(target.roomNumber);
    const resolvedRate = Number(newRate) > 0 ? Number(newRate) : Number(destRoom.rate || 0);

    // Every room list on the stay must move: bill and room rack read roomNumber, roomNumbers and
    // bookedRooms together, so one left on the old room keeps the guest showing in both rooms.
    const moveRoom = (list: any) => {
      if (!Array.isArray(list) || list.length === 0) return list;
      const i = list.findIndex((br: any) => String(br?.roomNumber || '') === oldRoomNo);
      const at = i >= 0 ? i : 0;
      return list.map((br: any, idx: number) =>
        idx === at
          ? {
              ...br,
              roomNumber: destRoom.number,
              ...(br?.category !== undefined ? { category: destRoom.category || br.category } : {}),
              ...(!keepOriginalRate && resolvedRate > 0 ? { rate: resolvedRate } : {}),
            }
          : br
      );
    };
    const roomsOf = (list: any) => {
      const out = Array.from(
        new Set((Array.isArray(list) ? list : []).map((br: any) => String(br?.roomNumber || '').trim()).filter(Boolean))
      );
      return out.length > 0 ? out : [String(destRoom.number)];
    };
    const nextBookings = state.bookings.map((b) => {
      if (b.id !== bookingId) return b;
      const bookedRooms = moveRoom((b as any).bookedRooms);
      return {
        ...b,
        roomNumber: destRoom.number,
        roomNumbers: Array.isArray(bookedRooms) && bookedRooms.length > 0 ? roomsOf(bookedRooms) : [destRoom.number],
        roomType: destRoom.category || b.roomType,
        ...(Array.isArray(bookedRooms) ? { bookedRooms } : {}),
      };
    });
    const nextCheckins = state.checkins.map((c) => {
      if (!(c.bookingId === bookingId || c.id === bookingId)) return c;
      const bookedRooms = moveRoom((c as any).bookedRooms);
      return {
        ...c,
        roomNumber: destRoom.number,
        roomType: destRoom.category || c.roomType,
        roomRate: keepOriginalRate ? c.roomRate : resolvedRate > 0 ? resolvedRate : c.roomRate,
        ...(Array.isArray(bookedRooms) ? { bookedRooms } : {}),
        ...(Array.isArray((c as any).roomNumbers) ? { roomNumbers: roomsOf(bookedRooms || []) } : {}),
      };
    });
    const nextRooms = state.rooms.map((r) => {
      if (String(r.number) === oldRoomNo) return { ...r, status: 'Dirty' as RoomStatus };
      if (String(r.number) === String(destRoom.number))
        return { ...r, status: 'Occupied' as RoomStatus };
      return r;
    });
    const nextAudits = [
      {
        id: `AUD-${Date.now()}`,
        hotelId: session.hotelId,
        action: 'Room Transfer',
        performedBy: session.username,
        details: `Transferred ${target.guestName} from Rm ${oldRoomNo} → Rm ${destRoom.number}`,
        dateTime: new Date().toISOString(),
      },
      ...state.auditLogs,
    ];
    setState((prev) => ({
      ...prev,
      bookings: nextBookings,
      checkins: nextCheckins,
      rooms: nextRooms,
      auditLogs: nextAudits,
    }));
    await syncLiveHotelDataApi(session, {
      bookings: nextBookings,
      checkins: nextCheckins,
      rooms: nextRooms,
      auditLogs: nextAudits,
    });
    return { ok: true };
  };

  const extendGuestStay: PmsContextValue['extendGuestStay'] = async (
    bookingId,
    newCheckOutDate
  ) => {
    if (!session) return { ok: false, error: 'Not authenticated' };
    const target = state.bookings.find((b) => b.id === bookingId);
    if (!target) return { ok: false, error: 'Stay not found' };
    const d1 = new Date(`${target.checkInDate}T00:00:00`).getTime();
    const d2 = new Date(`${newCheckOutDate}T00:00:00`).getTime();
    const nextNights = Math.max(1, Math.round((d2 - d1) / 86400000));
    if (!Number.isFinite(d2) || d2 <= d1) {
      return { ok: false, error: 'New checkout date must be after check-in date.' };
    }
    const nextBookings = state.bookings.map((b) =>
      b.id === bookingId ? { ...b, checkOutDate: newCheckOutDate, nights: nextNights } : b
    );
    const nextCheckins = state.checkins.map((c) =>
      c.bookingId === bookingId || c.id === bookingId
        ? { ...c, checkOutDate: newCheckOutDate, nights: nextNights }
        : c
    );
    setState((prev) => ({ ...prev, bookings: nextBookings, checkins: nextCheckins }));
    await syncLiveHotelDataApi(session, { bookings: nextBookings, checkins: nextCheckins });
    return { ok: true };
  };

  const addCashBankAccount: PmsContextValue['addCashBankAccount'] = async (input) => {
    if (!session) return;
    const item = {
      id: `CBA-${Date.now()}`,
      hotelId: session.hotelId,
      accountName: input.accountName.trim(),
      accountType: input.accountType || 'Bank',
      bankName: input.bankName?.trim() || '',
      accountNumber: input.accountNumber?.trim() || '',
      balance: r2(Number(input.balance) || 0),
    };
    const next = [item, ...state.cashBankAccounts];
    setState((prev) => ({ ...prev, cashBankAccounts: next }));
    await syncLiveHotelDataApi(session, { cashBankAccounts: next });
  };

  const addOwnerPayment: PmsContextValue['addOwnerPayment'] = async (input) => {
    if (!session) return;
    const item = {
      id: `OWN-${Date.now()}`,
      hotelId: session.hotelId,
      recipientName: input.recipientName.trim() || 'Hotel Owner',
      category: input.category || 'Owner Withdrawal',
      amount: r2(Number(input.amount) || 0),
      paymentMode: input.paymentMode || 'Cash',
      paymentMethod: input.paymentMode || 'Cash',
      notes: input.notes?.trim() || '',
      date: getTodayIst(),
      status: 'Completed',
    };
    const next = [item, ...state.ownerPayments];
    setState((prev) => ({ ...prev, ownerPayments: next }));
    await syncLiveHotelDataApi(session, { ownerPayments: next });
  };

  const addStaffReimbursement: PmsContextValue['addStaffReimbursement'] = async (input) => {
    if (!session) return;
    const item = {
      id: `RMB-${Date.now()}`,
      hotelId: session.hotelId,
      staffName: input.staffName.trim(),
      title: input.title.trim(),
      amount: r2(Number(input.amount) || 0),
      paymentMode: input.paymentMode || 'Cash',
      date: getTodayIst(),
      status: 'Paid',
    };
    const next = [item, ...state.reimbursements];
    setState((prev) => ({ ...prev, reimbursements: next }));
    await syncLiveHotelDataApi(session, { reimbursements: next });
  };

  const updatePosOrderStatus: PmsContextValue['updatePosOrderStatus'] = async (
    orderId,
    status
  ) => {
    if (!session) return;
    const next = state.posOrders.map((o) => (o.id === orderId ? { ...o, status } : o));
    setState((prev) => ({ ...prev, posOrders: next }));
    await syncLiveHotelDataApi(session, { posOrders: next });
  };

  const addPosAdvanceBooking: PmsContextValue['addPosAdvanceBooking'] = async (input) => {
    if (!session) return { ok: false, error: 'Not signed in' };
    const tot = r2(Number(input.totalAmount) || 0);
    const adv = r2(Math.min(tot, Math.max(0, Number(input.advanceAmount) || 0)));
    const bal = r2(Math.max(0, tot - adv));
    const today = getTodayIst();
    const nowIso = new Date().toISOString();
    const bookingNumber = nextFoodAdvanceNumber(state.posAdvanceBookings || []);
    const name = input.guestName.trim();
    const phone = input.phone.trim();
    const pax = Math.max(1, Number(input.guestsCount) || 1);
    const menu = input.menuSummary.trim() || 'Custom F&B Order';
    const method = input.paymentMethod || 'UPI';
    // Same shape as /admin POS -> Advance Food Booking, so both show the same booking.
    const item = {
      id: `FAB-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      bookingNumber,
      receiptNumber: `RCP-${bookingNumber.replace(/[^0-9A-Za-z]/g, '')}`,
      hotelId: session.hotelId,
      bookingDate: today,
      guestOrGroupName: name,
      mobile: phone || undefined,
      tableNumber: 'BANQUET',
      bookingType: 'Banquet / Party',
      meals: [] as string[],
      eventDate: input.eventDate || today,
      eventTime: input.eventTime?.trim() || undefined,
      pax,
      menuCuisine: menu,
      mealTypes: [] as string[],
      ratePerPax: Math.max(0, Number(input.ratePerPax) || 0),
      focPax: Math.max(0, Number(input.focPax) || 0),
      subtotal: r2(Number(input.subtotal ?? tot) || 0),
      gstEnabled: Boolean(input.gstEnabled),
      gstRate: Number(input.gstRate) || 0,
      gstAmount: r2(Number(input.gstAmount) || 0),
      cgst: r2(Number(input.cgst) || 0),
      sgst: r2(Number(input.sgst) || 0),
      totalAmount: tot,
      advanceAmount: adv,
      balanceAmount: bal,
      paymentMethod: method,
      paymentStatus: adv <= 0 ? 'Unpaid' : bal <= 0.01 ? 'Paid' : 'Partially Paid',
      payments:
        adv > 0
          ? [
              {
                id: `FAP-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                method,
                amount: adv,
                date: today,
                time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }),
                recordedBy: input.recordedBy || session.username || 'Front Desk',
                paymentType: 'Advance',
              },
            ]
          : [],
      status: 'Confirmed',
      confirmedBy: input.recordedBy || session.username || 'Manager',
      createdAt: nowIso,
      updatedAt: nowIso,
      // Old app field names, kept so phones on an older app version still show it.
      guestName: name,
      phone,
      guestsCount: pax,
      menuSummary: menu,
    };
    const before = state.posAdvanceBookings || [];
    const next = [item, ...before];
    setState((prev) => ({ ...prev, posAdvanceBookings: next }));
    const res = await syncLiveHotelDataApi(session, { posAdvanceBookings: next });
    if (!res.ok) {
      setState((prev) => ({ ...prev, posAdvanceBookings: before }));
      return { ok: false, error: res.error || 'Could not save on server' };
    }
    return { ok: true, bookingNumber };
  };

  const updateRoomAmenities: PmsContextValue['updateRoomAmenities'] = async (roomId, amenities) => {
    if (!session) return;
    const next = state.rooms.map((r) => (r.id === roomId ? { ...r, amenities } : r));
    setState((prev) => ({ ...prev, rooms: next }));
    await syncLiveHotelDataApi(session, { rooms: next });
  };

  const updateHotelProfileSettings: PmsContextValue['updateHotelProfileSettings'] = async (
    patch
  ) => {
    if (!session) return;
    const exists = state.hotels.some((h) => h.id === session.hotelId);
    const nextHotels = exists
      ? state.hotels.map((h) => (h.id === session.hotelId ? { ...h, ...patch } : h))
      : [{ ...(hotelProfile || { id: session.hotelId, name: 'DirectStay Property' }), ...patch }, ...state.hotels];
    setState((prev) => ({ ...prev, hotels: nextHotels }));
    await syncLiveHotelDataApi(session, { hotels: nextHotels });
  };

  const markAllNotificationsRead: PmsContextValue['markAllNotificationsRead'] = async () => {
    if (!session) return;
    const next = state.notifications.map((n) => ({ ...n, read: true }));
    setState((prev) => ({ ...prev, notifications: next }));
    const v2Notif = await markNotificationsReadV2Api(session);
    if (!v2Notif.ok) {
      await syncLiveHotelDataApi(session, { notifications: next });
    }
  };

  return (
    <PmsContext.Provider
      value={{
        session,
        bootstrapping,
        syncing,
        lastSyncedAt,
        syncError,
        hotelProfile,
        state,
        hubSummary,
        dailyCollection,
        financeLoading,
        loadFinanceWindow,
        setAuthenticatedSession,
        logout,
        refreshLiveState,
        createAdvanceBooking,
        performCheckIn,
        performCheckout,
        reviseCheckout,
        extendStay,
        runLinenAction,
        payLaundryExpense,
        setLateCheckOut,
        reviseCheckoutFull,
        generateSeparateOrNewInvoice,
        undoCheckout,
        updateRoomStatusOrRate,
        addRoomEntity,
        addBulkRooms,
        createPosOrder,
        updatePosOrder,
        deletePosOrder,
        addPosMenuItem,
        upsertPosMenuItem,
        deletePosMenuItem,
        updateAllPosMenuItems,
        savePosCategories,
        savePosTables,
        savePosAdvanceBookings,
        ensureHallInvoice,
        assignRoomToBooking,
        recordStayPayment,
        saveNightAuditClosing,
        markHousekeepingTaskStatus,
        addHousekeepingTask,
        addLaundryOrder,
        addLostFoundItem,
        addInventoryProduct,
        adjustInventoryStock,
        addInventoryPurchase,
        addVendorRecord,
        addTravelAgent,
        upsertOtaChannel,
        addExpenseEntry,
        addPettyCashEntry,
        addFinanceVoucher,
        addDailyClosing,
        addWaterBottleLog,
        addExtraServiceCatalogItem,
        addStaffMember,
        toggleStaffStatus,
        updateStaffMember,
        cancelOrNoShowBooking,
        transferGuestRoom,
        extendGuestStay,
        addCashBankAccount,
        addOwnerPayment,
        addStaffReimbursement,
        updatePosOrderStatus,
        addPosAdvanceBooking,
        updateRoomAmenities,
        updateHotelProfileSettings,
        submitMembershipRenewal,
        markAllNotificationsRead,
      }}
    >
      {children}
    </PmsContext.Provider>
  );
};

export function usePms(): PmsContextValue {
  const ctx = useContext(PmsContext);
  if (!ctx) throw new Error('usePms must be used within PmsProvider');
  return ctx;
}
