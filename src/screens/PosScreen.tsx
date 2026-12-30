import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Modal,
  Alert,
  Share,
  Image,
} from 'react-native';
import { DateFilterBar, QuickDateFilter, matchesQuickDateFilter } from '../components/DateFilterBar';
import {
  UtensilsCrossed,
  ChefHat,
  Search,
  Plus,
  Minus,
  Trash2,
  Printer,
  Share2,
  RefreshCw,
  CheckCircle2,
  X,
  PauseCircle,
  PlayCircle,
  Edit3,
  Settings,
  QrCode,
  CalendarPlus,
  BarChart3,
  Grid,
  Ban,
  Receipt,
  ChevronDown,
  ChevronUp,
  BedDouble,
} from 'lucide-react-native';
import { usePms } from '../context/PmsContext';
import { COLORS } from '../theme/colors';
import { PosCategory, PosItem, PosOrder, PosTable } from '../types/pms';
import { SubTabStrip } from '../components/SubTabStrip';
import { toast } from '../utils/toast';
import { formatMoney as formatMoneyRaw, normalizeBillSettings, r2 } from '../utils/billCalculator';
const formatMoney = (n: number | undefined | null): string => `₹${formatMoneyRaw(Number(n) || 0)}`;
import {
  computeFoodAdvanceTotals,
  computePosBill,
  computePosDisplayTaxBreakdown,
  getConfiguredMenuUnitPrice,
  parseMenuPairText,
  resolveOrderItemName,
  resolveOrderItemPrice,
  resolveOrderItemQty,
  resolvePayStatus,
} from '../utils/posBilling';
import { foodAdvanceView } from '../utils/foodAdvance';
import { isQrOrderAwaitingResponse } from '../utils/qrOrderAlerts';
import { usePosQrOrderAlert } from '../utils/usePosQrOrderAlert';
import { PosDailySalesReport } from '../components/PosDailySalesReport';
import {
  addDaysIst,
  getTodayIst,
  isDateWithinRange,
  normalizeDateYmd,
} from '../utils/reportingDates';
import {
  renderDigitalMenuQrStandeeHtml,
  renderPosFoodInvoiceHtml,
  renderPosKotThermalHtml,
} from '../utils/posPrintTemplates';
import { mobilePrint } from '../utils/mobilePrint';
import { openWhatsAppSafe } from '../utils/iosPlatformHelpers';
import type { PosRoomServiceTarget } from './DashboardScreen';

export type PosSubTab =
  | 'terminal'
  | 'advance_booking'
  | 'kds'
  | 'orders_current'
  | 'orders_history'
  | 'tables'
  | 'catalog'
  | 'qr_menu'
  | 'reports'
  | 'daily_sales'
  | 'settings';

interface PosCartLine {
  lineId: string;
  item: PosItem;
  qty: number;
  variant?: string;
  addons?: string[];
  customUnitPrice?: number;
  notes?: string;
}

interface PosScreenProps {
  roomServiceTarget?: PosRoomServiceTarget;
  /** Opens a POS tab directly (from the More menu). */
  initialSubTab?: string;
  initialNavTick?: number;
}

const DEFAULT_TABLES: PosTable[] = [
  { id: 'TBL-DEF-1', tableNumber: 'T-01', floor: 'Main Hall', capacity: 4, status: 'Available', isActive: true },
  { id: 'TBL-DEF-2', tableNumber: 'T-02', floor: 'Main Hall', capacity: 4, status: 'Available', isActive: true },
  { id: 'TBL-DEF-3', tableNumber: 'T-03', floor: 'Main Hall', capacity: 2, status: 'Available', isActive: true },
  { id: 'TBL-DEF-4', tableNumber: 'T-04', floor: 'Main Hall', capacity: 6, status: 'Available', isActive: true },
  { id: 'TBL-DEF-5', tableNumber: 'T-05', floor: 'Patio', capacity: 4, status: 'Available', isActive: true },
  { id: 'TBL-DEF-6', tableNumber: 'T-06', floor: 'VIP Lounge', capacity: 8, status: 'Available', isActive: true },
];

const KITCHEN_STATIONS = ['All Stations', 'Main Kitchen', 'Tandoor', 'Beverage Bar', 'Bakery'];

const isOrderVoided = (o: PosOrder): boolean => {
  const st = String(o.status || '').toLowerCase();
  const ks = String(o.kotStatus || '').toLowerCase();
  return st === 'cancelled' || st === 'voided' || ks === 'cancelled' || Boolean(o.voidedAt);
};

