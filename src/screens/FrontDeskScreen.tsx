import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  Modal,
  Image,
} from 'react-native';
import { registerBackHandler } from '../utils/backStack';
import {
  Calendar,
  CalendarPlus,
  Clock,
  Edit3,
  Eye,
  LogIn,
  LogOut,
  Lock,
  CheckSquare,
  Plus,
  Receipt,
  Split,
  Square,
  Trash2,
  Undo2,
  Globe,
  ClipboardList,
  Sparkles,
  Printer,
  Share2,
  Droplets,
  X,
  Users,
  Building2,
  UserCheck,
  QrCode,
  AlertTriangle,
  ChevronDown,
  Camera,
  Image as ImageIcon,
} from 'lucide-react-native';
import { openWhatsAppSafe } from '../utils/iosPlatformHelpers';
import { captureIdPhoto } from '../utils/idPhoto';
import { usePms } from '../context/PmsContext';
import { COLORS } from '../theme/colors';
import { BookedServiceSelection, Booking, GuestCheckIn } from '../types/pms';
import { SubTabStrip } from '../components/SubTabStrip';
import {
  DateFilterBar,
  matchesQuickDateFilter,
  QuickDateFilter,
} from '../components/DateFilterBar';
import {
  BillCharge,
  calculateBill,
  formatMoney,
  normalizeBillSettings,
  r2,
} from '../utils/billCalculator';
import {
  allocateGrcNumber,
  buildStayBill,
  toGrcPrintData,
  toInvoicePrintData,
} from '../utils/stayBilling';
import { renderGrcHtml, renderInvoiceHtml } from '../utils/printTemplates';
import { mobilePrint } from '../utils/mobilePrint';
import { renderStayFoodBillHtml } from '../utils/posPrintTemplates';
import { SettlePaymentSheet } from '../components/SettlePaymentSheet';
import {
  SingleDateCalendarModal,
  TimeClockModal,
  formatDdmmyyyy,
} from '../components/DateTimePickers';
import {
  CheckoutClearanceModal,
  SplitPayRow,
} from '../components/CheckoutClearanceModal';
import { toast } from '../utils/toast';
import { fetchCalendarRatesForDateApi, findGuestIdFromProfileApi, resolveMediaUri, saveGuestIdToProfileApi } from '../api/directStayApi';
import { EditCheckoutSheet, EditCheckoutTarget } from '../components/EditCheckoutSheet';
import { StayTariffSheet, StayTariffTarget, StayTariffMode } from '../components/StayTariffSheet';
import { BoardActions, BoardItem, BoardTab, GuestBoard } from '../components/GuestBoard';
import { excludeSettledFoodOrders, pendingSeparateFoodBills } from '../utils/settledFood';
import { PaymentModeDetailsCard, getPaymentChoices } from '../components/PaymentModeDetailsCard';

import { addDaysIst, getTodayIst, getTomorrowIst } from '../utils/reportingDates';
import {
  BanquetSlot,
  SLOT_LABEL,
  banquetBill,
  buildHallBookingRecord,
  findHallClash,
  addDaysIso,
  hallRentFor,
  hotelHalls,
  normalizeHall,
  slotHours,
  timeToMin,
} from '../utils/banquet';
import { hallOnlyQuote } from '../utils/hallOnly';

export type FrontSubMode =
  | 'board'
  | 'advance'
  | 'reservations'
  | 'checkin'
  | 'inhouse'
  | 'guests'
  | 'groups'
  | 'selfservice'
  | 'noshow'
  | 'water'
  | 'services'
  | 'cform';

export interface FrontDeskPrefill {
  roomNumber?: string;
  checkInDate?: string;
  checkOutDate?: string;
  rate?: number;
  mode?: FrontSubMode;
  bookingId?: string;
  guestName?: string;
  mobile?: string;
  email?: string;
  /** Opens the checkout window for this stay straight away (from the Dashboard room sheet). */
  checkoutBookingId?: string;
  /** Runs one In-House action for this stay straight away (from the Dashboard room sheet). */
  stayAction?: { bookingId: string; action: 'edit' | 'grc' | 'transfer' | 'extend' | 'water' | 'checkin' };
  /** Opens the Guests board on this tab (from the Home activity rows). */
  boardTab?: BoardTab;
  nonce?: number;
}

interface FrontDeskScreenProps {
  initialSubMode?: FrontSubMode;
  initialNavTick?: number;
  prefillBooking?: FrontDeskPrefill;
}