export const PosScreen: React.FC<PosScreenProps> = ({ roomServiceTarget, initialSubTab, initialNavTick }) => {
  const {
    session,
    state,
    hotelProfile,
    syncing,
    refreshLiveState,
    createPosOrder,
    updatePosOrder,
    deletePosOrder,
    upsertPosMenuItem,
    deletePosMenuItem,
    updateAllPosMenuItems,
    savePosCategories,
    savePosTables,
    savePosAdvanceBookings,
    addPosAdvanceBooking,
    updateHotelProfileSettings,
  } = usePms();

  const billSettings = normalizeBillSettings(hotelProfile);
  const todayIst = getTodayIst();

  // Facility capabilities from hotelProfile (exact /admin switches)
  const kitchenEnabled = hotelProfile?.inHouseKitchenAvailable !== false;
  const restaurantEnabled = hotelProfile?.inHouseRestaurantAvailable !== false;
  const a4Enabled = hotelProfile?.posA4InvoiceEnabled !== false;
  const defaultInvoiceFmt = hotelProfile?.posDefaultInvoiceFormat || 'thermal';
  const outletName = hotelProfile?.posOutletName || `${hotelProfile?.name || 'DirectStay'} Restaurant & POS`;
  const configuredFnbGst = Number(hotelProfile?.foodGstRate ?? billSettings.foodGstRate ?? 5);

  const [activeTab, setActiveTab] = useState<PosSubTab>('terminal');
  const bodyScrollRef = useRef<ScrollView>(null);
  const [advFormOpen, setAdvFormOpen] = useState(false);
  const ticketCardY = useRef(0);
  useEffect(() => {
    const valid = ['terminal', 'advance_booking', 'kds', 'orders_current', 'orders_history', 'tables', 'catalog', 'qr_menu', 'reports', 'daily_sales', 'settings'];
    if (initialSubTab && valid.includes(initialSubTab)) setActiveTab(initialSubTab as PosSubTab);
  }, [initialSubTab, initialNavTick]);

  // Terminal State
  const [orderType, setOrderType] = useState<'Dine In' | 'Takeaway' | 'Room Service'>(
    restaurantEnabled ? 'Dine In' : 'Room Service'
  );
  const [selectedTableNo, setSelectedTableNo] = useState('T-01');
  const [dineInPax, setDineInPax] = useState('2');
  const [waiterName, setWaiterName] = useState('');
  const [selectedBookingId, setSelectedBookingId] = useState('');
  const [selectedRoomNo, setSelectedRoomNo] = useState('');
  const [roomDropdownOpen, setRoomDropdownOpen] = useState(false);
  const [postToRoom, setPostToRoom] = useState(true);
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [packagingCharge, setPackagingCharge] = useState('0');
  const [pickupTime, setPickupTime] = useState('');
  const [instructions, setInstructions] = useState('');

  // Menu Filter State
  const [menuSearch, setMenuSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [selectedSubCategory, setSelectedSubCategory] = useState('ALL');
  const [vegFilter, setVegFilter] = useState<'All' | 'Veg' | 'Non-Veg'>('All');

  // Cart & Settlement State
  const [cart, setCart] = useState<PosCartLine[]>([]);
  const [editingOrder, setEditingOrder] = useState<PosOrder | null>(null);
  const [gstEnabled, setGstEnabled] = useState(true);
  const [discountType, setDiscountType] = useState<'Percent' | 'Fixed'>('Fixed');
  const [discountValue, setDiscountValue] = useState('0');
  const [negotiatedTotal, setNegotiatedTotal] = useState('');
  const [checkoutModalOpen, setCheckoutModalOpen] = useState(false);
  const [payMethod, setPayMethod] = useState<'Cash' | 'UPI' | 'Card' | 'Bank Transfer' | 'Split'>('UPI');
  const [cashTendered, setCashTendered] = useState('');
  const [splitCash, setSplitCash] = useState('');
  const [splitUpi, setSplitUpi] = useState('');
  const [splitCard, setSplitCard] = useState('');
  const [payReference, setPayReference] = useState('');
  const [savingOrder, setSavingOrder] = useState(false);

  // Settle Existing Order Modal
  const [settleOrderTarget, setSettleOrderTarget] = useState<PosOrder | null>(null);
  const [settlePayMethod, setSettlePayMethod] = useState<'Cash' | 'UPI' | 'Card' | 'Bank Transfer'>('UPI');
  const [settlePayAmt, setSettlePayAmt] = useState('');

  // Void / Cancel Modal
  const [voidTarget, setVoidTarget] = useState<PosOrder | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [voidRefund, setVoidRefund] = useState('0');

  // KDS State
  const [kdsStation, setKdsStation] = useState('All Stations');
  const [showServedKds, setShowServedKds] = useState(false);

  // History Filters
  const [historySearch, setHistorySearch] = useState('');
  const [historyDateFilter, setHistoryDateFilter] = useState<QuickDateFilter>('all');
  const [historyFrom, setHistoryFrom] = useState('');
  const [historyTo, setHistoryTo] = useState('');
  const [advDateFilter, setAdvDateFilter] = useState<QuickDateFilter>('all');
  const [advFrom, setAdvFrom] = useState('');
  const [advTo, setAdvTo] = useState('');
  const [historyModeFilter, setHistoryModeFilter] = useState<'All' | 'Dine In' | 'Takeaway' | 'Room Service' | 'Voided'>('All');

  // Tables Manager State
  const [editingTableOrig, setEditingTableOrig] = useState<string | null>(null);
  const [tblNoInput, setTblNoInput] = useState('');
  const [tblFloorInput, setTblFloorInput] = useState('Main Hall');
  const [tblCapInput, setTblCapInput] = useState('4');

  // Catalog Manager State
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogCatFilter, setCatalogCatFilter] = useState('ALL');
  const [bulkPctInput, setBulkPctInput] = useState('');
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemCode, setItemCode] = useState('');
  const [itemCategory, setItemCategory] = useState('Main Course');
  const [itemSubCategory, setItemSubCategory] = useState('');
  const [itemPrice, setItemPrice] = useState('220');
  const [itemTaxRate, setItemTaxRate] = useState(String(configuredFnbGst));
  const [itemIsVeg, setItemIsVeg] = useState(true);
  const [itemStation, setItemStation] = useState('Main Kitchen');
  const [itemPrepTime, setItemPrepTime] = useState('15');
  const [itemVariantsText, setItemVariantsText] = useState('');
  const [itemAddonsText, setItemAddonsText] = useState('');
  const [itemAvailable, setItemAvailable] = useState(true);

  // Quick Category Modal
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newSubCatName, setNewSubCatName] = useState('');
  const [subCatParent, setSubCatParent] = useState('');

  // Advance Food Booking State
  const [advGuest, setAdvGuest] = useState('');
  const [advPhone, setAdvPhone] = useState('');
  const [advDate, setAdvDate] = useState(todayIst);
  const [advPax, setAdvPax] = useState('20');
  const [advFocPax, setAdvFocPax] = useState('0');
  const [advRatePerPax, setAdvRatePerPax] = useState('450');
  const [advGstEnabled, setAdvGstEnabled] = useState(true);
  const [advMenu, setAdvMenu] = useState('');
  const [advPaid, setAdvPaid] = useState('2000');
  const [advSaving, setAdvSaving] = useState(false);
  const [advPayMethod, setAdvPayMethod] = useState<'UPI' | 'Cash' | 'Card' | 'Bank Transfer'>('UPI');

  // QR Standee target
  const [qrLabel, setQrLabel] = useState('');

  // POS Reports Range
  const [reportRange, setReportRange] = useState<QuickDateFilter>('all');
  const [reportFrom, setReportFrom] = useState('');
  const [reportTo, setReportTo] = useState('');

  // Settings form state
  const [outletNameDraft, setOutletNameDraft] = useState(outletName);
  const [gstRateDraft, setGstRateDraft] = useState(String(configuredFnbGst));

  useEffect(() => {
    setOutletNameDraft(outletName);
    setGstRateDraft(String(configuredFnbGst));
  }, [outletName, configuredFnbGst]);

  useEffect(() => {
    if (!restaurantEnabled && orderType !== 'Room Service') {
      setOrderType('Room Service');
    }
  }, [restaurantEnabled, orderType]);

  // Active in-house bookings for Room Service
  const inHouseBookings = useMemo(
    () =>
      state.bookings.filter((b) => {
        const st = String(b.status || '').toLowerCase();
        if (st === 'cancelled' || st === 'no show' || st === 'no-show' || b.isCompleted || st === 'checked out') {
          return false;
        }
        return Boolean(b.isCheckedIn || st === 'checked in' || st === 'checked-in');
      }),
    [state.bookings]
  );

  // Handle pre-selection when opened from Dashboard Room Rack "Food" button
  useEffect(() => {
    if (!roomServiceTarget?.roomNumber) return;
    setActiveTab('terminal');
    setOrderType('Room Service');
    setPostToRoom(true);
    setSelectedRoomNo(roomServiceTarget.roomNumber);
    if (roomServiceTarget.bookingId) setSelectedBookingId(roomServiceTarget.bookingId);
    if (roomServiceTarget.guestName) setGuestName(roomServiceTarget.guestName);
  }, [roomServiceTarget?.nonce]);

  useEffect(() => {
    if (inHouseBookings.length > 0 && !selectedBookingId) {
      const first = inHouseBookings[0];
      setSelectedBookingId(first.id);
      setSelectedRoomNo(first.roomNumber || '');
    }
  }, [inHouseBookings, selectedBookingId]);

  const activeBooking = useMemo(
    () =>
      inHouseBookings.find((b) => b.id === selectedBookingId) ||
      inHouseBookings.find((b) =>
        String(b.roomNumber || '')
          .split(',')
          .map((s) => s.trim())
          .includes(String(selectedRoomNo).trim())
      ) ||
      undefined,
    [inHouseBookings, selectedBookingId, selectedRoomNo]
  );

  // Unified Room Service dropdown options: ALL active In-House rooms first + ALL hotel rooms below
  const roomServiceOptions = useMemo(() => {
    const out: Array<{
      key: string;
      roomNumber: string;
      guestName: string;
      bookingId?: string;
      status: string;
      isInHouse: boolean;
    }> = [];
    const seenRooms = new Set<string>();

    inHouseBookings.forEach((b) => {
      const nums =
        Array.isArray(b.roomNumbers) && b.roomNumbers.length > 0
          ? b.roomNumbers
          : String(b.roomNumber || '')
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean);
      nums.forEach((rn) => {
        if (!rn || seenRooms.has(rn)) return;
        seenRooms.add(rn);
        out.push({
          key: `in-${b.id}-${rn}`,
          roomNumber: rn,
          guestName: b.guestName || b.customerName || 'In-House Guest',
          bookingId: b.id,
          status: 'In-House',
          isInHouse: true,
        });
      });
    });

    state.checkins
      .filter((c) => !c.checkedOutDateTime && String(c.status || '').toLowerCase() !== 'checked out')
      .forEach((c) => {
        const nums = String(c.roomNumber || '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        nums.forEach((rn) => {
          if (!rn || seenRooms.has(rn)) return;
          seenRooms.add(rn);
          out.push({
            key: `chk-${c.id}-${rn}`,
            roomNumber: rn,
            guestName: c.guestName || 'In-House Guest',
            bookingId: c.bookingId || c.id,
            status: 'In-House',
            isInHouse: true,
          });
        });
      });

    state.rooms.forEach((rm) => {
      if (!rm.number || seenRooms.has(rm.number)) return;
      seenRooms.add(rm.number);
      out.push({
        key: `rm-${rm.id}`,
        roomNumber: rm.number,
        guestName: rm.category || 'Room',
        status: rm.status || 'Available',
        isInHouse: false,
      });
    });

    return out;
  }, [inHouseBookings, state.checkins, state.rooms]);

  // Tables list (persisted DB tables or default T-01..T-06)
  const tableConfigs: PosTable[] = useMemo(() => {
    if (Array.isArray(state.posTables) && state.posTables.length > 0) {
      return state.posTables;
    }
    return DEFAULT_TABLES;
  }, [state.posTables]);

  // Open orders & held orders
  const heldOrders = useMemo(
    () => state.posOrders.filter((o) => Boolean(o.isHeld) && !isOrderVoided(o)),
    [state.posOrders]
  );

  const openOrders = useMemo(
    () =>
      state.posOrders.filter((o) => {
        if (isOrderVoided(o) || o.isHeld) return false;
        const paySt = String(o.paymentStatus || '').toLowerCase();
        const kotSt = String(o.kotStatus || '').toLowerCase();
        return (
          Boolean(o.isOpenCheck) ||
          (paySt !== 'paid' && !o.postToRoomBill) ||
          (kotSt !== 'served' && kotSt !== '' && String(o.status || '').toLowerCase() !== 'completed')
        );
      }),
    [state.posOrders]
  );

  const activeKotsCount = useMemo(
    () =>
      state.posOrders.filter((o) => {
        if (isOrderVoided(o) || o.isHeld) return false;
        const ks = String(o.kotStatus || o.status || '').toLowerCase();
        return ks === 'kot sent' || ks === 'kitchen accepted' || ks === 'preparing' || ks === 'ready' || ks === 'open';
      }).length,
    [state.posOrders]
  );

  const todaySalesTotal = useMemo(
    () =>
      r2(
        state.posOrders
          .filter(
            (o) =>
              !isOrderVoided(o) &&
              !o.isHeld &&
              normalizeDateYmd(o.date || o.dateTime || o.createdAt) === todayIst
          )
          .reduce((s, o) => s + Number(o.grandTotal ?? o.totalAmount ?? 0), 0)
      ),
    [state.posOrders, todayIst]
  );

  // Categories & Subcategories (DB + Menu items merged)
  const categories = useMemo(() => {
    const map = new Map<string, string>();
    const add = (raw?: string) => {
      const c = String(raw || '').trim();
      if (c && !map.has(c.toLowerCase())) map.set(c.toLowerCase(), c);
    };
    (state.posCategories || []).forEach((c) => add(c.name));
    state.posItems.forEach((m) => add(m.category));
    if (map.size === 0) {
      ['Starters', 'Main Course', 'Breads', 'Beverages', 'Desserts'].forEach(add);
    }
    return Array.from(map.values());
  }, [state.posCategories, state.posItems]);

  const subCategories = useMemo(() => {
    const set = new Map<string, string>();
    const add = (raw?: string) => {
      const c = String(raw || '').trim();
      if (c && !set.has(c.toLowerCase())) set.set(c.toLowerCase(), c);
    };
    const selLow = selectedCategory.toLowerCase();
    (state.posCategories || []).forEach((c) => {
      if (selectedCategory === 'ALL' || c.name.toLowerCase() === selLow) {
        (c.subcategories || []).forEach(add);
      }
    });
    state.posItems.forEach((m) => {
      const sub = m.subCategory || m.subcategory;
      if (!sub) return;
      if (selectedCategory === 'ALL' || String(m.category || '').toLowerCase() === selLow) {
        add(sub);
      }
    });
    return Array.from(set.values());
  }, [state.posCategories, state.posItems, selectedCategory]);

  // Filtered Menu for Terminal
  const filteredMenu = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    return state.posItems.filter((m) => {
      if (m.isActive === false) return false;
      if (
        selectedCategory !== 'ALL' &&
        String(m.category || '').toLowerCase() !== selectedCategory.toLowerCase()
      ) {
        return false;
      }
      const sub = m.subCategory || m.subcategory || '';
      if (
        selectedSubCategory !== 'ALL' &&
        sub.toLowerCase() !== selectedSubCategory.toLowerCase()
      ) {
        return false;
      }
      if (vegFilter === 'Veg' && m.isVeg === false) return false;
      if (vegFilter === 'Non-Veg' && m.isVeg !== false) return false;
      if (q) {
        const hay = `${m.name} ${m.code || ''} ${m.category || ''} ${sub}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [state.posItems, selectedCategory, selectedSubCategory, vegFilter, menuSearch]);

  // Cart Live Bill Computation (using exact Web /admin posBilling engine)
  const billSummary = useMemo(() => {
    const negParsed =
      negotiatedTotal.trim() !== '' && Number.isFinite(Number(negotiatedTotal))
        ? Number(negotiatedTotal)
        : null;
    return computePosBill({
      items: cart.map((c) => {
        const cfg = getConfiguredMenuUnitPrice(c.item, c.variant, c.addons);
        const unit = c.customUnitPrice !== undefined ? c.customUnitPrice : cfg.configuredUnitPrice;
        return {
          itemId: c.item.id,
          name: c.item.name,
          qty: c.qty,
          unitPrice: unit,
          taxRate: c.item.taxRate ?? c.item.gstRate ?? configuredFnbGst,
        };
      }),
      packagingCharge: orderType === 'Takeaway' ? Number(packagingCharge) || 0 : 0,
      discountType,
      discountValue: Number(discountValue) || 0,
      gstEnabled,
      defaultGstRate: configuredFnbGst,
      negotiatedFinalTotal: negParsed,
    });
  }, [cart, orderType, packagingCharge, discountType, discountValue, gstEnabled, configuredFnbGst, negotiatedTotal]);

  // Dynamic Sub-tabs matching Web /admin visibleSubTabs
  const visibleTabs = useMemo(() => {
    const tabs: Array<{ id: PosSubTab; label: string; badge?: number }> = [
      { id: 'terminal', label: 'POS Terminal', badge: cart.reduce((s, c) => s + c.qty, 0) || undefined },
      { id: 'advance_booking', label: 'Advance Food', badge: (state.posAdvanceBookings || []).length || undefined },
    ];
    if (kitchenEnabled) {
      tabs.push({ id: 'kds', label: 'Kitchen KDS', badge: activeKotsCount || undefined });
    }
    tabs.push({ id: 'orders_current', label: 'Current Orders', badge: openOrders.length || undefined });
    tabs.push({ id: 'orders_history', label: 'Order History', badge: state.posOrders.length || undefined });
    if (restaurantEnabled) {
      tabs.push({ id: 'tables', label: 'Tables', badge: tableConfigs.length });
    }
    tabs.push({ id: 'catalog', label: 'Menu & Catalog', badge: state.posItems.length });
    tabs.push({ id: 'qr_menu', label: 'Digital QR' });
    tabs.push({ id: 'reports', label: 'POS Reports' });
    tabs.push({ id: 'daily_sales', label: 'Daily Sales' });
    tabs.push({ id: 'settings', label: 'POS Settings' });
    return tabs;
  }, [
    cart,
    state.posAdvanceBookings,
    kitchenEnabled,
    activeKotsCount,
    openOrders.length,
    state.posOrders.length,
    restaurantEnabled,
    tableConfigs.length,
    state.posItems.length,
  ]);

  // ---------------- CART HANDLERS ----------------
  const addItemToCart = (item: PosItem, variantName?: string) => {
    if (item.available === false || item.isAvailable === false) {
      Alert.alert('Unavailable', `"${item.name}" is marked Out of Stock.`);
      return;
    }
    const chosenVariant = variantName || item.variants?.[0]?.name;
    const key = `${item.id}::${chosenVariant || ''}`;
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.lineId === key && c.customUnitPrice === undefined);
      if (idx >= 0) {
        return prev.map((c, i) => (i === idx ? { ...c, qty: c.qty + 1 } : c));
      }
      return [...prev, { lineId: key, item, qty: 1, variant: chosenVariant }];
    });
  };

  const updateCartQty = (lineId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.lineId === lineId ? { ...c, qty: c.qty + delta } : c))
        .filter((c) => c.qty > 0)
    );
  };

  const updateCartCustomPrice = (lineId: string, raw: string) => {
    const trimmed = raw.trim();
    const num = trimmed === '' ? undefined : Math.max(0, Number(trimmed) || 0);
    setCart((prev) => prev.map((c) => (c.lineId === lineId ? { ...c, customUnitPrice: num } : c)));
  };

  const updateCartNote = (lineId: string, notes: string) => {
    setCart((prev) => prev.map((c) => (c.lineId === lineId ? { ...c, notes } : c)));
  };

  const resetTicket = () => {
    setCart([]);
    setEditingOrder(null);
    setDiscountValue('0');
    setNegotiatedTotal('');
    setPackagingCharge('0');
    setInstructions('');
    setCashTendered('');
    setSplitCash('');
    setSplitUpi('');
    setSplitCard('');
    setPayReference('');
  };

  const loadOrderIntoTicket = (order: PosOrder) => {
    setEditingOrder(order);
    const nextType =
      order.orderType === 'Room Service' || order.orderType === 'Takeaway'
        ? order.orderType
        : 'Dine In';
    setOrderType(nextType);
    if (order.tableNumber) setSelectedTableNo(order.tableNumber);
    if (order.roomNumber) setSelectedRoomNo(order.roomNumber);
    if (order.bookingId) setSelectedBookingId(order.bookingId);
    setGuestName(order.guestName || '');
    setGuestPhone(order.customerPhone || '');
    setPostToRoom(Boolean(order.postToRoomBill));
    setGstEnabled(!order.isWithoutGst);
    setDiscountValue(String(order.discount || 0));
    setDiscountType('Fixed');
    setPackagingCharge(String(order.packagingCharge || 0));
    setInstructions(order.instructions || '');
    setCart(
      (order.items || []).map((it, idx) => {
        const found = state.posItems.find((m) => m.id === it.itemId);
        const name = resolveOrderItemName(it);
        const unit = resolveOrderItemPrice(it);
        const qty = resolveOrderItemQty(it);
        const fallbackItem: PosItem = found || {
          id: it.itemId || `legacy-${idx}`,
          name,
          category: 'General F&B',
          price: unit,
          isVeg: true,
          isAvailable: true,
        };
        return {
          lineId: `${fallbackItem.id}::${it.variant || ''}::${idx}`,
          item: fallbackItem,
          qty,
          variant: it.variant,
          addons: it.addons,
          customUnitPrice: found && Math.abs(found.price - unit) > 0.5 ? unit : undefined,
          notes: it.notes,
        };
      })
    );
    setActiveTab('terminal');
  };

  const buildOrderPayloadItems = () => {
    const overrides: NonNullable<PosOrder['priceOverrides']> = [];
    const items = cart.map((c) => {
      const cfg = getConfiguredMenuUnitPrice(c.item, c.variant, c.addons);
      const unit = c.customUnitPrice !== undefined ? r2(c.customUnitPrice) : cfg.configuredUnitPrice;
      if (Math.abs(unit - cfg.configuredUnitPrice) > 0.5) {
        overrides.push({
          name: c.item.name,
          originalPrice: cfg.configuredUnitPrice,
          newPrice: unit,
          reason: 'Order Custom Rate',
          by: session?.username || 'Admin',
        });
      }
      return {
        itemId: c.item.id,
        name: c.item.name,
        quantity: c.qty,
        price: unit,
        menuPrice: cfg.configuredUnitPrice,
        taxRate: c.item.taxRate ?? c.item.gstRate ?? configuredFnbGst,
        variant: c.variant,
        addons: c.addons,
        notes: c.notes,
        kitchenStation: c.item.kitchenStation || 'Main Kitchen',
      };
    });
    return { items, overrides };
  };

  const handleSubmitOrder = async (mode: 'hold' | 'open_kot' | 'settle') => {
    if (cart.length === 0) {
      toast.error('Add at least one menu item to the order.', 'Empty Ticket');
      return;
    }
    if (orderType === 'Room Service' && !activeBooking && !selectedRoomNo.trim()) {
      toast.error('Please select a room number from the dropdown for Room Service.', 'Select Room');
      return;
    }
    setSavingOrder(true);
    const { items, overrides } = buildOrderPayloadItems();
    const isPostToRoom = orderType === 'Room Service' && postToRoom;

    let payments: NonNullable<PosOrder['payments']> = [];
    let amountPaid = 0;
    let resolvedMethod: string = payMethod;

    if (mode === 'settle' && !isPostToRoom) {
      if (payMethod === 'Split') {
        const cAmt = r2(Number(splitCash) || 0);
        const uAmt = r2(Number(splitUpi) || 0);
        const crAmt = r2(Number(splitCard) || 0);
        if (cAmt > 0) payments.push({ id: `SP-C-${Date.now()}`, method: 'Cash', amount: cAmt, date: todayIst });
        if (uAmt > 0) payments.push({ id: `SP-U-${Date.now()}`, method: 'UPI', amount: uAmt, reference: payReference, date: todayIst });
        if (crAmt > 0) payments.push({ id: `SP-R-${Date.now()}`, method: 'Card', amount: crAmt, date: todayIst });
        amountPaid = r2(cAmt + uAmt + crAmt);
        resolvedMethod = payments.length > 1 ? 'Split Payment' : payments[0]?.method || 'Cash';
      } else {
        amountPaid = billSummary.grandTotal;
        payments = [
          {
            id: `PAY-${Date.now()}`,
            method: payMethod,
            amount: amountPaid,
            reference: payReference.trim() || undefined,
            date: todayIst,
          },
        ];
      }
    }

    const balanceDue = isPostToRoom
      ? billSummary.grandTotal
      : mode === 'hold' || mode === 'open_kot'
      ? billSummary.grandTotal
      : r2(Math.max(0, billSummary.grandTotal - amountPaid));

    const payStatus =
      mode === 'hold' || mode === 'open_kot'
        ? isPostToRoom
          ? 'Unpaid (Room Folio)'
          : 'Unpaid'
        : resolvePayStatus(billSummary.grandTotal, amountPaid, isPostToRoom);

    if (editingOrder) {
      const res = await updatePosOrder(editingOrder.id, {
        orderType,
        tableNumber: orderType === 'Dine In' ? selectedTableNo : undefined,
        roomNumber: orderType === 'Room Service' ? (activeBooking?.roomNumber || selectedRoomNo) : undefined,
        bookingId: orderType === 'Room Service' ? activeBooking?.id : undefined,
        guestName: guestName.trim() || activeBooking?.guestName || editingOrder.guestName,
        customerPhone: guestPhone.trim() || undefined,
        items: items.map((it) => ({
          ...it,
          itemName: it.name,
          qty: it.quantity,
          total: r2(it.price * it.quantity),
          itemStatus: 'Pending',
        })),
        subtotal: billSummary.subtotal,
        discount: billSummary.totalDiscount,
        packagingCharge: billSummary.packagingCharge,
        taxAmount: billSummary.taxAmount,
        gstAmount: billSummary.taxAmount,
        gstRate: gstEnabled ? configuredFnbGst : 0,
        isWithoutGst: !gstEnabled,
        totalAmount: billSummary.grandTotal,
        grandTotal: billSummary.grandTotal,
        postToRoomBill: isPostToRoom,
        amountPaid,
        balanceDue,
        paymentStatus: payStatus,
        paymentMethod: isPostToRoom ? 'Room Charge' : resolvedMethod,
        payments,
        isHeld: mode === 'hold',
        isOpenCheck: mode === 'open_kot',
        status: mode === 'hold' ? 'Held' : mode === 'open_kot' ? 'Open' : 'Completed',
        kotStatus: mode === 'hold' ? undefined : editingOrder.kotStatus || 'KOT Sent',
        instructions: instructions.trim() || undefined,
        priceOverrides: overrides.length > 0 ? overrides : undefined,
      });
      setSavingOrder(false);
      setCheckoutModalOpen(false);
      if (res.ok) {
        toast.success(`${editingOrder.orderNumber || editingOrder.id} updated cleanly.`, 'Order Updated');
        resetTicket();
      } else {
        toast.error(res.error || 'Could not update order.', 'POS Error');
      }
      return;
    }

    const res = await createPosOrder({
      orderType,
      tableNumber: orderType === 'Dine In' ? selectedTableNo : undefined,
      roomNumber: orderType === 'Room Service' ? (activeBooking?.roomNumber || selectedRoomNo) : undefined,
      bookingId: orderType === 'Room Service' ? activeBooking?.id : undefined,
      pax: orderType === 'Dine In' ? Math.max(1, Number(dineInPax) || 2) : undefined,
      waiterName: orderType === 'Dine In' ? waiterName.trim() : undefined,
      guestName:
        guestName.trim() ||
        (orderType === 'Room Service' ? activeBooking?.guestName : '') ||
        (orderType === 'Takeaway' ? 'Takeaway Guest' : `Table ${selectedTableNo}`),
      customerPhone: guestPhone.trim() || undefined,
      packagingCharge: billSummary.packagingCharge,
      pickupTime: orderType === 'Takeaway' ? pickupTime.trim() : undefined,
      items,
      subtotal: billSummary.subtotal,
      discount: billSummary.totalDiscount,
      discountType,
      discountValue: Number(discountValue) || 0,
      taxAmount: billSummary.taxAmount,
      gstRate: gstEnabled ? configuredFnbGst : 0,
      isWithoutGst: !gstEnabled,
      grandTotal: billSummary.grandTotal,
      postToRoom: isPostToRoom,
      paymentMethod: isPostToRoom ? 'Room Charge' : resolvedMethod,
      paymentStatus: payStatus,
      amountPaid,
      balanceDue,
      payments,
      kotStatus: mode === 'hold' ? undefined : kitchenEnabled ? 'KOT Sent' : 'Served',
      isOpenCheck: mode === 'open_kot',
      isHeld: mode === 'hold',
      instructions: instructions.trim() || undefined,
      priceOverrides: overrides.length > 0 ? overrides : undefined,
    });

    setSavingOrder(false);
    setCheckoutModalOpen(false);
    if (!res.ok) {
      toast.error(res.error || 'Could not save POS order on server.', 'POS Error');
      return;
    }
    const created = res.order;
    const savedTotal = billSummary.grandTotal;
    const savedRoom = selectedRoomNo || activeBooking?.roomNumber || '';
    resetTicket();
    toast.success(
      `${created?.orderNumber || 'Order'} · ${formatMoney(savedTotal)}${
        isPostToRoom && savedRoom ? ` posted to Room ${savedRoom}` : ''
      }`,
      mode === 'hold'
        ? 'Order Held'
        : mode === 'open_kot'
        ? 'KOT Sent to Kitchen'
        : isPostToRoom
        ? 'Posted to Room Folio'
        : 'POS Bill Settled'
    );
  };

  // ---------------- SETTLE EXISTING ORDER ----------------
  const handleConfirmSettleOrder = async () => {
    if (!settleOrderTarget) return;
    const amt = r2(Number(settlePayAmt) || 0);
    if (amt <= 0) {
      Alert.alert('Invalid Amount', 'Enter an amount greater than ₹0.');
      return;
    }
    const gt = r2(Number(settleOrderTarget.grandTotal ?? settleOrderTarget.totalAmount ?? 0));
    const prevPaid = r2(Number(settleOrderTarget.amountPaid || 0));
    const nextPaid = r2(prevPaid + amt);
    const nextBal = r2(Math.max(0, gt - nextPaid));
    const nextPayStatus = nextBal <= 0.5 ? 'Paid' : 'Partially Paid';
    const nextPayments = [
      ...(Array.isArray(settleOrderTarget.payments) ? settleOrderTarget.payments : []),
      { id: `SETTLE-${Date.now()}`, method: settlePayMethod, amount: amt, date: todayIst },
    ];
    await updatePosOrder(settleOrderTarget.id, {
      amountPaid: nextPaid,
      balanceDue: nextBal,
      paymentStatus: nextPayStatus,
      isPaid: nextPayStatus === 'Paid',
      paymentMethod: settlePayMethod,
      payments: nextPayments,
      isOpenCheck: nextPayStatus !== 'Paid',
      status: nextPayStatus === 'Paid' ? 'Completed' : settleOrderTarget.status,
    });
    setSettleOrderTarget(null);
    Alert.alert('Payment Recorded', `Recorded ${formatMoney(amt)} via ${settlePayMethod}.`);
  };

  // ---------------- VOID / CANCEL ORDER ----------------
  const handleConfirmVoid = async () => {
    if (!voidTarget) return;
    if (!voidReason.trim()) {
      Alert.alert('Reason Required', 'Enter a reason for voiding/cancelling this order.');
      return;
    }
    await updatePosOrder(voidTarget.id, {
      status: 'Cancelled',
      kotStatus: 'Cancelled',
      isOpenCheck: false,
      isHeld: false,
      voidReason: voidReason.trim(),
      voidedAt: new Date().toISOString(),
      refundAmount: r2(Math.max(0, Number(voidRefund) || 0)),
    });
    setVoidTarget(null);
    setVoidReason('');
    setVoidRefund('0');
    Alert.alert('Order Voided', 'Order marked as Cancelled / Voided.');
  };

  // ---------------- KDS WORKFLOW ----------------
  const kdsOrders = useMemo(() => {
    return state.posOrders.filter((o) => {
      if (isOrderVoided(o) || o.isHeld) return false;
      const ks = String(o.kotStatus || (o.status === 'Completed' ? 'Served' : 'KOT Sent'));
      if (!showServedKds && ks === 'Served') return false;
      if (kdsStation !== 'All Stations') {
        const hasStation = (o.items || []).some(
          (it) => (it.kitchenStation || 'Main Kitchen') === kdsStation
        );
        if (!hasStation) return false;
      }
      return true;
    });
  }, [state.posOrders, showServedKds, kdsStation]);

  // Guest QR-menu orders waiting for Accept / Reject: beep + bar on top (same as /admin).
  const qrWaiting = useMemo(
    () => (state.posOrders || []).filter((o) => isQrOrderAwaitingResponse(o as any, String(session?.hotelId || ''), todayIst)),
    [state.posOrders, session?.hotelId, todayIst]
  );
  usePosQrOrderAlert(
    qrWaiting.map((o) => o.id),
    refreshLiveState,
    Boolean(session)
  );
  const [qrBusyId, setQrBusyId] = useState('');
  const acceptQrOrder = async (order: PosOrder) => {
    setQrBusyId(order.id);
    const res = await updatePosOrder(order.id, { kotStatus: 'Kitchen Accepted', status: 'Kitchen Accepted' } as any);
    setQrBusyId('');
    if (res?.ok === false) toast.error(res.error || 'Could not accept the order.', 'QR order');
    else toast.success(`QR order ${order.orderNumber || ''} sent to the kitchen.`, 'Accepted');
  };

  const advanceKotStage = async (order: PosOrder) => {
    const cur = order.kotStatus || 'KOT Sent';
    const nextMap: Record<string, PosOrder['kotStatus']> = {
      'KOT Sent': 'Kitchen Accepted',
      'Kitchen Accepted': 'Preparing',
      Preparing: 'Ready',
      Ready: 'Served',
    };
    const nextStage = nextMap[cur] || 'Served';
    await updatePosOrder(order.id, {
      kotStatus: nextStage,
      status: nextStage === 'Served' && !order.isOpenCheck ? 'Completed' : nextStage,
    });
  };

  const toggleItemKotStatus = async (order: PosOrder, idx: number) => {
    const cycle: Record<string, string> = {
      Pending: 'Preparing',
      Preparing: 'Ready',
      Ready: 'Served',
      Served: 'Pending',
    };
    const nextItems = (order.items || []).map((it, i) =>
      i === idx ? { ...it, itemStatus: cycle[it.itemStatus || 'Pending'] || 'Ready' } : it
    );
    await updatePosOrder(order.id, { items: nextItems });
  };

  // ---------------- HISTORY FILTERED LIST ----------------
  const historyOrders = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    const yest = addDaysIst(todayIst, -1);
    const weekAgo = addDaysIst(todayIst, -6);
    return state.posOrders.filter((o) => {
      if (o.isHeld) return false;
      const voided = isOrderVoided(o);
      if (historyModeFilter === 'Voided') {
        if (!voided) return false;
      } else if (historyModeFilter !== 'All') {
        if (voided || o.orderType !== historyModeFilter) return false;
      }
      const d = normalizeDateYmd(o.date || o.dateTime || o.createdAt);
      if (!matchesQuickDateFilter(d, historyDateFilter, historyFrom, historyTo)) return false;
      if (q) {
        const itemsText = (o.items || []).map((it) => resolveOrderItemName(it)).join(' ');
        const hay = `${o.orderNumber || o.id} ${o.guestName || ''} ${o.roomNumber || ''} ${o.tableNumber || ''} ${itemsText}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [state.posOrders, historySearch, historyDateFilter, historyFrom, historyTo, historyModeFilter, todayIst]);

  // ---------------- TABLES MANAGER ----------------
  const handleSaveTable = async () => {
    const code = tblNoInput.trim().toUpperCase();
    if (!code) {
      Alert.alert('Table Number', 'Enter a table number like T-07.');
      return;
    }
    const cap = Math.max(1, Number(tblCapInput) || 4);
    const floor = tblFloorInput.trim() || 'Main Hall';
    let next: PosTable[];
    if (editingTableOrig) {
      next = tableConfigs.map((t) =>
        t.tableNumber === editingTableOrig
          ? { ...t, tableNumber: code, floor, capacity: cap }
          : t
      );
    } else {
      if (tableConfigs.some((t) => t.tableNumber.toUpperCase() === code)) {
        Alert.alert('Duplicate', `Table ${code} already exists.`);
        return;
      }
      next = [
        ...tableConfigs,
        { id: `TBL-${Date.now()}`, tableNumber: code, floor, capacity: cap, status: 'Available', isActive: true },
      ];
    }
    await savePosTables(next);
    setEditingTableOrig(null);
    setTblNoInput('');
    setTblCapInput('4');
    Alert.alert('Saved', `Table ${code} saved.`);
  };

  const handleDeleteTable = async (tblNo: string) => {
    const hasOpen = openOrders.some((o) => o.tableNumber === tblNo);
    if (hasOpen) {
      Alert.alert('Active Check', `Table ${tblNo} has an open running check. Settle it first.`);
      return;
    }
    await savePosTables(tableConfigs.filter((t) => t.tableNumber !== tblNo));
  };

  // ---------------- CATALOG MANAGER ----------------
  const resetCatalogForm = () => {
    setEditingItemId(null);
    setItemName('');
    setItemCode('');
    setItemCategory(categories[0] || 'Main Course');
    setItemSubCategory('');
    setItemPrice('220');
    setItemTaxRate(String(configuredFnbGst));
    setItemIsVeg(true);
    setItemStation('Main Kitchen');
    setItemPrepTime('15');
    setItemVariantsText('');
    setItemAddonsText('');
    setItemAvailable(true);
  };

  const handleSaveCatalogItem = async () => {
    if (!itemName.trim()) {
      Alert.alert('Name Required', 'Enter dish / product name.');
      return;
    }
    const price = r2(Number(itemPrice) || 0);
    if (price <= 0) {
      Alert.alert('Price Required', 'Selling price must be greater than ₹0.');
      return;
    }
    const variants = parseMenuPairText(itemVariantsText);
    const addons = parseMenuPairText(itemAddonsText);
    const record: PosItem = {
      id: editingItemId || `ITEM-${Date.now().toString().slice(-6)}`,
      code: itemCode.trim() || `FNB-${Math.floor(100 + Math.random() * 900)}`,
      name: itemName.trim(),
      category: itemCategory.trim() || 'Main Course',
      subCategory: itemSubCategory.trim() || undefined,
      subcategory: itemSubCategory.trim() || undefined,
      price,
      taxRate: Math.max(0, Number(itemTaxRate) || configuredFnbGst),
      gstRate: Math.max(0, Number(itemTaxRate) || configuredFnbGst),
      isVeg: itemIsVeg,
      kitchenStation: itemStation,
      prepTime: Math.max(1, Number(itemPrepTime) || 15),
      variants: variants.length > 0 ? variants : undefined,
      addons: addons.length > 0 ? addons : undefined,
      available: itemAvailable,
      isAvailable: itemAvailable,
      isActive: true,
    };
    await upsertPosMenuItem(record);
    Alert.alert('Menu Saved', `"${record.name}" saved at ${formatMoney(record.price)}.`);
    resetCatalogForm();
  };

  const handleBulkPriceAdjust = async () => {
    const pct = Number(bulkPctInput);
    if (!pct || Number.isNaN(pct)) {
      Alert.alert('Enter %', 'Enter a non-zero % (e.g. 10 for +10% or -5 for -5%).');
      return;
    }
    const updated = state.posItems.map((m) => {
      if (catalogCatFilter !== 'ALL' && m.category !== catalogCatFilter) return m;
      const nextPrice = Math.max(1, Math.round(m.price * (1 + pct / 100)));
      const nextVars = m.variants?.map((v) => ({
        ...v,
        price: v.price > 0 ? Math.max(1, Math.round(v.price * (1 + pct / 100))) : 0,
      }));
      return { ...m, price: nextPrice, variants: nextVars };
    });
    await updateAllPosMenuItems(updated);
    setBulkPctInput('');
    Alert.alert('Bulk Update Complete', `Adjusted prices by ${pct > 0 ? '+' : ''}${pct}%.`);
  };

  const handleSaveCategoryModal = async () => {
    const existing = Array.isArray(state.posCategories) ? [...state.posCategories] : [];
    if (newCatName.trim()) {
      const clean = newCatName.trim();
      if (!existing.some((c) => c.name.toLowerCase() === clean.toLowerCase())) {
        existing.push({ id: `CAT-${Date.now()}`, name: clean, subcategories: [], isActive: true });
      }
      setItemCategory(clean);
      setNewCatName('');
    }
    if (newSubCatName.trim() && (subCatParent || categories[0])) {
      const parent = subCatParent || categories[0];
      const cleanSub = newSubCatName.trim();
      const idx = existing.findIndex((c) => c.name.toLowerCase() === parent.toLowerCase());
      if (idx >= 0) {
        const subs = new Set([...(existing[idx].subcategories || []), cleanSub]);
        existing[idx] = { ...existing[idx], subcategories: Array.from(subs) };
      } else {
        existing.push({ id: `CAT-${Date.now()}-S`, name: parent, subcategories: [cleanSub], isActive: true });
      }
      setNewSubCatName('');
    }
    await savePosCategories(existing);
    setCatModalOpen(false);
    Alert.alert('Categories Updated', 'POS categories synced.');
  };

  // ---------------- ADVANCE FOOD BOOKING ----------------
  const advCalc = useMemo(
    () =>
      computeFoodAdvanceTotals({
        pax: Number(advPax) || 0,
        focPax: Number(advFocPax) || 0,
        ratePerPax: Number(advRatePerPax) || 0,
        gstEnabled: advGstEnabled,
        gstRate: configuredFnbGst,
        advancePaid: Number(advPaid) || 0,
      }),
    [advPax, advFocPax, advRatePerPax, advGstEnabled, configuredFnbGst, advPaid]
  );

  const handleCreateAdvanceFood = async () => {
    if (!advGuest.trim() || !advPhone.trim()) {
      Alert.alert('Missing Details', 'Enter guest name and phone number.');
      return;
    }
    const evDate = (advDate || todayIst).trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(evDate)) {
      Alert.alert('Invalid Date', 'Enter the event date as YYYY-MM-DD.');
      return;
    }
    if (evDate < todayIst) {
      Alert.alert('Invalid Date', `Cannot book a past date (${evDate}). Choose today or a future date.`);
      return;
    }
    if (advCalc.total <= 0) {
      Alert.alert('Missing Details', 'Enter Total PAX and Rate / PAX.');
      return;
    }
    if ((Number(advPaid) || 0) > advCalc.total) {
      Alert.alert('Invalid Amount', `Advance cannot be more than the total ${formatMoney(advCalc.total)}.`);
      return;
    }
    if (advSaving) return;
    setAdvSaving(true);
    const res = await addPosAdvanceBooking({
      guestName: advGuest.trim(),
      phone: advPhone.trim(),
      eventDate: evDate,
      guestsCount: Math.max(1, Number(advPax) || 1),
      focPax: Math.max(0, Number(advFocPax) || 0),
      ratePerPax: Math.max(0, Number(advRatePerPax) || 0),
      menuSummary: advMenu.trim() || `${advPax} PAX @ ₹${advRatePerPax}/PAX`,
      subtotal: advCalc.subtotal,
      gstEnabled: advGstEnabled,
      gstRate: advGstEnabled ? configuredFnbGst : 0,
      gstAmount: advCalc.gst,
      cgst: advCalc.cgst,
      sgst: advCalc.sgst,
      totalAmount: advCalc.total,
      advanceAmount: Math.min(advCalc.total, Math.max(0, Number(advPaid) || 0)),
      paymentMethod: advPayMethod,
    });
    setAdvSaving(false);
    if (!res.ok) {
      Alert.alert('Booking Not Saved', res.error || 'Could not save the booking on the server. Check internet and try again.');
      return;
    }
    setAdvGuest('');
    setAdvPhone('');
    setAdvMenu('');
    setAdvFormOpen(false);
    Alert.alert(
      'Advance Food Booked',
      `${res.bookingNumber || ''} • Total ${formatMoney(advCalc.total)} • Advance ${formatMoney(Number(advPaid) || 0)}`
    );
  };

  const handleUpdateAdvanceFoodStatus = async (advId: string, nextStatus: string, markPaid = false) => {
    const today = getTodayIst();
    const next = (state.posAdvanceBookings || []).map((b: any) => {
      if (b.id !== advId) return b;
      const total = Number(b.totalAmount || 0);
      const due = Math.max(0, Math.round((total - Number(b.advanceAmount || 0)) * 100) / 100);
      const settle = markPaid && due > 0;
      return {
        ...b,
        status: nextStatus,
        advanceAmount: settle ? total : b.advanceAmount,
        balanceAmount: settle ? 0 : b.balanceAmount,
        paymentStatus: settle ? 'Paid' : b.paymentStatus,
        payments: settle
          ? [
              ...(Array.isArray(b.payments) ? b.payments : []),
              {
                id: `FAP-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                method: b.paymentMethod || 'Cash',
                amount: due,
                date: today,
                time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }),
                recordedBy: 'Mobile App',
                paymentType: 'Balance',
              },
            ]
          : b.payments,
        updatedAt: new Date().toISOString(),
      };
    });
    await savePosAdvanceBookings(next);
  };

  // ---------------- POS REPORTS ANALYTICS (EXACT /admin PARITY) ----------------
  const posAnalytics = useMemo(() => {
    const inRange = state.posOrders.filter((o) => {
      if (o.isHeld) return false;
      const d = normalizeDateYmd(o.date || o.dateTime || o.createdAt);
      return matchesQuickDateFilter(d, reportRange, reportFrom, reportTo);
    });

    const active = inRange.filter((o) => !isOrderVoided(o));
    const voided = inRange.filter((o) => isOrderVoided(o));

    const totalSales = r2(active.reduce((s, o) => s + Number(o.grandTotal ?? o.totalAmount ?? 0), 0));
    const totalTax = r2(active.reduce((s, o) => s + Number(o.taxAmount ?? o.gstAmount ?? 0), 0));
    const totalDiscount = r2(active.reduce((s, o) => s + Number(o.discount || 0), 0));
    const totalRefunded = r2(voided.reduce((s, o) => s + Number(o.refundAmount || 0), 0));

    const dineInSales = r2(active.filter((o) => o.orderType === 'Dine In').reduce((s, o) => s + Number(o.grandTotal ?? o.totalAmount ?? 0), 0));
    const takeawaySales = r2(active.filter((o) => o.orderType === 'Takeaway').reduce((s, o) => s + Number(o.grandTotal ?? o.totalAmount ?? 0), 0));
    const roomServiceSales = r2(active.filter((o) => o.orderType === 'Room Service').reduce((s, o) => s + Number(o.grandTotal ?? o.totalAmount ?? 0), 0));
    const roomFolioPosted = r2(active.filter((o) => o.postToRoomBill === true).reduce((s, o) => s + Number(o.grandTotal ?? o.totalAmount ?? 0), 0));
    const directCounterSales = r2(active.filter((o) => o.postToRoomBill !== true).reduce((s, o) => s + Number(o.grandTotal ?? o.totalAmount ?? 0), 0));

    const byMethod: Record<string, number> = { Cash: 0, UPI: 0, Card: 0, 'Bank Transfer': 0, 'Room Folio': 0 };
    active.forEach((o) => {
      const gt = Number(o.grandTotal ?? o.totalAmount ?? 0);
      if (o.postToRoomBill === true || String(o.paymentMethod || '').toLowerCase().includes('room')) {
        byMethod['Room Folio'] = r2(byMethod['Room Folio'] + gt);
      } else if (Array.isArray(o.payments) && o.payments.length > 0) {
        o.payments.forEach((p) => {
          const k = p.method || 'Cash';
          byMethod[k] = r2((byMethod[k] || 0) + Number(p.amount || 0));
        });
      } else if (String(o.paymentStatus || '').toLowerCase() === 'paid') {
        const k = o.paymentMethod || 'Cash';
        byMethod[k] = r2((byMethod[k] || 0) + gt);
      }
    });

    const byProduct: Record<string, { name: string; category: string; qty: number; revenue: number }> = {};
    const byCategory: Record<string, { qty: number; revenue: number }> = {};
    active.forEach((o) => {
      (o.items || []).forEach((it) => {
        const nm = resolveOrderItemName(it);
        const qty = resolveOrderItemQty(it);
        const rev = r2(Number(it.total ?? resolveOrderItemPrice(it) * qty));
        const menuMatch = state.posItems.find((m) => m.id === it.itemId || m.name === nm);
        const cat = menuMatch?.category || 'General F&B';
        if (!byProduct[nm]) byProduct[nm] = { name: nm, category: cat, qty: 0, revenue: 0 };
        byProduct[nm].qty += qty;
        byProduct[nm].revenue = r2(byProduct[nm].revenue + rev);
        if (!byCategory[cat]) byCategory[cat] = { qty: 0, revenue: 0 };
        byCategory[cat].qty += qty;
        byCategory[cat].revenue = r2(byCategory[cat].revenue + rev);
      });
    });

    const overrideRows = active.flatMap((o) =>
      (o.priceOverrides || []).map((po) => ({ ...po, orderNumber: o.orderNumber || o.id }))
    );

    return {
      activeCount: active.length,
      voided,
      totalSales,
      totalTax,
      totalDiscount,
      totalRefunded,
      dineInSales,
      takeawaySales,
      roomServiceSales,
      roomFolioPosted,
      directCounterSales,
      byMethod,
      topProducts: Object.values(byProduct).sort((a, b) => b.revenue - a.revenue),
      categories: Object.entries(byCategory).sort((a, b) => b[1].revenue - a[1].revenue),
      overrideRows,
      pendingKot: active.filter((o) => ['KOT Sent', 'Kitchen Accepted', 'Preparing'].includes(String(o.kotStatus || ''))).length,
      readyKot: active.filter((o) => o.kotStatus === 'Ready').length,
      servedKot: active.filter((o) => o.kotStatus === 'Served' || o.status === 'Completed').length,
    };
  }, [state.posOrders, state.posItems, reportRange, reportFrom, reportTo, todayIst]);

  // Digital Menu QR URL
  const hotelIdStr = session?.hotelId || hotelProfile?.id || 'hotel';
  const qrMenuUrl = `https://directstay.online/menu/${encodeURIComponent(hotelIdStr)}${
    qrLabel.trim() ? `?ref=${encodeURIComponent(qrLabel.trim())}` : ''
  }`;
  const qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=280x280&data=${encodeURIComponent(qrMenuUrl)}`;

  const allowedOrderTypes: Array<'Dine In' | 'Takeaway' | 'Room Service'> = restaurantEnabled
    ? ['Dine In', 'Takeaway', 'Room Service']
    : ['Room Service'];

  return (
    <View style={styles.root}>
      {/* ==================================================================== */}
      {/* POS HEADER BAR (FACILITY STATUS + ACTIVE KOTS + HELD + SALES + SYNC) */}
      {/* ==================================================================== */}
      <View style={styles.posHeader}>
        <View style={styles.posHeaderTop}>
          <View style={{ flex: 1 }}>
            <Text style={styles.posTitle} numberOfLines={1}>
              {outletName}
            </Text>
            <View style={styles.facilityRow}>
              <View style={[styles.facPill, kitchenEnabled ? styles.facPillOn : styles.facPillOff]}>
                <Text style={styles.facPillText}>Kitchen: {kitchenEnabled ? 'ON' : 'OFF'}</Text>
              </View>
              <View style={[styles.facPill, restaurantEnabled ? styles.facPillOn : styles.facPillOff]}>
                <Text style={styles.facPillText}>
                  {restaurantEnabled ? 'Full Outlet' : 'Room Service Only'}
                </Text>
              </View>
            </View>
          </View>
          <TouchableOpacity onPress={refreshLiveState} style={styles.syncChip}>
            <RefreshCw size={13} color={COLORS.goldDark} />
            <Text style={styles.syncChipText}>{syncing ? 'Syncing' : 'Sync'}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.headerMetricsRow}>
          <TouchableOpacity onPress={() => kitchenEnabled && setActiveTab('kds')} style={styles.headerMetricBox}>
            <Text style={styles.hmLabel}>Active KOTs</Text>
            <Text style={styles.hmVal}>{activeKotsCount}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setActiveTab('orders_current')} style={styles.headerMetricBox}>
            <Text style={styles.hmLabel}>Held</Text>
            <Text style={styles.hmVal}>{heldOrders.length}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setActiveTab('reports')} style={styles.headerMetricBox}>
            <Text style={styles.hmLabel}>Today Sales</Text>
            <Text style={[styles.hmVal, { color: COLORS.goldDark }]}>{formatMoney(todaySalesTotal)}</Text>
          </TouchableOpacity>
        </View>
      </View>

      {qrWaiting.length > 0 ? (
        <View style={styles.qrAlertBar}>
          <Text style={styles.qrAlertTitle}>
            {qrWaiting.length > 1 ? `${qrWaiting.length} new QR orders` : 'New QR order'}: accept or reject
          </Text>
          {qrWaiting.map((o) => {
            const place = o.roomNumber ? `Room ${o.roomNumber}` : o.tableNumber ? `Table ${o.tableNumber}` : o.orderType || '';
            const amount = Number((o as any).grandTotal ?? (o as any).total ?? 0) || 0;
            return (
              <View key={o.id} style={styles.qrAlertRow}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.qrAlertTxt} numberOfLines={1}>
                    {o.orderNumber || o.id} · {place}
                  </Text>
                  <Text style={styles.qrAlertSub} numberOfLines={1}>
                    {(o.items || []).length} item{(o.items || []).length === 1 ? '' : 's'}
                    {amount > 0 ? ` · ${formatMoney(amount)}` : ''}
                  </Text>
                </View>
                <TouchableOpacity
                  disabled={qrBusyId === o.id}
                  onPress={() => acceptQrOrder(o)}
                  style={[styles.qrAcceptBtn, qrBusyId === o.id && { opacity: 0.5 }]}
                >
                  <Text style={styles.qrBtnTxt}>Accept</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setVoidTarget(o)} style={styles.qrRejectBtn}>
                  <Text style={styles.qrBtnTxt}>Reject</Text>
                </TouchableOpacity>
              </View>
            );
          })}
        </View>
      ) : null}

      {/* SUB-TAB STRIP (ALL /admin POS SUB-TABS) */}
      <SubTabStrip
        tabs={visibleTabs}
        activeId={activeTab}
        onSelect={(id) => setActiveTab(id as PosSubTab)}
      />

      <ScrollView
        ref={bodyScrollRef}
        style={styles.body}
        contentContainerStyle={[
          styles.bodyContent,
          activeTab === 'terminal' && cart.length > 0 ? { paddingBottom: 96 } : null,
        ]}
        keyboardShouldPersistTaps="handled"
      >
        {/* ================================================================== */}
        {/* 1. POS BILLING TERMINAL                                            */}
        {/* ================================================================== */}
        {activeTab === 'terminal' ? (
          <>
            {editingOrder ? (
              <View style={styles.editBanner}>
                <Text style={styles.editBannerText}>
                  Editing {editingOrder.orderNumber || editingOrder.id}
                </Text>
                <TouchableOpacity onPress={resetTicket} style={styles.editCancelBtn}>
                  <Text style={styles.editCancelText}>Cancel Edit</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {/* Held Orders Quick Strip */}
            {heldOrders.length > 0 ? (
              <View style={styles.heldBar}>
                <Text style={styles.heldBarTitle}>Held Orders ({heldOrders.length}) — Tap to Resume:</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={styles.rowGap6}>
                    {heldOrders.map((ho) => (
                      <TouchableOpacity
                        key={ho.id}
                        onPress={() => loadOrderIntoTicket(ho)}
                        style={styles.heldChip}
                      >
                        <PlayCircle size={12} color={COLORS.amber} />
                        <Text style={styles.heldChipText}>
                          {ho.guestName || ho.tableNumber || ho.orderNumber} ({formatMoney(ho.grandTotal ?? ho.totalAmount)})
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </ScrollView>
              </View>
            ) : null}

            {/* Order Mode & Target Card */}
            <View style={styles.card}>
              <View style={styles.modeSwitchRow}>
                {allowedOrderTypes.map((m) => {
                  const active = orderType === m;
                  return (
                    <TouchableOpacity
                      key={m}
                      onPress={() => setOrderType(m)}
                      style={[styles.modeBtn, active && styles.modeBtnActive]}
                    >
                      <Text style={[styles.modeBtnText, active && styles.modeBtnTextActive]}>{m}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {orderType === 'Dine In' ? (
                <View style={{ gap: 8 }}>
                  <Text style={styles.fieldLabel}>Select Table</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={styles.rowGap6}>
                      {tableConfigs.map((tbl) => {
                        const active = selectedTableNo === tbl.tableNumber;
                        const hasOpen = openOrders.some((o) => o.tableNumber === tbl.tableNumber);
                        return (
                          <TouchableOpacity
                            key={tbl.id}
                            onPress={() => setSelectedTableNo(tbl.tableNumber)}
                            style={[
                              styles.tablePickChip,
                              hasOpen && styles.tablePickOccupied,
                              active && styles.tablePickActive,
                            ]}
                          >
                            <Text
                              style={[
                                styles.tablePickText,
                                active && { color: COLORS.activePillText },
                              ]}
                            >
                              {tbl.tableNumber} ({tbl.capacity}P){hasOpen ? ' • Busy' : ''}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </ScrollView>
                  <View style={styles.twoCol}>
                    <TextInput
                      value={guestName}
                      onChangeText={setGuestName}
                      placeholder="Guest Name (optional)"
                      placeholderTextColor={COLORS.textMuted}
                      style={[styles.input, { flex: 1.4 }]}
                    />
                    <TextInput
                      value={dineInPax}
                      onChangeText={setDineInPax}
                      keyboardType="numeric"
                      placeholder="PAX"
                      placeholderTextColor={COLORS.textMuted}
                      style={[styles.input, { flex: 0.6 }]}
                    />
                    <TextInput
                      value={waiterName}
                      onChangeText={setWaiterName}
                      placeholder="Waiter"
                      placeholderTextColor={COLORS.textMuted}
                      style={[styles.input, { flex: 1 }]}
                    />
                  </View>
                </View>
              ) : null}

              {orderType === 'Takeaway' ? (
                <View style={{ gap: 8 }}>
                  <View style={styles.twoCol}>
                    <TextInput
                      value={guestName}
                      onChangeText={setGuestName}
                      placeholder="Customer Name"
                      placeholderTextColor={COLORS.textMuted}
                      style={[styles.input, { flex: 1 }]}
                    />
                    <TextInput
                      value={guestPhone}
                      onChangeText={setGuestPhone}
                      keyboardType="phone-pad"
                      placeholder="Mobile"
                      placeholderTextColor={COLORS.textMuted}
                      style={[styles.input, { flex: 1 }]}
                    />
                  </View>
                  <View style={styles.twoCol}>
                    <TextInput
                      value={packagingCharge}
                      onChangeText={setPackagingCharge}
                      keyboardType="numeric"
                      placeholder="Packaging ₹"
                      placeholderTextColor={COLORS.textMuted}
                      style={[styles.input, { flex: 1 }]}
                    />
                    <TextInput
                      value={pickupTime}
                      onChangeText={setPickupTime}
                      placeholder="Pickup Time (e.g. 8:30 PM)"
                      placeholderTextColor={COLORS.textMuted}
                      style={[styles.input, { flex: 1 }]}
                    />
                  </View>
                </View>
              ) : null}

              {orderType === 'Room Service' ? (
                <View style={{ gap: 8 }}>
                  <Text style={styles.fieldLabel}>Select Room Number (Dropdown)</Text>
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => setRoomDropdownOpen((p) => !p)}
                    style={[
                      styles.input,
                      {
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        minHeight: 44,
                        borderColor: roomDropdownOpen ? COLORS.gold : COLORS.border,
                        backgroundColor: '#FFFFFF',
                      },
                    ]}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                      <BedDouble size={15} color={COLORS.goldDark} />
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: '700',
                          color: selectedRoomNo ? COLORS.textPrimary : COLORS.textMuted,
                        }}
                        numberOfLines={1}
                      >
                        {selectedRoomNo
                          ? `Room ${selectedRoomNo}${
                              guestName || activeBooking?.guestName
                                ? ` — ${guestName || activeBooking?.guestName}`
                                : ''
                            }`
                          : 'Tap to select Room Number...'}
                      </Text>
                    </View>
                    {roomDropdownOpen ? (
                      <ChevronUp size={16} color={COLORS.goldDark} />
                    ) : (
                      <ChevronDown size={16} color={COLORS.textSecondary} />
                    )}
                  </TouchableOpacity>

                  {roomDropdownOpen ? (
                    <View
                      style={{
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: COLORS.goldBorder,
                        backgroundColor: '#FFFFFF',
                        maxHeight: 220,
                        overflow: 'hidden',
                      }}
                    >
                      <ScrollView nestedScrollEnabled showsVerticalScrollIndicator>
                        {roomServiceOptions.length === 0 ? (
                          <Text style={{ padding: 12, fontSize: 12, color: COLORS.textSecondary }}>
                            No rooms configured yet.
                          </Text>
                        ) : (
                          roomServiceOptions.map((opt) => {
                            const active =
                              String(selectedRoomNo) === String(opt.roomNumber) &&
                              (!opt.bookingId || selectedBookingId === opt.bookingId || !selectedBookingId);
                            return (
                              <TouchableOpacity
                                key={opt.key}
                                onPress={() => {
                                  setSelectedRoomNo(opt.roomNumber);
                                  setSelectedBookingId(opt.bookingId || '');
                                  setGuestName(opt.isInHouse ? opt.guestName : '');
                                  setRoomDropdownOpen(false);
                                }}
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  paddingHorizontal: 12,
                                  paddingVertical: 10,
                                  borderBottomWidth: 1,
                                  borderBottomColor: COLORS.divider,
                                  backgroundColor: active ? COLORS.cream : '#FFFFFF',
                                }}
                              >
                                <View style={{ flex: 1 }}>
                                  <Text style={{ fontSize: 13, fontWeight: '800', color: COLORS.textPrimary }}>
                                    Room {opt.roomNumber} · {opt.guestName}
                                  </Text>
                                </View>
                                <View
                                  style={{
                                    paddingHorizontal: 8,
                                    paddingVertical: 3,
                                    borderRadius: 999,
                                    backgroundColor: opt.isInHouse
                                      ? COLORS.emeraldSoft
                                      : COLORS.neutralSoft,
                                  }}
                                >
                                  <Text
                                    style={{
                                      fontSize: 10,
                                      fontWeight: '800',
                                      color: opt.isInHouse ? COLORS.emerald : COLORS.textSecondary,
                                    }}
                                  >
                                    {opt.status}
                                  </Text>
                                </View>
                              </TouchableOpacity>
                            );
                          })
                        )}
                      </ScrollView>
                    </View>
                  ) : null}

                  <View style={styles.modeSwitchRow}>
                    <TouchableOpacity
                      onPress={() => setPostToRoom(true)}
                      style={[styles.modeBtn, postToRoom && styles.modeBtnActive]}
                    >
                      <Text style={[styles.modeBtnText, postToRoom && styles.modeBtnTextActive]}>
                        Post to Room Folio
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => setPostToRoom(false)}
                      style={[styles.modeBtn, !postToRoom && styles.modeBtnActive]}
                    >
                      <Text style={[styles.modeBtnText, !postToRoom && styles.modeBtnTextActive]}>
                        Direct Counter Settle
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ) : null}
            </View>

            {/* Menu Search & Filters */}
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.cardTitle}>Menu Items ({filteredMenu.length})</Text>
                <TouchableOpacity onPress={() => setCatModalOpen(true)} style={styles.miniGoldBtn}>
                  <Plus size={12} color={COLORS.goldDark} />
                  <Text style={styles.miniGoldBtnText}>Category</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.searchWrap}>
                <Search size={14} color={COLORS.textMuted} />
                <TextInput
                  value={menuSearch}
                  onChangeText={setMenuSearch}
                  placeholder="Search dish, code, category..."
                  placeholderTextColor={COLORS.textMuted}
                  style={styles.searchInput}
                />
                {menuSearch ? (
                  <TouchableOpacity onPress={() => setMenuSearch('')}>
                    <X size={14} color={COLORS.textMuted} />
                  </TouchableOpacity>
                ) : null}
              </View>

              {/* Veg / Non-Veg + Category Pills */}
              <View style={styles.rowGap6}>
                {(['All', 'Veg', 'Non-Veg'] as const).map((vf) => (
                  <TouchableOpacity
                    key={vf}
                    onPress={() => setVegFilter(vf)}
                    style={[styles.filterChip, vegFilter === vf && styles.filterChipActive]}
                  >
                    <Text style={[styles.filterChipText, vegFilter === vf && styles.filterChipTextActive]}>
                      {vf}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={styles.rowGap6}>
                  <TouchableOpacity
                    onPress={() => {
                      setSelectedCategory('ALL');
                      setSelectedSubCategory('ALL');
                    }}
                    style={[styles.filterChip, selectedCategory === 'ALL' && styles.filterChipActive]}
                  >
                    <Text
                      style={[
                        styles.filterChipText,
                        selectedCategory === 'ALL' && styles.filterChipTextActive,
                      ]}
                    >
                      All Categories
                    </Text>
                  </TouchableOpacity>
                  {categories.map((cat) => (
                    <TouchableOpacity
                      key={cat}
                      onPress={() => {
                        setSelectedCategory(cat);
                        setSelectedSubCategory('ALL');
                      }}
                      style={[styles.filterChip, selectedCategory === cat && styles.filterChipActive]}
                    >
                      <Text
                        style={[
                          styles.filterChipText,
                          selectedCategory === cat && styles.filterChipTextActive,
                        ]}
                      >
                        {cat}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </ScrollView>

              {subCategories.length > 0 ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={styles.rowGap6}>
                    <TouchableOpacity
                      onPress={() => setSelectedSubCategory('ALL')}
                      style={[styles.subChip, selectedSubCategory === 'ALL' && styles.subChipActive]}
                    >
                      <Text style={styles.subChipText}>All Sub-cats</Text>
                    </TouchableOpacity>
                    {subCategories.map((sub) => (
                      <TouchableOpacity
                        key={sub}
                        onPress={() => setSelectedSubCategory(sub)}
                        style={[styles.subChip, selectedSubCategory === sub && styles.subChipActive]}
                      >
                        <Text style={styles.subChipText}>{sub}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </ScrollView>
              ) : null}

              {/* Menu Grid */}
              {filteredMenu.length === 0 ? (
                <Text style={styles.emptyText}>No menu dishes match your filter. Add items in Menu & Catalog.</Text>
              ) : (
                <View style={styles.menuGrid}>
                  {filteredMenu.map((item) => {
                    const outOfStock = item.available === false || item.isAvailable === false;
                    const inCartQty = cart
                      .filter((c) => c.item.id === item.id)
                      .reduce((s, c) => s + c.qty, 0);
                    return (
                      <TouchableOpacity
                        key={item.id}
                        disabled={outOfStock}
                        onPress={() => addItemToCart(item)}
                        style={[
                          styles.menuTile,
                          outOfStock && { opacity: 0.45 },
                          inCartQty > 0 && styles.menuTileSelected,
                        ]}
                      >
                        <View style={styles.rowBetween}>
                          <View
                            style={[
                              styles.vegDot,
                              { borderColor: item.isVeg === false ? COLORS.rose : COLORS.emerald },
                            ]}
                          >
                            <View
                              style={[
                                styles.vegInnerDot,
                                { backgroundColor: item.isVeg === false ? COLORS.rose : COLORS.emerald },
                              ]}
                            />
                          </View>
                          {inCartQty > 0 ? (
                            <View style={styles.qtyBadge}>
                              <Text style={styles.qtyBadgeText}>{inCartQty}</Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={styles.menuItemName} numberOfLines={2}>
                          {item.name}
                        </Text>
                        <Text style={styles.menuItemMeta} numberOfLines={1}>
                          {item.category}
                          {item.kitchenStation ? ` • ${item.kitchenStation}` : ''}
                        </Text>
                        <View style={styles.rowBetween}>
                          <Text style={styles.menuItemPrice}>{formatMoney(item.price)}</Text>
                          <Text style={styles.addTag}>{outOfStock ? 'Out' : '+ Add'}</Text>
                        </View>
                        {Array.isArray(item.variants) && item.variants.length > 0 ? (
                          <View style={styles.variantRow}>
                            {item.variants.slice(0, 3).map((v) => (
                              <TouchableOpacity
                                key={v.name}
                                onPress={() => addItemToCart(item, v.name)}
                                style={styles.variantPill}
                              >
                                <Text style={styles.variantPillText}>
                                  {v.name} ₹{v.price}
                                </Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                        ) : null}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </View>

            {/* Current POS Ticket / Cart */}
            <View
              style={[styles.card, { borderColor: COLORS.goldBorder }]}
              onLayout={(e) => {
                ticketCardY.current = e.nativeEvent.layout.y;
              }}
            >
              <View style={styles.rowBetween}>
                <View style={styles.rowGap6}>
                  <UtensilsCrossed size={15} color={COLORS.goldDark} />
                  <Text style={styles.cardTitle}>
                    Current Ticket ({cart.reduce((s, c) => s + c.qty, 0)} Qty)
                  </Text>
                </View>
                {cart.length > 0 ? (
                  <TouchableOpacity onPress={resetTicket}>
                    <Text style={styles.clearLink}>Clear</Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              {cart.length === 0 ? (
                <Text style={styles.emptyText}>Tap any menu item above to start an order ticket.</Text>
              ) : (
                <>
                  {cart.map((line) => {
                    const cfg = getConfiguredMenuUnitPrice(line.item, line.variant, line.addons);
                    const effPrice =
                      line.customUnitPrice !== undefined ? line.customUnitPrice : cfg.configuredUnitPrice;
                    return (
                      <View key={line.lineId} style={styles.cartRow}>
                        <View style={{ flex: 1, gap: 4 }}>
                          <Text style={styles.cartName}>
                            {line.item.name}
                            {line.variant ? ` (${line.variant})` : ''}
                          </Text>
                          <View style={styles.rowGap6}>
                            <Text style={styles.cartSub}>Rate ₹</Text>
                            <TextInput
                              value={String(effPrice)}
                              onChangeText={(txt) => updateCartCustomPrice(line.lineId, txt)}
                              keyboardType="numeric"
                              style={styles.miniPriceInput}
                            />
                            <Text style={styles.cartLineTotal}>
                              = {formatMoney(effPrice * line.qty)}
                            </Text>
                          </View>
                          <TextInput
                            value={line.notes || ''}
                            onChangeText={(txt) => updateCartNote(line.lineId, txt)}
                            placeholder="Kitchen note (e.g. Less spicy, no onion)"
                            placeholderTextColor={COLORS.textMuted}
                            style={styles.noteMiniInput}
                          />
                        </View>
                        <View style={styles.qtyControl}>
                          <TouchableOpacity
                            onPress={() => updateCartQty(line.lineId, -1)}
                            style={styles.qtyBtn}
                          >
                            <Minus size={13} color={COLORS.textPrimary} />
                          </TouchableOpacity>
                          <Text style={styles.qtyNum}>{line.qty}</Text>
                          <TouchableOpacity
                            onPress={() => updateCartQty(line.lineId, 1)}
                            style={styles.qtyBtn}
                          >
                            <Plus size={13} color={COLORS.textPrimary} />
                          </TouchableOpacity>
                        </View>
                      </View>
                    );
                  })}

                  {/* Discount, GST Toggle, Negotiated Final Total */}
                  <View style={styles.billAdjustBox}>
                    <View style={styles.rowBetween}>
                      <TouchableOpacity
                        onPress={() => setGstEnabled((v) => !v)}
                        style={[styles.gstToggleBtn, gstEnabled && styles.gstToggleBtnOn]}
                      >
                        <Text style={[styles.gstToggleText, gstEnabled && { color: COLORS.emerald }]}>
                          {gstEnabled ? `✓ GST ${configuredFnbGst}% ON` : 'Without GST (0%)'}
                        </Text>
                      </TouchableOpacity>
                      <View style={styles.rowGap6}>
                        <TouchableOpacity
                          onPress={() => setDiscountType((t) => (t === 'Fixed' ? 'Percent' : 'Fixed'))}
                          style={styles.discTypeBtn}
                        >
                          <Text style={styles.discTypeText}>
                            Disc {discountType === 'Percent' ? '%' : '₹'}
                          </Text>
                        </TouchableOpacity>
                        <TextInput
                          value={discountValue}
                          onChangeText={setDiscountValue}
                          keyboardType="numeric"
                          placeholder="0"
                          style={styles.discInput}
                        />
                      </View>
                    </View>

                    <View style={styles.summaryRow}>
                      <Text style={styles.sumLabel}>Subtotal</Text>
                      <Text style={styles.sumVal}>{formatMoney(billSummary.subtotal)}</Text>
                    </View>
                    {billSummary.totalDiscount > 0 ? (
                      <View style={styles.summaryRow}>
                        <Text style={styles.sumLabel}>Discount</Text>
                        <Text style={[styles.sumVal, { color: COLORS.rose }]}>
                          -{formatMoney(billSummary.totalDiscount)}
                        </Text>
                      </View>
                    ) : null}
                    {gstEnabled ? (
                      <View style={styles.summaryRow}>
                        <Text style={styles.sumLabel}>
                          GST ({billSummary.effectiveGstRate || configuredFnbGst}% = CGST + SGST)
                        </Text>
                        <Text style={styles.sumVal}>{formatMoney(billSummary.taxAmount)}</Text>
                      </View>
                    ) : null}
                    <View style={styles.grandRow}>
                      <Text style={styles.grandLabel}>Grand Total</Text>
                      <Text style={styles.grandVal}>{formatMoney(billSummary.grandTotal)}</Text>
                    </View>
                  </View>

                  {/* Ticket Action Buttons */}
                  <View style={styles.ticketBtnRow}>
                    <TouchableOpacity
                      disabled={savingOrder}
                      onPress={() => handleSubmitOrder('hold')}
                      style={styles.holdBtn}
                    >
                      <PauseCircle size={14} color={COLORS.amber} />
                      <Text style={styles.holdBtnText}>Hold</Text>
                    </TouchableOpacity>
                    {kitchenEnabled ? (
                      <TouchableOpacity
                        disabled={savingOrder}
                        onPress={() => handleSubmitOrder('open_kot')}
                        style={styles.openKotBtn}
                      >
                        <ChefHat size={14} color={COLORS.blue} />
                        <Text style={styles.openKotBtnText} numberOfLines={1}>
                          Send KOT
                        </Text>
                      </TouchableOpacity>
                    ) : null}
                    <TouchableOpacity
                      disabled={savingOrder}
                      onPress={() => {
                        if (orderType === 'Room Service' && postToRoom) {
                          handleSubmitOrder('settle');
                        } else {
                          setCashTendered(String(Math.round(billSummary.grandTotal)));
                          setCheckoutModalOpen(true);
                        }
                      }}
                      style={styles.settleBtn}
                    >
                      <Text style={styles.settleBtnText}>
                        {orderType === 'Room Service' && postToRoom
                          ? 'Post to Room'
                          : 'Settle Bill'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}
            </View>
          </>
        ) : null}

        {/* ================================================================== */}
        {/* 2. ADVANCE FOOD BOOKING                                            */}
        {/* ================================================================== */}
        {activeTab === 'advance_booking' ? (
          <>
            {advFormOpen ? (
            <View style={styles.card}>
                <View style={styles.rowGap6}>
                  <CalendarPlus size={16} color={COLORS.goldDark} />
                  <Text style={styles.cardTitle}>New Advance Food / Banquet Booking</Text>
                </View>
                <View style={styles.twoCol}>
                  <TextInput
                    value={advGuest}
                    onChangeText={setAdvGuest}
                    placeholder="Guest / Event Host *"
                    placeholderTextColor={COLORS.textMuted}
                    style={[styles.input, { flex: 1 }]}
                  />
                  <TextInput
                    value={advPhone}
                    onChangeText={setAdvPhone}
                    keyboardType="phone-pad"
                    placeholder="Phone *"
                    placeholderTextColor={COLORS.textMuted}
                    style={[styles.input, { flex: 1 }]}
                  />
                </View>
                <View style={styles.twoCol}>
                  <Text style={{ flex: 1, fontSize: 10.5, fontWeight: '800', color: COLORS.textSecondary }}>Event date</Text>
                  <Text style={{ flex: 0.6, fontSize: 10.5, fontWeight: '800', color: COLORS.textSecondary }}>Total PAX</Text>
                  <Text style={{ flex: 0.5, fontSize: 10.5, fontWeight: '800', color: COLORS.textSecondary }}>FOC</Text>
                </View>
                <View style={styles.twoCol}>
                  <TextInput
                    value={advDate}
                    onChangeText={setAdvDate}
                    placeholder="Event Date (YYYY-MM-DD)"
                    placeholderTextColor={COLORS.textMuted}
                    style={[styles.input, { flex: 1 }]}
                  />
                  <TextInput
                    value={advPax}
                    onChangeText={setAdvPax}
                    keyboardType="numeric"
                    placeholder="Total PAX"
                    placeholderTextColor={COLORS.textMuted}
                    style={[styles.input, { flex: 0.6 }]}
                  />
                  <TextInput
                    value={advFocPax}
                    onChangeText={setAdvFocPax}
                    keyboardType="numeric"
                    placeholder="FOC"
                    placeholderTextColor={COLORS.textMuted}
                    style={[styles.input, { flex: 0.5 }]}
                  />
                </View>
                <View style={styles.twoCol}>
                  <Text style={{ flex: 1, fontSize: 10.5, fontWeight: '800', color: COLORS.textSecondary }}>Rate / PAX ₹</Text>
                  <Text style={{ flex: 1, fontSize: 10.5, fontWeight: '800', color: COLORS.textSecondary }}>Advance paid ₹</Text>
                </View>
                <View style={styles.twoCol}>
                  <TextInput
                    value={advRatePerPax}
                    onChangeText={setAdvRatePerPax}
                    keyboardType="numeric"
                    placeholder="Rate / PAX ₹"
                    placeholderTextColor={COLORS.textMuted}
                    style={[styles.input, { flex: 1 }]}
                  />
                  <TextInput
                    value={advPaid}
                    onChangeText={setAdvPaid}
                    keyboardType="numeric"
                    placeholder="Advance Paid ₹"
                    placeholderTextColor={COLORS.textMuted}
                    style={[styles.input, { flex: 1 }]}
                  />
                </View>
                <TextInput
                  value={advMenu}
                  onChangeText={setAdvMenu}
                  placeholder="Menu Summary / Notes (e.g. Welcome Drink + Paneer Buffet)"
                  placeholderTextColor={COLORS.textMuted}
                  style={styles.input}
                />
                <View style={styles.rowBetween}>
                  <TouchableOpacity
                    onPress={() => setAdvGstEnabled((v) => !v)}
                    style={[styles.gstToggleBtn, advGstEnabled && styles.gstToggleBtnOn]}
                  >
                    <Text style={styles.gstToggleText}>
                      {advGstEnabled ? `GST ${configuredFnbGst}% ON` : 'Without GST'}
                    </Text>
                  </TouchableOpacity>
                  <View style={styles.rowGap6}>
                    {(['UPI', 'Cash', 'Card', 'Bank Transfer'] as const).map((pm) => (
                      <TouchableOpacity
                        key={pm}
                        onPress={() => setAdvPayMethod(pm)}
                        style={[styles.filterChip, advPayMethod === pm && styles.filterChipActive]}
                      >
                        <Text
                          style={[
                            styles.filterChipText,
                            advPayMethod === pm && styles.filterChipTextActive,
                          ]}
                        >
                          {pm}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
                <View style={styles.billAdjustBox}>
                  <View style={styles.summaryRow}>
                    <Text style={styles.sumLabel}>Subtotal + GST ({formatMoney(advCalc.gst)})</Text>
                    <Text style={styles.sumVal}>{formatMoney(advCalc.total)}</Text>
                  </View>
                  <View style={styles.summaryRow}>
                    <Text style={styles.sumLabel}>Balance Remaining</Text>
                    <Text style={[styles.sumVal, { color: COLORS.rose }]}>{formatMoney(advCalc.balance)}</Text>
                  </View>
                </View>
                <TouchableOpacity onPress={handleCreateAdvanceFood} style={styles.primaryDarkBtn}>
                  <Text style={styles.primaryDarkBtnText}>Save Advance Food Booking</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={[styles.cardTitle, { flex: 1 }]}>
                  Advance Food Bookings ({(state.posAdvanceBookings || []).length})
                </Text>
                <TouchableOpacity
                  onPress={() => setAdvFormOpen((v) => !v)}
                  style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: advFormOpen ? COLORS.cream : COLORS.gold }}
                >
                  <Text style={{ fontSize: 12, fontWeight: '800', color: COLORS.espresso }}>
                    {advFormOpen ? 'Close' : '+ Add Booking'}
                  </Text>
                </TouchableOpacity>
              </View>
              <DateFilterBar
                activeFilter={advDateFilter}
                onChangeFilter={setAdvDateFilter}
                fromDate={advFrom}
                toDate={advTo}
                onChangeFromDate={setAdvFrom}
                onChangeToDate={setAdvTo}
                embedded
                showForward
                showUpcoming
              />
              {(state.posAdvanceBookings || []).filter((adv: any) => matchesQuickDateFilter(adv.eventDate, advDateFilter, advFrom, advTo)).length === 0 ? (
                <Text style={styles.emptyText}>No advance food bookings recorded yet.</Text>
              ) : (
                (state.posAdvanceBookings || []).filter((adv: any) => matchesQuickDateFilter(adv.eventDate, advDateFilter, advFrom, advTo)).map((adv: any) => (
                  <View key={adv.id} style={styles.orderCard}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.orderTitle}>
                        {foodAdvanceView(adv).name} ({foodAdvanceView(adv).pax || 1} PAX)
                      </Text>
                      <View style={styles.statusChip}>
                        <Text style={styles.statusChipText}>{adv.status || 'Confirmed'}</Text>
                      </View>
                    </View>
                    <Text style={styles.orderSub}>
                      {foodAdvanceView(adv).bookingNo ? `${foodAdvanceView(adv).bookingNo} • ` : ''}Event: {adv.eventDate}
                      {foodAdvanceView(adv).eventTime ? ` ${foodAdvanceView(adv).eventTime}` : ''}
                      {foodAdvanceView(adv).phone ? ` • Ph: ${foodAdvanceView(adv).phone}` : ''}
                      {foodAdvanceView(adv).menu ? ` • ${foodAdvanceView(adv).menu}` : ''}
                    </Text>
                    <Text style={styles.orderSub}>
                      Total {formatMoney(adv.totalAmount)} • Paid {formatMoney(adv.advanceAmount)} • Balance{' '}
                      {formatMoney(adv.balanceAmount)}
                    </Text>
                    {adv.status !== 'Cancelled' && adv.status !== 'Completed' ? (
                      <View style={styles.orderActionRow}>
                        {Number(adv.balanceAmount || 0) > 0 ? (
                          <TouchableOpacity
                            onPress={() => handleUpdateAdvanceFoodStatus(adv.id, 'Completed', true)}
                            style={styles.actBtnEmerald}
                          >
                            <Text style={styles.actBtnWhiteText}>Settle Full & Complete</Text>
                          </TouchableOpacity>
                        ) : null}
                        <TouchableOpacity
                          onPress={() => handleUpdateAdvanceFoodStatus(adv.id, 'Cancelled', false)}
                          style={styles.actBtnRose}
                        >
                          <Text style={styles.actBtnRoseText}>Cancel</Text>
                        </TouchableOpacity>
                      </View>
                    ) : null}
                  </View>
                ))
              )}
            </View>
          </>
        ) : null}

        {/* ================================================================== */}
        {/* 3. KITCHEN DISPLAY SYSTEM (KDS / KOT)                              */}
        {/* ================================================================== */}
        {activeTab === 'kds' ? (
          <View style={styles.card}>
            <View style={styles.rowBetween}>
              <View style={styles.rowGap6}>
                <ChefHat size={16} color={COLORS.goldDark} />
                <Text style={styles.cardTitle}>Live Kitchen Display ({kdsOrders.length})</Text>
              </View>
              <TouchableOpacity
                onPress={() => setShowServedKds((v) => !v)}
                style={[styles.filterChip, showServedKds && styles.filterChipActive]}
              >
                <Text style={[styles.filterChipText, showServedKds && styles.filterChipTextActive]}>
                  {showServedKds ? 'Hide Served' : 'Show Served'}
                </Text>
              </TouchableOpacity>
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.rowGap6}>
                {KITCHEN_STATIONS.map((st) => (
                  <TouchableOpacity
                    key={st}
                    onPress={() => setKdsStation(st)}
                    style={[styles.filterChip, kdsStation === st && styles.filterChipActive]}
                  >
                    <Text style={[styles.filterChipText, kdsStation === st && styles.filterChipTextActive]}>
                      {st}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>

            {kdsOrders.length === 0 ? (
              <Text style={styles.emptyText}>All kitchen tickets are served! No pending KOTs.</Text>
            ) : (
              kdsOrders.map((ord) => {
                const stage = ord.kotStatus || (ord.status === 'Completed' ? 'Served' : 'KOT Sent');
                const nextLabel =
                  stage === 'KOT Sent'
                    ? 'Accept KOT →'
                    : stage === 'Kitchen Accepted'
                    ? 'Start Preparing →'
                    : stage === 'Preparing'
                    ? 'Mark Ready →'
                    : stage === 'Ready'
                    ? 'Mark Served →'
                    : 'Served';
                return (
                  <View key={ord.id} style={styles.kdsCard}>
                    <View style={styles.rowBetween}>
                      <View>
                        <Text style={styles.orderTitle}>
                          {ord.kotNumber || ord.orderNumber || ord.id} • {ord.orderType}
                        </Text>
                        <Text style={styles.orderSub}>
                          {ord.roomNumber
                            ? `Room ${ord.roomNumber}`
                            : ord.tableNumber
                            ? `Table ${ord.tableNumber}`
                            : ord.guestName || 'Walk-in'}{' '}
                          • {ord.dateTime || ord.date}
                        </Text>
                      </View>
                      <View style={styles.statusChip}>
                        <Text style={styles.statusChipText}>{stage}</Text>
                      </View>
                    </View>

                    {(ord.items || []).map((it, idx) => (
                      <TouchableOpacity
                        key={`${ord.id}-${idx}`}
                        onPress={() => toggleItemKotStatus(ord, idx)}
                        style={styles.kdsItemRow}
                      >
                        <Text style={styles.kdsItemName}>
                          {resolveOrderItemQty(it)} × {resolveOrderItemName(it)}
                          {it.variant ? ` (${it.variant})` : ''}
                        </Text>
                        <Text style={styles.kdsItemStage}>{it.itemStatus || 'Pending'}</Text>
                      </TouchableOpacity>
                    ))}

                    {ord.instructions ? (
                      <Text style={styles.kdsNote}>Note: {ord.instructions}</Text>
                    ) : null}

                    <View style={styles.orderActionRow}>
                      {stage !== 'Served' ? (
                        <TouchableOpacity
                          onPress={() => advanceKotStage(ord)}
                          style={styles.actBtnDark}
                        >
                          <Text style={styles.actBtnGoldText}>{nextLabel}</Text>
                        </TouchableOpacity>
                      ) : null}
                      <TouchableOpacity
                        onPress={() =>
                          mobilePrint.printHtml(
                            renderPosKotThermalHtml(ord, hotelProfile),
                            `KOT ${ord.orderNumber}`
                          )
                        }
                        style={styles.actBtnOutline}
                      >
                        <Printer size={12} color={COLORS.textPrimary} />
                        <Text style={styles.actBtnOutlineText}>Print KOT</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        ) : null}

        {/* ================================================================== */}
        {/* 4. CURRENT OPEN ORDERS                                             */}
        {/* ================================================================== */}
        {activeTab === 'orders_current' ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              Open Checks & Active Orders ({openOrders.length + heldOrders.length})
            </Text>
            {openOrders.length === 0 && heldOrders.length === 0 ? (
              <Text style={styles.emptyText}>No open or held orders right now.</Text>
            ) : (
              [...heldOrders, ...openOrders].map((ord) => {
                const tax = computePosDisplayTaxBreakdown(ord, configuredFnbGst);
                return (
                  <View key={ord.id} style={styles.orderCard}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.orderTitle}>
                        {ord.orderNumber || ord.id} • {ord.orderType}
                      </Text>
                      <Text style={styles.orderAmount}>{formatMoney(tax.grandTotal)}</Text>
                    </View>
                    <Text style={styles.orderSub}>
                      {ord.roomNumber ? `Rm ${ord.roomNumber} • ` : ord.tableNumber ? `Tbl ${ord.tableNumber} • ` : ''}
                      {ord.guestName || 'Guest'} • {ord.isHeld ? 'HELD' : ord.paymentStatus}
                    </Text>
                    <Text style={styles.orderItemsText} numberOfLines={2}>
                      {(ord.items || [])
                        .map((it) => `${resolveOrderItemName(it)} ×${resolveOrderItemQty(it)}`)
                        .join(', ')}
                    </Text>
                    <View style={styles.orderActionRow}>
                      <TouchableOpacity
                        onPress={() => loadOrderIntoTicket(ord)}
                        style={styles.actBtnOutline}
                      >
                        <Edit3 size={12} color={COLORS.textPrimary} />
                        <Text style={styles.actBtnOutlineText}>{ord.isHeld ? 'Resume' : 'Edit'}</Text>
                      </TouchableOpacity>
                      {!ord.isHeld && !ord.postToRoomBill && tax.balanceDue > 0.5 ? (
                        <TouchableOpacity
                          onPress={() => {
                            setSettleOrderTarget(ord);
                            setSettlePayAmt(String(tax.balanceDue));
                          }}
                          style={styles.actBtnEmerald}
                        >
                          <Text style={styles.actBtnWhiteText}>Settle {formatMoney(tax.balanceDue)}</Text>
                        </TouchableOpacity>
                      ) : null}
                      <TouchableOpacity
                        onPress={() => {
                          setVoidTarget(ord);
                          setVoidRefund(String(tax.amountPaid));
                        }}
                        style={styles.actBtnRose}
                      >
                        <Ban size={12} color={COLORS.rose} />
                        <Text style={styles.actBtnRoseText}>Void</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })
            )}
          </View>
        ) : null}

        {/* ================================================================== */}
        {/* 5. ORDER HISTORY & INVOICES                                        */}
        {/* ================================================================== */}
        {activeTab === 'orders_history' ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Order History & Invoices ({historyOrders.length})</Text>
            <View style={styles.searchWrap}>
              <Search size={14} color={COLORS.textMuted} />
              <TextInput
                value={historySearch}
                onChangeText={setHistorySearch}
                placeholder="Search KOT #, guest, room, table, dish..."
                placeholderTextColor={COLORS.textMuted}
                style={styles.searchInput}
              />
            </View>
            <DateFilterBar
              activeFilter={historyDateFilter}
              onChangeFilter={setHistoryDateFilter}
              fromDate={historyFrom}
              toDate={historyTo}
              onChangeFromDate={setHistoryFrom}
              onChangeToDate={setHistoryTo}
                embedded
            />
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.rowGap6}>
                {(['All', 'Dine In', 'Takeaway', 'Room Service', 'Voided'] as const).map((m) => (
                  <TouchableOpacity
                    key={m}
                    onPress={() => setHistoryModeFilter(m)}
                    style={[styles.subChip, historyModeFilter === m && styles.subChipActive]}
                  >
                    <Text style={styles.subChipText}>{m}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>

            {historyOrders.length === 0 ? (
              <Text style={styles.emptyText}>No POS orders match the selected filters.</Text>
            ) : (
              historyOrders.map((ord) => {
                const tax = computePosDisplayTaxBreakdown(ord, configuredFnbGst);
                const voided = isOrderVoided(ord);
                return (
                  <View key={ord.id} style={[styles.orderCard, voided && { opacity: 0.7 }]}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.orderTitle}>
                        {ord.orderNumber || ord.id} • {ord.orderType}
                      </Text>
                      <Text style={styles.orderAmount}>{formatMoney(tax.grandTotal)}</Text>
                    </View>
                    <Text style={styles.orderSub}>
                      {ord.dateTime || ord.date} •{' '}
                      {ord.roomNumber ? `Rm ${ord.roomNumber}` : ord.tableNumber ? `Tbl ${ord.tableNumber}` : 'Counter'}{' '}
                      • {ord.guestName || 'Walk-in'}
                    </Text>
                    <Text style={styles.orderItemsText}>
                      {(ord.items || [])
                        .map((it) => `${resolveOrderItemName(it)} ×${resolveOrderItemQty(it)}`)
                        .join(', ')}
                    </Text>
                    <View style={styles.rowBetween}>
                      <Text style={styles.orderSub}>
                        {voided
                          ? `VOIDED: ${ord.voidReason || 'Cancelled'}`
                          : `${ord.paymentMethod || 'Cash'} • ${ord.paymentStatus}`}
                      </Text>
                      <Text style={styles.orderSub}>
                        {tax.isNoGst ? 'No GST' : `GST ${formatMoney(tax.taxTotal)}`}
                      </Text>
                    </View>
                    <View style={styles.orderActionRow}>
                      <TouchableOpacity
                        onPress={() =>
                          mobilePrint.printHtml(
                            renderPosFoodInvoiceHtml(ord, hotelProfile, 'thermal'),
                            `Thermal Bill ${ord.orderNumber}`
                          )
                        }
                        style={styles.actBtnOutline}
                      >
                        <Receipt size={12} color={COLORS.textPrimary} />
                        <Text style={styles.actBtnOutlineText}>80mm Bill</Text>
                      </TouchableOpacity>
                      {a4Enabled ? (
                        <TouchableOpacity
                          onPress={() =>
                            mobilePrint.sharePdfFromHtml(
                              renderPosFoodInvoiceHtml(ord, hotelProfile, 'a4'),
                              `Food Invoice ${ord.orderNumber}`
                            )
                          }
                          style={styles.actBtnOutline}
                        >
                          <Printer size={12} color={COLORS.textPrimary} />
                          <Text style={styles.actBtnOutlineText}>A4 PDF</Text>
                        </TouchableOpacity>
                      ) : null}
                      {!voided && !ord.postToRoomBill && tax.balanceDue > 0.5 ? (
                        <TouchableOpacity
                          onPress={() => {
                            setSettleOrderTarget(ord);
                            setSettlePayAmt(String(tax.balanceDue));
                          }}
                          style={styles.actBtnEmerald}
                        >
                          <Text style={styles.actBtnWhiteText}>Settle</Text>
                        </TouchableOpacity>
                      ) : null}
                      {!voided ? (
                        <TouchableOpacity
                          onPress={() => {
                            setVoidTarget(ord);
                            setVoidRefund(String(tax.amountPaid));
                          }}
                          style={styles.actBtnRose}
                        >
                          <Text style={styles.actBtnRoseText}>Void</Text>
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity
                          onPress={() => deletePosOrder(ord.id)}
                          style={styles.actBtnRose}
                        >
                          <Trash2 size={12} color={COLORS.rose} />
                          <Text style={styles.actBtnRoseText}>Delete</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                );
              })
            )}
          </View>
        ) : null}

        {/* ================================================================== */}
        {/* 6. RESTAURANT TABLES MANAGER                                       */}
        {/* ================================================================== */}
        {activeTab === 'tables' ? (
          <>
            <View style={styles.card}>
              <View style={styles.rowGap6}>
                <Grid size={15} color={COLORS.goldDark} />
                <Text style={styles.cardTitle}>
                  {editingTableOrig ? `Edit Table ${editingTableOrig}` : 'Add Restaurant Table'}
                </Text>
              </View>
              <View style={styles.twoCol}>
                <TextInput
                  value={tblNoInput}
                  onChangeText={setTblNoInput}
                  placeholder="Table No (e.g. T-07)"
                  placeholderTextColor={COLORS.textMuted}
                  style={[styles.input, { flex: 1 }]}
                />
                <TextInput
                  value={tblFloorInput}
                  onChangeText={setTblFloorInput}
                  placeholder="Floor / Zone"
                  placeholderTextColor={COLORS.textMuted}
                  style={[styles.input, { flex: 1 }]}
                />
                <TextInput
                  value={tblCapInput}
                  onChangeText={setTblCapInput}
                  keyboardType="numeric"
                  placeholder="Seats"
                  placeholderTextColor={COLORS.textMuted}
                  style={[styles.input, { flex: 0.6 }]}
                />
              </View>
              <View style={styles.twoCol}>
                <TouchableOpacity onPress={handleSaveTable} style={[styles.primaryDarkBtn, { flex: 1 }]}>
                  <Text style={styles.primaryDarkBtnText}>
                    {editingTableOrig ? 'Update Table' : 'Add Table'}
                  </Text>
                </TouchableOpacity>
                {editingTableOrig ? (
                  <TouchableOpacity
                    onPress={() => {
                      setEditingTableOrig(null);
                      setTblNoInput('');
                    }}
                    style={styles.actBtnOutline}
                  >
                    <Text style={styles.actBtnOutlineText}>Cancel</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Live Floor Plan ({tableConfigs.length} Tables)</Text>
              <View style={styles.menuGrid}>
                {tableConfigs.map((tbl) => {
                  const running = openOrders.filter((o) => o.tableNumber === tbl.tableNumber);
                  const runningTotal = r2(
                    running.reduce((s, o) => s + Number(o.grandTotal ?? o.totalAmount ?? 0), 0)
                  );
                  const occupied = running.length > 0;
                  return (
                    <View
                      key={tbl.id}
                      style={[
                        styles.tableTile,
                        occupied ? styles.tableTileBusy : styles.tableTileFree,
                      ]}
                    >
                      <View style={styles.rowBetween}>
                        <Text style={styles.orderTitle}>{tbl.tableNumber}</Text>
                        <Text
                          style={[
                            styles.statusChipText,
                            { color: occupied ? COLORS.rose : COLORS.emerald },
                          ]}
                        >
                          {occupied ? 'Occupied' : 'Available'}
                        </Text>
                      </View>
                      <Text style={styles.orderSub}>
                        {tbl.floor || 'Main Hall'} • {tbl.capacity} Seats
                      </Text>
                      {occupied ? (
                        <Text style={[styles.orderAmount, { fontSize: 13 }]}>
                          Running: {formatMoney(runningTotal)}
                        </Text>
                      ) : null}
                      <View style={styles.orderActionRow}>
                        <TouchableOpacity
                          onPress={() => {
                            setOrderType('Dine In');
                            setSelectedTableNo(tbl.tableNumber);
                            setActiveTab('terminal');
                          }}
                          style={styles.actBtnDark}
                        >
                          <Text style={styles.actBtnGoldText}>Order</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => {
                            setEditingTableOrig(tbl.tableNumber);
                            setTblNoInput(tbl.tableNumber);
                            setTblFloorInput(tbl.floor || 'Main Hall');
                            setTblCapInput(String(tbl.capacity));
                          }}
                          style={styles.actBtnOutline}
                        >
                          <Edit3 size={11} color={COLORS.textPrimary} />
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => handleDeleteTable(tbl.tableNumber)}
                          style={styles.actBtnRose}
                        >
                          <Trash2 size={11} color={COLORS.rose} />
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>
          </>
        ) : null}

        {/* ================================================================== */}
        {/* 7. MENU & CATEGORY CATALOG MANAGER                                 */}
        {/* ================================================================== */}
        {activeTab === 'catalog' ? (
          <>
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.cardTitle}>
                  {editingItemId ? 'Edit Menu Product' : 'Add Menu Product'}
                </Text>
                <TouchableOpacity onPress={() => setCatModalOpen(true)} style={styles.miniGoldBtn}>
                  <Plus size={12} color={COLORS.goldDark} />
                  <Text style={styles.miniGoldBtnText}>Manage Categories</Text>
                </TouchableOpacity>
              </View>
              <View style={styles.twoCol}>
                <TextInput
                  value={itemName}
                  onChangeText={setItemName}
                  placeholder="Dish / Product Name *"
                  placeholderTextColor={COLORS.textMuted}
                  style={[styles.input, { flex: 1.5 }]}
                />
                <TextInput
                  value={itemCode}
                  onChangeText={setItemCode}
                  placeholder="SKU Code"
                  placeholderTextColor={COLORS.textMuted}
                  style={[styles.input, { flex: 0.8 }]}
                />
              </View>
              <View style={styles.twoCol}>
                <TextInput
                  value={itemCategory}
                  onChangeText={setItemCategory}
                  placeholder="Category"
                  placeholderTextColor={COLORS.textMuted}
                  style={[styles.input, { flex: 1 }]}
                />
                <TextInput
                  value={itemSubCategory}
                  onChangeText={setItemSubCategory}
                  placeholder="Sub-Category"
                  placeholderTextColor={COLORS.textMuted}
                  style={[styles.input, { flex: 1 }]}
                />
              </View>
              <View style={styles.twoCol}>
                <TextInput
                  value={itemPrice}
                  onChangeText={setItemPrice}
                  keyboardType="numeric"
                  placeholder="Selling Price ₹ *"
                  placeholderTextColor={COLORS.textMuted}
                  style={[styles.input, { flex: 1 }]}
                />
                <TextInput
                  value={itemTaxRate}
                  onChangeText={setItemTaxRate}
                  keyboardType="numeric"
                  placeholder="GST %"
                  placeholderTextColor={COLORS.textMuted}
                  style={[styles.input, { flex: 0.7 }]}
                />
                <TextInput
                  value={itemPrepTime}
                  onChangeText={setItemPrepTime}
                  keyboardType="numeric"
                  placeholder="Prep min"
                  placeholderTextColor={COLORS.textMuted}
                  style={[styles.input, { flex: 0.7 }]}
                />
              </View>
              <TextInput
                value={itemVariantsText}
                onChangeText={setItemVariantsText}
                placeholder="Variants (e.g. Half:180, Full:300)"
                placeholderTextColor={COLORS.textMuted}
                style={styles.input}
              />
              <TextInput
                value={itemAddonsText}
                onChangeText={setItemAddonsText}
                placeholder="Add-ons (e.g. Extra Cheese:40, Butter:20)"
                placeholderTextColor={COLORS.textMuted}
                style={styles.input}
              />
              <View style={styles.rowBetween}>
                <View style={styles.rowGap6}>
                  <TouchableOpacity
                    onPress={() => setItemIsVeg(true)}
                    style={[styles.filterChip, itemIsVeg && styles.filterChipActive]}
                  >
                    <Text style={[styles.filterChipText, itemIsVeg && styles.filterChipTextActive]}>Veg</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setItemIsVeg(false)}
                    style={[styles.filterChip, !itemIsVeg && styles.filterChipActive]}
                  >
                    <Text style={[styles.filterChipText, !itemIsVeg && styles.filterChipTextActive]}>
                      Non-Veg
                    </Text>
                  </TouchableOpacity>
                </View>
                <TouchableOpacity
                  onPress={() => setItemAvailable((v) => !v)}
                  style={[styles.gstToggleBtn, itemAvailable && styles.gstToggleBtnOn]}
                >
                  <Text style={styles.gstToggleText}>
                    {itemAvailable ? 'In Stock' : 'Out of Stock'}
                  </Text>
                </TouchableOpacity>
              </View>

              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={styles.rowGap6}>
                  {KITCHEN_STATIONS.slice(1).map((st) => (
                    <TouchableOpacity
                      key={st}
                      onPress={() => setItemStation(st)}
                      style={[styles.subChip, itemStation === st && styles.subChipActive]}
                    >
                      <Text style={styles.subChipText}>{st}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </ScrollView>

              <View style={styles.twoCol}>
                <TouchableOpacity onPress={handleSaveCatalogItem} style={[styles.primaryDarkBtn, { flex: 1 }]}>
                  <Text style={styles.primaryDarkBtnText}>
                    {editingItemId ? 'Update Product' : 'Add Product to Menu'}
                  </Text>
                </TouchableOpacity>
                {editingItemId ? (
                  <TouchableOpacity onPress={resetCatalogForm} style={styles.actBtnOutline}>
                    <Text style={styles.actBtnOutlineText}>Cancel</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>

            {/* Bulk Price Adjust + Catalog List */}
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Menu Master ({state.posItems.length} Dishes)</Text>
              <View style={styles.twoCol}>
                <TextInput
                  value={catalogSearch}
                  onChangeText={setCatalogSearch}
                  placeholder="Filter menu..."
                  placeholderTextColor={COLORS.textMuted}
                  style={[styles.input, { flex: 1.4 }]}
                />
                <TextInput
                  value={bulkPctInput}
                  onChangeText={setBulkPctInput}
                  keyboardType="numeric"
                  placeholder="Bulk % (e.g. 10)"
                  placeholderTextColor={COLORS.textMuted}
                  style={[styles.input, { flex: 0.9 }]}
                />
                <TouchableOpacity onPress={handleBulkPriceAdjust} style={styles.actBtnDark}>
                  <Text style={styles.actBtnGoldText}>Apply %</Text>
                </TouchableOpacity>
              </View>

              {state.posItems
                .filter((m) => {
                  const q = catalogSearch.trim().toLowerCase();
                  if (catalogCatFilter !== 'ALL' && m.category !== catalogCatFilter) return false;
                  return !q || `${m.name} ${m.category} ${m.code || ''}`.toLowerCase().includes(q);
                })
                .map((m) => {
                  const avail = m.available !== false && m.isAvailable !== false;
                  return (
                    <View key={m.id} style={styles.orderCard}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.orderTitle}>
                          {m.isVeg === false ? '🔴' : '🟢'} {m.name}
                        </Text>
                        <Text style={styles.orderAmount}>{formatMoney(m.price)}</Text>
                      </View>
                      <Text style={styles.orderSub}>
                        {m.category}
                        {m.subCategory || m.subcategory ? ` / ${m.subCategory || m.subcategory}` : ''} •{' '}
                        {m.kitchenStation || 'Main Kitchen'} • GST {m.taxRate ?? m.gstRate ?? configuredFnbGst}%
                      </Text>
                      <View style={styles.orderActionRow}>
                        <TouchableOpacity
                          onPress={() =>
                            upsertPosMenuItem({ ...m, available: !avail, isAvailable: !avail })
                          }
                          style={avail ? styles.actBtnEmerald : styles.actBtnOutline}
                        >
                          <Text style={avail ? styles.actBtnWhiteText : styles.actBtnOutlineText}>
                            {avail ? 'Available' : 'Out of Stock'}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => {
                            setEditingItemId(m.id);
                            setItemName(m.name);
                            setItemCode(m.code || '');
                            setItemCategory(m.category);
                            setItemSubCategory(m.subCategory || m.subcategory || '');
                            setItemPrice(String(m.price));
                            setItemTaxRate(String(m.taxRate ?? m.gstRate ?? configuredFnbGst));
                            setItemIsVeg(m.isVeg !== false);
                            setItemStation(m.kitchenStation || 'Main Kitchen');
                            setItemPrepTime(String(m.prepTime ?? 15));
                            setItemVariantsText(
                              (m.variants || []).map((v) => `${v.name}:${v.price}`).join(', ')
                            );
                            setItemAddonsText(
                              (m.addons || []).map((a) => `${a.name}:${a.price}`).join(', ')
                            );
                            setItemAvailable(avail);
                          }}
                          style={styles.actBtnOutline}
                        >
                          <Edit3 size={12} color={COLORS.textPrimary} />
                          <Text style={styles.actBtnOutlineText}>Edit</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => deletePosMenuItem(m.id)}
                          style={styles.actBtnRose}
                        >
                          <Trash2 size={12} color={COLORS.rose} />
                          <Text style={styles.actBtnRoseText}>Delete</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })}
            </View>
          </>
        ) : null}

        {/* ================================================================== */}
        {/* 8. DIGITAL MENU QR STANDEE                                         */}
        {/* ================================================================== */}
        {activeTab === 'qr_menu' ? (
          <View style={styles.card}>
            <View style={styles.rowGap6}>
              <QrCode size={16} color={COLORS.goldDark} />
              <Text style={styles.cardTitle}>Contactless Digital QR Menu Standee</Text>
            </View>
            <TextInput
              value={qrLabel}
              onChangeText={setQrLabel}
              placeholder="Optional Table / Room label on standee (e.g. Table T-01 or Room 101)"
              placeholderTextColor={COLORS.textMuted}
              style={styles.input}
            />
            <View style={styles.qrPreviewBox}>
              <Text style={styles.qrBrand}>{hotelProfile?.name || 'DirectStay Hotel'}</Text>
              <Text style={styles.qrSub}>{outletName}</Text>
              {qrLabel.trim() ? <Text style={styles.qrTableTag}>{qrLabel.trim()}</Text> : null}
              <Image
                source={{ uri: qrImageUrl }}
                style={styles.qrImage}
                resizeMode="contain"
              />
              <Text style={styles.qrUrlText} numberOfLines={2}>
                {qrMenuUrl}
              </Text>
            </View>
            <View style={styles.orderActionRow}>
              <TouchableOpacity
                onPress={() =>
                  mobilePrint.printHtml(
                    renderDigitalMenuQrStandeeHtml({
                      hotelName: hotelProfile?.name || 'DirectStay Hotel',
                      outletName,
                      menuUrl: qrMenuUrl,
                      qrImageUrl,
                      tableOrRoomLabel: qrLabel.trim() || undefined,
                    }),
                    'Digital Menu QR Standee'
                  )
                }
                style={styles.actBtnDark}
              >
                <Printer size={13} color={COLORS.activePillText} />
                <Text style={styles.actBtnGoldText}>Print Standee</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() =>
                  Share.share({
                    message: `Explore our Digital F&B Menu at ${hotelProfile?.name || 'our property'}: ${qrMenuUrl}`,
                  })
                }
                style={styles.actBtnOutline}
              >
                <Share2 size={13} color={COLORS.textPrimary} />
                <Text style={styles.actBtnOutlineText}>Share Link</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() =>
                  openWhatsAppSafe(
                    hotelProfile?.phoneNumber || hotelProfile?.phone,
                    `Scan or tap our Digital F&B Menu: ${qrMenuUrl}`
                  )
                }
                style={styles.actBtnEmerald}
              >
                <Text style={styles.actBtnWhiteText}>WhatsApp</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}

        {activeTab === 'daily_sales' ? (
          <PosDailySalesReport
            orders={state.posOrders as any[]}
            menuItems={state.posItems as any[]}
            hotelName={String(hotelProfile?.posRestaurantName || hotelProfile?.name || '')}
            printedBy={String(session?.username || '')}
          />
        ) : null}

        {/* ================================================================== */}
        {/* 9. POS REPORTS & F&B SALES ANALYTICS                               */}
        {/* ================================================================== */}
        {activeTab === 'reports' ? (
          <>
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <View style={styles.rowGap6}>
                  <BarChart3 size={16} color={COLORS.goldDark} />
                  <Text style={styles.cardTitle}>F&B Sales & Audit Summary</Text>
                </View>
              </View>
              <DateFilterBar
                activeFilter={reportRange}
                onChangeFilter={setReportRange}
                fromDate={reportFrom}
                toDate={reportTo}
                onChangeFromDate={setReportFrom}
                onChangeToDate={setReportTo}
                embedded
              />

              {/* 6 KPI Cards */}
              <View style={styles.kpiGrid}>
                <View style={styles.kpiTile}>
                  <Text style={styles.kpiL}>TOTAL F&B SALES</Text>
                  <Text style={styles.kpiV}>{formatMoney(posAnalytics.totalSales)}</Text>
                </View>
                <View style={styles.kpiTile}>
                  <Text style={styles.kpiL}>ACTIVE ORDERS</Text>
                  <Text style={styles.kpiV}>{posAnalytics.activeCount}</Text>
                </View>
                <View style={styles.kpiTile}>
                  <Text style={styles.kpiL}>POSTED TO ROOMS</Text>
                  <Text style={[styles.kpiV, { color: COLORS.blue }]}>
                    {formatMoney(posAnalytics.roomFolioPosted)}
                  </Text>
                </View>
                <View style={styles.kpiTile}>
                  <Text style={styles.kpiL}>DIRECT COUNTER</Text>
                  <Text style={[styles.kpiV, { color: COLORS.emerald }]}>
                    {formatMoney(posAnalytics.directCounterSales)}
                  </Text>
                </View>
                <View style={styles.kpiTile}>
                  <Text style={styles.kpiL}>GST COLLECTED</Text>
                  <Text style={styles.kpiV}>{formatMoney(posAnalytics.totalTax)}</Text>
                </View>
                <View style={styles.kpiTile}>
                  <Text style={styles.kpiL}>DISCOUNTS / VOIDS</Text>
                  <Text style={[styles.kpiV, { color: COLORS.rose }]}>
                    {formatMoney(posAnalytics.totalDiscount)} ({posAnalytics.voided.length} Void)
                  </Text>
                </View>
              </View>
            </View>

            {/* Sales by Mode & Payment Method */}
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Order Mode & Payment Breakdown</Text>
              <View style={styles.summaryRow}>
                <Text style={styles.sumLabel}>Dine In</Text>
                <Text style={styles.sumVal}>{formatMoney(posAnalytics.dineInSales)}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.sumLabel}>Takeaway</Text>
                <Text style={styles.sumVal}>{formatMoney(posAnalytics.takeawaySales)}</Text>
              </View>
              <View style={styles.summaryRow}>
                <Text style={styles.sumLabel}>Room Service</Text>
                <Text style={styles.sumVal}>{formatMoney(posAnalytics.roomServiceSales)}</Text>
              </View>
              <View style={styles.divider} />
              {Object.entries(posAnalytics.byMethod).map(([m, v]) => (
                <View key={m} style={styles.summaryRow}>
                  <Text style={styles.sumLabel}>{m}</Text>
                  <Text style={styles.sumVal}>{formatMoney(v)}</Text>
                </View>
              ))}
              <View style={styles.divider} />
              <Text style={styles.orderSub}>
                KOT Pipeline: {posAnalytics.pendingKot} Active • {posAnalytics.readyKot} Ready •{' '}
                {posAnalytics.servedKot} Served
              </Text>
            </View>

            {/* Top Selling Products */}
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Top Selling Dishes ({posAnalytics.topProducts.length})</Text>
              {posAnalytics.topProducts.length === 0 ? (
                <Text style={styles.emptyText}>No dish sales in selected range.</Text>
              ) : (
                posAnalytics.topProducts.slice(0, 12).map((p) => (
                  <View key={p.name} style={styles.summaryRow}>
                    <Text style={styles.sumLabel} numberOfLines={1}>
                      {p.name} ({p.qty}x)
                    </Text>
                    <Text style={styles.sumVal}>{formatMoney(p.revenue)}</Text>
                  </View>
                ))
              )}
            </View>

            {/* Price Overrides & Voided Orders Audit */}
            {posAnalytics.overrideRows.length > 0 || posAnalytics.voided.length > 0 ? (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Price Overrides & Void Audit</Text>
                {posAnalytics.overrideRows.map((ov, i) => (
                  <Text key={`ov-${i}`} style={styles.orderSub}>
                    #{ov.orderNumber} • {ov.name}: {formatMoney(ov.originalPrice)} →{' '}
                    {formatMoney(ov.newPrice)} ({ov.by})
                  </Text>
                ))}
                {posAnalytics.voided.map((vo) => (
                  <Text key={vo.id} style={[styles.orderSub, { color: COLORS.rose }]}>
                    VOID #{vo.orderNumber || vo.id} • {formatMoney(vo.grandTotal ?? vo.totalAmount)} •{' '}
                    {vo.voidReason || 'Cancelled'}
                  </Text>
                ))}
              </View>
            ) : null}
          </>
        ) : null}

        {/* ================================================================== */}
        {/* 10. POS FACILITY & INVOICE SETTINGS                                */}
        {/* ================================================================== */}
        {activeTab === 'settings' ? (
          <View style={styles.card}>
            <View style={styles.rowGap6}>
              <Settings size={16} color={COLORS.goldDark} />
              <Text style={styles.cardTitle}>POS Facility & Invoice Settings</Text>
            </View>

            {/* Switch 1: In-House Kitchen */}
            <View style={styles.settingBox}>
              <View style={{ flex: 1 }}>
                <Text style={styles.orderTitle}>In-House Kitchen Available?</Text>
                <Text style={styles.orderSub}>
                  Enables KOT generation, thermal KOT printing & live Kitchen Display (KDS).
                </Text>
              </View>
              <View style={styles.rowGap6}>
                <TouchableOpacity
                  onPress={() => updateHotelProfileSettings({ inHouseKitchenAvailable: true })}
                  style={[styles.filterChip, kitchenEnabled && styles.filterChipActive]}
                >
                  <Text style={[styles.filterChipText, kitchenEnabled && styles.filterChipTextActive]}>YES</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => updateHotelProfileSettings({ inHouseKitchenAvailable: false })}
                  style={[styles.filterChip, !kitchenEnabled && styles.filterChipActive]}
                >
                  <Text style={[styles.filterChipText, !kitchenEnabled && styles.filterChipTextActive]}>NO</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Switch 2: In-House Café / Restaurant */}
            <View style={styles.settingBox}>
              <View style={{ flex: 1 }}>
                <Text style={styles.orderTitle}>In-House Café / Restaurant Available?</Text>
                <Text style={styles.orderSub}>
                  YES: Dine-In, Tables, Takeaway & Room Service. NO: Room Service Only.
                </Text>
              </View>
              <View style={styles.rowGap6}>
                <TouchableOpacity
                  onPress={() => updateHotelProfileSettings({ inHouseRestaurantAvailable: true })}
                  style={[styles.filterChip, restaurantEnabled && styles.filterChipActive]}
                >
                  <Text style={[styles.filterChipText, restaurantEnabled && styles.filterChipTextActive]}>YES</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => updateHotelProfileSettings({ inHouseRestaurantAvailable: false })}
                  style={[styles.filterChip, !restaurantEnabled && styles.filterChipActive]}
                >
                  <Text style={[styles.filterChipText, !restaurantEnabled && styles.filterChipTextActive]}>NO</Text>
                </TouchableOpacity>
              </View>
            </View>

            {/* Switch 3: A4 Invoice */}
            <View style={styles.settingBox}>
              <View style={{ flex: 1 }}>
                <Text style={styles.orderTitle}>Enable A4 Food Tax Invoice</Text>
                <Text style={styles.orderSub}>Default format: {defaultInvoiceFmt.toUpperCase()}</Text>
              </View>
              <View style={styles.rowGap6}>
                <TouchableOpacity
                  onPress={() => updateHotelProfileSettings({ posA4InvoiceEnabled: !a4Enabled })}
                  style={[styles.filterChip, a4Enabled && styles.filterChipActive]}
                >
                  <Text style={[styles.filterChipText, a4Enabled && styles.filterChipTextActive]}>
                    {a4Enabled ? 'A4 ON' : 'A4 OFF'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() =>
                    updateHotelProfileSettings({
                      posDefaultInvoiceFormat: defaultInvoiceFmt === 'thermal' ? 'a4' : 'thermal',
                    })
                  }
                  style={styles.filterChip}
                >
                  <Text style={styles.filterChipText}>
                    Default: {defaultInvoiceFmt === 'a4' ? 'A4' : '80mm'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>

            <Text style={styles.fieldLabel}>POS Outlet Display Name</Text>
            <TextInput
              value={outletNameDraft}
              onChangeText={setOutletNameDraft}
              style={styles.input}
            />
            <Text style={styles.fieldLabel}>Default F&B GST Rate (%)</Text>
            <TextInput
              value={gstRateDraft}
              onChangeText={setGstRateDraft}
              keyboardType="numeric"
              style={styles.input}
            />
            <TouchableOpacity
              onPress={async () => {
                await updateHotelProfileSettings({
                  posOutletName: outletNameDraft.trim() || outletName,
                  foodGstRate: Math.max(0, Number(gstRateDraft) || 5),
                });
                Alert.alert('Saved', 'POS outlet & tax preferences updated.');
              }}
              style={styles.primaryDarkBtn}
            >
              <Text style={styles.primaryDarkBtnText}>Save Outlet & Tax Preferences</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </ScrollView>

      {/* Sticky cart bar: the bill form sits below a long menu, so jump to it in one tap */}
      {activeTab === 'terminal' && cart.length > 0 ? (
        <TouchableOpacity
          activeOpacity={0.9}
          onPress={() => bodyScrollRef.current?.scrollTo({ y: Math.max(0, ticketCardY.current - 8), animated: true })}
          style={styles.cartBar}
        >
          <View style={{ flex: 1 }}>
            <Text style={styles.cartBarQty}>
              {cart.reduce((s, c) => s + c.qty, 0)} item{cart.reduce((s, c) => s + c.qty, 0) > 1 ? 's' : ''}
              {editingOrder ? ` · Editing ${editingOrder.orderNumber || ''}` : ''}
            </Text>
            <Text style={styles.cartBarTotal}>{formatMoney(billSummary.grandTotal)}</Text>
          </View>
          <View style={styles.cartBarBtn}>
            <Text style={styles.cartBarBtnText}>View bill ›</Text>
          </View>
        </TouchableOpacity>
      ) : null}

      {/* ==================================================================== */}
      {/* CHECKOUT & SETTLEMENT MODAL                                          */}
      {/* ==================================================================== */}
      <Modal
        visible={checkoutModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setCheckoutModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Settle POS Bill • {formatMoney(billSummary.grandTotal)}</Text>
              <TouchableOpacity onPress={() => setCheckoutModalOpen(false)}>
                <X size={18} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={styles.fieldLabel}>Negotiated Final Total (optional override)</Text>
            <TextInput
              value={negotiatedTotal}
              onChangeText={setNegotiatedTotal}
              keyboardType="numeric"
              placeholder={`Leave blank for ${Math.round(billSummary.grandTotal)}`}
              placeholderTextColor={COLORS.textMuted}
              style={styles.input}
            />

            <Text style={styles.fieldLabel}>Payment Method</Text>
            <View style={styles.rowGap6}>
              {(['Cash', 'UPI', 'Card', 'Bank Transfer', 'Split'] as const).map((pm) => (
                <TouchableOpacity
                  key={pm}
                  onPress={() => setPayMethod(pm)}
                  style={[styles.filterChip, payMethod === pm && styles.filterChipActive]}
                >
                  <Text style={[styles.filterChipText, payMethod === pm && styles.filterChipTextActive]}>
                    {pm}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {payMethod === 'Cash' ? (
              <View style={styles.twoCol}>
                <TextInput
                  value={cashTendered}
                  onChangeText={setCashTendered}
                  keyboardType="numeric"
                  placeholder="Cash Tendered ₹"
                  placeholderTextColor={COLORS.textMuted}
                  style={[styles.input, { flex: 1 }]}
                />
                <View style={styles.changeBox}>
                  <Text style={styles.changeLabel}>Change Return</Text>
                  <Text style={styles.changeVal}>
                    {formatMoney(Math.max(0, (Number(cashTendered) || 0) - billSummary.grandTotal))}
                  </Text>
                </View>
              </View>
            ) : payMethod === 'Split' ? (
              <View style={styles.twoCol}>
                <TextInput
                  value={splitCash}
                  onChangeText={setSplitCash}
                  keyboardType="numeric"
                  placeholder="Cash ₹"
                  placeholderTextColor={COLORS.textMuted}
                  style={[styles.input, { flex: 1 }]}
                />
                <TextInput
                  value={splitUpi}
                  onChangeText={setSplitUpi}
                  keyboardType="numeric"
                  placeholder="UPI ₹"
                  placeholderTextColor={COLORS.textMuted}
                  style={[styles.input, { flex: 1 }]}
                />
                <TextInput
                  value={splitCard}
                  onChangeText={setSplitCard}
                  keyboardType="numeric"
                  placeholder="Card ₹"
                  placeholderTextColor={COLORS.textMuted}
                  style={[styles.input, { flex: 1 }]}
                />
              </View>
            ) : (
              <TextInput
                value={payReference}
                onChangeText={setPayReference}
                placeholder="UTR / Txn Reference (optional)"
                placeholderTextColor={COLORS.textMuted}
                style={styles.input}
              />
            )}

            <TextInput
              value={instructions}
              onChangeText={setInstructions}
              placeholder="Kitchen / Billing Instructions"
              placeholderTextColor={COLORS.textMuted}
              style={styles.input}
            />

            <View style={styles.twoCol}>
              <TouchableOpacity
                onPress={() => setCheckoutModalOpen(false)}
                style={[styles.actBtnOutline, { flex: 1, justifyContent: 'center', paddingVertical: 11 }]}
              >
                <Text style={styles.actBtnOutlineText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={savingOrder}
                onPress={() => handleSubmitOrder('settle')}
                style={[styles.primaryDarkBtn, { flex: 1.5 }]}
              >
                <Text style={styles.primaryDarkBtnText}>
                  {savingOrder ? 'Saving...' : `Confirm ${formatMoney(billSummary.grandTotal)}`}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* SETTLE EXISTING ORDER MODAL */}
      <Modal
        visible={Boolean(settleOrderTarget)}
        transparent
        animationType="slide"
        onRequestClose={() => setSettleOrderTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>
                Settle {settleOrderTarget?.orderNumber || settleOrderTarget?.id}
              </Text>
              <TouchableOpacity onPress={() => setSettleOrderTarget(null)}>
                <X size={18} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>
            <TextInput
              value={settlePayAmt}
              onChangeText={setSettlePayAmt}
              keyboardType="numeric"
              placeholder="Amount Received ₹"
              style={styles.input}
            />
            <View style={styles.rowGap6}>
              {(['Cash', 'UPI', 'Card', 'Bank Transfer'] as const).map((pm) => (
                <TouchableOpacity
                  key={pm}
                  onPress={() => setSettlePayMethod(pm)}
                  style={[styles.filterChip, settlePayMethod === pm && styles.filterChipActive]}
                >
                  <Text
                    style={[
                      styles.filterChipText,
                      settlePayMethod === pm && styles.filterChipTextActive,
                    ]}
                  >
                    {pm}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity onPress={handleConfirmSettleOrder} style={styles.primaryDarkBtn}>
              <Text style={styles.primaryDarkBtnText}>Record Settlement</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* VOID / CANCEL ORDER MODAL */}
      <Modal
        visible={Boolean(voidTarget)}
        transparent
        animationType="slide"
        onRequestClose={() => setVoidTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>
                Void Order {voidTarget?.orderNumber || voidTarget?.id}
              </Text>
              <TouchableOpacity onPress={() => setVoidTarget(null)}>
                <X size={18} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>
            <TextInput
              value={voidReason}
              onChangeText={setVoidReason}
              placeholder="Reason for void/cancel *"
              placeholderTextColor={COLORS.textMuted}
              style={styles.input}
            />
            <TextInput
              value={voidRefund}
              onChangeText={setVoidRefund}
              keyboardType="numeric"
              placeholder="Refund Amount ₹"
              placeholderTextColor={COLORS.textMuted}
              style={styles.input}
            />
            <TouchableOpacity
              onPress={handleConfirmVoid}
              style={[styles.primaryDarkBtn, { backgroundColor: COLORS.roseSoft, borderColor: COLORS.roseBorder }]}
            >
              <Text style={[styles.primaryDarkBtnText, { color: COLORS.rose }]}>Confirm Void Order</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* QUICK CATEGORY / SUB-CATEGORY MODAL */}
      <Modal
        visible={catModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setCatModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Manage POS Categories</Text>
              <TouchableOpacity onPress={() => setCatModalOpen(false)}>
                <X size={18} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>
            <TextInput
              value={newCatName}
              onChangeText={setNewCatName}
              placeholder="New Category (e.g. Chinese, Thali)"
              placeholderTextColor={COLORS.textMuted}
              style={styles.input}
            />
            <Text style={styles.fieldLabel}>Add Sub-Category Under:</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={styles.rowGap6}>
                {categories.map((c) => (
                  <TouchableOpacity
                    key={c}
                    onPress={() => setSubCatParent(c)}
                    style={[styles.filterChip, (subCatParent || categories[0]) === c && styles.filterChipActive]}
                  >
                    <Text
                      style={[
                        styles.filterChipText,
                        (subCatParent || categories[0]) === c && styles.filterChipTextActive,
                      ]}
                    >
                      {c}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>
            <TextInput
              value={newSubCatName}
              onChangeText={setNewSubCatName}
              placeholder="New Sub-Category (e.g. Paneer Specials)"
              placeholderTextColor={COLORS.textMuted}
              style={styles.input}
            />
            <TouchableOpacity onPress={handleSaveCategoryModal} style={styles.primaryDarkBtn}>
              <Text style={styles.primaryDarkBtnText}>Save Categories</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  qrAlertBar: {
    marginHorizontal: 12,
    marginTop: 8,
    padding: 10,
    borderRadius: 12,
    backgroundColor: '#FFF4E5',
    borderWidth: 1.5,
    borderColor: '#F59E0B',
    gap: 8,
  },
  qrAlertTitle: { fontSize: 13, fontWeight: '800', color: '#92400E' },
  qrAlertRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  qrAlertTxt: { fontSize: 12.5, fontWeight: '700', color: COLORS.textPrimary },
  qrAlertSub: { fontSize: 11, color: COLORS.textSecondary },
  qrAcceptBtn: { backgroundColor: '#059669', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8 },
  qrRejectBtn: { backgroundColor: '#DC2626', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8 },
  qrBtnTxt: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  root: { flex: 1, backgroundColor: COLORS.bg },
  posHeader: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  posHeaderTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  posTitle: { color: COLORS.textPrimary, fontSize: 15, fontWeight: '800' },
  facilityRow: { flexDirection: 'row', gap: 6, marginTop: 4 },
  facPill: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  facPillOn: { backgroundColor: COLORS.emeraldSoft, borderWidth: 1, borderColor: COLORS.emeraldBorder },
  facPillOff: { backgroundColor: COLORS.neutralSoft, borderWidth: 1, borderColor: COLORS.neutralBorder },
  facPillText: { color: COLORS.emerald, fontSize: 10, fontWeight: '700' },
  syncChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    backgroundColor: COLORS.cream,
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
  },
  syncChipText: { color: COLORS.goldDark, fontSize: 11, fontWeight: '800' },
  headerMetricsRow: { flexDirection: 'row', gap: 8 },
  headerMetricBox: {
    flex: 1,
    backgroundColor: COLORS.surfaceWarm,
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  hmLabel: { color: COLORS.textSecondary, fontSize: 9.5, fontWeight: '700', textTransform: 'uppercase' },
  hmVal: { color: COLORS.textPrimary, fontSize: 13.5, fontWeight: '800', marginTop: 1 },

  body: { flex: 1 },
  bodyContent: { padding: 12, paddingBottom: 28, gap: 12 },

  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 13,
    gap: 10,
  },
  cardTitle: { fontSize: 14, fontWeight: '900', color: COLORS.textPrimary },
  fieldLabel: { fontSize: 11, fontWeight: '800', color: COLORS.textSecondary, textTransform: 'uppercase' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rowGap6: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  twoCol: { flexDirection: 'row', gap: 8, alignItems: 'center' },

  input: {
    minWidth: 0,
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12.5,
    color: COLORS.textPrimary,
    fontWeight: '600',
  },

  editBanner: {
    backgroundColor: COLORS.amberSoft,
    borderWidth: 1,
    borderColor: COLORS.amberBorder,
    borderRadius: 12,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  editBannerText: { color: COLORS.amber, fontSize: 12, fontWeight: '900' },
  editCancelBtn: { backgroundColor: COLORS.surface, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  editCancelText: { fontSize: 11, fontWeight: '800', color: COLORS.textPrimary },

  heldBar: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: COLORS.amberBorder,
    borderRadius: 12,
    padding: 10,
    gap: 6,
  },
  heldBarTitle: { fontSize: 11, fontWeight: '800', color: COLORS.amber },
  heldChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.amberBorder,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 9,
  },
  heldChipText: { fontSize: 11, fontWeight: '800', color: COLORS.textPrimary },

  modeSwitchRow: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceWarm,
    borderRadius: 11,
    padding: 3,
    gap: 4,
  },
  modeBtn: { flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: 'center' },
  modeBtnActive: { backgroundColor: COLORS.activePillBg, borderWidth: 1, borderColor: COLORS.activePillBorder },
  modeBtnText: { fontSize: 11.5, fontWeight: '700', color: COLORS.textSecondary },
  modeBtnTextActive: { color: COLORS.activePillText, fontWeight: '800' },

  tablePickChip: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  tablePickOccupied: { backgroundColor: COLORS.roseSoft, borderColor: COLORS.roseBorder },
  tablePickActive: { backgroundColor: COLORS.activePillBg, borderColor: COLORS.activePillBorder },
  tablePickText: { fontSize: 11.5, fontWeight: '700', color: COLORS.textPrimary },

  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    gap: 7,
  },
  searchInput: { flex: 1, paddingVertical: 8, fontSize: 12.5, color: COLORS.textPrimary },

  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  filterChipActive: { backgroundColor: COLORS.activePillBg, borderColor: COLORS.activePillBorder },
  filterChipText: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary },
  filterChipTextActive: { color: COLORS.activePillText, fontWeight: '800' },
  subChip: {
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: COLORS.goldSoft,
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
  },
  subChipActive: { backgroundColor: COLORS.gold },
  subChipText: { fontSize: 10.5, fontWeight: '800', color: COLORS.espresso },

  miniGoldBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: COLORS.goldSoft,
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
  },
  miniGoldBtnText: { fontSize: 11, fontWeight: '800', color: COLORS.goldDark },

  menuGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  menuTile: {
    width: '48.5%',
    backgroundColor: COLORS.surfaceWarm,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 10,
    gap: 4,
  },
  menuTileSelected: { borderColor: COLORS.gold, backgroundColor: '#FFFDF5' },
  vegDot: {
    width: 12,
    height: 12,
    borderWidth: 1.5,
    borderRadius: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  vegInnerDot: { width: 6, height: 6, borderRadius: 3 },
  qtyBadge: {
    backgroundColor: COLORS.activePillBg,
    borderWidth: 1,
    borderColor: COLORS.activePillBorder,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
  },
  qtyBadgeText: { color: COLORS.activePillText, fontSize: 10, fontWeight: '800' },
  menuItemName: { fontSize: 12.5, fontWeight: '800', color: COLORS.textPrimary },
  menuItemMeta: { fontSize: 10, color: COLORS.textMuted, fontWeight: '600' },
  menuItemPrice: { fontSize: 13.5, fontWeight: '900', color: COLORS.espresso },
  addTag: { fontSize: 10.5, fontWeight: '900', color: COLORS.goldDark },
  variantRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 2 },
  variantPill: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  variantPillText: { fontSize: 9.5, fontWeight: '700', color: COLORS.textSecondary },

  cartRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
  },
  cartName: { fontSize: 12.5, fontWeight: '800', color: COLORS.textPrimary },
  cartSub: { fontSize: 11, color: COLORS.textSecondary, fontWeight: '700' },
  miniPriceInput: {
    width: 64,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 7,
    paddingHorizontal: 6,
    paddingVertical: 3,
    fontSize: 11.5,
    fontWeight: '800',
    color: COLORS.textPrimary,
    backgroundColor: COLORS.surfaceWarm,
  },
  cartLineTotal: { fontSize: 12, fontWeight: '900', color: COLORS.textPrimary },
  noteMiniInput: {
    fontSize: 11,
    color: COLORS.textSecondary,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.borderLight,
    paddingVertical: 2,
  },
  qtyControl: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  qtyBtn: {
    width: 26,
    height: 26,
    borderRadius: 7,
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyNum: { fontSize: 13, fontWeight: '900', minWidth: 18, textAlign: 'center' },

  billAdjustBox: {
    backgroundColor: COLORS.surfaceWarm,
    borderRadius: 11,
    padding: 10,
    gap: 6,
  },
  gstToggleBtn: {
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  gstToggleBtnOn: { borderColor: COLORS.emeraldBorder, backgroundColor: COLORS.emeraldSoft },
  gstToggleText: { fontSize: 11, fontWeight: '800', color: COLORS.textPrimary },
  discTypeBtn: {
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: COLORS.activePillBg,
    borderWidth: 1,
    borderColor: COLORS.activePillBorder,
  },
  discTypeText: { color: COLORS.activePillText, fontSize: 10.5, fontWeight: '800' },
  discInput: {
    width: 64,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    fontSize: 12,
    fontWeight: '800',
    backgroundColor: COLORS.surface,
  },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sumLabel: { fontSize: 12, fontWeight: '600', color: COLORS.textSecondary, flex: 1 },
  sumVal: { fontSize: 12.5, fontWeight: '800', color: COLORS.textPrimary },
  grandRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: COLORS.goldBorder,
    paddingTop: 7,
    marginTop: 2,
  },
  grandLabel: { fontSize: 14, fontWeight: '900', color: COLORS.textPrimary },
  grandVal: { fontSize: 17, fontWeight: '900', color: COLORS.espresso },

  ticketBtnRow: { flexDirection: 'row', gap: 7 },
  holdBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 11,
    borderRadius: 11,
    backgroundColor: COLORS.amberSoft,
    borderWidth: 1,
    borderColor: COLORS.amberBorder,
  },
  holdBtnText: { fontSize: 11.5, fontWeight: '800', color: COLORS.amber },
  openKotBtn: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 11,
    borderRadius: 11,
    backgroundColor: COLORS.blueSoft,
    borderWidth: 1,
    borderColor: COLORS.blueBorder,
  },
  openKotBtnText: { fontSize: 11.5, fontWeight: '800', color: COLORS.blue, flexShrink: 1 },
  cartBar: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: COLORS.espresso,
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  cartBarQty: { fontSize: 11.5, fontWeight: '700', color: '#E9DFC9' },
  cartBarTotal: { fontSize: 17, fontWeight: '800', color: '#FFFFFF', marginTop: 1 },
  cartBarBtn: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 11, backgroundColor: COLORS.gold },
  cartBarBtnText: { fontSize: 13, fontWeight: '800', color: COLORS.espresso },
  settleBtn: {
    flex: 1.2,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 11,
    borderRadius: 11,
    backgroundColor: COLORS.gold,
  },
  settleBtnText: { fontSize: 12.5, fontWeight: '800', color: COLORS.espresso },
  clearLink: { fontSize: 11.5, fontWeight: '800', color: COLORS.rose },
  primaryDarkBtn: {
    backgroundColor: COLORS.gold,
    paddingVertical: 11,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryDarkBtnText: { color: COLORS.espresso, fontSize: 12.5, fontWeight: '800' },

  orderCard: {
    backgroundColor: COLORS.surfaceWarm,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 11,
    gap: 5,
  },
  kdsCard: {
    backgroundColor: '#FFFDF8',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: COLORS.goldBorder,
    padding: 11,
    gap: 7,
  },
  kdsItemRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.surface,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
  },
  kdsItemName: { fontSize: 12, fontWeight: '800', color: COLORS.textPrimary, flex: 1 },
  kdsItemStage: { fontSize: 10.5, fontWeight: '800', color: COLORS.blue },
  kdsNote: { fontSize: 11, fontWeight: '700', color: COLORS.amber },

  orderTitle: { fontSize: 13, fontWeight: '900', color: COLORS.textPrimary },
  orderAmount: { fontSize: 14, fontWeight: '900', color: COLORS.espresso },
  orderSub: { fontSize: 11, color: COLORS.textSecondary, fontWeight: '600' },
  orderItemsText: { fontSize: 11.5, color: COLORS.textPrimary, fontWeight: '700' },
  statusChip: {
    backgroundColor: COLORS.goldSoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
  },
  statusChipText: { fontSize: 10, fontWeight: '900', color: COLORS.goldDark },

  orderActionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  actBtnDark: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.activePillBg,
    borderWidth: 1,
    borderColor: COLORS.activePillBorder,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  actBtnGoldText: { color: COLORS.activePillText, fontSize: 11, fontWeight: '800' },
  actBtnEmerald: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.emeraldSoft,
    borderWidth: 1,
    borderColor: COLORS.emeraldBorder,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  actBtnWhiteText: { color: COLORS.emerald, fontSize: 11, fontWeight: '800' },
  actBtnOutline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 8,
  },
  actBtnOutlineText: { color: COLORS.textPrimary, fontSize: 11, fontWeight: '800' },
  actBtnRose: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.roseSoft,
    borderWidth: 1,
    borderColor: COLORS.roseBorder,
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: 8,
  },
  actBtnRoseText: { color: COLORS.rose, fontSize: 11, fontWeight: '800' },

  tableTile: { width: '48.5%', borderRadius: 12, borderWidth: 1, padding: 10, gap: 5 },
  tableTileBusy: { backgroundColor: COLORS.roseSoft, borderColor: COLORS.roseBorder },
  tableTileFree: { backgroundColor: COLORS.emeraldSoft, borderColor: COLORS.emeraldBorder },

  qrPreviewBox: {
    alignItems: 'center',
    backgroundColor: COLORS.surfaceWarm,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: COLORS.goldBorder,
    padding: 18,
    gap: 6,
  },
  qrBrand: { fontSize: 16, fontWeight: '900', color: COLORS.textPrimary },
  qrSub: { fontSize: 11, fontWeight: '800', color: COLORS.goldDark, textTransform: 'uppercase' },
  qrTableTag: {
    backgroundColor: COLORS.activePillBg,
    color: COLORS.activePillText,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 8,
    fontSize: 12,
    fontWeight: '800',
  },
  qrImage: { width: 200, height: 200, marginVertical: 8, borderRadius: 10, backgroundColor: '#FFFFFF' },
  qrUrlText: { fontSize: 10.5, color: COLORS.textMuted, textAlign: 'center' },

  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kpiTile: {
    width: '48.4%',
    backgroundColor: COLORS.surfaceWarm,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 10,
  },
  kpiL: { fontSize: 9.5, fontWeight: '800', color: COLORS.textMuted },
  kpiV: { fontSize: 15, fontWeight: '900', color: COLORS.textPrimary, marginTop: 3 },
  divider: { height: 1, backgroundColor: COLORS.borderLight, marginVertical: 4 },

  settingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: 11,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  emptyText: { fontSize: 12, color: COLORS.textMuted, textAlign: 'center', paddingVertical: 14 },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,11,8,0.65)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 16,
    gap: 10,
  },
  changeBox: {
    flex: 1,
    backgroundColor: COLORS.emeraldSoft,
    borderRadius: 10,
    padding: 8,
    borderWidth: 1,
    borderColor: COLORS.emeraldBorder,
  },
  changeLabel: { fontSize: 9.5, fontWeight: '800', color: COLORS.emerald },
  changeVal: { fontSize: 14, fontWeight: '900', color: COLORS.emerald },
});