export const FrontDeskScreen: React.FC<FrontDeskScreenProps> = ({
  initialSubMode,
  initialNavTick,
  prefillBooking,
}) => {
  const {
    session,
    state,
    hotelProfile,
    createAdvanceBooking,
    performCheckIn,
    performCheckout,
    reviseCheckoutFull,
    undoCheckout,
    addWaterBottleLog,
    addExtraServiceCatalogItem,
    cancelOrNoShowBooking,
    transferGuestRoom,
    extendGuestStay,
    recordStayPayment,
    savePosAdvanceBookings,
    updateHotelProfileSettings,
  } = usePms();
  const [settleTarget, setSettleTarget] = useState<{
    bookingId: string;
    guestName: string;
    guestMobile?: string;
    roomNumber?: string;
    balanceDue: number;
  } | null>(null);
  const normalizeSubMode = (m?: FrontSubMode): FrontSubMode =>
    m === 'advance' ? 'checkin' : m || 'board';
  const [subMode, setSubMode] = useState<FrontSubMode>(normalizeSubMode(initialSubMode));
  // Android Back: from a Front Desk sub screen go back to the board first.
  const subModeRef = useRef(subMode);
  subModeRef.current = subMode;
  useEffect(
    () =>
      registerBackHandler(() => {
        if (subModeRef.current === 'board') return false;
        setSubMode('board');
        return true;
      }),
    []
  );

  useEffect(() => {
    if (initialSubMode) {
      setSubMode(normalizeSubMode(initialSubMode));
      if (initialSubMode === 'advance' && !prefillBooking?.checkInDate) {
        const tmr = getTomorrowIst();
        setCheckInDate(tmr);
        setCheckOutDate(addDaysIst(tmr, 1));
      } else if (initialSubMode === 'checkin' && !prefillBooking?.checkInDate) {
        const td = getTodayIst();
        setCheckInDate(td);
        setCheckOutDate(addDaysIst(td, 1));
      }
    }
  }, [initialSubMode, initialNavTick]);
  const [dateFilter, setDateFilter] = useState<QuickDateFilter>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const billSettings = normalizeBillSettings(hotelProfile);
  const defaultGst = billSettings.roomGstRate;
  const { choices: payChoices } = getPaymentChoices(hotelProfile, 'checkin');

  const todayStr = getTodayIst();
  const tomorrowStr = getTomorrowIst();

  const availableRooms = state.rooms.filter(
    (r) => r.status === 'Available' || r.status === 'Clean' || r.status === 'Reserved'
  );
  const firstRoom = availableRooms[0] || state.rooms[0];

  // Shared Booking / Check-In Form State
  const [linkedBookingId, setLinkedBookingId] = useState<string>('');
  const [guestName, setGuestName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [idType, setIdType] = useState('Aadhaar Card');
  const [aadhaar, setAadhaar] = useState('');
  const [idFrontPhoto, setIdFrontPhoto] = useState('');
  const [idBackPhoto, setIdBackPhoto] = useState('');
  // Step-by-step check-in / booking form (1 Guest & ID, 2 Stay & Room, 3 Add-ons, 4 Payment)
  const [formStep, setFormStep] = useState(1);
  // Set while an advance reservation is being edited (save updates it, no check-in).
  const [editingReservationId, setEditingReservationId] = useState('');
  const [bookingTypeOpen, setBookingTypeOpen] = useState(false);
  const [prefillOpen, setPrefillOpen] = useState(false);
  const [address, setAddress] = useState('');
  const [nationality, setNationality] = useState('Indian');
  const [comingFrom, setComingFrom] = useState('');
  const [goingTo, setGoingTo] = useState('');
  const [purposeOfVisit, setPurposeOfVisit] = useState('Leisure');
  const [mealPlan, setMealPlan] = useState('EP');
  const [companyName, setCompanyName] = useState('');
  const [gstNumber, setGstNumber] = useState('');

  // Single Room + Bulk Multi-Room (3-4+ rooms in one Advance Booking)
  const [roomNumber, setRoomNumber] = useState(firstRoom?.number || '101');
  const [bulkMode, setBulkMode] = useState(false);
  const [selectedBulkRooms, setSelectedBulkRooms] = useState<string[]>(
    firstRoom?.number ? [firstRoom.number] : []
  );

  const [checkInDate, setCheckInDate] = useState(todayStr);
  const [checkOutDate, setCheckOutDate] = useState(tomorrowStr);
  const [adults, setAdults] = useState('2');
  const [children, setChildren] = useState('0');
  const [bookingSource, setBookingSource] = useState('Direct');
  const [bookingCategory, setBookingCategory] = useState<'individual' | 'group' | 'corporate' | 'event'>('individual');
  const [groupName, setGroupName] = useState('');
  const [eventVenueName, setEventVenueName] = useState('');
  // Banquet hall booked inside this check-in / reservation form (Event / Banquet type).
  // Hall rent and food go on the stay as service lines, so they print on the same room invoice.
  const [hallOn, setHallOn] = useState(false);
  const [hallId, setHallId] = useState('');
  const [hallEventType, setHallEventType] = useState('Wedding');
  const [hallSlot, setHallSlot] = useState<BanquetSlot>('full');
  const [hallStart, setHallStart] = useState('10:00');
  const [hallEnd, setHallEnd] = useState('16:00');
  const [hallGuests, setHallGuests] = useState('');
  const [hallFoc, setHallFoc] = useState('');
  const [hallPlate, setHallPlate] = useState('');
  const [hallMenu, setHallMenu] = useState('');
  /** Hall only: the hall is booked with its own bill and no room (same as /admin "Hall only"). */
  const [hallOnlyMode, setHallOnlyMode] = useState(false);
  const [hallNc, setHallNc] = useState(false);
  const [hallTarget, setHallTarget] = useState('');
  const [hallUtr, setHallUtr] = useState('');
  /** Quick "+ Add Hall" form inside the check-in hall picker (saves to Property Setup → Banquet Halls). */
  const [newHall, setNewHall] = useState<null | { name: string; capacity: string; fullDayRent: string; halfDayRent: string; hourlyRent: string; perPlateRate: string; gstRate: string }>(null);
  const [savingHall, setSavingHall] = useState(false);
  // Banquet lines already saved on a reservation that is being edited or checked in.
  const [keptBanquetServices, setKeptBanquetServices] = useState<BookedServiceSelection[]>([]);
  const [stayHours, setStayHours] = useState('3');
  const [selectedAgentId, setSelectedAgentId] = useState('');
  const [manualAgentName, setManualAgentName] = useState('');
  const [commissionType, setCommissionType] = useState<'percentage' | 'fixed'>('percentage');
  const [commissionValue, setCommissionValue] = useState('10');

  // Calendar Date Picker & 12h Clock Time Picker Modals
  const [datePickerTarget, setDatePickerTarget] = useState<'checkin' | 'checkout' | 'extend' | null>(null);
  const [timePickerTarget, setTimePickerTarget] = useState<'arrival' | 'departure' | null>(null);

  // Hybrid / Split Payment on Unified Check-In Form
  const [isHybridCheckInPay, setIsHybridCheckInPay] = useState(false);
  const [checkInSplitRows, setCheckInSplitRows] = useState<SplitPayRow[]>([
    { id: 'ci-sp-1', method: 'UPI', amount: '', reference: '' },
    { id: 'ci-sp-2', method: 'Cash', amount: '', reference: '' },
  ]);

  // Inline booking success banner (exact /admin CheckInBookingNotice parity)
  const [inlineSuccess, setInlineSuccess] = useState<{
    id: string;
    label: string;
    guestName: string;
    roomsLabel: string;
    checkInDate: string;
    checkOutDate: string;
    total: number;
    paid: number;
    category: 'individual' | 'group' | 'corporate' | 'event';
    isCheckedIn: boolean;
  } | null>(null);

  // Reservation & Group segment filters + Checked-Out history filter + Action modals
  const [resSegment, setResSegment] = useState<'all' | 'individual' | 'group' | 'corporate' | 'event'>('all');
  const [groupSegment, setGroupSegment] = useState<'all' | 'group' | 'event' | 'corporate'>('all');
  const [checkedOutFilter, setCheckedOutFilter] = useState<'today' | '7days' | 'all'>('all');
  const [statusConfirmTarget, setStatusConfirmTarget] = useState<Booking | null>(null);
  const [undoConfirmTarget, setUndoConfirmTarget] = useState<{
    id: string;
    guestName: string;
    roomNumber: string;
    invoiceNumber?: string;
  } | null>(null);
  const [undoBusy, setUndoBusy] = useState(false);
  const [editCoTarget, setEditCoTarget] = useState<EditCheckoutTarget | null>(null);

  const isSameDayStay = Boolean(checkInDate && checkOutDate && checkInDate === checkOutDate);
  const isFutureAdvanceArrival = Boolean(checkInDate && checkInDate > todayStr);
  const isAdvanceSaveMode = isFutureAdvanceArrival && !linkedBookingId;

  const handleSelectBookingCategory = (nextCat: 'individual' | 'group' | 'corporate' | 'event') => {
    setBookingCategory(nextCat);
    if (nextCat === 'individual') {
      setBulkMode(false);
    } else if (nextCat === 'group' || nextCat === 'event') {
      setBulkMode(true);
      if (selectedBulkRooms.length === 0 && roomNumber) {
        setSelectedBulkRooms([roomNumber]);
      }
      if (nextCat === 'event') setPurposeOfVisit('Event / Banquet');
    } else if (nextCat === 'corporate') {
      setPurposeOfVisit('Business');
      setBookingSource('Corporate');
    }
  };
  const [ratePerNight, setRatePerNight] = useState(String(firstRoom?.rate || 2000));
  const [gstMode, setGstMode] = useState<'non_gst' | 'gst_extra' | 'including_gst'>(() => {
    if (hotelProfile?.isGstEnabled === false) return 'non_gst';
    return billSettings.roomRateIncludesGst ? 'including_gst' : 'gst_extra';
  });
  const withGst = gstMode !== 'non_gst';
  const setWithGst = (next: boolean | ((prev: boolean) => boolean)) => {
    setGstMode((prev) => {
      const target = typeof next === 'function' ? next(prev !== 'non_gst') : next;
      if (!target) return 'non_gst';
      return billSettings.roomRateIncludesGst ? 'including_gst' : 'gst_extra';
    });
  };
  const [discountEnabled, setDiscountEnabled] = useState(false);
  const [discountType, setDiscountType] = useState<'fixed' | 'percent'>('fixed');
  const [discount, setDiscount] = useState('0');
  const [advanceAmt, setAdvanceAmt] = useState('0');
  const [arrivalClock, setArrivalClock] = useState('12:00');
  const [arrivalMeridiem, setArrivalMeridiem] = useState<'AM' | 'PM'>('PM');
  const [departureClock, setDepartureClock] = useState('11:00');
  const [departureMeridiem, setDepartureMeridiem] = useState<'AM' | 'PM'>('AM');
  const arrivalTimeInput = `${arrivalClock.trim() || '12:00'} ${arrivalMeridiem}`;
  const departureTimeInput = `${departureClock.trim() || '11:00'} ${departureMeridiem}`;

  // Independently toggleable Check-In / Booking add-ons (strictly OFF by default)
  const [earlyCheckInApplied, setEarlyCheckInApplied] = useState(false);
  const [earlyCheckInAmt, setEarlyCheckInAmt] = useState(
    String(hotelProfile?.earlyCheckInFixedRate || hotelProfile?.earlyCheckInFee || 500)
  );
  const [lateCheckOutApplied, setLateCheckOutApplied] = useState(false);
  const [lateCheckOutAmt, setLateCheckOutAmt] = useState(
    String(hotelProfile?.lateCheckOutFee || 500)
  );
  const [extraBedApplied, setExtraBedApplied] = useState(false);
  const [extraBedQty, setExtraBedQty] = useState('1');
  const [extraBedRate, setExtraBedRate] = useState('500');
  const [checkInWaterApplied, setCheckInWaterApplied] = useState(false);
  const [checkInWaterFree, setCheckInWaterFree] = useState('2');
  const [checkInWaterPaid, setCheckInWaterPaid] = useState('0');
  const [customAddonLabel, setCustomAddonLabel] = useState('');
  const [customAddonAmt, setCustomAddonAmt] = useState('');

  const [paymentMethod, setPaymentMethod] = useState('UPI');

  useEffect(() => {
    if (!prefillBooking) return;
    if (prefillBooking.mode) setSubMode(normalizeSubMode(prefillBooking.mode));
    if (prefillBooking.roomNumber) {
      setRoomNumber(prefillBooking.roomNumber);
      setSelectedBulkRooms([prefillBooking.roomNumber]);
      setBulkMode(false);
    }
    if (prefillBooking.checkInDate) setCheckInDate(prefillBooking.checkInDate);
    if (prefillBooking.checkOutDate) setCheckOutDate(prefillBooking.checkOutDate);
    if (prefillBooking.rate && prefillBooking.rate > 0) {
      setRatePerNight(String(prefillBooking.rate));
    }
    if (prefillBooking.bookingId) setLinkedBookingId(prefillBooking.bookingId);
    if (prefillBooking.guestName) setGuestName(prefillBooking.guestName);
    if (prefillBooking.mobile) setMobile(prefillBooking.mobile);
    if (prefillBooking.email) setEmail(prefillBooking.email);
  }, [prefillBooking, initialNavTick]);
  // New check-in / booking: use the Channel Manager rate calendar rate for this room category, meal plan
  // and check-in date as the tariff. A tariff the staff typed is never overwritten.
  const calendarAutoRateRef = useRef<number | null>(null);
  useEffect(() => {
    if (!session || bulkMode || linkedBookingId || editingReservationId || !roomNumber || !checkInDate) return;
    const rm = state.rooms.find((r) => String(r.number) === String(roomNumber));
    if (!rm) return;
    let cancelled = false;
    fetchCalendarRatesForDateApi(session, checkInDate).then((rates) => {
      if (cancelled) return;
      const byPlan = Object.entries(rates).find(
        ([cat]) => cat.trim().toLowerCase() === String(rm.category || '').trim().toLowerCase()
      )?.[1];
      const calRate = Number(byPlan?.[String(mealPlan || 'EP').toUpperCase()] || 0);
      const catalog = Number(rm.rate || 0);
      const lastAuto = calendarAutoRateRef.current;
      const next = calRate > 0 ? calRate : catalog;
      setRatePerNight((prev) => {
        const p = Number(prev || 0);
        const untouched = !p || p === catalog || p === 2000 || (lastAuto !== null && p === lastAuto);
        return untouched && next > 0 ? String(next) : prev;
      });
      calendarAutoRateRef.current = calRate > 0 ? calRate : null;
    });
    return () => {
      cancelled = true;
    };
  }, [session, roomNumber, checkInDate, mealPlan, bulkMode, linkedBookingId, editingReservationId, state.rooms]);
  const [selectedServiceIds, setSelectedServiceIds] = useState<string[]>([]);
  const [newSrvName, setNewSrvName] = useState('');
  const [newSrvPrice, setNewSrvPrice] = useState('300');
  const [submitting, setSubmitting] = useState(false);

  const serviceCatalog = state.waterBottles.filter((w) => w.recordType === 'service_catalog');
  const waterBottleLogs = state.waterBottles.filter(
    (w) => w.recordType !== 'service_catalog' && w.recordType !== 'service_allocation'
  );
  const servicePriceOf = (w: (typeof serviceCatalog)[number]) =>
    Math.max(0, Number(w.configuredAmount ?? w.chargeAmount ?? w.amount ?? 0));
  const tickedServices = serviceCatalog.filter((s) => selectedServiceIds.includes(String(s.id)));
  const servicesTotal = tickedServices.reduce((sum, s) => sum + servicePriceOf(s), 0);
  const bookedServicesPayload: BookedServiceSelection[] = tickedServices.map((s) => ({
    serviceId: String(s.id),
    serviceName: String(s.serviceName || 'Extra Service'),
    amount: servicePriceOf(s),
  }));

  // Foreign Guest Form-C (Optional toggle for foreign nationals)
  const [isCFormRequired, setIsCFormRequired] = useState(false);
  const [passportNo, setPassportNo] = useState('');
  const [passportCountry, setPassportCountry] = useState('');
  const [visaNo, setVisaNo] = useState('');
  const [portOfArrival, setPortOfArrival] = useState('New Delhi Airport');

  // Checkout Modal State
  const [checkoutTarget, setCheckoutTarget] = useState<Booking | null>(null);
  const [transferTarget, setTransferTarget] = useState<Booking | null>(null);
  const [transferRoomNo, setTransferRoomNo] = useState('');
  const [extendTarget, setExtendTarget] = useState<Booking | null>(null);
  // Continue / Extend Stay and Late Check-Out (server endpoints, same as /admin)
  const [stayTariffTarget, setStayTariffTarget] = useState<StayTariffTarget | null>(null);
  const openStayTariff = (b: Booking, mode: StayTariffMode) => {
    const chk =
      state.checkins.find((c) => (c.bookingId === b.id || c.id === b.id) && !(c as any).isCheckedOut) ||
      state.checkins.find((c) => c.bookingId === b.id || c.id === b.id) ||
      null;
    setStayTariffTarget({
      mode,
      stayId: chk?.id || b.id,
      guestName: b.guestName || (b as any).customerName || 'Guest',
      roomNumber: b.roomNumber,
      checkin: (chk as any) || null,
      booking: b as any,
    });
  };
  // In-House list: buttons show only for the room the user tapped
  const [expandedStayId, setExpandedStayId] = useState('');
  const [extendOutDate, setExtendOutDate] = useState('');
  const [coExtraAmt, setCoExtraAmt] = useState('0');
  const [coDiscount, setCoDiscount] = useState('0');
  const [coWithGst, setCoWithGst] = useState(true);
  const [coCollectedNow, setCoCollectedNow] = useState('0');
  const [coPayMethod, setCoPayMethod] = useState('UPI');

  // Water Bottle Calculator Modal / Card State
  const [waterModalOpen, setWaterModalOpen] = useState(false);
  const [wbRoom, setWbRoom] = useState(firstRoom?.number || '101');
  const [wbGuestName, setWbGuestName] = useState('');
  const [wbBookingId, setWbBookingId] = useState('');
  const [wbCheckInId, setWbCheckInId] = useState('');
  const [wbTotalBottles, setWbTotalBottles] = useState('3');
  const [wbFreeBottles, setWbFreeBottles] = useState('1');
  const [wbRate, setWbRate] = useState(String(billSettings.waterBottleRate || 20));

  useEffect(() => {
    setWbRate(String(billSettings.waterBottleRate || 20));
  }, [billSettings.waterBottleRate]);

  const nights = (() => {
    const d1 = new Date(`${checkInDate}T00:00:00`);
    const d2 = new Date(`${checkOutDate}T00:00:00`);
    const diff = Math.round((d2.getTime() - d1.getTime()) / 86400000);
    return Number.isFinite(diff) && diff > 0 ? diff : 1;
  })();

  const activeRoomsForCalc =
    bulkMode && selectedBulkRooms.length > 0 ? selectedBulkRooms : [roomNumber];

  const earlyChargeVal = earlyCheckInApplied ? Math.max(0, Number(earlyCheckInAmt) || 0) : 0;
  const lateChargeVal = lateCheckOutApplied ? Math.max(0, Number(lateCheckOutAmt) || 0) : 0;
  const extraBedChargeVal = extraBedApplied
    ? Math.max(0, Number(extraBedQty) || 1) * Math.max(0, Number(extraBedRate) || 0) * nights
    : 0;
  const waterBottleRateVal = Math.max(0, Number(billSettings.waterBottleRate) || 20);
  const checkInWaterChargeVal = checkInWaterApplied
    ? Math.max(0, Number(checkInWaterPaid) || 0) * waterBottleRateVal
    : 0;
  const customAddonVal =
    customAddonLabel.trim() && Number(customAddonAmt) > 0 ? Math.max(0, Number(customAddonAmt) || 0) : 0;

  const eventHalls = hotelHalls(hotelProfile).filter((h) => h.active);
  const hallOnly = bookingCategory === 'event' && hallOnlyMode && !editingReservationId && keptBanquetServices.length === 0;
  const hallActive = bookingCategory === 'event' && (hallOn || hallOnly) && !editingReservationId;
  /** A hall-only booking can run over several days (check-in → check-out, counted like nights). */
  const hallDays = hallOnly && checkOutDate > checkInDate ? Math.max(1, Math.round((Date.parse(checkOutDate) - Date.parse(checkInDate)) / 864e5)) : 1;
  const hallEndDate = hallDays > 1 ? addDaysIso(checkInDate, hallDays - 1) : checkInDate;
  const hallObj = eventHalls.find((h) => h.id === hallId);
  const hallHours = hallSlot === 'hourly' ? slotHours(hallStart, hallEnd) : 0;
  const hallGuestCount = Math.max(0, Math.round(Number(hallGuests) || 0));
  const hallFocCount = Math.max(0, Math.round(Number(hallFoc) || 0));
  const hallFoodPax = Math.max(0, hallGuestCount - hallFocCount);
  const hallPlateRate = Math.max(0, Number(hallPlate) || 0);
  const hallRentVal = hallActive && hallObj ? hallRentFor(hallObj, hallSlot, hallHours) * hallDays : 0;
  const hallFoodVal = hallActive && hallObj ? r2(hallFoodPax * hallPlateRate * hallDays) : 0;
  const hallStatusOf = (h: (typeof eventHalls)[number]) => {
    const price = hallRentFor(h, hallSlot, hallHours);
    if (price <= 0 && !(h.perPlateRate > 0)) return { ok: false, why: `No ${SLOT_LABEL[hallSlot].toLowerCase()} rent set`, price };
    if (hallGuestCount > h.capacity) return { ok: false, why: `Holds only ${h.capacity} guests`, price };
    const clash = findHallClash((state.posAdvanceBookings || []) as any[], {
      hallId: h.id,
      date: checkInDate,
      endDate: hallEndDate,
      slot: hallSlot,
      start: hallStart,
      end: hallEnd,
    });
    if (clash) return { ok: false, why: `Booked: ${clash.bookingNumber} (${clash.eventTime})`, price };
    return { ok: true, why: '', price };
  };
  const banquetServiceLines: BookedServiceSelection[] = hallActive
    ? hallObj
      ? [
          ...(hallRentVal > 0
            ? [
                {
                  serviceId: 'banquet-hall-rent',
                  serviceName: `Banquet Hall: ${hallObj.name} (${SLOT_LABEL[hallSlot]}${hallSlot === 'hourly' ? `, ${hallHours} hr` : ''})`,
                  amount: hallRentVal,
                },
              ]
            : []),
          ...(hallFoodVal > 0
            ? [{ serviceId: 'banquet-food', serviceName: `Banquet Food: ${hallFoodPax} × ₹${formatMoney(hallPlateRate)}`, amount: hallFoodVal }]
            : []),
        ]
      : []
    : keptBanquetServices;
  const validateHall = (): string => {
    if (!hallActive) return '';
    if (!hallObj) return 'Choose a banquet hall, or switch off "Book banquet hall".';
    if (checkInDate < todayStr) return 'The event date (check-in date) cannot be in the past.';
    if (hallSlot !== 'full') {
      const a = timeToMin(hallStart);
      const b = timeToMin(hallEnd);
      if (a === null || b === null) return 'Enter the hall time as HH:MM (24 hour), e.g. 18:30.';
      if (b <= a) return 'Hall end time must be after the start time.';
    }
    if (hallGuestCount <= 0) return 'Enter how many guests will come to the event.';
    if (hallFocCount > hallGuestCount) return 'FOC guests cannot be more than total guests.';
    const hs = hallStatusOf(hallObj);
    if (!hs.ok) return `${hallObj.name}: ${hs.why}.`;
    if (hallRentVal + hallFoodVal <= 0) return 'Hall rent and food are both ₹0. Enter a plate rate or set the hall rent.';
    return '';
  };
  /** Saves the hall on the Banquet list (for the clash check), linked to this stay; money is on the room bill. */
  const saveHallForStay = async (stayId: string, hostName: string, hostMobile: string): Promise<string> => {
    if (!hallActive || !hallObj || !session) return '';
    const existing = (state.posAdvanceBookings || []) as any[];
    const bill = banquetBill({
      hallRent: hallRentVal,
      guests: hallGuestCount,
      focPax: hallFocCount,
      plateRate: hallPlateRate,
      discount: 0,
      gstRate: hallObj.gstRate,
    });
    const record: any = buildHallBookingRecord({
      hotelId: session.hotelId,
      existing,
      todayStr,
      nowIso: new Date().toISOString(),
      timeLabel: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
      recordedBy: session.username || 'Mobile App',
      hall: hallObj,
      eventName: groupName.trim(),
      eventType: hallEventType,
      eventDate: checkInDate,
      slot: hallSlot,
      startTime: hallStart,
      endTime: hallEnd,
      guests: hallGuestCount,
      focPax: hallFocCount,
      plateRate: hallPlateRate,
      menu: hallMenu.trim(),
      bill,
      hostName,
      mobile: hostMobile,
      companyName: companyName.trim(),
      gstNumber: gstNumber.trim().toUpperCase(),
      notes: 'Billed on the room bill (Front Desk)',
      advanceAmount: 0,
      paymentMethod: paymentMethod,
    });
    const linked = {
      ...record,
      advanceAmount: 0,
      balanceAmount: 0,
      payments: [],
      paymentStatus: 'On Room Bill',
      billedOnStay: true,
      billedStayId: stayId,
      linkedRoomBookingIds: stayId ? [stayId] : [],
    };
    const res = await savePosAdvanceBookings([linked, ...existing]);
    if (!res.ok) {
      toast.error(res.error || 'The hall was not saved on the Banquet list. Book it from More → Banquet.', 'Banquet Hall');
      return '';
    }
    return record.bookingNumber as string;
  };

  const formPreviewCharges: BillCharge[] = [
    ...activeRoomsForCalc.map((rmNo, i) => {
      const rm = state.rooms.find((r) => r.number === rmNo);
      const perNight =
        activeRoomsForCalc.length > 1
          ? Number(rm?.rate || ratePerNight || 2000)
          : Number(ratePerNight) || 0;
      return {
        id: `rm-${rmNo}-${i}`,
        kind: 'room' as const,
        description: 'Room Charges',
        amount: r2(perNight * nights),
        rate: perNight,
        nights,
        roomNumber: rmNo,
      };
    }),
    ...(earlyChargeVal > 0
      ? [{ id: 'early-ci', kind: 'early_checkin' as const, description: 'Early Check-In Charge', amount: earlyChargeVal, roomNumber: activeRoomsForCalc[0] || roomNumber }]
      : []),
    ...(lateChargeVal > 0
      ? [{ id: 'late-co', kind: 'late_checkout' as const, description: 'Late Check-Out Charge', amount: lateChargeVal, roomNumber: activeRoomsForCalc[0] || roomNumber }]
      : []),
    ...(extraBedChargeVal > 0
      ? [{ id: 'extra-bed', kind: 'extra_bed' as const, description: `Extra Bed (${extraBedQty} × ${nights}N)`, amount: extraBedChargeVal, roomNumber: activeRoomsForCalc[0] || roomNumber }]
      : []),
    ...(checkInWaterChargeVal > 0
      ? [{ id: 'ci-water', kind: 'water' as const, description: `Water Bottles (${checkInWaterPaid} × ₹${waterBottleRateVal})`, amount: checkInWaterChargeVal, roomNumber: activeRoomsForCalc[0] || roomNumber }]
      : []),
    ...tickedServices.map((srv, i) => ({
      id: `srv-${i}`,
      kind: 'service' as const,
      description: String(srv.serviceName || 'Extra Service'),
      amount: servicePriceOf(srv),
      roomNumber: activeRoomsForCalc[0] || roomNumber,
    })),
    ...(customAddonVal > 0
      ? [{ id: 'custom-addon', kind: 'service' as const, description: customAddonLabel.trim(), amount: customAddonVal, roomNumber: activeRoomsForCalc[0] || roomNumber }]
      : []),
    ...banquetServiceLines.map((sv, i) => ({
      id: `banquet-${i}`,
      kind: 'service' as const,
      description: sv.serviceName,
      amount: sv.amount,
      roomNumber: activeRoomsForCalc[0] || roomNumber,
    })),
  ];

  const grossBeforeDiscount = formPreviewCharges.reduce((s, c) => s + Number(c.amount || 0), 0);
  const resolvedDiscountAmt =
    discountEnabled && Number(discount) > 0
      ? discountType === 'percent'
        ? r2((grossBeforeDiscount * Math.min(100, Number(discount))) / 100)
        : r2(Number(discount))
      : 0;

  const effectivePreviewSettings = {
    ...billSettings,
    roomRateIncludesGst: gstMode === 'including_gst',
  };

  const effectiveAdvancePayList = isHybridCheckInPay
    ? checkInSplitRows
        .filter((r) => Number(r.amount) > 0)
        .map((r) => ({
          id: r.id,
          amount: r2(Number(r.amount)),
          method: r.method,
          reference: r.reference.trim() || undefined,
        }))
    : Number(advanceAmt) > 0
    ? [{ id: 'adv', amount: r2(Number(advanceAmt)), method: paymentMethod }]
    : [];
  const effectiveAdvanceTotal = r2(effectiveAdvancePayList.reduce((s, p) => s + p.amount, 0));
  const effectivePayModeLabel =
    effectiveAdvancePayList.length > 1
      ? effectiveAdvancePayList.map((p) => p.method).join(' + ')
      : effectiveAdvancePayList[0]?.method || paymentMethod;

  const formBillPreview = calculateBill({
    charges: formPreviewCharges,
    payments: effectiveAdvancePayList.map((p) => ({
      id: p.id,
      amount: p.amount,
      method: p.method,
    })),
    discount: resolvedDiscountAmt,
    gstEnabled: withGst,
    settings: effectivePreviewSettings,
  });

  const roomSub = formBillPreview.legacy.roomCharges;
  const taxAmt = formBillPreview.totalTax;
  const grandTotal = formBillPreview.grandTotal;
  const netDue = formBillPreview.balance;
  const liveAgentCommission =
    bookingSource === 'Travel Agent' && (selectedAgentId || manualAgentName.trim())
      ? commissionType === 'percentage'
        ? r2((roomSub * Math.max(0, Number(commissionValue) || 0)) / 100)
        : r2(Math.max(0, Number(commissionValue) || 0))
      : 0;

  const toggleBulkRoom = (rmNo: string) => {
    setSelectedBulkRooms((prev) => {
      if (prev.includes(rmNo)) {
        return prev.length > 1 ? prev.filter((x) => x !== rmNo) : prev;
      }
      return [...prev, rmNo];
    });
  };

  // GRC Print / Share (exact HOTEL RAJ RESIDENCY Guest Registration Card replica)
  const buildGrcHtmlForStay = (b?: Booking | null, c?: GuestCheckIn | null): { html: string; regNo: string } => {
    const chk =
      c ||
      (b
        ? state.checkins.find((x) => x.bookingId === b.id || x.id === b.id) || null
        : null);
    const bkg =
      b ||
      (chk
        ? state.bookings.find((x) => x.id === chk.bookingId || x.id === chk.id) || null
        : null);
    const regNo = String(chk?.grcNumber || bkg?.grcNumber || '').trim() || 'PENDING-SYNC';
    const rmNo = chk?.roomNumber || bkg?.roomNumber || '';
    const rm = state.rooms.find((r) => r.number === rmNo);
    const grcData = toGrcPrintData({
      hotel: hotelProfile,
      regNo,
      booking: bkg,
      checkin: chk,
      roomRate:
        chk?.roomRate ||
        (bkg ? r2(Number(bkg.roomSubtotal || bkg.bookingAmount || 0) / Math.max(1, Number(bkg.nights) || 1)) : rm?.rate),
      roomType: chk?.roomType || bkg?.roomType || rm?.category,
      settings: billSettings,
    });
    return { html: renderGrcHtml(grcData), regNo };
  };

  const handlePrintGrc = async (b?: Booking | null, c?: GuestCheckIn | null) => {
    const { html, regNo } = buildGrcHtmlForStay(b, c);
    await mobilePrint.printHtml(html, `GRC ${regNo}`);
  };

  const handleShareGrc = async (b?: Booking | null, c?: GuestCheckIn | null) => {
    const { html, regNo } = buildGrcHtmlForStay(b, c);
    await mobilePrint.sharePdfFromHtml(html, `GRC ${regNo}`);
  };

  // Water Bottle Quick Modal Launcher
  const openWaterModalForStay = (b?: Booking) => {
    if (b) {
      const chk = state.checkins.find((c) => c.bookingId === b.id || c.id === b.id);
      setWbRoom(b.roomNumber);
      setWbGuestName(b.guestName);
      setWbBookingId(b.id);
      setWbCheckInId(chk?.id || '');
    } else {
      const firstActive = activeInHouseList[0];
      if (firstActive) {
        const chk = state.checkins.find(
          (c) => c.bookingId === firstActive.id || c.id === firstActive.id
        );
        setWbRoom(firstActive.roomNumber);
        setWbGuestName(firstActive.guestName);
        setWbBookingId(firstActive.id);
        setWbCheckInId(chk?.id || '');
      }
    }
    setWbTotalBottles('3');
    setWbFreeBottles('1');
    setWbRate(String(billSettings.waterBottleRate || 20));
    setWaterModalOpen(true);
  };

  const wbTotalN = Math.max(0, Math.floor(Number(wbTotalBottles) || 0));
  const wbFreeN = Math.max(0, Math.floor(Number(wbFreeBottles) || 0));
  const wbChargeableN = Math.max(0, wbTotalN - wbFreeN);
  const wbRateN = Math.max(0, Number(wbRate) || 0);
  const wbTotalCharge = r2(wbChargeableN * wbRateN);

  const handleSaveWaterBottles = async (closeModalAfter = false) => {
    if (!wbRoom.trim()) {
      toast.error('Please enter or select a Room Number.', 'Validation');
      return;
    }
    if (wbTotalN <= 0) {
      toast.error('Total Bottles must be at least 1.', 'Validation');
      return;
    }
    await addWaterBottleLog({
      roomNumber: wbRoom.trim(),
      totalBottles: wbTotalN,
      complimentaryQty: wbFreeN,
      chargeableQty: wbChargeableN,
      ratePerBottle: wbRateN,
      bookingId: wbBookingId || undefined,
      checkInId: wbCheckInId || undefined,
      guestName: wbGuestName || undefined,
    });
    if (closeModalAfter) setWaterModalOpen(false);
    toast.success(
      `Room ${wbRoom}: ${wbTotalN} Total − ${wbFreeN} Free = ${wbChargeableN} Chargeable × ₹${wbRateN} = ₹${formatMoney(
        wbTotalCharge
      )}`,
      'Water Bottles Logged'
    );
  };

  // Keep the guest profile (same as /admin Guest Profiles) in sync with the ID
  // details captured here; runs in the background and never blocks the stay.
  const saveIdToGuestProfile = () => {
    if (!session) return;
    void saveGuestIdToProfileApi(session, {
      name: guestName,
      mobile,
      email,
      address,
      companyName,
      gstNumber,
      idType,
      idNumber: aadhaar,
      idProofFileData: idFrontPhoto || undefined,
      idProofBackFileData: idBackPhoto || undefined,
    });
  };

  // Load saved ID photos for a returning guest from their profile.
  const idLookupRef = React.useRef('');
  useEffect(() => {
    const key = String(mobile || '').replace(/\D/g, '').slice(-10);
    if (!session || key.length !== 10 || idFrontPhoto || idBackPhoto || idLookupRef.current === key) return;
    idLookupRef.current = key;
    let alive = true;
    findGuestIdFromProfileApi(session, key).then((found) => {
      if (!alive || !found) return;
      if (found.front) setIdFrontPhoto((prev) => prev || found.front!);
      if (found.back) setIdBackPhoto((prev) => prev || found.back!);
      if (found.idNumber) setAadhaar((prev) => prev || found.idNumber!);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mobile, session]);

  const loadAdvanceBookingIntoCheckIn = (b: Booking) => {
    setLinkedBookingId(b.id);
    setGuestName(b.guestName || b.customerName || '');
    setMobile(b.mobile || '');
    setEmail(b.email || '');
    setIdType(b.idType || 'Aadhaar Card');
    setAadhaar(b.aadhaarNumber || b.idNumber || '');
    {
      const chkForB = state.checkins.find((c) => c.bookingId === b.id || c.id === b.id) as any;
      const front = (b as any).idProofFileData || chkForB?.idProofFileData || '';
      const back = (b as any).idProofBackFileData || chkForB?.idProofBackFileData || '';
      setIdFrontPhoto(String(front));
      setIdBackPhoto(String(back));
      idLookupRef.current = '';
    }
    setAddress(b.address || '');
    setCompanyName(b.companyName || '');
    setGstNumber(b.gstNumber || '');
    setRoomNumber(b.roomNumber || firstRoom?.number || '101');
    if (Array.isArray(b.roomNumbers) && b.roomNumbers.length > 1) {
      setBulkMode(true);
      setSelectedBulkRooms(b.roomNumbers);
    } else {
      setBulkMode(false);
    }
    setCheckInDate(b.checkInDate || todayStr);
    setCheckOutDate(b.checkOutDate || tomorrowStr);
    const parseClock12 = (raw?: string, fallbackClock = '12:00', fallbackMer: 'AM' | 'PM' = 'PM') => {
      const m = String(raw || '').trim().match(/^(\d{1,2}:\d{2})\s*(AM|PM)?$/i);
      if (!m) return { clock: fallbackClock, mer: fallbackMer };
      return {
        clock: m[1],
        mer: (m[2]?.toUpperCase() === 'AM' ? 'AM' : m[2]?.toUpperCase() === 'PM' ? 'PM' : fallbackMer) as 'AM' | 'PM',
      };
    };
    if (b.arrivalTime || b.checkInTime) {
      const parsed = parseClock12(b.arrivalTime || b.checkInTime, '12:00', 'PM');
      setArrivalClock(parsed.clock);
      setArrivalMeridiem(parsed.mer);
    }
    if (b.departureTime || b.checkOutTime) {
      const parsed = parseClock12(b.departureTime || b.checkOutTime, '11:00', 'AM');
      setDepartureClock(parsed.clock);
      setDepartureMeridiem(parsed.mer);
    }
    setAdults(String(b.adults || 2));
    setChildren(String(b.children || 0));
    setBookingSource(b.bookingSource || (b as any).source || 'Direct');
    const loadedCat =
      (b.bookingCategory as any) ||
      (String(b.bookingType || '').toLowerCase() === 'group'
        ? 'group'
        : String(b.bookingType || '').toLowerCase() === 'corporate'
        ? 'corporate'
        : String(b.bookingType || '').toLowerCase() === 'event'
        ? 'event'
        : 'individual');
    setBookingCategory(loadedCat);
    setGroupName(b.groupName || '');
    setEventVenueName(b.eventVenueName || '');
    setHallOn(false);
    setKeptBanquetServices(
      (Array.isArray(b.bookedServices) ? b.bookedServices : []).filter((sv) => String(sv?.serviceId || '').startsWith('banquet-'))
    );
    if (b.stayHours) setStayHours(String(b.stayHours));
    if (b.travelAgentId) setSelectedAgentId(b.travelAgentId);
    const perNight =
      Number(b.roomSubtotal || b.bookingAmount || 0) / Math.max(1, Number(b.nights) || 1);
    setRatePerNight(String(Math.round(perNight) || 2000));
    const savedDisc = Number(b.discountAmount || 0);
    setDiscountEnabled(savedDisc > 0);
    setDiscountType('fixed');
    setDiscount(String(savedDisc));

    const earlyVal = Number(b.earlyCheckInCharge || 0);
    setEarlyCheckInApplied(earlyVal > 0);
    if (earlyVal > 0) setEarlyCheckInAmt(String(earlyVal));
    const lateVal = Number((b as any).lateCheckOutCharge || 0);
    setLateCheckOutApplied(lateVal > 0);
    if (lateVal > 0) setLateCheckOutAmt(String(lateVal));
    const ebVal = Number((b as any).extraBedCharge || 0);
    setExtraBedApplied(ebVal > 0);

    const savedNoGst =
      b.isWithoutGst === true ||
      b.gstInvoice === false ||
      (b.gstRate !== undefined && Number(b.gstRate) <= 0);
    setGstMode(savedNoGst ? 'non_gst' : billSettings.roomRateIncludesGst ? 'including_gst' : 'gst_extra');
    setAdvanceAmt(String(b.advanceAmount ?? b.amountPaid ?? 0));
    setPaymentMethod(b.paymentMethod || 'UPI');
    setSelectedServiceIds((b.bookedServices || []).map((s) => String(s.serviceId)));
    setSubMode('checkin');
  };

  /** Moving forward checks the steps being left, so a missing name or mobile is caught on the step it belongs to. */
  // ---- Hall only: its own bill (same engine and numbers as the /admin hall invoice) ----
  const hallExtras: { description: string; amount: number }[] = [
    ...tickedServices.map((sv) => ({ description: String(sv.serviceName || 'Service'), amount: servicePriceOf(sv) })),
    ...(customAddonVal > 0 ? [{ description: customAddonLabel.trim(), amount: customAddonVal }] : []),
  ].filter((x) => x.amount > 0);
  const hallGstAllowed = (hotelProfile as any)?.isGstEnabled !== false && Number(hallObj?.gstRate ?? 18) > 0;
  const hallGstMode = hallGstAllowed ? gstMode : 'non_gst';
  const hallGrossEntered = r2(hallRentVal + hallFoodVal + hallExtras.reduce((x, e) => x + e.amount, 0));
  const hallDiscountEntered = discountEnabled
    ? discountType === 'percent'
      ? r2((hallGrossEntered * Math.min(100, Math.max(0, Number(discount) || 0))) / 100)
      : Math.max(0, Number(discount) || 0)
    : 0;
  const hallQuote = hallOnlyQuote({
    hallName: hallObj?.name,
    hallRent: hallRentVal,
    foodAmount: hallFoodVal,
    extras: hallObj ? hallExtras : [],
    gstMode: hallGstMode,
    gstRate: Number(hallObj?.gstRate ?? 18) || 0,
    discount: hallDiscountEntered,
    targetTotal: String(hallTarget).trim() !== '' ? Number(hallTarget) : null,
    nc: hallNc,
    hotel: (hotelProfile as any) || null,
  });
  const hallPaidNow = hallNc ? 0 : effectiveAdvanceTotal;
  const hallBalance = r2(Math.max(0, hallQuote.total - hallPaidNow));

  const saveHallOnlyBooking = async () => {
    if (!session) return;
    if (!guestName.trim()) return toast.error('Please enter the guest / host name.', 'Missing Name');
    if (mobile.replace(/\D/g, '').length < 10) return toast.error('Please enter a valid 10-digit mobile number.', 'Invalid Mobile');
    const hallErr = validateHall();
    if (hallErr) return toast.error(hallErr, 'Banquet Hall');
    if (hallQuote.total <= 0 && !hallNc) return toast.error('The hall bill is ₹0. Use NC for a complimentary booking.', 'Hall Bill');
    if (hallPaidNow > hallQuote.total + 0.001) return toast.error('The advance cannot be more than the hall bill.', 'Advance');
    if (gstNumber.trim() && !/^[0-9]{2}[A-Z0-9]{13}$/i.test(gstNumber.trim())) return toast.error('Enter a valid 15-character GSTIN.', 'GSTIN');
    const existing = (state.posAdvanceBookings || []) as any[];
    const bill = {
      ...banquetBill({ hallRent: 0, guests: 0, focPax: 0, plateRate: 0, discount: 0, gstRate: 0 }),
      hallRent: hallQuote.hallRent,
      chargeablePax: hallFoodPax,
      foodAmount: hallQuote.foodAmount,
      discount: hallQuote.discount,
      subtotal: hallQuote.subtotal,
      gstRate: hallQuote.rate,
      gstAmount: hallQuote.gstAmount,
      cgst: hallQuote.cgst,
      sgst: hallQuote.sgst,
      total: hallQuote.total,
    };
    const payList = hallNc ? [] : effectiveAdvancePayList;
    setSubmitting(true);
    try {
      const record: any = buildHallBookingRecord({
        hotelId: session.hotelId,
        existing,
        todayStr,
        nowIso: new Date().toISOString(),
        timeLabel: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
        recordedBy: session.username || 'Mobile App',
        hall: hallObj as any,
        eventName: groupName.trim(),
        eventType: hallEventType,
        eventDate: checkInDate,
        slot: hallSlot,
        startTime: hallStart,
        endTime: hallEnd,
        guests: hallGuestCount,
        focPax: hallFocCount,
        plateRate: hallPlateRate,
        menu: hallMenu.trim(),
        bill,
        hostName: guestName.trim(),
        mobile: mobile.trim(),
        companyName: companyName.trim(),
        gstNumber: gstNumber.trim().toUpperCase(),
        notes: eventVenueName.trim(),
        advanceAmount: hallPaidNow,
        paymentMethod: payList.length > 1 ? `Split (${payList.map((p) => p.method).join(' + ')})` : payList[0]?.method || paymentMethod,
      });
      if (Array.isArray(record.payments) && record.payments.length > 0) {
        const p0 = record.payments[0];
        record.payments = payList.map((p, i) => ({
          ...p0,
          id: `${p0.id}-${i + 1}`,
          method: p.method,
          amount: p.amount,
          ...((p as any).reference || hallUtr.trim() ? { reference: (p as any).reference || hallUtr.trim(), utr: (p as any).reference || hallUtr.trim() } : {}),
        }));
      }
      const full = {
        ...record,
        ...(hallDays > 1
          ? { eventEndDate: hallEndDate, days: hallDays, eventTime: `${hallSlot === 'full' ? 'Full Day' : `${hallStart} - ${hallEnd}`} × ${hallDays} days` }
          : {}),
        guestAddress: address.trim() || undefined,
        guestEmail: email.trim() || undefined,
        nationality: nationality || undefined,
        idType: aadhaar ? idType : undefined,
        idNumber: aadhaar || undefined,
        comingFrom: comingFrom || undefined,
        goingTo: goingTo || undefined,
        purposeOfVisit: purposeOfVisit || undefined,
        bookingSource,
        hallRent: hallQuote.hallRent,
        foodAmount: hallQuote.foodAmount,
        extraCharges: hallQuote.extraCharges,
        gstMode: hallGstMode,
        gstInvoiceCategory: gstNumber.trim() ? 'B2B' : 'B2C',
        isNc: hallNc || undefined,
        negotiatedTotal: String(hallTarget).trim() !== '' ? Number(hallTarget) : undefined,
        paymentReference: hallUtr.trim() || undefined,
        createdFrom: 'Mobile App',
      };
      const res = await savePosAdvanceBookings([full, ...existing]);
      if (!res.ok) {
        toast.error(res.error || 'The hall booking was not saved. Please try again.', 'Hall Booking');
        return;
      }
      toast.success(
        `${full.bookingNumber} • ${hallObj?.name} • Total ₹${formatMoney(full.totalAmount)} • Paid ₹${formatMoney(full.advanceAmount)}. Invoice: More → Rooms → Banquet halls & bookings → Invoice.`,
        'Hall booked'
      );
      setHallOnlyMode(false);
      setHallNc(false);
      setHallTarget('');
      setHallUtr('');
      resetForm();
    } finally {
      setSubmitting(false);
    }
  };

  const saveNewHall = async () => {
    if (!newHall) return;
    const name = newHall.name.trim();
    const all = hotelHalls(hotelProfile);
    if (!name) return toast.error('Enter the hall name.', 'Hall Name');
    if (!(Number(newHall.capacity) > 0)) return toast.error('Enter how many guests the hall can hold.', 'Capacity');
    if (!(Number(newHall.fullDayRent) > 0 || Number(newHall.halfDayRent) > 0 || Number(newHall.hourlyRent) > 0)) {
      return toast.error('Enter at least one rent: full day, half day or per hour.', 'Hall Rent');
    }
    if (all.some((h) => h.name.toLowerCase() === name.toLowerCase())) return toast.error(`A hall named "${name}" already exists.`, 'Duplicate');
    const hall = normalizeHall({ ...newHall, name, id: `HALL-${Date.now()}`, active: true });
    setSavingHall(true);
    try {
      await updateHotelProfileSettings({ banquetHalls: [...all, hall] });
      setHallId(hall.id);
      setHallPlate(hall.perPlateRate > 0 ? String(hall.perPlateRate) : '');
      setNewHall(null);
      toast.success(`${hall.name} added and selected. It is also in More → Banquet Halls.`, 'Banquet Hall');
    } finally {
      setSavingHall(false);
    }
  };


  const goToFormStep = (target: number) => {
    const next = Math.max(1, Math.min(4, target));
    if (next > 1 && formStep <= 1) {
      if (!guestName.trim()) {
        toast.error('Please enter the guest full name.', 'Missing Guest Name');
        return;
      }
      if (mobile.replace(/\D/g, '').length < 10) {
        toast.error('Please enter a valid 10-digit mobile number.', 'Invalid Mobile');
        return;
      }
    }
    if (next > 2 && formStep <= 2) {
      if (checkOutDate < checkInDate) {
        toast.error('Check-out date cannot be before Check-in date.', 'Invalid Dates');
        return;
      }
      if (!hallOnly && !(bulkMode ? selectedBulkRooms.length > 0 : String(roomNumber || '').trim())) {
        toast.error('Please select a room.', 'Room Required');
        return;
      }
    }
    setFormStep(next);
  };

  const resetForm = () => {
    setFormStep(1);
    setHallOnlyMode(false);
    setHallNc(false);
    setHallTarget('');
    setHallUtr('');
    setEditingReservationId('');
    setPrefillOpen(false);
    setLinkedBookingId('');
    setGuestName('');
    setMobile('');
    setEmail('');
    setAadhaar('');
    setIdFrontPhoto('');
    setIdBackPhoto('');
    setAddress('');
    setComingFrom('');
    setGoingTo('');
    setCompanyName('');
    setGstNumber('');
    setBookingCategory('individual');
    setGroupName('');
    setEventVenueName('');
    setHallOn(false);
    setHallId('');
    setHallSlot('full');
    setHallGuests('');
    setHallFoc('');
    setHallPlate('');
    setHallMenu('');
    setKeptBanquetServices([]);
    setStayHours('3');
    setSelectedAgentId('');
    setManualAgentName('');
    setBulkMode(false);
    setChildren('0');
    setAdvanceAmt('0');
    setIsHybridCheckInPay(false);
    setCheckInSplitRows([
      { id: `ci-sp-1-${Date.now()}`, method: 'UPI', amount: '', reference: '' },
      { id: `ci-sp-2-${Date.now()}`, method: 'Cash', amount: '', reference: '' },
    ]);
    setDiscountEnabled(false);
    setDiscount('0');
    setEarlyCheckInApplied(false);
    setLateCheckOutApplied(false);
    setExtraBedApplied(false);
    setCheckInWaterApplied(false);
    setCheckInWaterFree('2');
    setCheckInWaterPaid('0');
    setCustomAddonLabel('');
    setCustomAddonAmt('');
    setSelectedServiceIds([]);
    setIsCFormRequired(false);
    setPassportNo('');
    setVisaNo('');
  };

  const handleSaveAdvanceBooking = async () => {
    if (!guestName.trim()) {
      toast.error('Please enter the guest full name.', 'Missing Guest Name');
      return;
    }
    if (mobile.replace(/\D/g, '').length < 10) {
      toast.error('Please enter a valid 10-digit mobile number.', 'Invalid Mobile');
      return;
    }
    if (checkOutDate < checkInDate) {
      toast.error('Check-out date cannot be before Check-in date.', 'Invalid Dates');
      return;
    }
    const targetRooms = bulkMode && selectedBulkRooms.length > 0 ? selectedBulkRooms : [roomNumber];
    const hallErr = validateHall();
    if (hallErr) {
      toast.error(hallErr, 'Banquet Hall');
      return;
    }
    const allServices: BookedServiceSelection[] = [
      ...bookedServicesPayload,
      ...(customAddonVal > 0
        ? [{ serviceId: `custom-${Date.now()}`, serviceName: customAddonLabel.trim(), amount: customAddonVal }]
        : []),
      ...banquetServiceLines,
    ];
    const bookingTypeLabel =
      bookingCategory === 'group'
        ? 'Group'
        : bookingCategory === 'corporate'
        ? 'Corporate'
        : bookingCategory === 'event'
        ? 'Event'
        : 'Individual';
    const selectedAgentObj = state.travelAgents.find((a) => a.id === selectedAgentId);
    const resolvedAgentName = selectedAgentObj?.name || manualAgentName.trim() || undefined;
    const savedGuest = guestName.trim();
    const savedCat = bookingCategory;
    const savedIn = checkInDate;
    const savedOut = checkOutDate;
    const savedTotal = grandTotal;
    const savedPaid = effectiveAdvanceTotal;

    setSubmitting(true);
    const res = await createAdvanceBooking({
      editBookingId: editingReservationId || undefined,
      guestName,
      mobile,
      email,
      aadhaarNumber: aadhaar,
      idProofFileData: idFrontPhoto || undefined,
      idProofBackFileData: idBackPhoto || undefined,
      address,
      companyName,
      gstNumber,
      roomNumber: targetRooms[0],
      roomNumbers: targetRooms,
      checkInDate,
      arrivalTime: arrivalTimeInput,
      checkOutDate,
      departureTime: departureTimeInput,
      adults: Number(adults) || 2,
      ratePerNight: Number(ratePerNight) || 2000,
      discount: resolvedDiscountAmt,
      withGst,
      gstMode,
      advanceAmount: effectiveAdvanceTotal,
      paymentMethod: effectivePayModeLabel,
      payments: effectiveAdvancePayList.map((p) => ({
        amount: p.amount,
        method: p.method,
        reference: (p as any).reference,
      })),
      bookingSource: bookingSource || 'Direct',
      bookingType: bookingTypeLabel,
      bookingCategory,
      groupName,
      eventVenueName,
      isSameDayStay,
      stayHours: isSameDayStay ? Math.max(1, Number(stayHours) || 3) : undefined,
      travelAgentId: selectedAgentId || undefined,
      travelAgentName: resolvedAgentName,
      agentCommission: liveAgentCommission > 0 ? liveAgentCommission : undefined,
      bookedServices: allServices,
    });
    setSubmitting(false);
    if (!res.ok) {
      toast.error(res.error || 'Could not save advance booking on server.', 'Booking Sync Failed');
      return;
    }
    saveIdToGuestProfile();
    const createdId = res.bookingId || 'Confirmed';
    const hallNo = await saveHallForStay(res.bookingId || '', savedGuest, mobile.trim());
    if (hallNo) toast.success(`Hall ${hallObj?.name} booked (${hallNo}). Hall rent and food are on this guest's room bill.`, 'Banquet Hall');
    if (editingReservationId) {
      toast.success(`Reservation #${createdId} updated for ${savedGuest}.`, 'Reservation Updated');
      resetForm();
      setSubMode('reservations');
      return;
    }
    toast.success(
      `${bookingTypeLabel} Advance Booking #${createdId} saved for ${savedGuest} (Rm ${targetRooms.join(', ')}) · Total ₹${formatMoney(savedTotal)}`,
      'Advance Booking Confirmed'
    );
    setInlineSuccess({
      id: createdId,
      label: `${bookingTypeLabel} Advance Booking`,
      guestName: savedGuest,
      roomsLabel: targetRooms.join(', '),
      checkInDate: savedIn,
      checkOutDate: savedOut,
      total: savedTotal,
      paid: savedPaid,
      category: savedCat,
      isCheckedIn: false,
    });
    resetForm();
  };

  const handleConfirmCheckIn = async () => {
    if (!guestName.trim()) {
      toast.error('Please enter the guest full name.', 'Missing Guest Name');
      return;
    }
    if (mobile.replace(/\D/g, '').length < 10) {
      toast.error('Please enter a valid 10-digit mobile number.', 'Invalid Mobile');
      return;
    }
    if (checkOutDate < checkInDate) {
      toast.error('Check-out date cannot be before Check-in date.', 'Invalid Dates');
      return;
    }
    const targetRooms = bulkMode && selectedBulkRooms.length > 0 ? selectedBulkRooms : [roomNumber];
    const nowTimeStr = new Date().toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
    });
    const hallErr = validateHall();
    if (hallErr) {
      toast.error(hallErr, 'Banquet Hall');
      return;
    }
    const allServices: BookedServiceSelection[] = [
      ...bookedServicesPayload,
      ...(customAddonVal > 0
        ? [{ serviceId: `custom-${Date.now()}`, serviceName: customAddonLabel.trim(), amount: customAddonVal }]
        : []),
      ...banquetServiceLines,
    ];
    const bookingTypeLabel =
      bookingCategory === 'group'
        ? 'Group'
        : bookingCategory === 'corporate'
        ? 'Corporate'
        : bookingCategory === 'event'
        ? 'Event'
        : 'Individual';
    const selectedAgentObj = state.travelAgents.find((a) => a.id === selectedAgentId);
    const resolvedAgentName = selectedAgentObj?.name || manualAgentName.trim() || undefined;
    const savedGuest = guestName.trim();
    const savedCat = bookingCategory;
    const savedIn = checkInDate;
    const savedOut = checkOutDate;
    const savedTotal = grandTotal;
    const savedPaid = effectiveAdvanceTotal;

    setSubmitting(true);
    const res = await performCheckIn({
      linkedBookingId: linkedBookingId || undefined,
      guestName,
      mobile,
      email,
      idType,
      aadhaarNumber: aadhaar,
      idProofFileData: idFrontPhoto || undefined,
      idProofBackFileData: idBackPhoto || undefined,
      address,
      nationality,
      comingFrom,
      goingTo,
      purposeOfVisit,
      mealPlan,
      companyName,
      gstNumber,
      roomNumber: targetRooms[0],
      roomNumbers: targetRooms,
      checkInDate,
      arrivalTime: arrivalTimeInput.trim() || nowTimeStr,
      checkOutDate,
      departureTime: departureTimeInput.trim() || '11:00 AM',
      earlyCheckInCharge: earlyChargeVal,
      lateCheckOutCharge: lateChargeVal,
      extraBedCharge: extraBedChargeVal,
      adults: Number(adults) || 2,
      children: Number(children) || 0,
      ratePerNight: Number(ratePerNight) || 2000,
      discount: resolvedDiscountAmt,
      withGst,
      gstMode,
      advanceAmount: effectiveAdvanceTotal,
      paymentMethod: effectivePayModeLabel,
      payments: effectiveAdvancePayList.map((p) => ({
        amount: p.amount,
        method: p.method,
        reference: (p as any).reference,
      })),
      bookingSource: bookingSource || 'Walk-in',
      bookingType: bookingTypeLabel,
      bookingCategory,
      groupName,
      eventVenueName,
      isSameDayStay,
      stayHours: isSameDayStay ? Math.max(1, Number(stayHours) || 3) : undefined,
      travelAgentId: selectedAgentId || undefined,
      travelAgentName: resolvedAgentName,
      agentCommission: liveAgentCommission > 0 ? liveAgentCommission : undefined,
      bookedServices: allServices,
      isCFormRequired,
      cFormData: isCFormRequired
        ? {
            passportNumber: passportNo,
            passportCountry: passportCountry || nationality,
            visaNumber: visaNo,
            portOfArrival,
          }
        : undefined,
    });
    if (res.ok) saveIdToGuestProfile();
    if (res.ok && checkInWaterApplied) {
      const freeQty = Math.max(0, Number(checkInWaterFree) || 0);
      const paidQty = Math.max(0, Number(checkInWaterPaid) || 0);
      if (freeQty + paidQty > 0) {
        await addWaterBottleLog({
          roomNumber: targetRooms[0],
          totalBottles: freeQty + paidQty,
          complimentaryQty: freeQty,
          chargeableQty: paidQty,
          ratePerBottle: waterBottleRateVal,
          bookingId: linkedBookingId || res.checkInId,
          checkInId: res.checkInId,
          guestName,
          notes: 'Issued at Check-In',
        });
      }
    }
    setSubmitting(false);
    if (!res.ok) {
      toast.error(res.error || 'Failed to check in guest on server.', 'Check-In Failed');
      return;
    }
    const hallNo = await saveHallForStay(linkedBookingId || res.checkInId || '', savedGuest, mobile.trim());
    if (hallNo) toast.success(`Hall ${hallObj?.name} booked (${hallNo}). Hall rent and food are on this guest's room bill.`, 'Banquet Hall');
    toast.success(
      `${savedGuest} checked into Room ${targetRooms.join(', ')} (${res.grcNumber || 'GRC Issued'}) · Total ₹${formatMoney(savedTotal)}`,
      'Guest Checked In'
    );
    setInlineSuccess({
      id: res.checkInId || 'Checked-In',
      label: `${bookingTypeLabel} Check-In`,
      guestName: savedGuest,
      roomsLabel: targetRooms.join(', '),
      checkInDate: savedIn,
      checkOutDate: savedOut,
      total: savedTotal,
      paid: savedPaid,
      category: savedCat,
      isCheckedIn: true,
    });
    resetForm();
  };

  const openCheckoutModal = (b: Booking) => {
    const chk = state.checkins.find((c) => c.bookingId === b.id || c.id === b.id);
    const existingInv = state.invoices.find(
      (i) => i.bookingId === b.id && !i.isSeparateInvoice
    );
    const savedNoGst = existingInv
      ? existingInv.isWithoutGst === true ||
        (existingInv.gstRate !== undefined && Number(existingInv.gstRate) <= 0)
      : b.isWithoutGst === true ||
        b.gstInvoice === false ||
        (b.gstRate !== undefined && Number(b.gstRate) <= 0);

    const preview = buildStayBill({
      booking: b,
      checkin: chk,
      posOrders: state.posOrders,
      laundryOrders: state.laundryOrders,
      waterBottles: state.waterBottles,
      rooms: state.rooms,
      settings: billSettings,
      gstEnabledOverride: !savedNoGst,
    });

    setCheckoutTarget(b);
    setCoExtraAmt('0');
    setCoDiscount(String(preview.folio.discount || 0));
    setCoWithGst(!savedNoGst);
    setCoCollectedNow(String(preview.bill.balance));
    setCoPayMethod(b.paymentMethod || 'UPI');
  };

  // Dashboard → "Checkout" opens this stay's checkout window directly
  useEffect(() => {
    const id = prefillBooking?.checkoutBookingId;
    if (!id) return;
    setSubMode('inhouse');
    const b = state.bookings.find((x) => x.id === id);
    if (b) openCheckoutModal(b);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillBooking?.checkoutBookingId, prefillBooking?.nonce, initialNavTick]);

  // Dashboard room sheet → View/Edit, GRC, Transfer, Extend, Water, Check-in reservation
  useEffect(() => {
    const sa = prefillBooking?.stayAction;
    if (!sa?.bookingId) return;
    const b = state.bookings.find((x) => x.id === sa.bookingId);
    if (!b) return;
    const chk = state.checkins.find((c) => c.bookingId === b.id || c.id === b.id) || null;
    if (sa.action === 'edit' || sa.action === 'checkin') {
      loadAdvanceBookingIntoCheckIn(b);
      return;
    }
    setSubMode('inhouse');
    setExpandedStayId(b.id);
    if (sa.action === 'grc') handlePrintGrc(b, chk);
    else if (sa.action === 'water') openWaterModalForStay(b);
    else if (sa.action === 'extend') {
      openStayTariff(b, 'extend');
    } else if (sa.action === 'transfer') {
      const freeRm = state.rooms.find(
        (r) => (r.status === 'Available' || r.status === 'Clean') && r.number !== b.roomNumber
      );
      setTransferRoomNo(freeRm?.number || '');
      setTransferTarget(b);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillBooking?.stayAction?.bookingId, prefillBooking?.stayAction?.action, prefillBooking?.nonce, initialNavTick]);

  const pendingAdvanceList = state.bookings.filter(
    (b) =>
      !b.isCheckedIn &&
      !b.isCompleted &&
      b.status !== 'Cancelled' &&
      b.status !== 'Checked Out'
  );
  const filteredReservations = pendingAdvanceList.filter((b) => {
    if (
      !matchesQuickDateFilter(
        b.checkInDate || b.bookingDate,
        dateFilter,
        fromDate,
        toDate
      )
    ) {
      return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const hay = `${b.guestName} ${b.mobile} ${b.roomNumber} ${b.id}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  // Unified stay records: v2 server creates ONLY a checkin record for walk-ins (no booking row),
  // so merge checkins without a matching booking exactly like the web /admin In-House roster.
  const isCheckinClosed = (c: GuestCheckIn) =>
    Boolean(c.checkedOutDateTime) ||
    (c as any).isCheckedOut === true ||
    /checked.?out/i.test(String(c.status || ''));
  const bookingIdSet = new Set(state.bookings.map((b) => b.id));
  const synthesizedStays: Booking[] = state.checkins
    .filter((c) => !bookingIdSet.has(String(c.bookingId || '')) && !bookingIdSet.has(c.id))
    .map((c) => {
      const closed = isCheckinClosed(c);
      const rooms = String(c.roomNumber || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      return {
        id: c.bookingId || c.id,
        bookingNo: c.id,
        hotelId: c.hotelId,
        grcNumber: c.grcNumber,
        guestName: c.guestName,
        customerName: c.guestName,
        mobile: c.mobile || c.phone || '',
        email: c.email || '',
        companyName: c.companyName,
        gstNumber: c.gstNumber,
        roomNumber: c.roomNumber,
        roomNumbers: rooms,
        roomType: c.roomType,
        checkInDate: c.checkInDate,
        checkOutDate: c.checkOutDate,
        arrivalTime: c.arrivalTime,
        departureTime: c.departureTime,
        nights: c.nights,
        adults: c.adults,
        children: c.children,
        paymentMethod: c.paymentMethod,
        bookingSource: c.bookingSource,
        bookingType: c.bookingType,
        bookingCategory: c.bookingCategory,
        groupName: c.groupName,
        eventVenueName: c.eventVenueName,
        travelAgentId: c.travelAgentId,
        travelAgentName: c.travelAgentName,
        agentCommission: c.agentCommission,
        status: closed ? 'Checked Out' : 'Checked In',
        isCheckedIn: !closed,
        isCompleted: closed,
        bookingDate: c.checkInDate,
      } as unknown as Booking;
    });
  const stayRecords: Booking[] = [...state.bookings, ...synthesizedStays];

  const activeInHouseList = stayRecords.filter((b) => {
    const st = String(b.status || '').toLowerCase();
    if (b.isCompleted || st.includes('checked out') || st.includes('cancel')) return false;
    const linkedChk = state.checkins.find((c) => c.bookingId === b.id || c.id === b.id);
    if (linkedChk && isCheckinClosed(linkedChk)) return false;
    return Boolean(b.isCheckedIn || st === 'checked in' || st === 'checked-in' || (linkedChk && !isCheckinClosed(linkedChk)));
  });

  const foreignCheckins = state.checkins.filter(
    (c) =>
      c.isCFormRequired ||
      (c.nationality &&
        c.nationality.toLowerCase() !== 'indian' &&
        c.nationality.toLowerCase() !== 'india')
  );

  const isCheckInLockedByInv = Boolean(
    linkedBookingId &&
      state.invoices.some((i) => i.bookingId === linkedBookingId && !i.isSeparateInvoice)
  );

  // ── Guests board (Arrivals / In-house / Departures / Dues / Checked-out) ──
  const findStayInvoice = (b: Booking, chk?: GuestCheckIn) =>
    state.invoices.find(
      (i) =>
        !i.isSeparateInvoice &&
        i.invoiceStatus !== 'Superseded' &&
        i.invoiceType !== 'Credit Note' &&
        (i.bookingId === b.id || (chk && i.checkInId === chk.id))
    );
  const paymentsOf = (b: Booking, chk?: GuestCheckIn, inv?: any) => {
    const raw: any[] =
      (Array.isArray((chk as any)?.payments) && (chk as any).payments.length
        ? (chk as any).payments
        : Array.isArray(inv?.paymentHistory) && inv.paymentHistory.length
        ? inv.paymentHistory
        : Array.isArray((b as any).payments)
        ? (b as any).payments
        : []) || [];
    return raw
      .map((p) => ({
        amount: Number(p?.amount || 0),
        method: String(p?.paymentMethod || p?.method || p?.mode || ''),
        date: String(p?.dateTime || p?.date || p?.paidAt || ''),
        note: String(p?.paymentType || p?.referenceId || p?.reference || p?.notes || ''),
      }))
      .filter((p) => p.amount > 0);
  };
  const boardItems: BoardItem[] = subMode !== 'board' ? [] : (() => {
    const out: BoardItem[] = [];
    pendingAdvanceList.forEach((b) => {
      const total = Number((b as any).totalPayable ?? b.bookingAmount ?? (b as any).totalAmount ?? 0);
      const paid = Number(b.amountPaid ?? (b as any).advanceAmount ?? 0);
      out.push({
        key: `a-${b.id}`,
        kind: 'arrival',
        booking: b,
        bill: {
          total, paid, balance: Math.max(0, r2(total - paid)), room: total, food: 0, laundry: 0,
          water: 0, other: 0, discount: Number((b as any).discount || 0), gst: Number((b as any).gstAmount || 0), gstLabel: 'GST',
        },
        payments: paymentsOf(b),
        hasFoodBill: false,
      });
    });
    activeInHouseList.forEach((b) => {
      const chk = state.checkins.find((c) => c.bookingId === b.id || c.id === b.id);
      const live = buildStayBill({
        booking: b,
        checkin: chk,
        posOrders: excludeSettledFoodOrders(
          state.posOrders,
          state.invoices,
          [b.id, chk?.id, chk?.bookingId],
          String(b.roomNumber || '').split(',').map((x) => x.trim())
        ),
        laundryOrders: state.laundryOrders,
        waterBottles: state.waterBottles,
        rooms: state.rooms,
        settings: billSettings,
      });
      const L = live.bill.legacy;
      out.push({
        key: `i-${b.id}`,
        kind: 'inhouse',
        booking: b,
        checkin: chk,
        bill: {
          total: live.bill.grandTotal,
          paid: live.bill.receipts,
          balance: live.bill.balance,
          room: L.roomCharges + L.extraBedCharges + L.extraPersonCharges + L.earlyCheckInCharges + L.lateCheckOutCharges,
          food: L.foodCharges,
          laundry: L.laundryCharges,
          water: L.waterCharges,
          other: L.serviceCharges + L.fineCharges + L.otherCharges,
          discount: live.bill.discount,
          gst: live.bill.totalTax,
          gstLabel: live.bill.isGstInvoice ? `GST ${live.bill.headlineGstRate}%` : 'GST (not charged)',
        },
        payments: paymentsOf(b, chk),
        hasFoodBill: L.foodCharges > 0,
      });
    });
    const cutoff = addDaysIst(todayStr, -60);
    stayRecords
      .filter((b) => b.isCompleted || b.status === 'Checked Out')
      .forEach((b) => {
        const chk = state.checkins.find((c) => c.bookingId === b.id || c.id === b.id);
        const coOn = String(chk?.checkedOutDateTime || b.checkOutDate || '').slice(0, 10);
        if (coOn && coOn < cutoff) return;
        const inv: any = findStayInvoice(b, chk);
        const total = Number(inv?.finalAmount ?? (b as any).totalPayable ?? b.bookingAmount ?? 0);
        const paid = Number(inv?.advancePaid ?? inv?.paidAmount ?? b.amountPaid ?? 0);
        const coTs = chk?.checkedOutDateTime ? new Date(chk.checkedOutDateTime).getTime() : NaN;
        const canUndo = Number.isNaN(coTs) || Date.now() - coTs < 24 * 3600000;
        const foodHtml = renderStayFoodBillHtml({
          posOrders: state.posOrders,
          stayIds: [b.id, chk?.id, chk?.bookingId, inv?.bookingId],
          roomNumber: b.roomNumber,
          checkInDate: b.checkInDate,
          checkOutDate: b.checkOutDate,
          guestName: b.guestName,
          billNumber: inv?.invoiceNumber,
          hotel: hotelProfile,
        });
        out.push({
          key: `c-${b.id}`,
          kind: 'checkedout',
          booking: b,
          checkin: chk,
          invoiceId: inv?.id,
          invoiceNumber: inv?.invoiceNumber,
          checkedOutOn: coOn,
          bill: {
            total, paid, balance: Math.max(0, r2(total - paid)),
            room: Number(inv?.roomCharges || 0), food: Number(inv?.foodCharges || 0),
            laundry: Number(inv?.laundryCharges || 0), water: Number(inv?.waterCharges || 0),
            other: Number(inv?.otherCharges || 0) + Number(inv?.serviceCharges || 0),
            discount: Number(inv?.discount || 0), gst: Number(inv?.gst ?? inv?.taxAmount ?? 0),
            gstLabel: inv?.isWithoutGst ? 'GST (not charged)' : `GST${inv?.gstRate ? ` ${inv.gstRate}%` : ''}`,
          },
          payments: paymentsOf(b, chk, inv),
          hasFoodBill: Boolean(foodHtml),
          canUndo,
        });
      });
    return out;
  })();

  const boardActions: BoardActions = {
    onCheckIn: (b) => {
      setEditingReservationId('');
      loadAdvanceBookingIntoCheckIn(b);
      setFormStep(1);
    },
    onEditReservation: (b) => {
      loadAdvanceBookingIntoCheckIn(b);
      setLinkedBookingId('');
      setEditingReservationId(b.id);
      setFormStep(1);
    },
    onCancelReservation: (b) => setStatusConfirmTarget(b),
    onSettle: (it) =>
      setSettleTarget({
        bookingId: it.booking.id,
        guestName: it.booking.guestName || it.booking.customerName || 'Guest',
        guestMobile: it.booking.mobile,
        roomNumber: it.booking.roomNumber,
        balanceDue: it.bill.balance,
      }),
    onCheckout: (b) => openCheckoutModal(b),
    onEditStay: (b) => {
      setEditingReservationId('');
      loadAdvanceBookingIntoCheckIn(b);
    },
    onPrintGrc: (it) => handlePrintGrc(it.booking, it.checkin || null),
    onExtend: (b) => openStayTariff(b, 'extend'),
    onLateCheckOut: (b) => openStayTariff(b, 'late'),
    onTransfer: (b) => {
      const freeRm = state.rooms.find(
        (r) => (r.status === 'Available' || r.status === 'Clean') && r.number !== b.roomNumber
      );
      setTransferRoomNo(freeRm?.number || '');
      setTransferTarget(b);
    },
    onWater: (b) => {
      setSubMode('water');
      openWaterModalForStay(b);
    },
    onEditCheckout: (it) =>
      setEditCoTarget({
        booking: it.booking,
        checkin: it.checkin,
        invoice: state.invoices.find((i) => i.id === it.invoiceId),
        roomFallbackRate: Number(
          state.rooms.find((r) => String(r.number) === String(it.booking.roomNumber))?.rate || 0
        ),
      }),
    onFoodBill: (it) => {
      const html = renderStayFoodBillHtml({
        posOrders: state.posOrders,
        stayIds: [it.booking.id, it.checkin?.id, it.checkin?.bookingId],
        roomNumber: it.booking.roomNumber,
        checkInDate: it.booking.checkInDate,
        checkOutDate: it.booking.checkOutDate,
        guestName: it.booking.guestName,
        billNumber: it.invoiceNumber,
        hotel: hotelProfile,
      });
      if (html) void mobilePrint.viewPdfFromHtml(html, `Food Bill ${it.invoiceNumber || ''}`);
    },
    onUndoCheckout: (it) =>
      setUndoConfirmTarget({
        id: it.invoiceId || it.booking.id,
        guestName: it.booking.guestName || 'Guest',
        roomNumber: it.booking.roomNumber || '-',
        invoiceNumber: it.invoiceNumber,
      }),
    onNew: () => {
      resetForm();
      const td = getTodayIst();
      setCheckInDate(td);
      setCheckOutDate(addDaysIst(td, 1));
      setFormStep(1);
      setSubMode('checkin');
    },
  };

  return (
    <View style={styles.root}>
      <SubTabStrip
        activeId={subMode}
        onSelect={(id) => setSubMode(id as FrontSubMode)}
        tabs={[
          { id: 'board', label: 'Guests', Icon: Users },
          { id: 'checkin', label: 'Check-In / Booking', Icon: LogIn },
          {
            id: 'reservations',
            label: 'All Reservations',
            count: pendingAdvanceList.length,
            Icon: ClipboardList,
          },
          {
            id: 'inhouse',
            label: 'In-House & Checkout',
            count: activeInHouseList.length,
            Icon: LogOut,
          },
          {
            id: 'groups',
            label: 'Groups & Events',
            Icon: Building2,
          },
          {
            id: 'guests',
            label: 'Guest Profiles',
            Icon: Users,
          },
          {
            id: 'selfservice',
            label: 'Self Booking',
            Icon: QrCode,
          },
          {
            id: 'noshow',
            label: 'Due-Out & No-Show',
            Icon: AlertTriangle,
          },
          {
            id: 'water',
            label: 'Water Bottles',
            count: waterBottleLogs.length,
            Icon: Droplets,
          },
          {
            id: 'services',
            label: 'Extra Services',
            count: serviceCatalog.length,
            Icon: Sparkles,
          },
          {
            id: 'cform',
            label: 'Form-C Register',
            count: foreignCheckins.length,
            Icon: Globe,
          },
        ]}
      />

      {(subMode === 'reservations' ||
        subMode === 'inhouse' ||
        subMode === 'guests' ||
        subMode === 'groups' ||
        subMode === 'noshow' ||
        subMode === 'water' ||
        subMode === 'selfservice' ||
        subMode === 'cform') && (
        <DateFilterBar
          activeFilter={dateFilter}
          onChangeFilter={setDateFilter}
          fromDate={fromDate}
          toDate={toDate}
          onChangeFromDate={setFromDate}
          onChangeToDate={setToDate}
          searchQuery={searchQuery}
          onChangeSearch={setSearchQuery}
          showUpcoming={subMode === 'reservations' || subMode === 'selfservice'}
          showForward={subMode === 'reservations' || subMode === 'selfservice'}
          searchPlaceholder="Search guest name, mobile, room..."
        />
      )}

      {subMode === 'board' ? (
        <GuestBoard
          items={boardItems}
          actions={boardActions}
          initialTab={prefillBooking?.boardTab}
          tabNonce={prefillBooking?.nonce}
        />
      ) : (
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        {(subMode === 'advance' || subMode === 'checkin') && (
          <View style={styles.card}>
            {/* Inline Confirmed Banner (Exact /admin CheckInBookingNotice parity!) */}
            {inlineSuccess ? (
              <View style={{ backgroundColor: COLORS.emeraldSoft, borderWidth: 1.5, borderColor: COLORS.emerald, borderRadius: 14, padding: 12, marginBottom: 12, gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <Text style={{ fontSize: 12.5, fontWeight: '800', color: COLORS.emerald, flex: 1 }}>
                    ✓ {inlineSuccess.label} Confirmed · #{inlineSuccess.id}
                  </Text>
                  <TouchableOpacity onPress={() => setInlineSuccess(null)}>
                    <X size={15} color={COLORS.emerald} />
                  </TouchableOpacity>
                </View>
                <Text style={{ fontSize: 11.5, color: COLORS.textPrimary, lineHeight: 16 }}>
                  {inlineSuccess.guestName} · Room(s) {inlineSuccess.roomsLabel} · {formatDdmmyyyy(inlineSuccess.checkInDate)} → {formatDdmmyyyy(inlineSuccess.checkOutDate)} · Total ₹{formatMoney(inlineSuccess.total)} · Paid ₹{formatMoney(inlineSuccess.paid)}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                  <TouchableOpacity
                    onPress={() => {
                      const cat = inlineSuccess.category;
                      const isIn = inlineSuccess.isCheckedIn;
                      setInlineSuccess(null);
                      if (cat === 'group' || cat === 'event' || cat === 'corporate') {
                        setSubMode('groups');
                      } else if (isIn) {
                        setSubMode('inhouse');
                      } else {
                        setSubMode('reservations');
                      }
                    }}
                    style={{ paddingHorizontal: 11, paddingVertical: 6, borderRadius: 8, backgroundColor: COLORS.activePillBg, borderWidth: 1, borderColor: COLORS.activePillBorder }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '800', color: COLORS.activePillText }}>
                      {inlineSuccess.category === 'group' || inlineSuccess.category === 'event' || inlineSuccess.category === 'corporate'
                        ? 'View in Groups & Events →'
                        : inlineSuccess.isCheckedIn
                        ? 'View in In-House Guests →'
                        : 'View in Reservations →'}
                    </Text>
                  </TouchableOpacity>
                  {!inlineSuccess.isCheckedIn ? (
                    <TouchableOpacity
                      onPress={() => {
                        setInlineSuccess(null);
                        setSubMode('reservations');
                      }}
                      style={{ paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: COLORS.emerald }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.emerald }}>
                        All Reservations
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>
            ) : null}

            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, gap: 8 }}>
              <Text style={[styles.cardTitle, { marginBottom: 0, flex: 1 }]}>
                {editingReservationId
                  ? `Edit Reservation (${editingReservationId})`
                  : linkedBookingId
                  ? `Check-In Reservation (${linkedBookingId})`
                  : isAdvanceSaveMode
                  ? 'Advance Booking (Future Arrival)'
                  : 'Walk-In / Guest Check-In'}
              </Text>
              {linkedBookingId || editingReservationId ? (
                <TouchableOpacity
                  onPress={resetForm}
                  style={{ paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8, backgroundColor: COLORS.roseSoft }}
                >
                  <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.rose }}>Clear</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            {/* Automatic Future-Date Advance Booking Banner (Exact Website Behavior!) */}
            {isAdvanceSaveMode ? (
              <View style={{ backgroundColor: COLORS.cream, borderWidth: 1.5, borderColor: COLORS.gold, borderRadius: 11, paddingHorizontal: 11, paddingVertical: 8, marginBottom: 10, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Calendar size={15} color={COLORS.goldDark} />
                <Text style={{ fontSize: 11.5, fontWeight: '700', color: COLORS.espresso, flex: 1 }}>
                  Advance Booking Mode · Arrival {formatDdmmyyyy(checkInDate)} — Room stays Available until Check-In &amp; saves in Reservations.
                </Text>
              </View>
            ) : null}

            {subMode === 'checkin' && filteredReservations.length > 0 && (
              <View style={{ marginBottom: 10 }}>
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => setPrefillOpen((v) => !v)}
                  style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 11, paddingVertical: 9, borderRadius: 11, borderWidth: 1, borderColor: COLORS.goldBorder, backgroundColor: COLORS.cream }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '800', color: COLORS.espresso }}>
                    Check-in an advance booking ({filteredReservations.length})
                  </Text>
                  <ChevronDown size={16} color={COLORS.goldDark} style={{ transform: [{ rotate: prefillOpen ? '180deg' : '0deg' }] }} />
                </TouchableOpacity>
                {prefillOpen ? (
                  <View style={[styles.prefillBox, { marginTop: 6 }]}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    {filteredReservations.map((b) => {
                      const noGst =
                        b.isWithoutGst === true ||
                        (b.gstRate !== undefined && Number(b.gstRate) <= 0);
                      return (
                        <TouchableOpacity
                          key={b.id}
                          onPress={() => {
                            loadAdvanceBookingIntoCheckIn(b);
                            setPrefillOpen(false);
                            setFormStep(1);
                          }}
                          style={[
                            styles.prefillChip,
                            linkedBookingId === b.id && styles.prefillChipActive,
                          ]}
                        >
                          <Text style={styles.prefillChipTitle}>
                            {b.guestName} (Rm {b.roomNumber})
                          </Text>
                          <Text style={styles.prefillChipSub}>
                            {b.checkInDate} • {noGst ? 'No GST' : `GST ${b.gstRate || defaultGst}%`}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </ScrollView>
                  </View>
                ) : null}
              </View>
            )}

            {/* Editing a saved booking: details are already filled, so allow saving from the top */}
            {(linkedBookingId || editingReservationId) && formStep < 4 ? (
              <TouchableOpacity
                disabled={submitting}
                activeOpacity={0.85}
                onPress={() => {
                  if (!guestName.trim()) {
                    toast.error('Please enter the guest full name.', 'Missing Guest Name');
                    return;
                  }
                  if (mobile.replace(/\D/g, '').length < 10) {
                    toast.error('Please enter a valid 10-digit mobile number.', 'Invalid Mobile');
                    return;
                  }
                  if (checkOutDate < checkInDate) {
                    toast.error('Check-out date cannot be before Check-in date.', 'Invalid Dates');
                    return;
                  }
                  if (!(bulkMode ? selectedBulkRooms.length > 0 : String(roomNumber || '').trim())) {
                    toast.error('Please select a room.', 'Room Required');
                    return;
                  }
                  void (isAdvanceSaveMode || editingReservationId ? handleSaveAdvanceBooking() : handleConfirmCheckIn());
                }}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 11, borderRadius: 12, marginBottom: 10, backgroundColor: COLORS.espresso }}
              >
                <Text style={{ fontSize: 13, fontWeight: '900', color: '#FFFFFF' }}>
                  {submitting
                    ? 'Saving…'
                    : editingReservationId
                    ? `Save changes · ${editingReservationId}`
                    : isAdvanceSaveMode
                    ? 'Update & save booking now'
                    : 'Update & check-in now'}
                </Text>
              </TouchableOpacity>
            ) : null}

            {/* Step indicator: one section of the form at a time */}
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12, gap: 4 }}>
              {['Guest & ID', 'Stay & Room', 'Add-ons', 'Payment'].map((lbl, idx) => {
                const n = idx + 1;
                const done = formStep > n;
                const active = formStep === n;
                return (
                  <TouchableOpacity
                    key={lbl}
                    activeOpacity={0.8}
                    onPress={() => goToFormStep(n)}
                    style={{ flex: 1, alignItems: 'center', gap: 4 }}
                  >
                    <View style={{ width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: active || done ? COLORS.gold : '#FFFFFF', borderWidth: 1.5, borderColor: active || done ? COLORS.goldDark : COLORS.border }}>
                      <Text style={{ fontSize: 12, fontWeight: '900', color: active || done ? COLORS.espresso : COLORS.textMuted }}>{done ? '✓' : n}</Text>
                    </View>
                    <Text style={{ fontSize: 10, fontWeight: active ? '900' : '700', color: active ? COLORS.goldDark : COLORS.textSecondary }} numberOfLines={1}>
                      {lbl}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {formStep === 1 && (
            <>
            {/* ============ BOOKING TYPE SELECTOR (EXACT /admin 4 OPTIONS) ============ */}
            <View style={{ marginBottom: 10 }}>
              <Text style={{ fontSize: 11, fontWeight: '800', color: COLORS.goldDark, letterSpacing: 0.7, marginBottom: 7 }}>
                BOOKING TYPE
              </Text>
              {(() => {
                const typeOptions = (
                  [
                    { id: 'individual', title: 'Individual', sub: 'Single guest or family', Icon: UserCheck },
                    { id: 'group', title: 'Group', sub: 'Block of rooms • rooming list', Icon: Users },
                    { id: 'corporate', title: 'Corporate', sub: 'Negotiated rate • direct bill', Icon: Building2 },
                    { id: 'event', title: 'Event / Banquet', sub: 'Venue • catering + AV', Icon: Sparkles },
                  ] as const
                );
                const current = typeOptions.find((o) => o.id === bookingCategory) || typeOptions[0];
                const CurIcon = current.Icon;
                return (
                  <View>
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() => setBookingTypeOpen((v) => !v)}
                      style={[styles.input, { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 0 }]}
                    >
                      <CurIcon size={16} color={COLORS.goldDark} />
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, fontWeight: '800', color: COLORS.textPrimary }}>{current.title}</Text>
                        <Text style={{ fontSize: 10.5, color: COLORS.textSecondary }} numberOfLines={1}>{current.sub}</Text>
                      </View>
                      <ChevronDown size={16} color={COLORS.textMuted} style={{ transform: [{ rotate: bookingTypeOpen ? '180deg' : '0deg' }] }} />
                    </TouchableOpacity>
                    {bookingTypeOpen ? (
                      <View style={{ marginTop: 4, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, backgroundColor: '#FFFFFF', overflow: 'hidden' }}>
                        {typeOptions.map((opt, i) => {
                          const active = opt.id === bookingCategory;
                          const OptIcon = opt.Icon;
                          return (
                            <TouchableOpacity
                              key={opt.id}
                              activeOpacity={0.85}
                              onPress={() => {
                                handleSelectBookingCategory(opt.id);
                                setBookingTypeOpen(false);
                              }}
                              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: active ? '#FDF8ED' : '#FFFFFF', borderTopWidth: i === 0 ? 0 : 1, borderTopColor: COLORS.border }}
                            >
                              <OptIcon size={15} color={active ? COLORS.goldDark : COLORS.textMuted} />
                              <View style={{ flex: 1 }}>
                                <Text style={{ fontSize: 12.5, fontWeight: '800', color: active ? COLORS.goldDark : COLORS.textPrimary }}>{opt.title}</Text>
                                <Text style={{ fontSize: 10.5, color: COLORS.textSecondary }}>{opt.sub}</Text>
                              </View>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    ) : null}
                  </View>
                );
              })()}

              {/* Dynamic Extra Fields for Group / Corporate / Event */}
              {bookingCategory === 'group' && (
                <View style={{ marginTop: 8, padding: 10, borderRadius: 12, backgroundColor: '#FDF8ED', borderWidth: 1, borderColor: COLORS.goldBorder }}>
                  <Text style={styles.inputLabel}>Group / Tour Name</Text>
                  <TextInput
                    value={groupName}
                    onChangeText={setGroupName}
                    placeholder="e.g. Sharma Family Group / Tour Batch"
                    placeholderTextColor={COLORS.textMuted}
                    style={[styles.input, { marginBottom: 0, backgroundColor: '#FFFFFF' }]}
                  />
                </View>
              )}

              {bookingCategory === 'corporate' && (
                <View style={{ marginTop: 8, padding: 10, borderRadius: 12, backgroundColor: '#F4F6F9', borderWidth: 1, borderColor: COLORS.goldBorder, gap: 6 }}>
                  <View style={styles.twoCol}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.inputLabel}>Company / Corporate Name *</Text>
                      <TextInput
                        value={companyName}
                        onChangeText={setCompanyName}
                        placeholder="e.g. TCS / Infosys"
                        placeholderTextColor={COLORS.textMuted}
                        style={[styles.input, { marginBottom: 0, backgroundColor: '#FFFFFF' }]}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.inputLabel}>Company GSTIN</Text>
                      <TextInput
                        value={gstNumber}
                        onChangeText={(t) => setGstNumber(t.toUpperCase())}
                        autoCapitalize="characters"
                        placeholder="27ABCDE1234F1Z5"
                        placeholderTextColor={COLORS.textMuted}
                        style={[styles.input, { marginBottom: 0, backgroundColor: '#FFFFFF' }]}
                      />
                    </View>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 6, marginTop: 2 }}>
                    <TouchableOpacity
                      onPress={() => setBulkMode(false)}
                      style={[
                        styles.bulkToggleBtn,
                        { flex: 1, alignItems: 'center' },
                        !bulkMode && { backgroundColor: COLORS.gold, borderColor: COLORS.goldDark },
                      ]}
                    >
                      <Text style={[styles.bulkToggleText, !bulkMode && { color: COLORS.espresso, fontWeight: '800' }]}>
                        Single Room
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => {
                        setBulkMode(true);
                        if (selectedBulkRooms.length === 0 && roomNumber) setSelectedBulkRooms([roomNumber]);
                      }}
                      style={[
                        styles.bulkToggleBtn,
                        { flex: 1, alignItems: 'center' },
                        bulkMode && { backgroundColor: COLORS.gold, borderColor: COLORS.goldDark },
                      ]}
                    >
                      <Text style={[styles.bulkToggleText, bulkMode && { color: COLORS.espresso, fontWeight: '800' }]}>
                        Multi-Room
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}

              {bookingCategory === 'event' && (
                <View style={{ marginTop: 8, padding: 10, borderRadius: 12, backgroundColor: '#FDF8ED', borderWidth: 1, borderColor: COLORS.goldBorder, gap: 6 }}>
                  <Text style={styles.inputLabel}>Event / Function Name</Text>
                  <TextInput
                    value={groupName}
                    onChangeText={setGroupName}
                    placeholder="e.g. Wedding Reception / Annual Conference"
                    placeholderTextColor={COLORS.textMuted}
                    style={[styles.input, { marginBottom: 4, backgroundColor: '#FFFFFF' }]}
                  />
                  <Text style={styles.inputLabel}>Venue / Hall &amp; Catering Notes</Text>
                  <TextInput
                    value={eventVenueName}
                    onChangeText={setEventVenueName}
                    placeholder="e.g. Grand Banquet Hall + Lawn + Projector AV"
                    placeholderTextColor={COLORS.textMuted}
                    style={[styles.input, { marginBottom: 0, backgroundColor: '#FFFFFF' }]}
                  />

                  {/* Banquet hall, booked with this same form and billed on the same room bill */}
                  {editingReservationId ? (
                    keptBanquetServices.length > 0 ? (
                      <Text style={{ fontSize: 11.5, color: COLORS.textSecondary }}>
                        Hall on this booking: {keptBanquetServices.map((sv) => `${sv.serviceName} ₹${formatMoney(sv.amount)}`).join(' • ')}
                      </Text>
                    ) : null
                  ) : keptBanquetServices.length > 0 ? (
                    <Text style={{ fontSize: 11.5, color: COLORS.textSecondary }}>
                      Hall already booked with this reservation: {keptBanquetServices.map((sv) => `${sv.serviceName} ₹${formatMoney(sv.amount)}`).join(' • ')}
                    </Text>
                  ) : (
                    <>
                      <View style={{ flexDirection: 'row', gap: 6, marginTop: 6 }}>
                        {([
                          { id: 'hall', label: 'Hall only' },
                          { id: 'hall_rooms', label: 'Hall + Rooms' },
                        ] as const).map((m) => {
                          const on = m.id === 'hall' ? hallOnlyMode : hallOn && !hallOnlyMode;
                          return (
                            <TouchableOpacity
                              key={m.id}
                              onPress={() => {
                                setHallOn(true);
                                setHallOnlyMode(m.id === 'hall');
                              }}
                              style={{
                                flex: 1,
                                paddingVertical: 9,
                                borderRadius: 10,
                                alignItems: 'center',
                                borderWidth: 1,
                                borderColor: on ? COLORS.goldDark : COLORS.border,
                                backgroundColor: on ? COLORS.goldDark : '#FFFFFF',
                              }}
                              testID={`hall-mode-${m.id}`}
                            >
                              <Text style={{ fontSize: 12.5, fontWeight: '800', color: on ? '#FFFFFF' : COLORS.textPrimary }}>{m.label}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                      {hallOnlyMode ? (
                        <Text style={{ fontSize: 11.5, color: COLORS.textSecondary }}>
                          Hall only: no room is needed. The hall gets its own bill and invoice. Pick the event dates in step 2 (more than one day is allowed).
                        </Text>
                      ) : null}
                      <TouchableOpacity
                        activeOpacity={0.85}
                        onPress={() => {
                          setHallOn((v) => !v);
                          setHallOnlyMode(false);
                        }}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 }}
                        testID="banquet-hall-toggle"
                      >
                        <View
                          style={{
                            width: 22,
                            height: 22,
                            borderRadius: 6,
                            borderWidth: 2,
                            borderColor: COLORS.goldDark,
                            backgroundColor: hallOn ? COLORS.goldDark : '#FFFFFF',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {hallOn ? <Text style={{ color: '#FFFFFF', fontWeight: '900', fontSize: 13 }}>✓</Text> : null}
                        </View>
                        <Text style={{ fontWeight: '800', color: COLORS.textPrimary, fontSize: 13.5 }}>Book banquet hall for this event</Text>
                      </TouchableOpacity>
                      {hallOn || hallOnlyMode ? (
                        eventHalls.length === 0 && !newHall ? (
                          <View style={{ gap: 6 }}>
                            <Text style={{ fontSize: 12, color: '#B42318' }}>No banquet halls added yet.</Text>
                            <TouchableOpacity
                              onPress={() => setNewHall({ name: '', capacity: '', fullDayRent: '', halfDayRent: '', hourlyRent: '', perPlateRate: '', gstRate: '18' })}
                              style={{ paddingVertical: 9, borderRadius: 10, alignItems: 'center', backgroundColor: COLORS.goldDark }}
                            >
                              <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 12.5 }}>+ Add Hall</Text>
                            </TouchableOpacity>
                          </View>
                        ) : (
                          <View style={{ gap: 6 }}>
                            <Text style={{ fontSize: 11, color: COLORS.textSecondary }}>
                              {hallOnly
                                ? `Event: ${formatDdmmyyyy(checkInDate)}${hallDays > 1 ? ` → ${formatDdmmyyyy(hallEndDate)} (${hallDays} days)` : ''}. Hall rent and food are charged per day on the hall's own bill.`
                                : `Event date = check-in date (${formatDdmmyyyy(checkInDate)}). Hall rent and food are added to this guest's room bill.`}
                            </Text>
                            <Text style={styles.inputLabel}>Event Type</Text>
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                              {['Wedding', 'Reception', 'Birthday', 'Engagement', 'Meeting / Conference', 'Party', 'Other'].map((t) => (
                                <TouchableOpacity
                                  key={t}
                                  onPress={() => setHallEventType(t)}
                                  style={{
                                    paddingHorizontal: 10,
                                    paddingVertical: 6,
                                    borderRadius: 16,
                                    borderWidth: 1,
                                    borderColor: hallEventType === t ? COLORS.goldDark : COLORS.border,
                                    backgroundColor: hallEventType === t ? COLORS.goldDark : '#FFFFFF',
                                  }}
                                >
                                  <Text style={{ fontSize: 12, fontWeight: '700', color: hallEventType === t ? '#FFFFFF' : COLORS.textPrimary }}>{t}</Text>
                                </TouchableOpacity>
                              ))}
                            </View>
                            <Text style={styles.inputLabel}>Booking For</Text>
                            <View style={{ flexDirection: 'row', gap: 6 }}>
                              {(['full', 'half', 'hourly'] as BanquetSlot[]).map((sl) => (
                                <TouchableOpacity
                                  key={sl}
                                  onPress={() => setHallSlot(sl)}
                                  style={{
                                    flex: 1,
                                    paddingVertical: 8,
                                    borderRadius: 10,
                                    borderWidth: 1,
                                    alignItems: 'center',
                                    borderColor: hallSlot === sl ? COLORS.goldDark : COLORS.border,
                                    backgroundColor: hallSlot === sl ? COLORS.goldDark : '#FFFFFF',
                                  }}
                                >
                                  <Text style={{ fontSize: 12, fontWeight: '800', color: hallSlot === sl ? '#FFFFFF' : COLORS.textPrimary }}>{SLOT_LABEL[sl]}</Text>
                                </TouchableOpacity>
                              ))}
                            </View>
                            {hallSlot !== 'full' ? (
                              <View style={{ flexDirection: 'row', gap: 8 }}>
                                <View style={{ flex: 1 }}>
                                  <Text style={styles.inputLabel}>From (HH:MM)</Text>
                                  <TextInput value={hallStart} onChangeText={setHallStart} placeholder="10:00" placeholderTextColor={COLORS.textMuted} style={[styles.input, { backgroundColor: '#FFFFFF' }]} />
                                </View>
                                <View style={{ flex: 1 }}>
                                  <Text style={styles.inputLabel}>To (HH:MM)</Text>
                                  <TextInput value={hallEnd} onChangeText={setHallEnd} placeholder="16:00" placeholderTextColor={COLORS.textMuted} style={[styles.input, { backgroundColor: '#FFFFFF' }]} />
                                </View>
                              </View>
                            ) : null}
                            <View style={{ flexDirection: 'row', gap: 8 }}>
                              <View style={{ flex: 1 }}>
                                <Text style={styles.inputLabel}>Guests (persons) *</Text>
                                <TextInput value={hallGuests} onChangeText={setHallGuests} keyboardType="numeric" placeholder="150" placeholderTextColor={COLORS.textMuted} style={[styles.input, { backgroundColor: '#FFFFFF' }]} testID="banquet-guests" />
                              </View>
                              <View style={{ flex: 1 }}>
                                <Text style={styles.inputLabel}>FOC (free) guests</Text>
                                <TextInput value={hallFoc} onChangeText={setHallFoc} keyboardType="numeric" placeholder="0" placeholderTextColor={COLORS.textMuted} style={[styles.input, { backgroundColor: '#FFFFFF' }]} />
                              </View>
                            </View>
                            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                              <Text style={styles.inputLabel}>Choose Hall *</Text>
                              <TouchableOpacity
                                onPress={() =>
                                  setNewHall((v) => (v ? null : { name: '', capacity: '', fullDayRent: '', halfDayRent: '', hourlyRent: '', perPlateRate: '', gstRate: '18' }))
                                }
                                style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8, borderWidth: 1, borderColor: COLORS.goldDark, backgroundColor: '#FFFFFF' }}
                                testID="add-hall-inline"
                              >
                                <Text style={{ fontSize: 11.5, fontWeight: '800', color: COLORS.goldDark }}>{newHall ? 'Close' : '+ Add Hall'}</Text>
                              </TouchableOpacity>
                            </View>
                            {newHall ? (
                              <View style={{ padding: 10, borderRadius: 10, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: COLORS.goldBorder, gap: 6 }}>
                                <Text style={{ fontSize: 12.5, fontWeight: '800', color: COLORS.espresso }}>New banquet hall</Text>
                                <View style={{ flexDirection: 'row', gap: 8 }}>
                                  <View style={{ flex: 1 }}>
                                    <Text style={styles.inputLabel}>Hall name *</Text>
                                    <TextInput
                                      value={newHall.name}
                                      onChangeText={(v) => setNewHall((x) => (x ? { ...x, name: v } : x))}
                                      keyboardType="default"
                                      placeholder="e.g. Grand Hall"
                                      placeholderTextColor={COLORS.textMuted}
                                      style={[styles.input, { backgroundColor: '#FFFFFF', marginBottom: 0 }]}
                                      testID="new-hall-name"
                                    />
                                  </View>
                                  <View style={{ flex: 1 }}>
                                    <Text style={styles.inputLabel}>Capacity (guests) *</Text>
                                    <TextInput
                                      value={newHall.capacity}
                                      onChangeText={(v) => setNewHall((x) => (x ? { ...x, capacity: v } : x))}
                                      keyboardType="numeric"
                                      placeholder="200"
                                      placeholderTextColor={COLORS.textMuted}
                                      style={[styles.input, { backgroundColor: '#FFFFFF', marginBottom: 0 }]}
                                      testID="new-hall-capacity"
                                    />
                                  </View>
                                </View>
                                <View style={{ flexDirection: 'row', gap: 8 }}>
                                  <View style={{ flex: 1 }}>
                                    <Text style={styles.inputLabel}>Full day rent ₹</Text>
                                    <TextInput
                                      value={newHall.fullDayRent}
                                      onChangeText={(v) => setNewHall((x) => (x ? { ...x, fullDayRent: v } : x))}
                                      keyboardType="numeric"
                                      placeholder="20000"
                                      placeholderTextColor={COLORS.textMuted}
                                      style={[styles.input, { backgroundColor: '#FFFFFF', marginBottom: 0 }]}
                                      testID="new-hall-fullDayRent"
                                    />
                                  </View>
                                  <View style={{ flex: 1 }}>
                                    <Text style={styles.inputLabel}>Half day rent ₹</Text>
                                    <TextInput
                                      value={newHall.halfDayRent}
                                      onChangeText={(v) => setNewHall((x) => (x ? { ...x, halfDayRent: v } : x))}
                                      keyboardType="numeric"
                                      placeholder="12000"
                                      placeholderTextColor={COLORS.textMuted}
                                      style={[styles.input, { backgroundColor: '#FFFFFF', marginBottom: 0 }]}
                                      testID="new-hall-halfDayRent"
                                    />
                                  </View>
                                </View>
                                <View style={{ flexDirection: 'row', gap: 8 }}>
                                  <View style={{ flex: 1 }}>
                                    <Text style={styles.inputLabel}>Per hour rent ₹</Text>
                                    <TextInput
                                      value={newHall.hourlyRent}
                                      onChangeText={(v) => setNewHall((x) => (x ? { ...x, hourlyRent: v } : x))}
                                      keyboardType="numeric"
                                      placeholder="3000"
                                      placeholderTextColor={COLORS.textMuted}
                                      style={[styles.input, { backgroundColor: '#FFFFFF', marginBottom: 0 }]}
                                      testID="new-hall-hourlyRent"
                                    />
                                  </View>
                                  <View style={{ flex: 1 }}>
                                    <Text style={styles.inputLabel}>Plate rate ₹</Text>
                                    <TextInput
                                      value={newHall.perPlateRate}
                                      onChangeText={(v) => setNewHall((x) => (x ? { ...x, perPlateRate: v } : x))}
                                      keyboardType="numeric"
                                      placeholder="500"
                                      placeholderTextColor={COLORS.textMuted}
                                      style={[styles.input, { backgroundColor: '#FFFFFF', marginBottom: 0 }]}
                                      testID="new-hall-perPlateRate"
                                    />
                                  </View>
                                </View>
                                <View style={{ flexDirection: 'row', gap: 8 }}>
                                  <View style={{ flex: 1 }}>
                                    <Text style={styles.inputLabel}>GST %</Text>
                                    <TextInput
                                      value={newHall.gstRate}
                                      onChangeText={(v) => setNewHall((x) => (x ? { ...x, gstRate: v } : x))}
                                      keyboardType="numeric"
                                      placeholder="18"
                                      placeholderTextColor={COLORS.textMuted}
                                      style={[styles.input, { backgroundColor: '#FFFFFF', marginBottom: 0 }]}
                                      testID="new-hall-gstRate"
                                    />
                                  </View>
                                </View>
                                <TouchableOpacity
                                  disabled={savingHall}
                                  onPress={saveNewHall}
                                  style={{ marginTop: 4, paddingVertical: 10, borderRadius: 10, alignItems: 'center', backgroundColor: COLORS.goldDark }}
                                  testID="new-hall-save"
                                >
                                  <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 13 }}>{savingHall ? 'Saving...' : 'Save Hall & Select'}</Text>
                                </TouchableOpacity>
                              </View>
                            ) : null}
                            {eventHalls.map((h) => {
                              const hs = hallStatusOf(h);
                              const on = hallId === h.id;
                              return (
                                <TouchableOpacity
                                  key={h.id}
                                  disabled={!hs.ok}
                                  onPress={() => {
                                    setHallId(h.id);
                                    if (!hallPlate && h.perPlateRate > 0) setHallPlate(String(h.perPlateRate));
                                  }}
                                  style={{
                                    padding: 10,
                                    borderRadius: 10,
                                    borderWidth: on ? 2 : 1,
                                    borderColor: on ? COLORS.goldDark : COLORS.border,
                                    backgroundColor: '#FFFFFF',
                                    opacity: hs.ok ? 1 : 0.5,
                                  }}
                                  testID={`banquet-hall-${h.id}`}
                                >
                                  <Text style={{ fontWeight: '800', color: COLORS.textPrimary }}>
                                    {h.name} • up to {h.capacity} guests
                                  </Text>
                                  <Text style={{ fontSize: 12, color: hs.ok ? COLORS.textSecondary : '#B42318' }}>
                                    {hs.ok ? `${SLOT_LABEL[hallSlot]} rent ₹${formatMoney(hs.price)} • Plate ₹${formatMoney(h.perPlateRate)}` : hs.why}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                            <View style={{ flexDirection: 'row', gap: 8 }}>
                              <View style={{ flex: 1 }}>
                                <Text style={styles.inputLabel}>Plate rate (₹)</Text>
                                <TextInput value={hallPlate} onChangeText={setHallPlate} keyboardType="numeric" placeholder="0" placeholderTextColor={COLORS.textMuted} style={[styles.input, { backgroundColor: '#FFFFFF' }]} />
                              </View>
                              <View style={{ flex: 1.4 }}>
                                <Text style={styles.inputLabel}>Menu (optional)</Text>
                                <TextInput value={hallMenu} onChangeText={setHallMenu} placeholder="Veg buffet, 2 sweets" placeholderTextColor={COLORS.textMuted} style={[styles.input, { backgroundColor: '#FFFFFF' }]} />
                              </View>
                            </View>
                            {hallObj ? (
                              <View style={{ padding: 10, borderRadius: 10, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: COLORS.goldBorder, gap: 2 }}>
                                <Text style={{ fontSize: 12.5, color: COLORS.textPrimary }}>
                                  Hall rent ({SLOT_LABEL[hallSlot]}{hallSlot === 'hourly' ? `, ${hallHours} hr` : ''}): ₹{formatMoney(hallRentVal)}
                                </Text>
                                <Text style={{ fontSize: 12.5, color: COLORS.textPrimary }}>
                                  Food: {hallFoodPax} × ₹{formatMoney(hallPlateRate)} = ₹{formatMoney(hallFoodVal)}
                                </Text>
                                <Text style={{ fontSize: 11, color: COLORS.textSecondary }}>
                                  {hallOnly
                                    ? `Hall's own bill${hallDays > 1 ? ` (× ${hallDays} days)` : ''}; GST, discount and advance in step 4.`
                                    : 'Added to the room bill below; GST and advance are taken there.'}
                                </Text>
                              </View>
                            ) : null}
                          </View>
                        )
                      ) : null}
                    </>
                  )}
                </View>
              )}
            </View>

            {/* ============ STEP 1: GUEST & IDENTITY DETAILS ============ */}
            <View style={{ borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 10, marginTop: 4, marginBottom: 8 }}>
              <Text style={{ fontSize: 11, fontWeight: '800', color: COLORS.goldDark, letterSpacing: 0.7, marginBottom: 8 }}>
                1. GUEST &amp; IDENTITY DETAILS
              </Text>

              <Text style={styles.inputLabel}>Guest Full Name *</Text>
              <TextInput
                value={guestName}
                onChangeText={setGuestName}
                placeholder="e.g. Rajesh Sharma"
                placeholderTextColor={COLORS.textMuted}
                style={styles.input}
              />

              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Mobile (10-digit) *</Text>
                  <TextInput
                    value={mobile}
                    onChangeText={setMobile}
                    keyboardType="phone-pad"
                    maxLength={10}
                    placeholder="9876543210"
                    placeholderTextColor={COLORS.textMuted}
                    style={styles.input}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel} numberOfLines={1}>
                    Email (For Invoice)
                  </Text>
                  <TextInput
                    value={email}
                    onChangeText={setEmail}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    placeholder="guest@email.com"
                    placeholderTextColor={COLORS.textMuted}
                    style={styles.input}
                  />
                </View>
              </View>

              <Text style={styles.inputLabel}>ID Proof Type</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {['Aadhaar Card', 'Passport', 'Driving License', 'PAN Card', 'Voter ID'].map((t) => {
                    const active = idType === t;
                    return (
                      <TouchableOpacity
                        key={t}
                        onPress={() => setIdType(t)}
                        style={[
                          styles.bulkToggleBtn,
                          active && { backgroundColor: COLORS.gold, borderColor: COLORS.goldDark },
                        ]}
                      >
                        <Text style={[styles.bulkToggleText, active && { color: COLORS.espresso, fontWeight: '800' }]}>
                          {t}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>

              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>{idType} Number</Text>
                  <TextInput
                    value={aadhaar}
                    onChangeText={setAadhaar}
                    placeholder="ID Number"
                    placeholderTextColor={COLORS.textMuted}
                    style={styles.input}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Address / City</Text>
                  <TextInput
                    value={address}
                    onChangeText={setAddress}
                    placeholder="Residential address"
                    placeholderTextColor={COLORS.textMuted}
                    style={styles.input}
                  />
                </View>
              </View>

              {/* ID proof photo: camera or gallery, front and back */}
              <Text style={styles.inputLabel}>{idType} Photo</Text>
              <View style={{ flexDirection: 'row', gap: 10, marginBottom: 10 }}>
                {([
                  { side: 'Front', uri: idFrontPhoto, set: setIdFrontPhoto },
                  { side: 'Back', uri: idBackPhoto, set: setIdBackPhoto },
                ] as const).map((slot) => (
                  <View key={slot.side} style={{ flex: 1 }}>
                    {slot.uri ? (
                      <View style={{ borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: COLORS.goldBorder }}>
                        <Image source={{ uri: resolveMediaUri(slot.uri) }} style={{ width: '100%', height: 96 }} resizeMode="cover" />
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 5, backgroundColor: COLORS.cream }}>
                          <Text style={{ fontSize: 10.5, fontWeight: '800', color: COLORS.espresso }}>{slot.side} ✓</Text>
                          <TouchableOpacity onPress={() => slot.set('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                            <X size={14} color={COLORS.textSecondary} />
                          </TouchableOpacity>
                        </View>
                      </View>
                    ) : (
                      <View style={{ borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: COLORS.goldBorder, padding: 8, backgroundColor: '#FFFFFF', gap: 6 }}>
                        <Text style={{ fontSize: 11, fontWeight: '800', color: COLORS.textSecondary, textAlign: 'center' }}>{slot.side} side</Text>
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          <TouchableOpacity
                            activeOpacity={0.85}
                            onPress={async () => {
                              const r = await captureIdPhoto('camera');
                              if (r.uri) slot.set(r.uri);
                              else if (r.error) toast.error(r.error, 'ID Photo');
                            }}
                            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 7, borderRadius: 9, backgroundColor: COLORS.gold }}
                          >
                            <Camera size={13} color={COLORS.espresso} />
                            <Text style={{ fontSize: 11, fontWeight: '800', color: COLORS.espresso }}>Camera</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            activeOpacity={0.85}
                            onPress={async () => {
                              const r = await captureIdPhoto('gallery');
                              if (r.uri) slot.set(r.uri);
                              else if (r.error) toast.error(r.error, 'ID Photo');
                            }}
                            style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 7, borderRadius: 9, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#FFFFFF' }}
                          >
                            <ImageIcon size={13} color={COLORS.textPrimary} />
                            <Text style={{ fontSize: 11, fontWeight: '800', color: COLORS.textPrimary }}>Gallery</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    )}
                  </View>
                ))}
              </View>

              {subMode === 'checkin' && (
                <>
                  <View style={styles.twoCol}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.inputLabel}>Coming From</Text>
                      <TextInput
                        value={comingFrom}
                        onChangeText={setComingFrom}
                        placeholder="Origin City"
                        placeholderTextColor={COLORS.textMuted}
                        style={styles.input}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.inputLabel}>Going To</Text>
                      <TextInput
                        value={goingTo}
                        onChangeText={setGoingTo}
                        placeholder="Next Destination"
                        placeholderTextColor={COLORS.textMuted}
                        style={styles.input}
                      />
                    </View>
                  </View>

                  <View style={styles.twoCol}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.inputLabel}>Nationality</Text>
                      <TextInput
                        value={nationality}
                        onChangeText={(val) => {
                          setNationality(val);
                          if (
                            val.trim() &&
                            val.trim().toLowerCase() !== 'indian' &&
                            val.trim().toLowerCase() !== 'india'
                          ) {
                            setIsCFormRequired(true);
                          }
                        }}
                        placeholder="Indian"
                        placeholderTextColor={COLORS.textMuted}
                        style={styles.input}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.inputLabel}>Meal Plan</Text>
                      <View style={{ flexDirection: 'row', gap: 4, marginBottom: 8 }}>
                        {['EP', 'CP', 'MAP', 'AP'].map((mp) => (
                          <TouchableOpacity
                            key={mp}
                            onPress={() => setMealPlan(mp)}
                            style={[
                              styles.bulkToggleBtn,
                              { flex: 1, alignItems: 'center', paddingVertical: 8 },
                              mealPlan === mp && { backgroundColor: COLORS.gold, borderColor: COLORS.goldDark },
                            ]}
                          >
                            <Text style={[styles.bulkToggleText, mealPlan === mp && { color: COLORS.espresso, fontWeight: '800' }]}>
                              {mp}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                  </View>

                  <Text style={styles.inputLabel}>Purpose of Visit</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                    {['Leisure', 'Business', 'Family', 'Event / Banquet', 'Medical'].map((purp) => {
                      const active = purposeOfVisit === purp;
                      return (
                        <TouchableOpacity
                          key={purp}
                          onPress={() => setPurposeOfVisit(purp)}
                          style={[
                            styles.bulkToggleBtn,
                            active && { backgroundColor: COLORS.gold, borderColor: COLORS.goldDark },
                          ]}
                        >
                          <Text style={[styles.bulkToggleText, active && { color: COLORS.espresso, fontWeight: '800' }]}>
                            {purp}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  <TouchableOpacity
                    onPress={() => setIsCFormRequired((p) => !p)}
                    style={styles.cformToggle}
                  >
                    {isCFormRequired ? (
                      <CheckSquare size={17} color={COLORS.blue} />
                    ) : (
                      <Square size={17} color={COLORS.textSecondary} />
                    )}
                    <Text style={styles.cformToggleText}>
                      Foreign National Guest (Enable Police Form-C Details)
                    </Text>
                  </TouchableOpacity>

                  {isCFormRequired && (
                    <View style={styles.cformBox}>
                      <View style={styles.twoCol}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.inputLabel}>Passport No. *</Text>
                          <TextInput
                            value={passportNo}
                            onChangeText={setPassportNo}
                            autoCapitalize="characters"
                            placeholder="Passport No"
                            style={styles.input}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.inputLabel}>Visa No. *</Text>
                          <TextInput
                            value={visaNo}
                            onChangeText={setVisaNo}
                            autoCapitalize="characters"
                            placeholder="Visa No"
                            style={styles.input}
                          />
                        </View>
                      </View>
                      <View style={styles.twoCol}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.inputLabel}>Passport Country</Text>
                          <TextInput
                            value={passportCountry}
                            onChangeText={setPassportCountry}
                            placeholder="USA / UK / etc."
                            style={styles.input}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.inputLabel}>Port of Arrival</Text>
                          <TextInput
                            value={portOfArrival}
                            onChangeText={setPortOfArrival}
                            placeholder="Airport"
                            style={styles.input}
                          />
                        </View>
                      </View>
                    </View>
                  )}
                </>
              )}
            </View>

            </>
            )}

            {/* ============ STEP 2: STAY, ROOM & 12H AM/PM TIMINGS ============ */}
            {formStep === 2 && (
            <>
            <View style={{ borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 10, marginBottom: 8 }}>
              <Text style={{ fontSize: 11, fontWeight: '800', color: COLORS.goldDark, letterSpacing: 0.7, marginBottom: 8 }}>
                2. STAY, ROOMS &amp; 12H AM/PM TIMINGS
              </Text>

              {hallOnly ? (
                <View style={{ padding: 10, borderRadius: 12, backgroundColor: '#FDF8ED', borderWidth: 1, borderColor: COLORS.goldBorder, marginBottom: 10 }}>
                  <Text style={{ fontSize: 12.5, fontWeight: '800', color: COLORS.espresso }}>
                    Hall only • no room • {hallDays} day{hallDays > 1 ? 's' : ''}
                  </Text>
                  <Text style={{ fontSize: 11.5, color: COLORS.textSecondary, marginTop: 2 }}>
                    Arrival date = first event day. Departure date sets how many days (counted like nights).
                  </Text>
                </View>
              ) : (
              <>
              <View style={styles.roomSelectHeader}>
                <Text style={styles.inputLabel}>
                  {bulkMode
                    ? `Select Multiple Rooms (${selectedBulkRooms.length} Selected)`
                    : 'Select Room'}
                </Text>
                <TouchableOpacity
                  onPress={() => {
                    setBulkMode((prev) => !prev);
                    if (!selectedBulkRooms.includes(roomNumber)) {
                      setSelectedBulkRooms([roomNumber]);
                    }
                  }}
                  style={[styles.bulkToggleBtn, bulkMode && styles.bulkToggleBtnActive]}
                >
                  <Text
                    style={[
                      styles.bulkToggleText,
                      bulkMode && { color: COLORS.espresso, fontWeight: '800' },
                    ]}
                  >
                    {bulkMode ? '✓ Multi-Room ON' : '+ Multi-Room / Group'}
                  </Text>
                </TouchableOpacity>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginBottom: 10 }}
              >
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {state.rooms.map((rm) => {
                    const selected = bulkMode
                      ? selectedBulkRooms.includes(rm.number)
                      : roomNumber === rm.number;
                    return (
                      <TouchableOpacity
                        key={rm.id}
                        onPress={() => {
                          if (bulkMode) {
                            toggleBulkRoom(rm.number);
                          } else if (rm.number !== roomNumber) {
                            // Same room tapped again keeps the tariff (calendar rate or what staff typed).
                            setRoomNumber(rm.number);
                            setRatePerNight(String(rm.rate || 2000));
                          }
                        }}
                        style={[styles.roomChip, selected && styles.roomChipSelected]}
                      >
                        <Text style={[styles.roomChipNum, selected && { color: COLORS.espresso }]}>
                          Rm {rm.number}
                        </Text>
                        <Text style={[styles.roomChipSub, selected && { color: COLORS.espresso }]}>
                          {rm.category} • ₹{rm.rate} • {rm.status}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>

              </>
              )}

              {/* Same-Day / Hourly Stay Toggle (Exact /admin BookingAndRoomDetails) */}
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <Text style={styles.inputLabel}>
                  {isSameDayStay ? `Same-Day Stay (${stayHours} hrs)` : `Overnight Stay (${nights} Night${nights > 1 ? 's' : ''})`}
                </Text>
                <TouchableOpacity
                  onPress={() => {
                    if (isSameDayStay) {
                      setCheckOutDate(addDaysIst(checkInDate || todayStr, 1));
                    } else {
                      setCheckOutDate(checkInDate || todayStr);
                      setStayHours('3');
                    }
                  }}
                  style={[
                    styles.bulkToggleBtn,
                    isSameDayStay && { backgroundColor: COLORS.indigoSoft, borderColor: COLORS.indigoBorder },
                  ]}
                >
                  <Text style={[styles.bulkToggleText, isSameDayStay && { color: COLORS.indigo, fontWeight: '800' }]}>
                    {isSameDayStay ? '🌙 Switch to Overnight' : '⚡ Same-Day Stay'}
                  </Text>
                </TouchableOpacity>
              </View>

              {isSameDayStay && (
                <View style={{ marginBottom: 10, padding: 9, borderRadius: 11, backgroundColor: COLORS.indigoSoft, borderWidth: 1, borderColor: COLORS.indigoBorder, gap: 6 }}>
                  <Text style={{ fontSize: 10.5, fontWeight: '800', color: COLORS.indigo }}>
                    DAY-USE / HOURLY DURATION (QUICK SELECT):
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {['2', '3', '4', '6', '8', '12'].map((hr) => {
                      const active = stayHours === hr;
                      return (
                        <TouchableOpacity
                          key={hr}
                          onPress={() => setStayHours(hr)}
                          style={[
                            styles.bulkToggleBtn,
                            { paddingHorizontal: 10, paddingVertical: 5 },
                            active && { backgroundColor: COLORS.indigoSoft, borderColor: COLORS.indigoBorder },
                          ]}
                        >
                          <Text style={[styles.bulkToggleText, active && { color: COLORS.indigo, fontWeight: '800' }]}>
                            {hr}h
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              )}

              {/* Check-In & Check-Out Calendar Date Pickers (Exact Website Calendar Behavior) */}
              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel} numberOfLines={1}>
                    Check-In Date * {isFutureAdvanceArrival ? '(Advance)' : '(Today)'}
                  </Text>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setDatePickerTarget('checkin')}
                    style={[
                      styles.input,
                      {
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        backgroundColor: isFutureAdvanceArrival ? COLORS.cream : '#FCFAF6',
                        borderColor: isFutureAdvanceArrival ? COLORS.gold : COLORS.border,
                      },
                    ]}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '700', color: COLORS.textPrimary }}>
                      {formatDdmmyyyy(checkInDate)}
                    </Text>
                    <Calendar size={15} color={COLORS.goldDark} />
                  </TouchableOpacity>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel} numberOfLines={1}>
                    Check-Out Date * ({isSameDayStay ? `${stayHours}h` : `${nights}N`})
                  </Text>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setDatePickerTarget('checkout')}
                    style={[
                      styles.input,
                      {
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      },
                    ]}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '700', color: COLORS.textPrimary }}>
                      {formatDdmmyyyy(checkOutDate)}
                    </Text>
                    <Calendar size={15} color={COLORS.goldDark} />
                  </TouchableOpacity>
                </View>
              </View>

              {/* 12h AM/PM Interactive Clock Pickers (Exact Website TimePicker12h) */}
              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel} numberOfLines={1}>Arrival Time (Clock)</Text>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setTimePickerTarget('arrival')}
                    style={[
                      styles.input,
                      {
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      },
                    ]}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '700', color: COLORS.textPrimary }}>
                      {arrivalTimeInput}
                    </Text>
                    <Clock size={15} color={COLORS.goldDark} />
                  </TouchableOpacity>
                </View>

                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel} numberOfLines={1}>Departure Time (Clock)</Text>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    onPress={() => setTimePickerTarget('departure')}
                    style={[
                      styles.input,
                      {
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      },
                    ]}
                  >
                    <Text style={{ fontSize: 13, fontWeight: '700', color: COLORS.textPrimary }}>
                      {departureTimeInput}
                    </Text>
                    <Clock size={15} color={COLORS.goldDark} />
                  </TouchableOpacity>
                </View>
              </View>

              {!hallOnly && (
              <>
              {/* Adults & Children Steppers + Nightly Tariff */}
              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Adults</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                    <TouchableOpacity
                      onPress={() => setAdults(String(Math.max(1, (Number(adults) || 1) - 1)))}
                      style={[styles.bulkToggleBtn, { paddingHorizontal: 12, paddingVertical: 7 }]}
                    >
                      <Text style={{ fontWeight: '800', color: COLORS.espresso }}>−</Text>
                    </TouchableOpacity>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: COLORS.espresso, minWidth: 24, textAlign: 'center' }}>
                      {adults}
                    </Text>
                    <TouchableOpacity
                      onPress={() => setAdults(String((Number(adults) || 1) + 1))}
                      style={[styles.bulkToggleBtn, { paddingHorizontal: 12, paddingVertical: 7 }]}
                    >
                      <Text style={{ fontWeight: '800', color: COLORS.espresso }}>+</Text>
                    </TouchableOpacity>
                  </View>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Children</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                    <TouchableOpacity
                      onPress={() => setChildren(String(Math.max(0, (Number(children) || 0) - 1)))}
                      style={[styles.bulkToggleBtn, { paddingHorizontal: 12, paddingVertical: 7 }]}
                    >
                      <Text style={{ fontWeight: '800', color: COLORS.espresso }}>−</Text>
                    </TouchableOpacity>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: COLORS.espresso, minWidth: 24, textAlign: 'center' }}>
                      {children}
                    </Text>
                    <TouchableOpacity
                      onPress={() => setChildren(String((Number(children) || 0) + 1))}
                      style={[styles.bulkToggleBtn, { paddingHorizontal: 12, paddingVertical: 7 }]}
                    >
                      <Text style={{ fontWeight: '800', color: COLORS.espresso }}>+</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>

              {/* Nightly Tariff + Reset to Rack Rate */}
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginBottom: 8 }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.inputLabel}>Tariff / Night (₹)</Text>
                  <TextInput
                    value={ratePerNight}
                    onChangeText={setRatePerNight}
                    keyboardType="numeric"
                    style={[styles.input, { marginBottom: 0 }]}
                  />
                </View>
                <TouchableOpacity
                  onPress={() => {
                    const rm = state.rooms.find((r) => r.number === roomNumber);
                    if (rm?.rate) setRatePerNight(String(rm.rate));
                  }}
                  style={[styles.bulkToggleBtn, { paddingVertical: 10, paddingHorizontal: 10 }]}
                >
                  <Text style={styles.bulkToggleText}>Reset Rack Rate</Text>
                </TouchableOpacity>
              </View>

              </>
              )}

              {/* Booking Source Chips (Exact /admin Booking Sources + Travel Agent Commission) */}
              <Text style={styles.inputLabel}>Booking Source</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 6 }}>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {['Walk-in', 'Direct', 'Phone', 'Website', 'MakeMyTrip', 'Goibibo', 'Booking.com', 'Agoda', 'Travel Agent', 'Corporate', 'Other'].map((src) => {
                    const active = bookingSource.toLowerCase() === src.toLowerCase();
                    return (
                      <TouchableOpacity
                        key={src}
                        onPress={() => {
                          setBookingSource(src);
                          if (src !== 'Travel Agent') setSelectedAgentId('');
                        }}
                        style={[
                          styles.bulkToggleBtn,
                          active && { backgroundColor: COLORS.gold, borderColor: COLORS.goldDark },
                        ]}
                      >
                        <Text style={[styles.bulkToggleText, active && { color: COLORS.espresso, fontWeight: '800' }]}>
                          {src}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>

              {bookingSource === 'Travel Agent' && (
                <View style={{ marginTop: 6, padding: 11, borderRadius: 12, backgroundColor: COLORS.cream, borderWidth: 1, borderColor: COLORS.goldBorder, gap: 8 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={[styles.inputLabel, { marginBottom: 0, color: COLORS.espresso }]}>
                      Travel Agent / OTA Partner
                    </Text>
                    {liveAgentCommission > 0 ? (
                      <Text style={{ fontSize: 11.5, fontWeight: '800', color: COLORS.goldDark }}>
                        Comm: ₹{formatMoney(liveAgentCommission)}
                      </Text>
                    ) : null}
                  </View>
                  {state.travelAgents.length > 0 ? (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        {state.travelAgents.map((ag) => {
                          const active = selectedAgentId === ag.id;
                          return (
                            <TouchableOpacity
                              key={ag.id}
                              onPress={() => {
                                setSelectedAgentId(ag.id);
                                setManualAgentName('');
                                if (ag.commissionRate) setCommissionValue(String(ag.commissionRate));
                              }}
                              style={[
                                styles.bulkToggleBtn,
                                active && { backgroundColor: COLORS.activePillBg, borderColor: COLORS.activePillBorder },
                              ]}
                            >
                              <Text style={[styles.bulkToggleText, active && { color: COLORS.activePillText, fontWeight: '800' }]}>
                                {ag.name}{ag.agencyName ? ` (${ag.agencyName})` : ''}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </ScrollView>
                  ) : null}
                  <TextInput
                    value={
                      selectedAgentId
                        ? state.travelAgents.find((a) => a.id === selectedAgentId)?.name || manualAgentName
                        : manualAgentName
                    }
                    onChangeText={(txt) => {
                      setSelectedAgentId('');
                      setManualAgentName(txt);
                    }}
                    placeholder={
                      state.travelAgents.length === 0
                        ? 'Enter Travel Agent / Agency Name'
                        : 'Or type custom Travel Agent name'
                    }
                    placeholderTextColor={COLORS.textMuted}
                    style={[styles.input, { marginBottom: 0, backgroundColor: '#FFFFFF' }]}
                  />
                  {(selectedAgentId || manualAgentName.trim()) ? (
                    <View style={styles.twoCol}>
                      <TouchableOpacity
                        onPress={() => setCommissionType((t) => (t === 'percentage' ? 'fixed' : 'percentage'))}
                        style={[styles.bulkToggleBtn, { justifyContent: 'center', paddingHorizontal: 11, backgroundColor: '#FFFFFF' }]}
                      >
                        <Text style={styles.bulkToggleText}>
                          Mode: {commissionType === 'percentage' ? '% Rate' : 'Fixed ₹'}
                        </Text>
                      </TouchableOpacity>
                      <TextInput
                        value={commissionValue}
                        onChangeText={setCommissionValue}
                        keyboardType="numeric"
                        placeholder={commissionType === 'percentage' ? 'Commission %' : 'Fixed ₹'}
                        style={[styles.input, { flex: 1, marginBottom: 0, backgroundColor: '#FFFFFF' }]}
                      />
                    </View>
                  ) : null}
                </View>
              )}
            </View>

            </>
            )}

            {/* ============ STEP 3: ADD-ONS, EXTRA BED, EARLY/LATE & WATER BOTTLES ============ */}
            {formStep === 3 && (
            <>
            <View style={{ borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 10, marginBottom: 8 }}>
              <Text style={{ fontSize: 11, fontWeight: '800', color: COLORS.goldDark, letterSpacing: 0.7, marginBottom: 8 }}>
                3. OPTIONAL ADD-ONS, EXTRA BED &amp; WATER BOTTLES (OFF BY DEFAULT)
              </Text>

              {!hallOnly && (
              <>
              {/* Early Check-In Surcharge */}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8, backgroundColor: '#FDF8EE', borderWidth: 1, borderColor: COLORS.gold, borderRadius: 12, padding: 10 }}>
                <TouchableOpacity
                  onPress={() => setEarlyCheckInApplied((p) => !p)}
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}
                >
                  {earlyCheckInApplied ? <CheckSquare size={18} color={COLORS.emerald} /> : <Square size={18} color={COLORS.textSecondary} />}
                  <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.espresso }}>Early Check-In Surcharge</Text>
                </TouchableOpacity>
                {earlyCheckInApplied && (
                  <TextInput
                    value={earlyCheckInAmt}
                    onChangeText={setEarlyCheckInAmt}
                    keyboardType="numeric"
                    placeholder="₹500"
                    style={[styles.input, { width: 88, marginBottom: 0 }]}
                  />
                )}
              </View>

              {/* Late Check-Out Surcharge */}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8, backgroundColor: '#FAF7F2', borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: 10 }}>
                <TouchableOpacity
                  onPress={() => setLateCheckOutApplied((p) => !p)}
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}
                >
                  {lateCheckOutApplied ? <CheckSquare size={18} color={COLORS.emerald} /> : <Square size={18} color={COLORS.textSecondary} />}
                  <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.espresso }}>Late Check-Out Charge</Text>
                </TouchableOpacity>
                {lateCheckOutApplied && (
                  <TextInput
                    value={lateCheckOutAmt}
                    onChangeText={setLateCheckOutAmt}
                    keyboardType="numeric"
                    placeholder="₹500"
                    style={[styles.input, { width: 88, marginBottom: 0 }]}
                  />
                )}
              </View>

              {/* Extra Bed / Mattress */}
              <View style={{ marginBottom: 8, backgroundColor: '#FAF7F2', borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: 10 }}>
                <TouchableOpacity
                  onPress={() => setExtraBedApplied((p) => !p)}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
                >
                  {extraBedApplied ? <CheckSquare size={18} color={COLORS.emerald} /> : <Square size={18} color={COLORS.textSecondary} />}
                  <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.espresso }}>
                    Extra Bed / Mattress {extraBedApplied ? `(+₹${formatMoney(extraBedChargeVal)})` : ''}
                  </Text>
                </TouchableOpacity>
                {extraBedApplied && (
                  <View style={[styles.twoCol, { marginTop: 8 }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.inputLabel}>Qty</Text>
                      <TextInput value={extraBedQty} onChangeText={setExtraBedQty} keyboardType="numeric" style={[styles.input, { marginBottom: 0 }]} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.inputLabel}>Rate / Night (₹)</Text>
                      <TextInput value={extraBedRate} onChangeText={setExtraBedRate} keyboardType="numeric" style={[styles.input, { marginBottom: 0 }]} />
                    </View>
                  </View>
                )}
              </View>

              {/* Check-In Water Bottles Section */}
              {subMode === 'checkin' && (
                <View style={{ marginBottom: 8, backgroundColor: '#EFF6FF', borderWidth: 1, borderColor: COLORS.blueBorder, borderRadius: 12, padding: 10 }}>
                  <TouchableOpacity
                    onPress={() => setCheckInWaterApplied((p) => !p)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
                  >
                    {checkInWaterApplied ? <CheckSquare size={18} color={COLORS.blue} /> : <Square size={18} color={COLORS.textSecondary} />}
                    <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.blue }}>
                      Issue Water Bottles at Check-In (₹{waterBottleRateVal}/extra bottle)
                    </Text>
                  </TouchableOpacity>
                  {checkInWaterApplied && (
                    <View style={[styles.twoCol, { marginTop: 8 }]}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.inputLabel}>Complimentary (Free)</Text>
                        <TextInput value={checkInWaterFree} onChangeText={setCheckInWaterFree} keyboardType="numeric" style={[styles.input, { marginBottom: 0 }]} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.inputLabel}>Chargeable Qty</Text>
                        <TextInput value={checkInWaterPaid} onChangeText={setCheckInWaterPaid} keyboardType="numeric" style={[styles.input, { marginBottom: 0 }]} />
                      </View>
                    </View>
                  )}
                </View>
              )}

              </>
              )}

              {/* Available Extra Services */}
              <View style={styles.servicesBox}>
                <View style={styles.servicesBoxHeader}>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={styles.servicesBoxTitle}>
                      ✨ AVAILABLE EXTRA SERVICES ({serviceCatalog.length})
                    </Text>
                    <Text style={{ fontSize: 11, color: COLORS.textSecondary, marginTop: 2 }}>
                      Tap to add extra services to this {subMode === 'advance' ? 'Advance Booking' : 'Check-In'}
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => setSubMode('services')} style={styles.manageServicesBtn}>
                    <Text style={{ fontSize: 11, fontWeight: '800', color: '#0F766E' }}>+ Manage</Text>
                  </TouchableOpacity>
                </View>

                {serviceCatalog.length === 0 ? (
                  <Text style={{ fontSize: 11, color: COLORS.textMuted, fontStyle: 'italic' }}>
                    No extra services added yet. Tap "+ Manage" to add service categories.
                  </Text>
                ) : (
                  serviceCatalog.map((srv) => {
                    const sid = String(srv.id);
                    const picked = selectedServiceIds.includes(sid);
                    const price = servicePriceOf(srv);
                    return (
                      <TouchableOpacity
                        key={sid}
                        activeOpacity={0.8}
                        onPress={() =>
                          setSelectedServiceIds((prev) =>
                            prev.includes(sid) ? prev.filter((x) => x !== sid) : [...prev, sid]
                          )
                        }
                        style={[styles.servicePickRow, picked && styles.servicePickRowActive]}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                          {picked ? <CheckSquare size={17} color={COLORS.emerald} /> : <Square size={17} color={COLORS.textMuted} />}
                          <Text style={styles.servicePickName} numberOfLines={1}>
                            {srv.serviceName || 'Extra Service'}
                          </Text>
                        </View>
                        <Text style={{ fontSize: 12, fontWeight: '800', color: '#0F766E' }}>
                          + ₹{price.toLocaleString('en-IN')}
                        </Text>
                      </TouchableOpacity>
                    );
                  })
                )}

                {/* Custom One-Off Add-On */}
                <View style={[styles.twoCol, { marginTop: 8 }]}>
                  <TextInput
                    value={customAddonLabel}
                    onChangeText={setCustomAddonLabel}
                    placeholder="Custom Add-on (e.g. Airport Pickup)"
                    placeholderTextColor={COLORS.textMuted}
                    style={[styles.input, { flex: 1.5, marginBottom: 0 }]}
                  />
                  <TextInput
                    value={customAddonAmt}
                    onChangeText={setCustomAddonAmt}
                    keyboardType="numeric"
                    placeholder="₹ Amt"
                    placeholderTextColor={COLORS.textMuted}
                    style={[styles.input, { flex: 0.7, marginBottom: 0 }]}
                  />
                </View>
              </View>
            </View>

            </>
            )}

            {/* ============ STEP 4: GST MODE, DISCOUNT & PAYMENT SETTLEMENT ============ */}
            {formStep === 4 && (
            <>
            <View style={{ borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 10, marginBottom: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <Text style={{ fontSize: 11, fontWeight: '800', color: COLORS.goldDark, letterSpacing: 0.7 }}>
                  4. GST MODE, DISCOUNT &amp; PAYMENT
                </Text>
                <TouchableOpacity
                  onPress={() => {
                    if (hallOnly) {
                      setHallNc((v) => !v);
                      return;
                    }
                    setRatePerNight('0');
                    setGstMode('non_gst');
                    setDiscountEnabled(false);
                    setDiscount('0');
                    setAdvanceAmt('0');
                    Alert.alert('NC (Complimentary ₹0)', 'Room tariff set to ₹0 (No Charge / House-Use stay).');
                  }}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: 999,
                    backgroundColor: '#FAF3E0',
                    borderWidth: 1,
                    borderColor: COLORS.gold,
                  }}
                >
                  <Text style={{ fontSize: 10.5, fontWeight: '800', color: COLORS.espresso }}>
                    {hallOnly && hallNc ? '✓ NC (₹0) ON' : 'NC (₹0)'}
                  </Text>
                </TouchableOpacity>
              </View>

              {/* 3-Mode GST Selector (Matches Web /admin 1:1!) */}
              {subMode === 'checkin' && isCheckInLockedByInv ? (
                <View style={styles.lockedBanner}>
                  <Lock size={14} color={COLORS.amber} />
                  <Text style={styles.lockedText}>
                    Invoice already generated — GST mode locked ({withGst ? `GST ${defaultGst}%` : 'Without GST 0%'}).
                  </Text>
                </View>
              ) : (
                <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10 }}>
                  {[
                    { id: 'non_gst' as const, label: 'No GST (0%)' },
                    { id: 'gst_extra' as const, label: `+ ${defaultGst}% Extra` },
                    { id: 'including_gst' as const, label: `Incl. ${defaultGst}% GST` },
                  ].map((opt) => {
                    const active = gstMode === opt.id;
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        onPress={() => setGstMode(opt.id)}
                        style={[
                          styles.bulkToggleBtn,
                          { flex: 1, alignItems: 'center', paddingVertical: 9 },
                          active && { backgroundColor: COLORS.gold, borderColor: COLORS.goldDark },
                        ]}
                      >
                        <Text style={[styles.bulkToggleText, { fontSize: 11 }, active && { color: COLORS.espresso, fontWeight: '800' }]}>
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {withGst && (
                <View style={styles.twoCol}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.inputLabel} numberOfLines={1}>Company (Optional)</Text>
                    <TextInput
                      value={companyName}
                      onChangeText={setCompanyName}
                      placeholder="Corporate Name"
                      placeholderTextColor={COLORS.textMuted}
                      style={styles.input}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.inputLabel} numberOfLines={1}>Company GSTIN</Text>
                    <TextInput
                      value={gstNumber}
                      onChangeText={setGstNumber}
                      autoCapitalize="characters"
                      placeholder="22AAAAA0000A1Z5"
                      placeholderTextColor={COLORS.textMuted}
                      style={styles.input}
                    />
                  </View>
                </View>
              )}

              {/* Independent Discount Toggle (OFF / Fixed ₹ / %) */}
              <View style={{ marginBottom: 10, backgroundColor: '#FAF7F2', borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: 10 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <TouchableOpacity
                    onPress={() => setDiscountEnabled((p) => !p)}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
                  >
                    {discountEnabled ? <CheckSquare size={18} color={COLORS.emerald} /> : <Square size={18} color={COLORS.textSecondary} />}
                    <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.espresso }}>Apply Discount</Text>
                  </TouchableOpacity>
                  {discountEnabled && (
                    <View style={{ flexDirection: 'row', gap: 4 }}>
                      {(['fixed', 'percent'] as const).map((dt) => (
                        <TouchableOpacity
                          key={dt}
                          onPress={() => setDiscountType(dt)}
                          style={[
                            styles.bulkToggleBtn,
                            { paddingHorizontal: 8, paddingVertical: 4 },
                            discountType === dt && { backgroundColor: COLORS.gold, borderColor: COLORS.goldDark },
                          ]}
                        >
                          <Text style={[styles.bulkToggleText, discountType === dt && { color: COLORS.espresso, fontWeight: '800' }]}>
                            {dt === 'fixed' ? '₹ Fixed' : '% Pct'}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}
                </View>
                {discountEnabled && (
                  <TextInput
                    value={discount}
                    onChangeText={setDiscount}
                    keyboardType="numeric"
                    placeholder={discountType === 'percent' ? 'Discount % (e.g. 10)' : 'Discount ₹ (e.g. 300)'}
                    style={[styles.input, { marginTop: 8, marginBottom: 0 }]}
                  />
                )}
              </View>

              {hallOnly ? (
                <View style={{ marginBottom: 10, backgroundColor: '#FAF7F2', borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: 10, gap: 6 }}>
                  <Text style={styles.inputLabel}>Negotiated final amount — guest pays (₹, incl. GST, optional)</Text>
                  <TextInput
                    value={hallTarget}
                    onChangeText={setHallTarget}
                    keyboardType="numeric"
                    placeholder={`Bill ₹${formatMoney(hallQuote.total)}`}
                    placeholderTextColor={COLORS.textMuted}
                    style={[styles.input, { marginBottom: 0, backgroundColor: '#FFFFFF' }]}
                    testID="hall-target"
                  />
                  <Text style={styles.inputLabel}>Payment remark / UTR (optional)</Text>
                  <TextInput
                    value={hallUtr}
                    onChangeText={setHallUtr}
                    placeholder="Transaction ID / UTR / Notes"
                    placeholderTextColor={COLORS.textMuted}
                    style={[styles.input, { marginBottom: 0, backgroundColor: '#FFFFFF' }]}
                  />
                </View>
              ) : null}

              {/* Payment Mode & Advance Paid (Single OR Hybrid / Split Payment) */}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <Text style={[styles.inputLabel, { marginBottom: 0 }]}>Payment Mode</Text>
                <TouchableOpacity
                  onPress={() => {
                    const next = !isHybridCheckInPay;
                    setIsHybridCheckInPay(next);
                    if (next && Number(advanceAmt) > 0) {
                      const half = r2(Math.round(Number(advanceAmt) / 2));
                      const rem = r2(Math.max(0, Number(advanceAmt) - half));
                      setCheckInSplitRows([
                        { id: `ci-sp-1-${Date.now()}`, method: 'UPI', amount: String(half), reference: '' },
                        { id: `ci-sp-2-${Date.now()}`, method: 'Cash', amount: String(rem), reference: '' },
                      ]);
                    }
                  }}
                  style={[
                    styles.bulkToggleBtn,
                    { flexDirection: 'row', alignItems: 'center', gap: 5 },
                    isHybridCheckInPay && { backgroundColor: COLORS.activePillBg, borderColor: COLORS.activePillBorder },
                  ]}
                >
                  <Split size={12} color={isHybridCheckInPay ? COLORS.activePillText : COLORS.espresso} />
                  <Text style={[styles.bulkToggleText, isHybridCheckInPay && { color: COLORS.activePillText, fontWeight: '800' }]}>
                    {isHybridCheckInPay ? 'Hybrid Split ON' : 'Hybrid / Split Pay'}
                  </Text>
                </TouchableOpacity>
              </View>

              {isHybridCheckInPay ? (
                <View style={{ gap: 8, marginBottom: 10, padding: 10, borderRadius: 12, backgroundColor: '#FAF7F2', borderWidth: 1, borderColor: COLORS.goldBorder }}>
                  {checkInSplitRows.map((row) => (
                    <View key={row.id} style={{ gap: 6, backgroundColor: '#FFFFFF', padding: 8, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border }}>
                      <View style={{ flexDirection: 'row', gap: 5, flexWrap: 'wrap' }}>
                        {payChoices.map(({ value: pm, label: pmLabel }) => {
                          const active = row.method === pm;
                          return (
                            <TouchableOpacity
                              key={pm}
                              onPress={() =>
                                setCheckInSplitRows((prev) =>
                                  prev.map((x) => (x.id === row.id ? { ...x, method: pm } : x))
                                )
                              }
                              style={[
                                styles.bulkToggleBtn,
                                { flexGrow: 1, alignItems: 'center', paddingVertical: 6 },
                                active && { backgroundColor: COLORS.activePillBg, borderColor: COLORS.activePillBorder },
                              ]}
                            >
                              <Text style={[styles.bulkToggleText, { fontSize: 10.5 }, active && { color: COLORS.activePillText, fontWeight: '800' }]}>
                                {pmLabel}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                      <View style={styles.twoCol}>
                        <TextInput
                          value={row.amount}
                          onChangeText={(v) =>
                            setCheckInSplitRows((prev) =>
                              prev.map((x) => (x.id === row.id ? { ...x, amount: v } : x))
                            )
                          }
                          keyboardType="numeric"
                          placeholder="Amount ₹"
                          style={[styles.input, { flex: 1, marginBottom: 0 }]}
                        />
                        <TextInput
                          value={row.reference}
                          onChangeText={(v) =>
                            setCheckInSplitRows((prev) =>
                              prev.map((x) => (x.id === row.id ? { ...x, reference: v } : x))
                            )
                          }
                          placeholder="UTR / Ref (opt)"
                          style={[styles.input, { flex: 1.1, marginBottom: 0 }]}
                        />
                        {checkInSplitRows.length > 2 ? (
                          <TouchableOpacity
                            onPress={() =>
                              setCheckInSplitRows((prev) => prev.filter((x) => x.id !== row.id))
                            }
                            style={{ width: 34, height: 42, borderRadius: 9, backgroundColor: COLORS.roseSoft, alignItems: 'center', justifyContent: 'center' }}
                          >
                            <Trash2 size={14} color={COLORS.rose} />
                          </TouchableOpacity>
                        ) : null}
                      </View>
                      {(row.method === 'UPI' || row.method === 'Bank Transfer') && Number(row.amount) > 0 ? (
                        <PaymentModeDetailsCard
                          hotel={hotelProfile}
                          value={row.method}
                          amount={Number(row.amount) || 0}
                          compact
                        />
                      ) : null}
                    </View>
                  ))}
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <TouchableOpacity
                      onPress={() =>
                        setCheckInSplitRows((prev) => [
                          ...prev,
                          { id: `ci-sp-${Date.now()}`, method: 'Card', amount: '', reference: '' },
                        ])
                      }
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                    >
                      <Plus size={12} color={COLORS.goldDark} />
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: COLORS.goldDark }}>
                        Add Split Mode
                      </Text>
                    </TouchableOpacity>
                    <Text style={{ fontSize: 11.5, fontWeight: '800', color: COLORS.emerald }}>
                      Total Paid: ₹{formatMoney(effectiveAdvanceTotal)}
                    </Text>
                  </View>
                </View>
              ) : (
                <>
                  <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
                    {payChoices.map(({ value: pm, label: pmLabel }) => {
                      const active = paymentMethod === pm;
                      return (
                        <TouchableOpacity
                          key={pm}
                          onPress={() => setPaymentMethod(pm)}
                          style={[
                            styles.bulkToggleBtn,
                            { flexGrow: 1, alignItems: 'center', paddingVertical: 8 },
                            active && { backgroundColor: COLORS.gold, borderColor: COLORS.goldDark },
                          ]}
                        >
                          <Text style={[styles.bulkToggleText, { fontSize: 11 }, active && { color: COLORS.espresso, fontWeight: '800' }]}>
                            {pmLabel}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  <Text style={styles.inputLabel}>Advance Paid Now (₹)</Text>
                  <TextInput
                    value={advanceAmt}
                    onChangeText={setAdvanceAmt}
                    keyboardType="numeric"
                    placeholder="0"
                    style={styles.input}
                  />
                  <PaymentModeDetailsCard
                    hotel={hotelProfile}
                    value={paymentMethod}
                    amount={Number(advanceAmt) || 0}
                  />
                </>
              )}
            </View>

            {hallOnly ? (
            <View style={styles.summaryBox} testID="hall-only-preview">
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 7, marginBottom: 6, borderBottomWidth: 1, borderBottomColor: '#E5DAC3' }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 10, fontWeight: '800', color: COLORS.goldDark, letterSpacing: 0.6 }}>GUEST PREVIEW</Text>
                  <Text style={{ fontSize: 12.5, fontWeight: '900', color: COLORS.espresso }}>
                    {guestName.trim() || 'New Guest'} • {hallObj?.name || 'No hall'}
                  </Text>
                  <Text style={{ fontSize: 11, color: COLORS.textSecondary }}>
                    {groupName.trim() || hallEventType} • {formatDdmmyyyy(checkInDate)}
                    {hallDays > 1 ? ` → ${formatDdmmyyyy(hallEndDate)}` : ''} • {hallDays} day{hallDays > 1 ? 's' : ''} • {hallGuestCount} guests
                  </Text>
                </View>
                <View style={{ backgroundColor: '#F6E9C8', borderWidth: 1, borderColor: COLORS.gold, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 7 }}>
                  <Text style={{ fontSize: 9.5, fontWeight: '900', color: COLORS.goldDark }}>HALL ONLY</Text>
                </View>
              </View>
              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>Hall Rent{hallGstMode === 'including_gst' ? ' (Pre-Tax)' : ''}:</Text>
                <Text style={styles.sumVal}>₹{formatMoney(hallQuote.hallRent)}</Text>
              </View>
              {hallQuote.foodAmount > 0 && (
                <View style={styles.sumRow}>
                  <Text style={styles.sumLabel}>Food ({hallFoodPax} × ₹{formatMoney(hallPlateRate)}{hallDays > 1 ? ` × ${hallDays}d` : ''}):</Text>
                  <Text style={styles.sumVal}>₹{formatMoney(hallQuote.foodAmount)}</Text>
                </View>
              )}
              {hallQuote.extraCharges.map((x: any) => (
                <View key={x.description} style={styles.sumRow}>
                  <Text style={styles.sumLabel}>{x.description}:</Text>
                  <Text style={[styles.sumVal, { color: '#0F766E' }]}>+ ₹{formatMoney(x.amount)}</Text>
                </View>
              ))}
              {hallQuote.discount > 0 && (
                <View style={styles.sumRow}>
                  <Text style={styles.sumLabel}>{hallNc ? 'NC (Complimentary):' : 'Discount:'}</Text>
                  <Text style={[styles.sumVal, { color: COLORS.emerald }]}>− ₹{formatMoney(hallQuote.discount)}</Text>
                </View>
              )}
              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>
                  {hallQuote.rate > 0 ? `GST ${hallQuote.rate}% (CGST ₹${formatMoney(hallQuote.cgst)} + SGST ₹${formatMoney(hallQuote.sgst)}):` : 'GST (Non-GST — 0%):'}
                </Text>
                <Text style={styles.sumVal}>₹{formatMoney(hallQuote.gstAmount)}</Text>
              </View>
              <View style={[styles.sumRow, styles.sumTotalRow]}>
                <Text style={styles.sumTotalLabel}>Final Settlement:</Text>
                <Text style={styles.sumTotalVal}>₹{formatMoney(hallQuote.total)}</Text>
              </View>
              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>Advance Paid ({effectivePayModeLabel}):</Text>
                <Text style={[styles.sumVal, { color: COLORS.emerald }]}>₹{formatMoney(hallPaidNow)}</Text>
              </View>
              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>Balance Due:</Text>
                <Text style={[styles.sumVal, { color: COLORS.rose }]}>₹{formatMoney(hallBalance)}</Text>
              </View>
            </View>
            ) : (
            <>
            {/* Live Reconciled Guest Preview & Bill Breakdown (Exact /admin CheckInSidebar) */}
            <View style={styles.summaryBox}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 7, marginBottom: 6, borderBottomWidth: 1, borderBottomColor: '#E5DAC3' }}>
                <View>
                  <Text style={{ fontSize: 10, fontWeight: '800', color: COLORS.goldDark, letterSpacing: 0.6 }}>
                    LIVE GUEST PREVIEW
                  </Text>
                  <Text style={{ fontSize: 12.5, fontWeight: '900', color: COLORS.espresso }}>
                    {guestName.trim() || 'New Guest'} • {activeRoomsForCalc.length} Rm ({activeRoomsForCalc.join(', ')})
                  </Text>
                </View>
                <View style={{ backgroundColor: '#F6E9C8', borderWidth: 1, borderColor: COLORS.gold, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 7 }}>
                  <Text style={{ fontSize: 9.5, fontWeight: '900', color: COLORS.goldDark }}>
                    {bookingCategory.toUpperCase()}
                  </Text>
                </View>
              </View>
              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>
                  Room Tariff ({activeRoomsForCalc.length} Rm × {isSameDayStay ? `${stayHours}h` : `${nights}N`}{gstMode === 'including_gst' ? ', Pre-Tax' : ''}):
                </Text>
                <Text style={styles.sumVal}>₹{formatMoney(roomSub)}</Text>
              </View>
              {earlyChargeVal > 0 && (
                <View style={styles.sumRow}>
                  <Text style={styles.sumLabel}>Early Check-In Charge:</Text>
                  <Text style={styles.sumVal}>+ ₹{formatMoney(earlyChargeVal)}</Text>
                </View>
              )}
              {lateChargeVal > 0 && (
                <View style={styles.sumRow}>
                  <Text style={styles.sumLabel}>Late Check-Out Charge:</Text>
                  <Text style={styles.sumVal}>+ ₹{formatMoney(lateChargeVal)}</Text>
                </View>
              )}
              {extraBedChargeVal > 0 && (
                <View style={styles.sumRow}>
                  <Text style={styles.sumLabel}>Extra Bed ({extraBedQty} × {nights}N):</Text>
                  <Text style={styles.sumVal}>+ ₹{formatMoney(extraBedChargeVal)}</Text>
                </View>
              )}
              {checkInWaterChargeVal > 0 && (
                <View style={styles.sumRow}>
                  <Text style={styles.sumLabel}>Water Bottles ({checkInWaterPaid} × ₹{waterBottleRateVal}):</Text>
                  <Text style={styles.sumVal}>+ ₹{formatMoney(checkInWaterChargeVal)}</Text>
                </View>
              )}
              {(servicesTotal + customAddonVal) > 0 && (
                <View style={styles.sumRow}>
                  <Text style={styles.sumLabel}>Extra Services &amp; Add-Ons:</Text>
                  <Text style={[styles.sumVal, { color: '#0F766E' }]}>
                    + ₹{formatMoney(servicesTotal + customAddonVal)}
                  </Text>
                </View>
              )}
              {resolvedDiscountAmt > 0 && (
                <View style={styles.sumRow}>
                  <Text style={styles.sumLabel}>Discount:</Text>
                  <Text style={[styles.sumVal, { color: COLORS.emerald }]}>
                    − ₹{formatMoney(resolvedDiscountAmt)}
                  </Text>
                </View>
              )}
              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>
                  {withGst ? `CGST + SGST (${defaultGst}%):` : 'GST (Without GST — 0%):'}
                </Text>
                <Text style={styles.sumVal}>₹{formatMoney(taxAmt)}</Text>
              </View>
              <View style={[styles.sumRow, styles.sumTotalRow]}>
                <Text style={styles.sumTotalLabel}>Total Payable:</Text>
                <Text style={styles.sumTotalVal}>₹{formatMoney(grandTotal)}</Text>
              </View>
              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>Advance Paid ({effectivePayModeLabel}):</Text>
                <Text style={[styles.sumVal, { color: COLORS.emerald }]}>₹{formatMoney(effectiveAdvanceTotal)}</Text>
              </View>
              <View style={styles.sumRow}>
                <Text style={styles.sumLabel}>Balance Due at Hotel:</Text>
                <Text style={[styles.sumVal, { color: COLORS.rose }]}>
                  ₹{formatMoney(netDue)}
                </Text>
              </View>
            </View>

            </>
            )}

            <TouchableOpacity
              disabled={submitting}
              onPress={hallOnly ? saveHallOnlyBooking : isAdvanceSaveMode || editingReservationId ? handleSaveAdvanceBooking : handleConfirmCheckIn}
              style={styles.primaryActionBtn}
              testID="primary-save"
            >
              <Text style={styles.primaryActionText}>
                {submitting
                  ? 'Syncing to Live Server...'
                  : hallOnly
                  ? `Confirm Hall Booking · ₹${formatMoney(hallQuote.total)}`
                  : editingReservationId
                  ? 'Save Reservation Changes'
                  : isAdvanceSaveMode
                  ? `Confirm Advance Booking (${activeRoomsForCalc.length} Room${
                      activeRoomsForCalc.length > 1 ? 's' : ''
                    })`
                  : `Complete Guest Check-In (${activeRoomsForCalc.length} Room${
                      activeRoomsForCalc.length > 1 ? 's' : ''
                    })`}
              </Text>
            </TouchableOpacity>
            </>
            )}

            {/* Step navigation */}
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
              {formStep > 1 ? (
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => setFormStep((st) => Math.max(1, st - 1))}
                  style={{ flex: 1, paddingVertical: 12, borderRadius: 12, borderWidth: 1.5, borderColor: COLORS.border, alignItems: 'center', backgroundColor: '#FFFFFF' }}
                >
                  <Text style={{ fontSize: 13, fontWeight: '800', color: COLORS.textPrimary }}>Back</Text>
                </TouchableOpacity>
              ) : null}
              {formStep < 4 ? (
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => goToFormStep(formStep + 1)}
                  style={{ flex: 2, paddingVertical: 12, borderRadius: 12, alignItems: 'center', backgroundColor: COLORS.gold, borderWidth: 1.5, borderColor: COLORS.goldDark }}
                >
                  <Text style={{ fontSize: 13, fontWeight: '900', color: COLORS.espresso }}>
                    Next · {['', 'Stay & Room', 'Add-ons', 'Payment'][formStep]}
                  </Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        )}

        {/* All Advance Reservations List with Segment Filters (All / Individual / Group / Corporate / Event) */}
        {subMode === 'reservations' && (() => {
          const resolveBkgCat = (b: Booking): 'individual' | 'group' | 'corporate' | 'event' => {
            const raw = String(b.bookingCategory || b.bookingType || '').toLowerCase();
            if (raw.includes('event') || raw.includes('banquet') || Boolean(b.eventVenueName)) return 'event';
            if (raw.includes('group') || Boolean(b.groupName) || (Array.isArray(b.roomNumbers) && b.roomNumbers.length > 1)) return 'group';
            if (raw.includes('corp') || Boolean(b.companyName)) return 'corporate';
            return 'individual';
          };
          const segmented = filteredReservations.filter((b) =>
            resSegment === 'all' ? true : resolveBkgCat(b) === resSegment
          );
          const counts = {
            all: filteredReservations.length,
            individual: filteredReservations.filter((b) => resolveBkgCat(b) === 'individual').length,
            group: filteredReservations.filter((b) => resolveBkgCat(b) === 'group').length,
            corporate: filteredReservations.filter((b) => resolveBkgCat(b) === 'corporate').length,
            event: filteredReservations.filter((b) => resolveBkgCat(b) === 'event').length,
          };
          return (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>
                Advance Reservations ({segmented.length})
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {(
                    [
                      { id: 'all', label: `All (${counts.all})` },
                      { id: 'individual', label: `Individual (${counts.individual})` },
                      { id: 'group', label: `Group (${counts.group})` },
                      { id: 'corporate', label: `Corporate (${counts.corporate})` },
                      { id: 'event', label: `Event (${counts.event})` },
                    ] as const
                  ).map((seg) => {
                    const active = resSegment === seg.id;
                    return (
                      <TouchableOpacity
                        key={seg.id}
                        onPress={() => setResSegment(seg.id)}
                        style={[
                          styles.bulkToggleBtn,
                          active && { backgroundColor: COLORS.activePillBg, borderColor: COLORS.activePillBorder },
                        ]}
                      >
                        <Text style={[styles.bulkToggleText, active && { color: COLORS.activePillText, fontWeight: '800' }]}>
                          {seg.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>
              {segmented.length === 0 ? (
                <Text style={styles.emptyText}>
                  No advance reservations match this filter. Tap "All" above to view all.
                </Text>
              ) : (
                segmented.map((b) => {
                  const noGst =
                    b.isWithoutGst === true ||
                    (b.gstRate !== undefined && Number(b.gstRate) <= 0);
                  const cat = resolveBkgCat(b);
                  const catLabel =
                    cat === 'event' ? 'Event / Banquet' : cat === 'group' ? 'Group' : cat === 'corporate' ? 'Corporate' : 'Individual';
                  const totalAmt = Number(b.totalPayable || b.bookingAmount || 0);
                  const paidAmt = Number(b.advanceAmount ?? b.amountPaid ?? 0);
                  const dueAmt = Math.max(0, r2(totalAmt - paidAmt));
                  return (
                    <View key={b.id} style={styles.stayCard}>
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                          <Text style={styles.inhouseGuest}>
                            Rm {b.roomNumber} — {b.guestName}
                          </Text>
                          <View style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, backgroundColor: cat === 'event' ? COLORS.indigoSoft : cat === 'group' ? COLORS.cream : COLORS.neutralSoft }}>
                            <Text style={{ fontSize: 10, fontWeight: '800', color: cat === 'event' ? COLORS.indigo : cat === 'group' ? COLORS.goldDark : COLORS.textSecondary }}>
                              {catLabel}
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.inhouseSub}>
                          {formatDdmmyyyy(b.checkInDate)} → {formatDdmmyyyy(b.checkOutDate)} •{' '}
                          {noGst ? 'Without GST' : `GST ${b.gstRate || defaultGst}%`}
                          {b.bookingSource ? ` • ${b.bookingSource}` : ''}
                        </Text>
                        {b.groupName || b.eventVenueName || b.companyName || b.travelAgentName ? (
                          <Text style={[styles.inhouseSub, { color: COLORS.goldDark, fontWeight: '700' }]}>
                            {[
                              b.groupName ? `Group: ${b.groupName}` : '',
                              b.eventVenueName ? `Venue: ${b.eventVenueName}` : '',
                              b.companyName ? `Corp: ${b.companyName}` : '',
                              b.travelAgentName ? `Agent: ${b.travelAgentName}${b.agentCommission ? ` (Comm ₹${formatMoney(b.agentCommission)})` : ''}` : '',
                            ]
                              .filter(Boolean)
                              .join(' • ')}
                          </Text>
                        ) : null}
                        <Text style={styles.inhouseDue}>
                          Total: ₹{formatMoney(totalAmt)} | Adv Paid: ₹{formatMoney(paidAmt)} | Due: ₹{formatMoney(dueAmt)}
                        </Text>
                      </View>
                      <View style={styles.stayCardActions}>
                        <TouchableOpacity
                          onPress={() => handlePrintGrc(b, null)}
                          style={styles.grcBtn}
                        >
                          <Printer size={12} color={COLORS.espresso} />
                          <Text style={styles.grcBtnText}>GRC</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => {
                            loadAdvanceBookingIntoCheckIn(b);
                            setLinkedBookingId('');
                            setEditingReservationId(b.id);
                            setFormStep(1);
                          }}
                          style={styles.grcBtn}
                        >
                          <Edit3 size={12} color={COLORS.espresso} />
                          <Text style={styles.grcBtnText}>Edit</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => {
                            setEditingReservationId('');
                            loadAdvanceBookingIntoCheckIn(b);
                            toast.info(`Loaded ${b.guestName} into Check-In form.`, 'Reservation Loaded');
                          }}
                          style={[styles.checkoutBtn, { backgroundColor: COLORS.emeraldSoft, borderWidth: 1, borderColor: COLORS.emeraldBorder }]}
                        >
                          <Text style={[styles.checkoutBtnText, { color: COLORS.emerald }]}>Check-In</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => setStatusConfirmTarget(b)}
                          style={[
                            styles.grcBtn,
                            { backgroundColor: COLORS.roseSoft, borderColor: COLORS.roseBorder },
                          ]}
                        >
                          <Text style={[styles.grcBtnText, { color: COLORS.rose }]}>
                            Cancel / No-Show
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })
              )}
            </View>
          );
        })()}

        {/* Active In-House Guests + Checked-Out Settlement History (Edit Check-Out + Undo Checkout) */}
        {subMode === 'inhouse' && (() => {
          const allCheckedOut = stayRecords
            .filter((b) => b.isCompleted || b.status === 'Checked Out')
            .sort((a, b) => {
              const ca = state.checkins.find((c) => c.bookingId === a.id || c.id === a.id);
              const cb = state.checkins.find((c) => c.bookingId === b.id || c.id === b.id);
              return String(cb?.checkedOutDateTime || b.checkOutDate || '').localeCompare(
                String(ca?.checkedOutDateTime || a.checkOutDate || '')
              );
            });
          const sevenDaysAgo = Date.now() - 7 * 86400000;
          const filteredCheckedOut = allCheckedOut.filter((b) => {
            const chk = state.checkins.find((c) => c.bookingId === b.id || c.id === b.id);
            const coDt = String(chk?.checkedOutDateTime || b.checkOutDate || '');
            if (checkedOutFilter === 'today') {
              if (!coDt.startsWith(todayStr) && b.checkOutDate !== todayStr) return false;
            } else if (checkedOutFilter === '7days') {
              const ts = new Date(coDt).getTime();
              if (!Number.isNaN(ts) && ts < sevenDaysAgo) return false;
            }
            if (searchQuery.trim()) {
              const q = searchQuery.toLowerCase();
              if (!`${b.guestName} ${b.roomNumber} ${b.mobile || ''} ${b.id}`.toLowerCase().includes(q)) {
                return false;
              }
            }
            return true;
          });

          return (
            <View style={{ gap: 12 }}>
              <View style={styles.card}>
                <View style={styles.inhouseTopRow}>
                  <Text style={[styles.cardTitle, { marginBottom: 0, flex: 1 }]}>
                    In-House Active Guests ({activeInHouseList.length})
                  </Text>
                  <TouchableOpacity
                    onPress={() => openWaterModalForStay()}
                    style={styles.waterHeaderBtn}
                  >
                    <Droplets size={13} color={COLORS.blue} />
                    <Text style={styles.waterHeaderBtnText}>+ Log Water</Text>
                  </TouchableOpacity>
                </View>
                {activeInHouseList.length === 0 ? (
                  <Text style={styles.emptyText}>No active checked-in rooms right now.</Text>
                ) : (
                  activeInHouseList
                    .filter((b) => {
                      if (!matchesQuickDateFilter(b.checkInDate, dateFilter, fromDate, toDate)) {
                        return false;
                      }
                      if (searchQuery.trim()) {
                        const q = searchQuery.toLowerCase();
                        return `${b.guestName} ${b.roomNumber} ${b.mobile || ''}`
                          .toLowerCase()
                          .includes(q);
                      }
                      return true;
                    })
                    .map((b) => {
                      const chk = state.checkins.find((c) => c.bookingId === b.id || c.id === b.id);
                      const liveStay = buildStayBill({
                        booking: b,
                        checkin: chk,
                        posOrders: excludeSettledFoodOrders(
                          state.posOrders,
                          state.invoices,
                          [b.id, chk?.id, chk?.bookingId],
                          String(b.roomNumber || '').split(',').map((s) => s.trim())
                        ),
                        laundryOrders: state.laundryOrders,
                        waterBottles: state.waterBottles,
                        rooms: state.rooms,
                        settings: billSettings,
                      });
                      const isOverdue = Boolean(b.checkOutDate && b.checkOutDate < todayStr);
                      const btRaw = String(b.bookingCategory || b.bookingType || 'Individual').toLowerCase();
                      const btLabel = btRaw.includes('event') || btRaw.includes('banquet')
                        ? 'Event / Banquet'
                        : btRaw.includes('group')
                        ? 'Group'
                        : btRaw.includes('corp')
                        ? 'Corporate'
                        : 'Individual';
                      const isOpen = expandedStayId === b.id;
                      return (
                        <View key={b.id} style={styles.stayCard}>
                          <TouchableOpacity
                            activeOpacity={0.75}
                            onPress={() => setExpandedStayId(isOpen ? '' : b.id)}
                            style={{ flex: 1 }}
                            accessibilityLabel={`Room ${b.roomNumber} options`}
                          >
                            <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                              <Text style={styles.inhouseGuest}>
                                Rm {b.roomNumber} — {b.guestName}
                              </Text>
                              <View style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, backgroundColor: COLORS.cream }}>
                                <Text style={{ fontSize: 10, fontWeight: '800', color: COLORS.goldDark }}>
                                  {btLabel}
                                </Text>
                              </View>
                              {isOverdue ? (
                                <View style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, backgroundColor: COLORS.roseSoft }}>
                                  <Text style={{ fontSize: 10, fontWeight: '800', color: COLORS.rose }}>
                                    Overdue Due-Out
                                  </Text>
                                </View>
                              ) : null}
                            </View>
                            <Text style={styles.inhouseSub}>
                              {formatDdmmyyyy(b.checkInDate)} → {formatDdmmyyyy(b.checkOutDate)} •{' '}
                              {liveStay.bill.isGstInvoice
                                ? `GST ${liveStay.bill.headlineGstRate}%`
                                : 'Without GST'}
                              {chk?.grcNumber ? ` • ${chk.grcNumber}` : ''}
                              {b.paymentMethod ? ` • ${b.paymentMethod}` : ''}
                            </Text>
                            <Text style={styles.inhouseDue}>
                              Bill: ₹{formatMoney(liveStay.bill.grandTotal)} | Paid: ₹
                              {formatMoney(liveStay.bill.receipts)} | Due: ₹
                              {formatMoney(liveStay.bill.balance)}
                            </Text>
                            {liveStay.bill.legacy.foodCharges > 0 ? (
                              <Text style={{ fontSize: 11, fontWeight: '700', color: COLORS.goldDark, marginTop: 2 }}>
                                Includes POS Food: ₹{formatMoney(liveStay.bill.legacy.foodCharges)} (Split Food Bill available at Checkout)
                              </Text>
                            ) : null}
                            <Text style={{ fontSize: 11, fontWeight: '800', color: COLORS.goldDark, marginTop: 4 }}>
                              {isOpen ? 'Hide options ▲' : 'Tap for options ▼'}
                            </Text>
                          </TouchableOpacity>

                          {isOpen ? (
                          <View style={styles.stayCardActions}>
                            {liveStay.bill.balance > 0 ? (
                              <TouchableOpacity
                                onPress={() =>
                                  setSettleTarget({
                                    bookingId: b.id,
                                    guestName: b.guestName || b.customerName || 'Guest',
                                    guestMobile: b.mobile,
                                    roomNumber: b.roomNumber,
                                    balanceDue: liveStay.bill.balance,
                                  })
                                }
                                style={{
                                  paddingHorizontal: 11,
                                  paddingVertical: 7,
                                  borderRadius: 9,
                                  backgroundColor: COLORS.gold,
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  gap: 4,
                                }}
                              >
                                <Text style={{ fontSize: 11, fontWeight: '800', color: COLORS.espresso }}>
                                  Settle Now
                                </Text>
                              </TouchableOpacity>
                            ) : null}

                            <TouchableOpacity
                              onPress={() => {
                                loadAdvanceBookingIntoCheckIn(b);
                                toast.info(`Opened ${b.guestName} stay details on Check-In form.`, 'Edit Stay');
                              }}
                              style={styles.grcBtn}
                            >
                              <Edit3 size={12} color={COLORS.espresso} />
                              <Text style={styles.grcBtnText}>View / Edit</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              onPress={() => handlePrintGrc(b, chk)}
                              style={styles.grcBtn}
                            >
                              <Printer size={12} color={COLORS.espresso} />
                              <Text style={styles.grcBtnText}>Print GRC</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              onPress={() => handleShareGrc(b, chk)}
                              style={styles.grcShareIconBtn}
                            >
                              <Share2 size={13} color={COLORS.indigo} />
                            </TouchableOpacity>

                            <TouchableOpacity
                              onPress={() => openWaterModalForStay(b)}
                              style={styles.waterMiniBtn}
                            >
                              <Droplets size={12} color={COLORS.blue} />
                              <Text style={styles.waterMiniBtnText}>Water</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              onPress={() => {
                                const freeRm = state.rooms.find(
                                  (r) =>
                                    (r.status === 'Available' || r.status === 'Clean') &&
                                    r.number !== b.roomNumber
                                );
                                setTransferRoomNo(freeRm?.number || '');
                                setTransferTarget(b);
                              }}
                              style={styles.grcBtn}
                            >
                              <Text style={styles.grcBtnText}>Transfer Room</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              onPress={() => openStayTariff(b, 'extend')}
                              style={styles.grcBtn}
                            >
                              <Text style={styles.grcBtnText}>Continue / Extend</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              onPress={() => openStayTariff(b, 'late')}
                              style={styles.grcBtn}
                            >
                              <Text style={styles.grcBtnText}>Late Check-Out</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              onPress={() => openCheckoutModal(b)}
                              style={styles.checkoutBtn}
                            >
                              <Text style={styles.checkoutBtnText}>Check-Out</Text>
                            </TouchableOpacity>
                          </View>
                          ) : null}
                        </View>
                      );
                    })
                )}
              </View>

              {/* Checked-Out Guests & Settlement History + Edit Check-Out + Undo Checkout (24h window) */}
              <View style={[styles.card, { borderColor: COLORS.goldBorder }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8, gap: 8 }}>
                  <Text style={[styles.cardTitle, { marginBottom: 0, flex: 1 }]}>
                    Checked-Out History ({filteredCheckedOut.length})
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 4 }}>
                    {(
                      [
                        { id: 'today', label: 'Today' },
                        { id: '7days', label: '7d' },
                        { id: 'all', label: 'All' },
                      ] as const
                    ).map((f) => (
                      <TouchableOpacity
                        key={f.id}
                        onPress={() => setCheckedOutFilter(f.id)}
                        style={[
                          styles.bulkToggleBtn,
                          { paddingHorizontal: 8, paddingVertical: 4 },
                          checkedOutFilter === f.id && { backgroundColor: COLORS.activePillBg, borderColor: COLORS.activePillBorder },
                        ]}
                      >
                        <Text style={[styles.bulkToggleText, checkedOutFilter === f.id && { color: COLORS.activePillText, fontWeight: '800' }]}>
                          {f.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
                <Text style={{ fontSize: 11, color: COLORS.textSecondary, marginBottom: 10 }}>
                  Edit checked-out payment/discount or Undo Checkout within 24 hours to reopen room to In-House.
                </Text>
                {filteredCheckedOut.length === 0 ? (
                  <Text style={styles.emptyText}>No checked-out guest records for this filter.</Text>
                ) : (
                  filteredCheckedOut.slice(0, 20).map((b) => {
                    const chk = state.checkins.find((c) => c.bookingId === b.id || c.id === b.id);
                    const stayInv = state.invoices.find(
                      (i) =>
                        !i.isSeparateInvoice &&
                        i.invoiceStatus !== 'Superseded' &&
                        i.invoiceType !== 'Credit Note' &&
                        (i.bookingId === b.id || (chk && i.checkInId === chk.id))
                    );
                    const coTs = chk?.checkedOutDateTime ? new Date(chk.checkedOutDateTime).getTime() : NaN;
                    const undoLeftMs = !Number.isNaN(coTs) ? Math.max(0, 24 * 3600000 - (Date.now() - coTs)) : 24 * 3600000;
                    const undoHrs = Math.max(1, Math.ceil(undoLeftMs / 3600000));
                    const canUndo = undoLeftMs > 0;
                    const finalBill = Number(stayInv?.finalAmount ?? b.totalPayable ?? b.bookingAmount ?? 0);
                    const paidBill = Number(stayInv?.advancePaid ?? stayInv?.paidAmount ?? b.amountPaid ?? 0);
                    const balBill = Math.max(0, r2(finalBill - paidBill));
                    return (
                      <View key={`co-${b.id}`} style={styles.stayCard}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.inhouseGuest}>
                            Rm {b.roomNumber} — {b.guestName}
                          </Text>
                          <Text style={styles.inhouseSub}>
                            {formatDdmmyyyy(b.checkInDate)} → {formatDdmmyyyy(b.checkOutDate)}
                            {stayInv?.invoiceNumber ? ` • ${stayInv.invoiceNumber}` : ''}
                            {b.paymentMethod ? ` • ${b.paymentMethod}` : ''}
                          </Text>
                          <Text style={styles.inhouseDue}>
                            Final: ₹{formatMoney(finalBill)} | Paid: ₹{formatMoney(paidBill)} | Bal: ₹{formatMoney(balBill)}
                          </Text>
                        </View>
                        <View style={styles.stayCardActions}>
                          <TouchableOpacity
                            onPress={() =>
                              setEditCoTarget({
                                booking: b,
                                checkin: chk,
                                invoice: stayInv,
                                roomFallbackRate: Number(state.rooms.find((r) => String(r.number) === String(b.roomNumber))?.rate || 0),
                              })
                            }
                            style={styles.grcBtn}
                          >
                            <Edit3 size={12} color={COLORS.espresso} />
                            <Text style={styles.grcBtnText}>Edit Check-Out</Text>
                          </TouchableOpacity>
                          {(() => {
                            const foodHtml = renderStayFoodBillHtml({
                              posOrders: state.posOrders,
                              stayIds: [b.id, chk?.id, chk?.bookingId, stayInv?.bookingId],
                              roomNumber: b.roomNumber,
                              checkInDate: b.checkInDate,
                              checkOutDate: b.checkOutDate,
                              guestName: b.guestName,
                              billNumber: stayInv?.invoiceNumber,
                              hotel: hotelProfile,
                            });
                            return foodHtml ? (
                              <TouchableOpacity
                                onPress={() => mobilePrint.viewPdfFromHtml(foodHtml, `Food Bill ${stayInv?.invoiceNumber || ''}`)}
                                style={[styles.grcBtn, { backgroundColor: COLORS.amberSoft, borderColor: COLORS.amberBorder }]}
                              >
                                <Text style={[styles.grcBtnText, { color: COLORS.amber }]}>Food Bill</Text>
                              </TouchableOpacity>
                            ) : null;
                          })()}
                          {canUndo ? (
                            <TouchableOpacity
                              onPress={() =>
                                setUndoConfirmTarget({
                                  id: stayInv?.id || b.id,
                                  guestName: b.guestName || 'Guest',
                                  roomNumber: b.roomNumber || '-',
                                  invoiceNumber: stayInv?.invoiceNumber,
                                })
                              }
                              style={[
                                styles.grcBtn,
                                { backgroundColor: COLORS.amberSoft, borderColor: COLORS.gold },
                              ]}
                            >
                              <Undo2 size={12} color={COLORS.goldDark} />
                              <Text style={[styles.grcBtnText, { color: COLORS.goldDark }]}>
                                Undo ({undoHrs}h left)
                              </Text>
                            </TouchableOpacity>
                          ) : null}
                        </View>
                      </View>
                    );
                  })
                )}
              </View>
            </View>
          );
        })()}

        {/* Water Bottle Calculation Card & Register */}
        {subMode === 'water' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Water Bottle Calculator & Folio Log</Text>
            <Text style={{ fontSize: 12, color: COLORS.textSecondary, marginBottom: 10 }}>
              Total Bottles − Free Complimentary Bottles = Chargeable Bottles × ₹Rate (auto-posted
              to guest stay folio).
            </Text>

            {activeInHouseList.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ marginBottom: 10 }}
              >
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {activeInHouseList.map((b) => {
                    const sel = wbRoom === b.roomNumber;
                    return (
                      <TouchableOpacity
                        key={b.id}
                        onPress={() => {
                          const chk = state.checkins.find(
                            (c) => c.bookingId === b.id || c.id === b.id
                          );
                          setWbRoom(b.roomNumber);
                          setWbGuestName(b.guestName);
                          setWbBookingId(b.id);
                          setWbCheckInId(chk?.id || '');
                        }}
                        style={[styles.roomChip, sel && styles.roomChipSelected]}
                      >
                        <Text style={[styles.roomChipNum, sel && { color: COLORS.espresso }]}>
                          Rm {b.roomNumber}
                        </Text>
                        <Text style={[styles.roomChipSub, sel && { color: COLORS.espresso }]}>
                          {b.guestName}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>
            )}

            <View style={styles.twoCol}>
              <View style={{ flex: 0.9 }}>
                <Text style={styles.inputLabel}>Room No. *</Text>
                <TextInput
                  value={wbRoom}
                  onChangeText={setWbRoom}
                  placeholder="101"
                  style={styles.input}
                />
              </View>
              <View style={{ flex: 1.4 }}>
                <Text style={styles.inputLabel}>Guest Name</Text>
                <TextInput
                  value={wbGuestName}
                  onChangeText={setWbGuestName}
                  placeholder="In-House Guest"
                  style={styles.input}
                />
              </View>
            </View>

            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>Total Bottles</Text>
                <TextInput
                  value={wbTotalBottles}
                  onChangeText={setWbTotalBottles}
                  keyboardType="numeric"
                  placeholder="3"
                  style={styles.input}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>Free Bottles</Text>
                <TextInput
                  value={wbFreeBottles}
                  onChangeText={setWbFreeBottles}
                  keyboardType="numeric"
                  placeholder="1"
                  style={styles.input}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>Rate (₹)</Text>
                <TextInput
                  value={wbRate}
                  onChangeText={setWbRate}
                  keyboardType="numeric"
                  placeholder="20"
                  style={styles.input}
                />
              </View>
            </View>

            <View style={styles.waterCalcBanner}>
              <Text style={styles.waterCalcFormula}>
                {wbTotalN} Total − {wbFreeN} Free = {wbChargeableN} Chargeable × ₹{wbRateN}
              </Text>
              <Text style={styles.waterCalcTotal}>₹{formatMoney(wbTotalCharge)}</Text>
            </View>

            <TouchableOpacity
              onPress={() => handleSaveWaterBottles(false)}
              style={[styles.primaryActionBtn, { marginBottom: 14 }]}
            >
              <Text style={styles.primaryActionText}>+ Post Water Bottles to Room Folio</Text>
            </TouchableOpacity>

            <Text style={styles.cardTitle}>Recent Water Bottle Logs ({waterBottleLogs.length})</Text>
            {waterBottleLogs.filter((w) =>
              matchesQuickDateFilter(w.date, dateFilter, fromDate, toDate)
            ).length === 0 ? (
              <Text style={styles.emptyText}>No water bottle logs for selected date filter.</Text>
            ) : (
              waterBottleLogs
                .filter((w) => matchesQuickDateFilter(w.date, dateFilter, fromDate, toDate))
                .map((w) => {
                  const free = Number(w.complimentaryCount ?? w.complimentaryQty ?? 0);
                  const chg = Number(w.extraChargeableCount ?? w.chargeableQty ?? w.quantity ?? 0);
                  const tot = Number(w.totalBottles ?? free + chg);
                  const rt = Number(w.unitPrice ?? w.ratePerBottle ?? billSettings.waterBottleRate);
                  const amt = Number(w.chargeAmount ?? w.totalAmount ?? w.totalCharge ?? w.amount ?? 0);
                  return (
                    <View key={w.id} style={styles.inhouseRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.inhouseGuest}>
                          Rm {w.roomNumber} — {w.guestName || 'Guest'}
                        </Text>
                        <Text style={styles.inhouseSub}>
                          Total {tot} • Free {free} • Chargeable {chg} × ₹{rt}
                        </Text>
                        <Text style={styles.inhouseSub}>
                          {w.date} {w.loggedBy ? `• By ${w.loggedBy}` : ''}
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.sumVal,
                          { color: amt > 0 ? COLORS.goldDark : COLORS.emerald },
                        ]}
                      >
                        {amt > 0 ? `₹${formatMoney(amt)}` : 'Complimentary'}
                      </Text>
                    </View>
                  );
                })
            )}
          </View>
        )}

        {/* Extra Services / Guest Services Catalog */}
        {subMode === 'services' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              Extra Services / Categories ({serviceCatalog.length})
            </Text>
            <Text style={{ fontSize: 12, color: COLORS.textSecondary, marginBottom: 10 }}>
              Add extra service categories here — they appear automatically in Advance Booking &
              Guest Check-In.
            </Text>
            <View style={styles.twoCol}>
              <View style={{ flex: 1.5 }}>
                <Text style={styles.inputLabel}>Service / Category Name *</Text>
                <TextInput
                  value={newSrvName}
                  onChangeText={setNewSrvName}
                  placeholder="e.g. Airport Pickup, Decoration"
                  placeholderTextColor={COLORS.textMuted}
                  style={styles.input}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>Charge (₹) *</Text>
                <TextInput
                  value={newSrvPrice}
                  onChangeText={setNewSrvPrice}
                  keyboardType="numeric"
                  placeholder="300"
                  style={styles.input}
                />
              </View>
            </View>
            <TouchableOpacity
              onPress={async () => {
                if (!newSrvName.trim()) {
                  Alert.alert('Validation', 'Please enter service name');
                  return;
                }
                await addExtraServiceCatalogItem(newSrvName, Number(newSrvPrice) || 0);
                setNewSrvName('');
                Alert.alert('Added', 'Extra service category added to Advance Booking & Check-In!');
              }}
              style={[styles.primaryActionBtn, { marginBottom: 14 }]}
            >
              <Text style={styles.primaryActionText}>+ Add Extra Service Category</Text>
            </TouchableOpacity>

            {serviceCatalog.length === 0 ? (
              <Text style={styles.emptyText}>No extra services added yet.</Text>
            ) : (
              serviceCatalog.map((srv) => (
                <View key={srv.id} style={styles.inhouseRow}>
                  <Text style={styles.inhouseGuest}>{srv.serviceName}</Text>
                  <Text style={[styles.sumVal, { color: COLORS.emerald }]}>
                    ₹{servicePriceOf(srv).toLocaleString('en-IN')}
                  </Text>
                </View>
              ))
            )}
          </View>
        )}

        {/* Police Form-C Foreign Guest Register */}
        {subMode === 'cform' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              Foreign Guest Police Form-C Register ({foreignCheckins.length})
            </Text>
            {foreignCheckins.filter((c) =>
              matchesQuickDateFilter(c.checkInDate, dateFilter, fromDate, toDate)
            ).length === 0 ? (
              <Text style={styles.emptyText}>No foreign national Form-C entries recorded yet.</Text>
            ) : (
              foreignCheckins
                .filter((c) => matchesQuickDateFilter(c.checkInDate, dateFilter, fromDate, toDate))
                .map((c) => (
                  <View key={c.id} style={styles.inhouseRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.inhouseGuest}>
                        {c.guestName} ({c.nationality || 'Foreign'}) — Rm {c.roomNumber}
                      </Text>
                      <Text style={styles.inhouseSub}>
                        Passport: {c.cFormData?.passportNumber || 'N/A'} • Visa:{' '}
                        {c.cFormData?.visaNumber || 'N/A'}
                      </Text>
                      <Text style={styles.inhouseDue}>
                        Stay: {c.checkInDate} → {c.checkOutDate}
                      </Text>
                    </View>
                    <TouchableOpacity
                      onPress={() => handlePrintGrc(null, c)}
                      style={styles.grcBtn}
                    >
                      <Printer size={12} color={COLORS.espresso} />
                      <Text style={styles.grcBtnText}>GRC</Text>
                    </TouchableOpacity>
                  </View>
                ))
            )}
          </View>
        )}

        {/* Guest Profiles Directory (Deduplicated from Bookings & Check-Ins) */}
        {subMode === 'guests' && (() => {
          const guestMap = new Map<
            string,
            {
              name: string;
              mobile: string;
              email: string;
              address: string;
              companyName: string;
              gstNumber: string;
              stays: number;
              totalSpend: number;
              lastRoom: string;
              lastDate: string;
            }
          >();
          state.bookings.forEach((b) => {
            const cleanMob = String(b.mobile || '').replace(/\D/g, '').slice(-10);
            const key = cleanMob || String(b.guestName || 'Guest').trim().toLowerCase();
            if (!key) return;
            const prev = guestMap.get(key);
            const spend = Number(b.totalPayable ?? b.bookingAmount ?? 0) || 0;
            if (prev) {
              prev.stays += 1;
              prev.totalSpend += spend;
              if ((b.checkInDate || '') >= prev.lastDate) {
                prev.lastDate = b.checkInDate || prev.lastDate;
                prev.lastRoom = b.roomNumber || prev.lastRoom;
              }
            } else {
              guestMap.set(key, {
                name: String(b.guestName || b.customerName || 'Guest'),
                mobile: String(b.mobile || ''),
                email: String(b.email || ''),
                address: String(b.address || ''),
                companyName: String(b.companyName || ''),
                gstNumber: String(b.gstNumber || ''),
                stays: 1,
                totalSpend: spend,
                lastRoom: String(b.roomNumber || ''),
                lastDate: String(b.checkInDate || ''),
              });
            }
          });
          const q = searchQuery.trim().toLowerCase();
          const guestList = Array.from(guestMap.values()).filter((g) =>
            !q
              ? true
              : `${g.name} ${g.mobile} ${g.email} ${g.companyName} ${g.gstNumber}`
                  .toLowerCase()
                  .includes(q)
          );
          return (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Guest Profiles Directory ({guestList.length})</Text>
              {guestList.length === 0 ? (
                <Text style={styles.emptyText}>No matching guest profiles found.</Text>
              ) : (
                guestList.slice(0, 60).map((g, idx) => (
                  <View key={`${g.mobile || g.name}-${idx}`} style={styles.inhouseRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.inhouseGuest}>{g.name}</Text>
                      <Text style={styles.inhouseSub}>
                        {g.mobile || 'No Phone'} {g.email ? `• ${g.email}` : ''}
                      </Text>
                      <Text style={styles.inhouseDue}>
                        {g.stays} Stay(s) • Total ₹{g.totalSpend.toLocaleString('en-IN')} • Last Rm{' '}
                        {g.lastRoom || '-'}
                      </Text>
                      {g.companyName ? (
                        <Text style={styles.inhouseSub}>
                          B2B: {g.companyName} {g.gstNumber ? `(${g.gstNumber})` : ''}
                        </Text>
                      ) : null}
                    </View>
                    <View style={{ gap: 6 }}>
                      {g.mobile ? (
                        <TouchableOpacity
                          onPress={() =>
                            openWhatsAppSafe(
                              g.mobile,
                              `Namaste ${g.name}, greetings from ${hotelProfile?.name || 'DirectStay Hotel'}!`
                            )
                          }
                          style={[styles.grcBtn, { backgroundColor: '#DCFCE7', borderColor: '#86EFAC' }]}
                        >
                          <Text style={[styles.grcBtnText, { color: '#15803D' }]}>WhatsApp</Text>
                        </TouchableOpacity>
                      ) : null}
                      <TouchableOpacity
                        onPress={() => {
                          setGuestName(g.name);
                          setMobile(g.mobile);
                          setEmail(g.email);
                          setAddress(g.address);
                          setCompanyName(g.companyName);
                          setGstNumber(g.gstNumber);
                          setSubMode('advance');
                        }}
                        style={styles.grcBtn}
                      >
                        <Text style={styles.grcBtnText}>Book Again</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))
              )}
            </View>
          );
        })()}

        {/* Group, Corporate & Event / Banquet Bookings */}
        {subMode === 'groups' && (() => {
          const resolveSpecialKind = (b: Booking): 'group' | 'event' | 'corporate' | null => {
            const bt = String(b.bookingCategory || b.bookingType || '').toLowerCase();
            const src = String(b.bookingSource || '').toLowerCase();
            const isMulti =
              (Array.isArray(b.roomNumbers) && b.roomNumbers.length > 1) ||
              String(b.roomNumber || '').includes(',');
            if (bt.includes('event') || bt.includes('banquet') || Boolean(b.eventVenueName) || src.includes('event') || src.includes('banquet')) {
              return 'event';
            }
            if (bt.includes('group') || Boolean(b.groupName) || isMulti || src.includes('group') || String(b.id || '').startsWith('GRP-')) {
              return 'group';
            }
            if (bt.includes('corp') || Boolean(b.companyName || b.gstNumber) || src.includes('corporate')) {
              return 'corporate';
            }
            return null;
          };

          const allSpecial = stayRecords.filter((b) => {
            const kind = resolveSpecialKind(b);
            if (!kind) return false;
            if (!matchesQuickDateFilter(b.checkInDate, dateFilter, fromDate, toDate)) return false;
            if (searchQuery.trim()) {
              return `${b.guestName} ${b.companyName || ''} ${b.groupName || ''} ${b.eventVenueName || ''} ${b.roomNumber} ${b.mobile}`
                .toLowerCase()
                .includes(searchQuery.toLowerCase());
            }
            return true;
          });
          const groupBookings = allSpecial.filter((b) =>
            groupSegment === 'all' ? true : resolveSpecialKind(b) === groupSegment
          );
          const gCounts = {
            all: allSpecial.length,
            group: allSpecial.filter((b) => resolveSpecialKind(b) === 'group').length,
            event: allSpecial.filter((b) => resolveSpecialKind(b) === 'event').length,
            corporate: allSpecial.filter((b) => resolveSpecialKind(b) === 'corporate').length,
          };

          return (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>
                Group, Corporate &amp; Event Bookings ({groupBookings.length})
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {(
                    [
                      { id: 'all', label: `All (${gCounts.all})` },
                      { id: 'group', label: `Group (${gCounts.group})` },
                      { id: 'event', label: `Event / Banquet (${gCounts.event})` },
                      { id: 'corporate', label: `Corporate (${gCounts.corporate})` },
                    ] as const
                  ).map((seg) => {
                    const active = groupSegment === seg.id;
                    return (
                      <TouchableOpacity
                        key={seg.id}
                        onPress={() => setGroupSegment(seg.id)}
                        style={[
                          styles.bulkToggleBtn,
                          active && { backgroundColor: COLORS.activePillBg, borderColor: COLORS.activePillBorder },
                        ]}
                      >
                        <Text style={[styles.bulkToggleText, active && { color: COLORS.activePillText, fontWeight: '800' }]}>
                          {seg.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>
              <TouchableOpacity
                onPress={() => {
                  handleSelectBookingCategory('group');
                  setSubMode('checkin');
                }}
                style={[styles.primaryActionBtn, { marginBottom: 10 }]}
              >
                <Text style={styles.primaryActionText}>+ New Group / Event / Corporate Booking</Text>
              </TouchableOpacity>
              {groupBookings.length === 0 ? (
                <Text style={styles.emptyText}>
                  No group, corporate, or event bookings match this filter.
                </Text>
              ) : (
                groupBookings.map((b) => {
                  const kind = resolveSpecialKind(b) || 'group';
                  const badgeTxt = kind === 'event' ? 'Event / Banquet' : kind === 'corporate' ? 'Corporate' : 'Group';
                  const tot = Number(b.totalPayable ?? b.bookingAmount ?? 0);
                  const pd = Number(b.amountPaid ?? b.advanceAmount ?? 0);
                  const due = Math.max(0, r2(tot - pd));
                  return (
                    <View key={b.id} style={styles.stayCard}>
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                          <Text style={styles.inhouseGuest}>
                            {b.groupName || b.eventVenueName || b.companyName || b.guestName} ({b.status})
                          </Text>
                          <View style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6, backgroundColor: kind === 'event' ? COLORS.indigoSoft : COLORS.cream }}>
                            <Text style={{ fontSize: 10, fontWeight: '800', color: kind === 'event' ? COLORS.indigo : COLORS.goldDark }}>
                              {badgeTxt}
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.inhouseSub}>
                          Guest: {b.guestName} • Rooms: {Array.isArray(b.roomNumbers) && b.roomNumbers.length > 0 ? b.roomNumbers.join(', ') : b.roomNumber} •{' '}
                          {formatDdmmyyyy(b.checkInDate)} → {formatDdmmyyyy(b.checkOutDate)}
                        </Text>
                        <Text style={styles.inhouseDue}>
                          Total ₹{formatMoney(tot)} • Paid ₹{formatMoney(pd)} • Due ₹{formatMoney(due)}
                        </Text>
                      </View>
                      <View style={styles.stayCardActions}>
                        {!b.isCheckedIn && !b.isCompleted && b.status !== 'Cancelled' ? (
                          <TouchableOpacity
                            onPress={() => loadAdvanceBookingIntoCheckIn(b)}
                            style={[styles.checkoutBtn, { backgroundColor: COLORS.emeraldSoft, borderWidth: 1, borderColor: COLORS.emeraldBorder }]}
                          >
                            <Text style={[styles.checkoutBtnText, { color: COLORS.emerald }]}>Check-In</Text>
                          </TouchableOpacity>
                        ) : null}
                        {b.isCheckedIn && !b.isCompleted ? (
                          <TouchableOpacity
                            onPress={() => openCheckoutModal(b)}
                            style={styles.checkoutBtn}
                          >
                            <Text style={styles.checkoutBtnText}>Check-Out</Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    </View>
                  );
                })
              )}
            </View>
          );
        })()}

        {/* Guest Self-Service & Digital Pre-Arrival QR Link */}
        {subMode === 'selfservice' && (() => {
          const selfServiceUrl = `https://directstay.online/self-checkin/${encodeURIComponent(
            hotelProfile?.id || 'hotel'
          )}`;
          // Bookings guests made themselves (hotel website / booking engine / self check-in link)
          const isSelfBooked = (b: Booking) =>
            /website|booking engine|self|online direct|direct website/i.test(
              String(b.bookingSource || (b as any).source || '')
            );
          const selfBookings = state.bookings
            .filter((b) => isSelfBooked(b))
            .filter((b) => matchesQuickDateFilter(b.checkInDate || b.bookingDate, dateFilter, fromDate, toDate))
            .filter((b) =>
              !searchQuery.trim() ||
              `${b.guestName} ${b.mobile || ''} ${b.roomNumber || ''} ${b.id}`.toLowerCase().includes(searchQuery.trim().toLowerCase())
            )
            .sort((a, b) =>
              String(b.bookingDate || b.checkInDate || '').localeCompare(String(a.bookingDate || a.checkInDate || ''))
            );
          return (
            <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Self Bookings ({selfBookings.length})</Text>
              <Text style={[styles.inhouseSub, { marginBottom: 6 }]}>
                Bookings guests made themselves on your website / booking link.
              </Text>
              {selfBookings.length === 0 ? (
                <Text style={styles.emptyText}>No self bookings yet.</Text>
              ) : (
                selfBookings.map((b) => {
                  const st = String(b.status || '');
                  const done = b.isCompleted || /checked.?out/i.test(st);
                  const inHouse = !done && (b.isCheckedIn || /checked.?in/i.test(st));
                  const cancelled = /cancel|no.?show/i.test(st);
                  const pillColor = cancelled ? COLORS.rose : done ? COLORS.textSecondary : inHouse ? COLORS.emerald : /pending/i.test(st) ? COLORS.amber : COLORS.goldDark;
                  return (
                    <View key={`self-${b.id}`} style={styles.stayCard}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <Text style={styles.inhouseGuest}>
                          {b.guestName || b.customerName || 'Guest'} · Rm {b.roomNumber || '-'}
                        </Text>
                        <Text style={{ fontSize: 10.5, fontWeight: '800', color: pillColor }}>
                          {done ? 'Checked out' : inHouse ? 'In-house' : st || 'Pending'}
                        </Text>
                      </View>
                      <Text style={styles.inhouseSub}>
                        {formatDdmmyyyy(b.checkInDate)} → {formatDdmmyyyy(b.checkOutDate)}
                        {b.mobile ? ` • ${b.mobile}` : ''} • {b.bookingSource || 'Website'}
                      </Text>
                      <Text style={styles.inhouseDue}>
                        Total: ₹{formatMoney(Number(b.totalPayable || b.bookingAmount || 0))} | Paid: ₹
                        {formatMoney(Number(b.amountPaid || b.advanceAmount || 0))}
                      </Text>
                      {!done && !inHouse && !cancelled ? (
                        <View style={styles.stayCardActions}>
                          <TouchableOpacity
                            onPress={() => {
                              loadAdvanceBookingIntoCheckIn(b);
                              setLinkedBookingId('');
                              setEditingReservationId(b.id);
                              setFormStep(1);
                            }}
                            style={styles.grcBtn}
                          >
                            <Edit3 size={12} color={COLORS.espresso} />
                            <Text style={styles.grcBtnText}>Edit</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={() => {
                              setEditingReservationId('');
                              loadAdvanceBookingIntoCheckIn(b);
                            }}
                            style={[styles.checkoutBtn, { backgroundColor: COLORS.emeraldSoft, borderWidth: 1, borderColor: COLORS.emeraldBorder }]}
                          >
                            <Text style={[styles.checkoutBtnText, { color: COLORS.emerald }]}>Check-In</Text>
                          </TouchableOpacity>
                        </View>
                      ) : null}
                    </View>
                  );
                })
              )}
            </View>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Guest Self-Service &amp; Digital Pre-Arrival</Text>
              <Text style={styles.inhouseSub}>
                Share this link with incoming guests so they can submit ID details &amp; pre-arrival
                preferences before reaching the front desk.
              </Text>
              <View
                style={{
                  backgroundColor: '#FAF7F0',
                  borderWidth: 1,
                  borderColor: '#E5DAC3',
                  borderRadius: 10,
                  padding: 10,
                  marginVertical: 10,
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: COLORS.espresso }}>
                  {selfServiceUrl}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() =>
                  openWhatsAppSafe(
                    hotelProfile?.phoneNumber || hotelProfile?.phone,
                    `Complete your fast Digital Check-In at ${hotelProfile?.name || 'our hotel'}: ${selfServiceUrl}`
                  )
                }
                style={[styles.primaryActionBtn, { backgroundColor: COLORS.emeraldSoft, borderColor: COLORS.emeraldBorder }]}
              >
                <Text style={[styles.primaryActionText, { color: COLORS.emerald }]}>
                  Send Self-Check-In Link via WhatsApp
                </Text>
              </TouchableOpacity>
            </View>
            </>
          );
        })()}

        {/* Due-Out Today & No-Show / Cancelled Register */}
        {subMode === 'noshow' && (() => {
          const dueOutList = activeInHouseList.filter((b) => b.checkOutDate <= todayStr);
          const noShowList = state.bookings.filter(
            (b) => b.status === 'Cancelled' || b.status === 'No Show'
          );
          return (
            <>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Due-Out Today ({dueOutList.length})</Text>
                {dueOutList.length === 0 ? (
                  <Text style={styles.emptyText}>No rooms due for checkout today.</Text>
                ) : (
                  dueOutList.map((b) => (
                    <View key={b.id} style={styles.inhouseRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.inhouseGuest}>
                          Rm {b.roomNumber} — {b.guestName}
                        </Text>
                        <Text style={styles.inhouseSub}>
                          Check-Out: {b.checkOutDate} • Mobile: {b.mobile}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => openCheckoutModal(b)}
                        style={styles.grcBtn}
                      >
                        <Text style={styles.grcBtnText}>Checkout</Text>
                      </TouchableOpacity>
                    </View>
                  ))
                )}
              </View>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>
                  No-Show &amp; Cancelled Bookings ({noShowList.length})
                </Text>
                {noShowList.length === 0 ? (
                  <Text style={styles.emptyText}>Zero no-shows or cancellations recorded.</Text>
                ) : (
                  noShowList.map((b) => (
                    <View key={b.id} style={styles.inhouseRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.inhouseGuest}>
                          {b.guestName} • Rm {b.roomNumber}
                        </Text>
                        <Text style={styles.inhouseSub}>
                          {b.checkInDate} → {b.checkOutDate} • {b.status}
                        </Text>
                      </View>
                      <Text style={styles.inhouseDue}>
                        ₹{Number(b.totalPayable ?? b.bookingAmount ?? 0).toLocaleString('en-IN')}
                      </Text>
                    </View>
                  ))
                )}
              </View>
            </>
          );
        })()}
      </ScrollView>
      )}

      {/* Water Bottle Calculation Modal (Quick Launch from In-House Card) */}
      <Modal visible={waterModalOpen} onRequestClose={() => setWaterModalOpen(false)} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <Text style={[styles.cardTitle, { marginBottom: 0 }]}>
                Water Bottle Calculator — Rm {wbRoom}
              </Text>
              <TouchableOpacity onPress={() => setWaterModalOpen(false)}>
                <X size={20} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>
            {wbGuestName ? (
              <Text style={{ fontSize: 12, color: COLORS.textSecondary, marginBottom: 10 }}>
                Guest: {wbGuestName}
              </Text>
            ) : null}

            <View style={styles.twoCol}>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>Total Bottles</Text>
                <TextInput
                  value={wbTotalBottles}
                  onChangeText={setWbTotalBottles}
                  keyboardType="numeric"
                  style={styles.input}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>Free Bottles</Text>
                <TextInput
                  value={wbFreeBottles}
                  onChangeText={setWbFreeBottles}
                  keyboardType="numeric"
                  style={styles.input}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.inputLabel}>Rate (₹)</Text>
                <TextInput
                  value={wbRate}
                  onChangeText={setWbRate}
                  keyboardType="numeric"
                  style={styles.input}
                />
              </View>
            </View>

            <View style={styles.waterCalcBanner}>
              <Text style={styles.waterCalcFormula}>
                {wbTotalN} Total − {wbFreeN} Free = {wbChargeableN} Chargeable × ₹{wbRateN}
              </Text>
              <Text style={styles.waterCalcTotal}>₹{formatMoney(wbTotalCharge)}</Text>
            </View>

            <View style={styles.twoCol}>
              <TouchableOpacity
                onPress={() => setWaterModalOpen(false)}
                style={styles.cancelModalBtn}
              >
                <Text style={styles.cancelModalText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => handleSaveWaterBottles(true)}
                style={[styles.primaryActionBtn, { flex: 1.5 }]}
              >
                <Text style={styles.primaryActionText}>Save to Room Folio</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Room Transfer Modal */}
      <Modal visible={Boolean(transferTarget)} onRequestClose={() => setTransferTarget(null)} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            {transferTarget && (
              <>
                <Text style={styles.cardTitle}>
                  Room Transfer — {transferTarget.guestName} (From Rm {transferTarget.roomNumber})
                </Text>
                <Text style={styles.inputLabel}>Select New Available Room</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ marginBottom: 12 }}
                >
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    {state.rooms
                      .filter(
                        (r) =>
                          (r.status === 'Available' || r.status === 'Clean') &&
                          r.number !== transferTarget.roomNumber
                      )
                      .map((r) => {
                        const sel = transferRoomNo === r.number;
                        return (
                          <TouchableOpacity
                            key={r.id}
                            onPress={() => setTransferRoomNo(r.number)}
                            style={[styles.roomChip, sel && styles.roomChipSelected]}
                          >
                            <Text style={[styles.roomChipNum, sel && { color: COLORS.espresso }]}>
                              Rm {r.number}
                            </Text>
                            <Text style={[styles.roomChipSub, sel && { color: COLORS.espresso }]}>
                              ₹{r.rate}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                  </View>
                </ScrollView>
                <View style={styles.twoCol}>
                  <TouchableOpacity
                    onPress={() => setTransferTarget(null)}
                    style={styles.cancelModalBtn}
                  >
                    <Text style={styles.cancelModalText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={async () => {
                      if (!transferRoomNo) {
                        toast.error('Choose an available destination room.', 'Select Room');
                        return;
                      }
                      const res = await transferGuestRoom(transferTarget.id, transferRoomNo);
                      if (!res.ok) {
                        toast.error(res.error || 'Could not transfer room.', 'Transfer Failed');
                      } else {
                        toast.success(
                          `${transferTarget.guestName} moved to Room ${transferRoomNo}.`,
                          'Room Transferred'
                        );
                        setTransferTarget(null);
                      }
                    }}
                    style={[styles.primaryActionBtn, { flex: 1.5 }]}
                  >
                    <Text style={styles.primaryActionText}>Confirm Transfer</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>

      <StayTariffSheet target={stayTariffTarget} onClose={() => setStayTariffTarget(null)} />

      {/* Extend Stay Modal (with Calendar Picker) */}
      <Modal visible={Boolean(extendTarget)} onRequestClose={() => setExtendTarget(null)} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            {extendTarget && (
              <>
                <Text style={styles.cardTitle}>
                  Extend Stay — {extendTarget.guestName} (Rm {extendTarget.roomNumber})
                </Text>
                <Text style={styles.inputLabel}>
                  Current Checkout: {formatDdmmyyyy(extendTarget.checkOutDate)} → New Checkout Date
                </Text>
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => setDatePickerTarget('extend')}
                  style={[styles.input, { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}
                >
                  <Text style={{ fontSize: 13.5, fontWeight: '700', color: COLORS.textPrimary }}>
                    {formatDdmmyyyy(extendOutDate)}
                  </Text>
                  <Calendar size={15} color={COLORS.goldDark} />
                </TouchableOpacity>
                <View style={styles.twoCol}>
                  <TouchableOpacity
                    onPress={() => setExtendTarget(null)}
                    style={styles.cancelModalBtn}
                  >
                    <Text style={styles.cancelModalText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={async () => {
                      const res = await extendGuestStay(extendTarget.id, extendOutDate.trim());
                      if (!res.ok) {
                        toast.error(res.error || 'Check checkout date.', 'Extend Failed');
                      } else {
                        toast.success(
                          `Checkout extended to ${formatDdmmyyyy(extendOutDate.trim())} & synced live.`,
                          'Stay Extended'
                        );
                        setExtendTarget(null);
                      }
                    }}
                    style={[styles.primaryActionBtn, { flex: 1.5 }]}
                  >
                    <Text style={styles.primaryActionText}>Save Extension</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>

      {/* Cancel / No-Show In-App Confirmation Modal (Works on Web & Android) */}
      <Modal visible={Boolean(statusConfirmTarget)} onRequestClose={() => setStatusConfirmTarget(null)} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            {statusConfirmTarget ? (
              <>
                <Text style={styles.cardTitle}>Update Reservation Status</Text>
                <Text style={{ fontSize: 12.5, color: COLORS.textSecondary, marginBottom: 14 }}>
                  Choose status for {statusConfirmTarget.guestName} (Room {statusConfirmTarget.roomNumber}):
                </Text>
                <View style={{ gap: 8 }}>
                  <TouchableOpacity
                    onPress={async () => {
                      const t = statusConfirmTarget;
                      setStatusConfirmTarget(null);
                      const res = await cancelOrNoShowBooking(t.id, 'No Show');
                      if (res.ok) toast.warning(`${t.guestName} marked as No-Show.`, 'No-Show Updated');
                      else toast.error(res.error || 'Failed to update status.');
                    }}
                    style={[styles.primaryActionBtn, { backgroundColor: COLORS.amberSoft, borderColor: COLORS.gold }]}
                  >
                    <Text style={[styles.primaryActionText, { color: COLORS.goldDark }]}>Mark as No-Show</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={async () => {
                      const t = statusConfirmTarget;
                      setStatusConfirmTarget(null);
                      const res = await cancelOrNoShowBooking(t.id, 'Cancelled');
                      if (res.ok) toast.success(`${t.guestName} booking cancelled.`, 'Booking Cancelled');
                      else toast.error(res.error || 'Failed to cancel booking.');
                    }}
                    style={[styles.primaryActionBtn, { backgroundColor: COLORS.roseSoft, borderColor: COLORS.roseBorder }]}
                  >
                    <Text style={[styles.primaryActionText, { color: COLORS.rose }]}>Cancel Reservation</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setStatusConfirmTarget(null)}
                    style={styles.cancelModalBtn}
                  >
                    <Text style={styles.cancelModalText}>Keep Reservation</Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* Undo Checkout Confirmation Modal */}
      <Modal visible={Boolean(undoConfirmTarget)} onRequestClose={() => setUndoConfirmTarget(null)} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            {undoConfirmTarget ? (
              <>
                <Text style={styles.cardTitle}>Undo Check-Out?</Text>
                <Text style={{ fontSize: 12.5, color: COLORS.textSecondary, marginBottom: 14, lineHeight: 19 }}>
                  Reopen {undoConfirmTarget.guestName} (Room {undoConfirmTarget.roomNumber}) back to In-House?
                  {undoConfirmTarget.invoiceNumber ? ` Invoice ${undoConfirmTarget.invoiceNumber} will be reversed via Credit Note.` : ''}
                </Text>
                <View style={styles.twoCol}>
                  <TouchableOpacity
                    onPress={() => setUndoConfirmTarget(null)}
                    style={styles.cancelModalBtn}
                  >
                    <Text style={styles.cancelModalText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    disabled={undoBusy}
                    onPress={async () => {
                      const t = undoConfirmTarget;
                      setUndoBusy(true);
                      const res = await undoCheckout(t.id, 'Undo checkout from mobile app');
                      setUndoBusy(false);
                      setUndoConfirmTarget(null);
                      if (res.ok) {
                        toast.success(
                          `${t.guestName} restored to In-House & Room ${t.roomNumber} marked Occupied!`,
                          'Checkout Undone'
                        );
                      } else {
                        toast.error(res.error || 'Could not undo checkout.', 'Undo Failed');
                      }
                    }}
                    style={[styles.primaryActionBtn, { flex: 1.5 }]}
                  >
                    <Text style={styles.primaryActionText}>
                      {undoBusy ? 'Reversing...' : 'Confirm Undo Checkout'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : null}
          </View>
        </View>
      </Modal>

      {/* Edit Check-Out: full /admin-parity form */}
      <EditCheckoutSheet
        target={editCoTarget}
        defaultGstRate={billSettings.roomGstRate}
        onClose={() => setEditCoTarget(null)}
        onSave={async (payload) => {
          const res = await reviseCheckoutFull(payload);
          if (res.ok) {
            setEditCoTarget(null);
            toast.success(`Check-Out revised for ${payload.guestName || 'guest'}.`, 'Check-Out Updated');
          }
          return res;
        }}
      />

      {/* Website-Parity Checkout Clearance Modal (Hybrid Split Payment + Separate Food Bill!) */}
      <CheckoutClearanceModal
        visible={Boolean(checkoutTarget)}
        booking={checkoutTarget}
        checkin={
          checkoutTarget
            ? state.checkins.find(
                (c) => c.bookingId === checkoutTarget.id || c.id === checkoutTarget.id
              )
            : undefined
        }
        existingPrimaryInv={
          checkoutTarget
            ? state.invoices.find(
                (i) => i.bookingId === checkoutTarget.id && !i.isSeparateInvoice
              )
            : undefined
        }
        posOrders={
          checkoutTarget
            ? excludeSettledFoodOrders(
                state.posOrders,
                state.invoices,
                [
                  checkoutTarget.id,
                  state.checkins.find((c) => c.bookingId === checkoutTarget.id || c.id === checkoutTarget.id)?.id,
                ],
                String(checkoutTarget.roomNumber || '').split(',').map((s) => s.trim())
              )
            : state.posOrders
        }
        laundryOrders={state.laundryOrders}
        waterBottles={state.waterBottles}
        rooms={state.rooms}
        billSettings={billSettings}
        hotel={hotelProfile}
        onClose={() => setCheckoutTarget(null)}
        onConfirmCheckout={async (payload) => {
          const target = checkoutTarget;
          if (target) {
            const pendingFood = pendingSeparateFoodBills(state.invoices, [
              target.id,
              state.checkins.find((c) => c.bookingId === target.id || c.id === target.id)?.id,
            ]);
            if (pendingFood.due > 0) {
              const goOn = await new Promise<boolean>((resolve) =>
                Alert.alert(
                  'Food bill not paid',
                  `Separate Food Bill ${pendingFood.numbers.join(', ')} still has ₹${pendingFood.due.toLocaleString('en-IN')} to collect. It is not in this check-out total.\n\nCollect it first from Invoices → Record Payment.`,
                  [
                    { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
                    { text: 'Guest will pay later', onPress: () => resolve(true) },
                  ],
                  { cancelable: true, onDismiss: () => resolve(false) }
                )
              );
              if (!goOn) return;
            }
          }
          const res = await performCheckout(payload);
          if (res.ok) {
            setCheckoutTarget(null);
            const invLabel = [
              res.invoice?.invoiceNumber ? `Room: ${res.invoice.invoiceNumber}` : '',
              res.foodInvoice?.invoiceNumber ? `Food: ${res.foodInvoice.invoiceNumber}` : '',
            ]
              .filter(Boolean)
              .join(' · ');
            toast.success(
              `${target?.guestName || 'Guest'} checked out! ${invLabel || 'Invoice finalized'}. Room ${target?.roomNumber || ''} marked Dirty.`,
              payload.splitRoomAndFood ? 'Split Room & Food Checkout Done' : 'Checkout Completed'
            );
          } else {
            toast.error(res.error || 'Could not complete checkout on server.', 'Checkout Failed');
          }
        }}
      />

      {/* Interactive Calendar Date Picker (Check-In / Check-Out / Extend Stay) */}
      <SingleDateCalendarModal
        visible={Boolean(datePickerTarget)}
        title={
          datePickerTarget === 'checkin'
            ? 'Select Check-In Date (IST)'
            : datePickerTarget === 'extend'
            ? 'Select New Check-Out Date'
            : 'Select Check-Out Date (IST)'
        }
        value={
          datePickerTarget === 'checkin'
            ? checkInDate
            : datePickerTarget === 'extend'
            ? extendOutDate
            : checkOutDate
        }
        minDate={
          datePickerTarget === 'checkout'
            ? checkInDate
            : datePickerTarget === 'extend'
            ? extendTarget?.checkOutDate
            : undefined
        }
        onClose={() => setDatePickerTarget(null)}
        onSelectDate={(ymd) => {
          if (datePickerTarget === 'checkin') {
            setCheckInDate(ymd);
            if (!checkOutDate || checkOutDate < ymd) {
              setCheckOutDate(addDaysIst(ymd, 1));
            }
            if (ymd > todayStr && !linkedBookingId) {
              toast.info(
                `Future arrival ${formatDdmmyyyy(ymd)} selected — form switched to Advance Booking Mode.`,
                'Advance Booking Mode'
              );
            }
          } else if (datePickerTarget === 'checkout') {
            setCheckOutDate(ymd);
          } else if (datePickerTarget === 'extend') {
            setExtendOutDate(ymd);
          }
        }}
      />

      {/* Interactive 12-Hour Clock Time Picker (Arrival / Departure) */}
      <TimeClockModal
        visible={Boolean(timePickerTarget)}
        title={timePickerTarget === 'arrival' ? 'Select Arrival Time' : 'Select Departure Time'}
        clock={timePickerTarget === 'arrival' ? arrivalClock : departureClock}
        meridiem={timePickerTarget === 'arrival' ? arrivalMeridiem : departureMeridiem}
        onClose={() => setTimePickerTarget(null)}
        onConfirm={(clk, mer) => {
          if (timePickerTarget === 'arrival') {
            setArrivalClock(clk);
            setArrivalMeridiem(mer);
          } else if (timePickerTarget === 'departure') {
            setDepartureClock(clk);
            setDepartureMeridiem(mer);
          }
        }}
      />

      {/* Settle Now Bottom Sheet (Connected to POST /api/payments/record) */}
      <SettlePaymentSheet
        visible={Boolean(settleTarget)}
        bookingId={settleTarget?.bookingId || ''}
        guestName={settleTarget?.guestName || ''}
        guestMobile={settleTarget?.guestMobile}
        roomNumber={settleTarget?.roomNumber}
        balanceDue={settleTarget?.balanceDue || 0}
        hotelName={hotelProfile?.name}
        onSubmit={async (payIn) => {
          const res = await recordStayPayment(payIn);
          if (res.ok) {
            toast.success(
              `Recorded ₹${formatMoney(payIn.amount)} via ${payIn.paymentMethod} for ${settleTarget?.guestName || 'Guest'}.`,
              'Payment Recorded'
            );
          } else {
            toast.error(res.error || 'Could not record payment.', 'Payment Failed');
          }
          return res;
        }}
        onClose={() => setSettleTarget(null)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  scroll: { padding: 12, paddingBottom: 32 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 15,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginBottom: 12,
  },
  prefillBox: {
    backgroundColor: '#FAF6EE',
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: '#EADBC0',
    marginBottom: 12,
  },
  prefillLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: COLORS.goldDark,
    marginBottom: 6,
  },
  prefillChip: {
    backgroundColor: '#FFFFFF',
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  prefillChipActive: {
    borderColor: COLORS.gold,
    backgroundColor: '#FFF9EB',
  },
  prefillChipTitle: { fontSize: 12, fontWeight: '800', color: COLORS.textPrimary },
  prefillChipSub: { fontSize: 10, color: COLORS.textSecondary, marginTop: 1 },
  gstSingleCheck: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 13,
    borderWidth: 1.5,
    borderColor: COLORS.border,
    backgroundColor: '#FAF8F5',
    marginBottom: 12,
  },
  gstSingleTitle: { fontSize: 12.5, fontWeight: '800', color: COLORS.textPrimary },
  gstSingleSub: { fontSize: 10.5, color: COLORS.textSecondary, marginTop: 2 },
  lockedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 11,
    borderRadius: 11,
    backgroundColor: COLORS.amberSoft,
    marginBottom: 12,
  },
  lockedText: { flex: 1, fontSize: 11, fontWeight: '700', color: COLORS.amber },
  inputLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.textSecondary,
    marginBottom: 5,
  },
  input: {
    minWidth: 0,
    height: 44,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#FCFAF6',
    paddingHorizontal: 12,
    paddingVertical: 0,
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.textPrimary,
    marginBottom: 10,
  },
  twoCol: { flexDirection: 'row', gap: 10 },
  cformToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    marginBottom: 6,
  },
  cformToggleText: { fontSize: 12, fontWeight: '700', color: COLORS.blue },
  cformBox: {
    backgroundColor: COLORS.blueSoft,
    borderRadius: 12,
    padding: 10,
    marginBottom: 10,
  },
  roomSelectHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
    gap: 8,
  },
  bulkToggleBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#F3EFE6',
    borderWidth: 1,
    borderColor: '#DFD4BE',
  },
  bulkToggleBtnActive: {
    backgroundColor: COLORS.gold,
    borderColor: COLORS.goldDark,
  },
  bulkToggleText: { fontSize: 10.5, fontWeight: '700', color: COLORS.textPrimary },
  roomChip: {
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: '#FCFAF6',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  roomChipSelected: {
    backgroundColor: COLORS.gold,
    borderColor: COLORS.goldDark,
  },
  roomChipNum: { fontSize: 12.5, fontWeight: '800', color: COLORS.textPrimary },
  roomChipSub: { fontSize: 10.5, color: COLORS.textSecondary, marginTop: 2 },
  servicesBox: {
    backgroundColor: '#F0FDFA',
    borderWidth: 1,
    borderColor: '#99F6E4',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
  },
  servicesBoxHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  servicesBoxTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: '#0F766E',
    letterSpacing: 0.4,
  },
  manageServicesBtn: {
    backgroundColor: '#FFF',
    borderWidth: 1,
    borderColor: '#5EEAD4',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
  },
  servicePickRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#ECE6DA',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
    marginBottom: 6,
  },
  servicePickRowActive: {
    backgroundColor: '#ECFDF5',
    borderColor: '#10B981',
  },
  servicePickName: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.espresso,
    flex: 1,
  },
  summaryBox: {
    backgroundColor: '#FAF8F4',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#EAE2D3',
    gap: 6,
    marginTop: 4,
    marginBottom: 12,
  },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sumLabel: { fontSize: 12, color: COLORS.textSecondary, fontWeight: '600' },
  sumVal: { fontSize: 12.5, color: COLORS.textPrimary, fontWeight: '800' },
  sumTotalRow: {
    borderTopWidth: 1,
    borderTopColor: '#E5DEC9',
    paddingTop: 6,
    marginTop: 2,
  },
  sumTotalLabel: { fontSize: 13.5, fontWeight: '900', color: COLORS.espresso },
  sumTotalVal: { fontSize: 15, fontWeight: '900', color: COLORS.goldDark },
  primaryActionBtn: {
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: COLORS.gold,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: COLORS.goldDark,
  },
  primaryActionText: { fontSize: 13.5, fontWeight: '800', color: COLORS.espresso },
  emptyText: { fontSize: 12.5, color: COLORS.textMuted, paddingVertical: 12 },
  inhouseTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    gap: 8,
  },
  waterHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.blueSoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
  },
  waterHeaderBtnText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: COLORS.blue,
  },
  stayCard: {
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: '#F2EDE3',
    gap: 8,
  },
  stayCardActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 7,
  },
  grcBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FAF3E0',
    borderWidth: 1,
    borderColor: COLORS.gold,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
  },
  grcBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.espresso,
  },
  grcShareIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 9,
    backgroundColor: COLORS.indigoSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  waterMiniBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.blueSoft,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 9,
  },
  waterMiniBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.blue,
  },
  waterCalcBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
    gap: 8,
  },
  waterCalcFormula: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1E3A8A',
    flex: 1,
  },
  waterCalcTotal: {
    fontSize: 15,
    fontWeight: '900',
    color: COLORS.blue,
  },
  inhouseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    borderTopWidth: 1,
    borderTopColor: '#F2EDE3',
    gap: 8,
  },
  inhouseGuest: { fontSize: 13.5, fontWeight: '800', color: COLORS.textPrimary },
  inhouseSub: { fontSize: 11.5, color: COLORS.textSecondary, marginTop: 2 },
  inhouseDue: { fontSize: 11.5, fontWeight: '700', color: COLORS.goldDark, marginTop: 2 },
  checkoutBtn: {
    backgroundColor: COLORS.gold,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 9,
    flexShrink: 0,
  },
  checkoutBtnText: { fontSize: 12, fontWeight: '800', color: COLORS.espresso },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 11, 9, 0.65)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 18,
    paddingBottom: 28,
  },
  cancelModalBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelModalText: { fontSize: 13, fontWeight: '700', color: COLORS.textSecondary },
});
