import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Check,
  CheckSquare,
  CreditCard,
  Lock,
  Plus,
  Split,
  Square,
  Trash2,
  Utensils,
  X,
} from 'lucide-react-native';
import { COLORS, RADII } from '../theme/colors';
import { Booking, GuestCheckIn, Invoice, LaundryOrder, PosOrder, Room, WaterBottleLog } from '../types/pms';
import {
  BillCharge,
  BillSettings,
  calculateBill,
  formatMoney,
  r2,
} from '../utils/billCalculator';
import { buildStayBill } from '../utils/stayBilling';
import { toast } from '../utils/toast';
import { PaymentModeDetailsCard, getPaymentChoices } from './PaymentModeDetailsCard';
import { StayTariffSheet, StayTariffTarget } from './StayTariffSheet';

export interface SplitPayRow {
  id: string;
  method: string;
  amount: string;
  reference: string;
}


function makeInitialSplit(total: number): SplitPayRow[] {
  const half = r2(Math.round(Math.max(0, total) / 2));
  const rem = r2(Math.max(0, total - half));
  return [
    { id: `sp-1-${Date.now()}`, method: 'UPI', amount: half > 0 ? String(half) : '', reference: '' },
    { id: `sp-2-${Date.now()}`, method: 'Cash', amount: rem > 0 ? String(rem) : '', reference: '' },
  ];
}

export interface CheckoutSubmitPayload {
  bookingOrCheckInId: string;
  extraChargeDesc?: string;
  extraChargeAmt?: number;
  damageDesc?: string;
  damageChargeAmt?: number;
  lateCheckOutCharge?: number;
  discount: number;
  withGst: boolean;
  collectedNow: number;
  paymentMethod: string;
  payments: Array<{ amount: number; method: string; reference?: string; note?: string }>;
  splitRoomAndFood: boolean;
  splitRoomPayments?: Array<{ amount: number; method: string; reference?: string; note?: string }>;
  splitFoodPayments?: Array<{ amount: number; method: string; reference?: string; note?: string }>;
  foodGstEnabled?: boolean;
  allowCreditCheckout?: boolean;
  /** Same as /admin: Non-GST, GST Extra (added on top) or Including GST (inside the rate). */
  gstMode?: GstMode;
  /** Nights to bill when staff change them on this screen (undefined = automatic). */
  billableNightsOverride?: number;
  /** Guest details changed on this screen (only the fields that changed). */
  guestEdits?: CheckoutGuestEdits;
}

export type GstMode = 'non_gst' | 'gst_extra' | 'including_gst';
export interface CheckoutGuestEdits {
  guestName?: string;
  companyName?: string;
  gstNumber?: string;
  address?: string;
  checkInTime?: string;
  checkOutTime?: string;
}

const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const HHMM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Reads a saved clock text ("10:30", "2:15 PM") as HH:MM, or ''. */
function toHHMM(v: unknown): string {
  const t = String(v || '').trim();
  const m = t.match(/^(\d{1,2}):(\d{2})\s*([AaPp][Mm])?/);
  if (!m) return '';
  let h = Number(m[1]);
  const ap = (m[3] || '').toUpperCase();
  if (ap === 'PM' && h < 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  if (h > 23) return '';
  return `${String(h).padStart(2, '0')}:${m[2]}`;
}

interface CheckoutClearanceModalProps {
  visible: boolean;
  booking: Booking | null;
  checkin?: GuestCheckIn;
  existingPrimaryInv?: Invoice;
  posOrders: PosOrder[];
  laundryOrders: LaundryOrder[];
  waterBottles: WaterBottleLog[];
  rooms: Room[];
  billSettings: BillSettings;
  hotel?: any;
  onClose: () => void;
  onConfirmCheckout: (payload: CheckoutSubmitPayload) => Promise<void>;
}

export const CheckoutClearanceModal: React.FC<CheckoutClearanceModalProps> = ({
  visible,
  booking,
  checkin,
  existingPrimaryInv,
  posOrders,
  laundryOrders,
  waterBottles,
  rooms,
  billSettings,
  hotel,
  onClose,
  onConfirmCheckout,
}) => {
  const insets = useSafeAreaInsets();
  const PAY_MODES = getPaymentChoices(hotel, 'checkout').choices.map((c) => c.value);
  const [extraDesc, setExtraDesc] = useState('Additional Checkout Charge');
  const [extraAmt, setExtraAmt] = useState('0');
  const [damageDesc, setDamageDesc] = useState('Room Damage / Fine');
  const [damageAmt, setDamageAmt] = useState('0');
  const [lateCoAmt, setLateCoAmt] = useState('0');
  const [discount, setDiscount] = useState('0');
  const [gstMode, setGstMode] = useState<GstMode>('gst_extra');
  const withGst = gstMode !== 'non_gst';
  const [nightsText, setNightsText] = useState('');
  const [guestPaysText, setGuestPaysText] = useState('');
  const [showGuestEdit, setShowGuestEdit] = useState(false);
  // Night-wise tariff editor (same server action as Extend Stay), opened on top of this screen.
  const [tariffTarget, setTariffTarget] = useState<StayTariffTarget | null>(null);
  const [gName, setGName] = useState('');
  const [gCompany, setGCompany] = useState('');
  const [gGstin, setGGstin] = useState('');
  const [gAddress, setGAddress] = useState('');
  const [gInTime, setGInTime] = useState('');
  const [gOutTime, setGOutTime] = useState('');

  // Combined payment mode / Hybrid split state
  const [isHybrid, setIsHybrid] = useState(false);
  const [singleMethod, setSingleMethod] = useState('UPI');
  const [singleAmount, setSingleAmount] = useState('0');
  const [singleRef, setSingleRef] = useState('');
  const [hybridRows, setHybridRows] = useState<SplitPayRow[]>([]);
  const [allowCredit, setAllowCredit] = useState(false);

  // Separate Room & Food Bill Settlement state (exact website SplitBillSettlement parity!)
  const [splitFoodRoom, setSplitFoodRoom] = useState(false);
  const [foodGstEnabled, setFoodGstEnabled] = useState(true);
  const [roomIsHybrid, setRoomIsHybrid] = useState(false);
  const [roomSingleMode, setRoomSingleMode] = useState('UPI');
  const [roomSingleAmt, setRoomSingleAmt] = useState('0');
  const [roomHybridRows, setRoomHybridRows] = useState<SplitPayRow[]>([]);
  const [foodIsHybrid, setFoodIsHybrid] = useState(false);
  const [foodSingleMode, setFoodSingleMode] = useState('Cash');
  const [foodSingleAmt, setFoodSingleAmt] = useState('0');
  const [foodHybridRows, setFoodHybridRows] = useState<SplitPayRow[]>([]);

  const [submitting, setSubmitting] = useState(false);

  // Initialize cleanly whenever a booking opens
  useEffect(() => {
    if (!visible || !booking) return;
    const savedNoGst = existingPrimaryInv
      ? existingPrimaryInv.isWithoutGst === true ||
        (existingPrimaryInv.gstRate !== undefined && Number(existingPrimaryInv.gstRate) <= 0)
      : booking.isWithoutGst === true ||
        booking.gstInvoice === false ||
        (booking.gstRate !== undefined && Number(booking.gstRate) <= 0);

    const preview = buildStayBill({
      booking,
      checkin,
      posOrders,
      laundryOrders,
      waterBottles,
      rooms,
      settings: billSettings,
      gstEnabledOverride: !savedNoGst,
    });

    setExtraDesc('Additional Checkout Charge');
    setExtraAmt('0');
    setDamageDesc('Room Damage / Fine');
    setDamageAmt('0');
    setLateCoAmt('0');
    setDiscount(String(preview.folio.discount || 0));
    const rec: any = checkin || booking;
    const savedInclusive =
      rec?.roomRateIncludesGst !== undefined ? Boolean(rec.roomRateIncludesGst) : Boolean(billSettings.roomRateIncludesGst);
    setGstMode(savedNoGst ? 'non_gst' : savedInclusive ? 'including_gst' : 'gst_extra');
    setNightsText('');
    setGuestPaysText('');
    setShowGuestEdit(false);
    setGName(String(rec?.guestName || booking.guestName || ''));
    setGCompany(String(rec?.companyName || (booking as any).companyName || ''));
    setGGstin(String(rec?.gstNumber || rec?.companyGst || (booking as any).gstNumber || (booking as any).companyGst || ''));
    setGAddress(String(rec?.address || (booking as any).address || ''));
    setGInTime(toHHMM(rec?.arrivalTime || rec?.checkInTime || (booking as any).checkInTime));
    setGOutTime(toHHMM(rec?.departureTime || rec?.checkOutTime || (booking as any).checkOutTime));
    setIsHybrid(false);
    setSingleMethod(booking.paymentMethod || 'UPI');
    setSingleAmount(String(Math.max(0, r2(preview.bill.balance))));
    setSingleRef('');
    setHybridRows(makeInitialSplit(preview.bill.balance));
    setAllowCredit(false);
    setSplitFoodRoom(false);
    setFoodGstEnabled((billSettings.foodGstRate ?? 5) > 0);
    setRoomIsHybrid(false);
    setFoodIsHybrid(false);
  }, [visible, booking?.id]);

  const nightsOverride = (() => {
    const n = Math.floor(Number(nightsText));
    return nightsText.trim() !== '' && Number.isFinite(n) && n >= 1 && n <= 366 ? n : undefined;
  })();
  // The bill on this screen with the GST mode and billable nights picked here.
  const billWithDiscount = (additionalCharges: BillCharge[], discN: number) => {
    const inclusive = gstMode === 'including_gst';
    const patch = (r: any) =>
      r ? { ...r, roomRateIncludesGst: inclusive, ...(nightsOverride ? { billableNightsOverride: nightsOverride } : {}) } : r;
    return buildStayBill({
      booking: patch(booking),
      checkin: patch(checkin),
      posOrders,
      laundryOrders,
      waterBottles,
      rooms,
      settings: { ...billSettings, roomRateIncludesGst: inclusive },
      additionalCharges,
      gstEnabledOverride: gstMode !== 'non_gst',
      discountOverride: discN,
    });
  };

  // Charges added on this screen (extra, damage, late check-out).
  const buildCoCharges = (): BillCharge[] => {
    if (!booking) return [];
    const extraN = Math.max(0, Number(extraAmt) || 0);
    const dmgN = Math.max(0, Number(damageAmt) || 0);
    const lateN = Math.max(0, Number(lateCoAmt) || 0);

    const additionalCharges: BillCharge[] = [];
    if (extraN > 0) {
      additionalCharges.push({
        id: 'co-extra',
        kind: 'other',
        description: extraDesc.trim() || 'Additional Charge',
        amount: extraN,
        roomNumber: booking.roomNumber,
      });
    }
    if (dmgN > 0) {
      additionalCharges.push({
        id: 'co-damage',
        kind: 'fine',
        description: damageDesc.trim() || 'Room Damage / Fine',
        amount: dmgN,
        roomNumber: booking.roomNumber,
      });
    }
    if (lateN > 0) {
      additionalCharges.push({
        id: 'co-late',
        kind: 'late_checkout',
        description: 'Late Check-Out Charge',
        amount: lateN,
        roomNumber: booking.roomNumber,
      });
    }

    return additionalCharges;
  };

  const stayCalc = useMemo(() => {
    if (!booking) return null;
    const discN = Math.max(0, Number(discount) || 0);
    const additionalCharges = buildCoCharges();
    return billWithDiscount(additionalCharges, discN);
  }, [booking, checkin, posOrders, laundryOrders, waterBottles, rooms, billSettings, extraAmt, extraDesc, damageAmt, damageDesc, lateCoAmt, discount, gstMode, nightsText]);

  // Split Room-only & Food-only calculations (matches stays.checkoutFinalize.service.ts 1:1!)
  const splitCalc = useMemo(() => {
    if (!stayCalc) return null;
    const rawCharges = stayCalc.folio.charges;
    const nonFoodCharges = rawCharges.filter((c) => c.kind !== 'food');
    const foodCharges = rawCharges.filter((c) => c.kind === 'food');
    const foodPreTax = stayCalc.bill.legacy.foodCharges;

    const roomOnly = calculateBill({
      charges: nonFoodCharges,
      payments: [],
      discount: stayCalc.bill.discount,
      gstEnabled: stayCalc.bill.isGstInvoice,
      settings: stayCalc.settings,
    });

    const foodGstRate = foodGstEnabled ? (billSettings.foodGstRate > 0 ? billSettings.foodGstRate : 5) : 0;
    const foodOnly = calculateBill({
      charges: foodCharges,
      payments: [],
      discount: 0,
      gstEnabled: foodGstEnabled,
      settings: {
        ...billSettings,
        foodGstRate,
        roomGstRate: foodGstRate,
        taxOnAncillary: foodGstEnabled,
        roomRateIncludesGst: false,
      },
    });

    const priorPaid = stayCalc.bill.receipts;
    const priorForRoom = Math.min(priorPaid, roomOnly.grandTotal);
    const priorForFood = Math.max(0, r2(priorPaid - priorForRoom));
    const roomDue = Math.max(0, r2(roomOnly.grandTotal - priorForRoom));
    const foodDue = Math.max(0, r2(foodOnly.grandTotal - priorForFood));

    return {
      foodPreTax,
      roomOnly,
      foodOnly,
      priorForRoom,
      priorForFood,
      roomDue,
      foodDue,
    };
  }, [stayCalc, billSettings, foodGstEnabled]);

  if (!booking || !stayCalc || !splitCalc) return null;

  const b = stayCalc.bill;
  const hasFood = splitCalc.foodPreTax > 0;
  const billedNights = Number((stayCalc.folio as any).nights) || 0;

  // "Guest pays" (same as /admin): find the discount that makes the grand total equal the agreed amount.
  const applyGuestPays = () => {
    const target = Number(guestPaysText);
    if (!Number.isFinite(target) || target < 0) {
      toast.warning('Enter the final amount the guest will pay.', 'Guest pays');
      return;
    }
    const charges = buildCoCharges();
    const totalAt = (d: number) => billWithDiscount(charges, d).bill.grandTotal;
    const full = totalAt(0);
    if (target > full + 0.009) {
      toast.warning(`The bill is ₹${formatMoney(full)}. The guest can't pay more than that here; add a charge instead.`, 'Guest pays');
      return;
    }
    let lo = 0;
    let hi = Math.max(0, b.subtotal);
    for (let i = 0; i < 60; i++) {
      const mid = (lo + hi) / 2;
      if (totalAt(mid) > target) lo = mid;
      else hi = mid;
    }
    let d = r2(hi);
    // Rounding: step by paise until the total is not above the agreed amount.
    for (let i = 0; i < 5 && totalAt(d) > target + 0.004; i++) d = r2(d + 0.01);
    setDiscount(String(d));
    toast.success(`Discount ₹${formatMoney(d)} applied. Bill total ₹${formatMoney(totalAt(d))}.`, 'Guest pays');
  };

  const buildGuestEdits = (): { edits?: CheckoutGuestEdits; error?: string } => {
    if (!showGuestEdit) return {};
    const rec: any = checkin || booking;
    const edits: CheckoutGuestEdits = {};
    const name = gName.trim().replace(/\s+/g, ' ');
    if (!name) return { error: 'Guest name cannot be empty.' };
    if (name !== String(rec?.guestName || booking.guestName || '').trim()) edits.guestName = name;
    const company = gCompany.trim();
    if (company !== String(rec?.companyName || (booking as any).companyName || '').trim()) edits.companyName = company;
    const gstin = gGstin.trim().toUpperCase().replace(/\s+/g, '');
    if (gstin && !GSTIN_RE.test(gstin)) return { error: 'GST number must be 15 characters, for example 10AAACB1111C1Z2.' };
    if (gstin !== String(rec?.gstNumber || rec?.companyGst || (booking as any).gstNumber || (booking as any).companyGst || '').trim().toUpperCase())
      edits.gstNumber = gstin;
    const addr = gAddress.trim();
    if (addr !== String(rec?.address || (booking as any).address || '').trim()) edits.address = addr;
    for (const [key, val, saved] of [
      ['checkInTime', gInTime, rec?.arrivalTime || rec?.checkInTime || (booking as any).checkInTime],
      ['checkOutTime', gOutTime, rec?.departureTime || rec?.checkOutTime || (booking as any).checkOutTime],
    ] as const) {
      const t = val.trim();
      if (!t) continue;
      if (!HHMM_RE.test(t)) return { error: `${key === 'checkInTime' ? 'Check-in' : 'Check-out'} time must be like 11:30 (24-hour).` };
      if (t !== toHHMM(saved)) (edits as any)[key] = t;
    }
    return Object.keys(edits).length ? { edits } : {};
  };

  const combinedCollected = isHybrid
    ? r2(hybridRows.reduce((s, r) => s + Math.max(0, Number(r.amount) || 0), 0))
    : r2(Math.max(0, Number(singleAmount) || 0));

  const roomCollected = roomIsHybrid
    ? r2(roomHybridRows.reduce((s, r) => s + Math.max(0, Number(r.amount) || 0), 0))
    : r2(Math.max(0, Number(roomSingleAmt) || 0));
  const foodCollected = foodIsHybrid
    ? r2(foodHybridRows.reduce((s, r) => s + Math.max(0, Number(r.amount) || 0), 0))
    : r2(Math.max(0, Number(foodSingleAmt) || 0));

  const totalCollectingNow = splitFoodRoom && hasFood ? r2(roomCollected + foodCollected) : combinedCollected;
  const totalBalanceDue = splitFoodRoom && hasFood ? r2(splitCalc.roomDue + splitCalc.foodDue) : r2(b.balance);
  const remainingAfter = Math.max(0, r2(totalBalanceDue - totalCollectingNow));
  const excessRetained = Math.max(0, r2(b.receipts - b.grandTotal));

  const toggleSplitFood = () => {
    const next = !splitFoodRoom;
    setSplitFoodRoom(next);
    if (next) {
      setRoomSingleMode('UPI');
      setRoomSingleAmt(String(splitCalc.roomDue));
      setRoomHybridRows(makeInitialSplit(splitCalc.roomDue));
      setFoodSingleMode('Cash');
      setFoodSingleAmt(String(splitCalc.foodDue));
      setFoodHybridRows(makeInitialSplit(splitCalc.foodDue));
      toast.info('Split Room & Food Billing active — two separate bills will be finalized.', 'Split Food Bill');
    }
  };

  const renderHybridEditor = (
    rows: SplitPayRow[],
    setRows: React.Dispatch<React.SetStateAction<SplitPayRow[]>>,
    targetTotal: number
  ) => (
    <View style={styles.hybridBox}>
      {rows.map((row, idx) => (
        <View key={row.id} style={styles.hybridRow}>
          <View style={styles.hybridModes}>
            {PAY_MODES.map((m) => {
              const active = row.method === m;
              return (
                <TouchableOpacity
                  key={m}
                  onPress={() =>
                    setRows((prev) => prev.map((x) => (x.id === row.id ? { ...x, method: m } : x)))
                  }
                  style={[styles.miniChip, active && styles.miniChipActive]}
                >
                  <Text style={[styles.miniChipTxt, active && styles.miniChipTxtActive]}>
                    {m === 'Bank Transfer' ? 'Bank' : m}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <View style={styles.twoCol}>
            <TextInput
              value={row.amount}
              onChangeText={(v) =>
                setRows((prev) => prev.map((x) => (x.id === row.id ? { ...x, amount: v } : x)))
              }
              keyboardType="numeric"
              placeholder="Amount ₹"
              placeholderTextColor="#ABA397"
              style={[styles.input, { flex: 1, marginBottom: 0 }]}
            />
            <TextInput
              value={row.reference}
              onChangeText={(v) =>
                setRows((prev) => prev.map((x) => (x.id === row.id ? { ...x, reference: v } : x)))
              }
              placeholder="UTR / Ref (opt)"
              placeholderTextColor="#ABA397"
              style={[styles.input, { flex: 1.2, marginBottom: 0 }]}
            />
            {rows.length > 2 ? (
              <TouchableOpacity
                onPress={() => setRows((prev) => prev.filter((x) => x.id !== row.id))}
                style={styles.delRowBtn}
              >
                <Trash2 size={14} color={COLORS.rose} />
              </TouchableOpacity>
            ) : null}
          </View>
          {(row.method === 'UPI' || row.method === 'Bank Transfer') && Number(row.amount) > 0 ? (
            <PaymentModeDetailsCard hotel={hotel} value={row.method} amount={Number(row.amount) || 0} variant="checkout" compact />
          ) : null}
        </View>
      ))}
      <View style={styles.hybridFoot}>
        <TouchableOpacity
          onPress={() =>
            setRows((prev) => [
              ...prev,
              { id: `sp-${Date.now()}`, method: 'Card', amount: '', reference: '' },
            ])
          }
          style={styles.addRowBtn}
        >
          <Plus size={12} color={COLORS.goldDark} />
          <Text style={styles.addRowTxt}>Add Payment Mode</Text>
        </TouchableOpacity>
        <Text style={styles.hybridSumTxt}>
          Split Sum: ₹{formatMoney(rows.reduce((s, r) => s + Math.max(0, Number(r.amount) || 0), 0))} / ₹
          {formatMoney(targetTotal)}
        </Text>
      </View>
    </View>
  );

  const handleSubmit = async () => {
    const ge = buildGuestEdits();
    if (ge.error) {
      toast.warning(ge.error, 'Guest details');
      return;
    }
    if (nightsText.trim() !== '' && !nightsOverride) {
      toast.warning('Billable nights must be a number from 1 to 366, or leave it empty.', 'Billable nights');
      return;
    }
    if (remainingAfter > 0.5 && !allowCredit) {
      toast.warning(
        `Balance ₹${formatMoney(remainingAfter)} still due. Collect full amount OR tick "Allow Credit / Pending Checkout".`,
        'Balance Remaining'
      );
      return;
    }

    let payments: CheckoutSubmitPayload['payments'] = [];
    let splitRoomPayments: CheckoutSubmitPayload['splitRoomPayments'];
    let splitFoodPayments: CheckoutSubmitPayload['splitFoodPayments'];
    let resolvedMode = singleMethod;

    if (splitFoodRoom && hasFood) {
      splitRoomPayments = roomIsHybrid
        ? roomHybridRows
            .filter((r) => Number(r.amount) > 0)
            .map((r) => ({
              amount: r2(Number(r.amount)),
              method: r.method,
              reference: r.reference.trim() || undefined,
              note: 'Room Bill Settlement',
            }))
        : roomCollected > 0
        ? [{ amount: roomCollected, method: roomSingleMode, note: 'Room Bill Settlement' }]
        : [];

      splitFoodPayments = foodIsHybrid
        ? foodHybridRows
            .filter((r) => Number(r.amount) > 0)
            .map((r) => ({
              amount: r2(Number(r.amount)),
              method: r.method,
              reference: r.reference.trim() || undefined,
              note: 'Food Bill Settlement',
            }))
        : foodCollected > 0
        ? [{ amount: foodCollected, method: foodSingleMode, note: 'Food Bill Settlement' }]
        : [];

      payments = [...splitRoomPayments, ...splitFoodPayments];
      resolvedMode = Array.from(new Set(payments.map((p) => p.method))).join(' + ') || 'UPI';
    } else if (isHybrid) {
      payments = hybridRows
        .filter((r) => Number(r.amount) > 0)
        .map((r) => ({
          amount: r2(Number(r.amount)),
          method: r.method,
          reference: r.reference.trim() || undefined,
          note: 'Hybrid Checkout Settlement',
        }));
      if (b.balance > 0 && payments.length === 0 && !allowCredit) {
        toast.error('Enter amounts for at least one Hybrid payment mode.', 'Hybrid Payment');
        return;
      }
      resolvedMode = Array.from(new Set(payments.map((p) => p.method))).join(' + ') || 'UPI';
    } else if (combinedCollected > 0) {
      payments = [
        {
          amount: combinedCollected,
          method: singleMethod,
          reference: singleRef.trim() || undefined,
          note: 'Checkout Settlement',
        },
      ];
      resolvedMode = singleMethod;
    }

    setSubmitting(true);
    try {
      await onConfirmCheckout({
        bookingOrCheckInId: booking.id,
        extraChargeDesc: extraDesc.trim() || 'Additional Charge',
        extraChargeAmt: Math.max(0, Number(extraAmt) || 0),
        damageDesc: damageDesc.trim() || 'Room Damage / Fine',
        damageChargeAmt: Math.max(0, Number(damageAmt) || 0),
        lateCheckOutCharge: Math.max(0, Number(lateCoAmt) || 0),
        discount: Math.max(0, Number(discount) || 0),
        withGst,
        collectedNow: totalCollectingNow,
        paymentMethod: resolvedMode,
        payments,
        splitRoomAndFood: Boolean(splitFoodRoom && hasFood),
        splitRoomPayments,
        splitFoodPayments,
        foodGstEnabled,
        allowCreditCheckout: allowCredit,
        gstMode,
        ...(nightsOverride ? { billableNightsOverride: nightsOverride } : {}),
        ...(ge.edits ? { guestEdits: ge.edits } : {}),
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} transparent statusBarTranslucent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={[styles.sheet, { maxHeight: '92%', paddingBottom: Math.max(insets.bottom + 14, 18) }]}>
          <View style={styles.handle} />
          <View style={styles.hdr}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.eyebrow}>CHECKOUT CLEARANCE · ROOM {booking.roomNumber}</Text>
              <Text style={styles.title} numberOfLines={1}>
                {booking.guestName}
              </Text>
              <Text style={styles.sub}>
                {booking.checkInDate} → {booking.checkOutDate} · {b.isGstInvoice ? `GST ${b.headlineGstRate}%` : 'Without GST'}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <X size={16} color={COLORS.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingBottom: 8 }} keyboardShouldPersistTaps="handled">
            {/* GST Lock / Toggle */}
            {existingPrimaryInv ? (
              <View style={styles.lockedBanner}>
                <Lock size={14} color={COLORS.amber} />
                <Text style={styles.lockedTxt}>
                  Locked Invoice ({existingPrimaryInv.invoiceNumber}): {withGst ? `GST (${b.headlineGstRate}%)` : 'Without GST'}
                </Text>
              </View>
            ) : (
              <View style={styles.cardBox}>
                <Text style={styles.secTitle}>GST ON THIS BILL</Text>
                <View style={styles.hybridModes}>
                  {([
                    ['non_gst', 'Non-GST'],
                    ['gst_extra', 'GST Extra'],
                    ['including_gst', 'Including GST'],
                  ] as Array<[GstMode, string]>).map(([k, label]) => (
                    <TouchableOpacity
                      key={k}
                      onPress={() => {
                        setGstMode(k);
                        setGuestPaysText('');
                      }}
                      accessibilityRole="button"
                      accessibilityState={{ selected: gstMode === k }}
                      style={[styles.miniChip, { flex: 1, alignItems: 'center', paddingVertical: 9 }, gstMode === k && styles.miniChipActive]}
                    >
                      <Text style={[styles.miniChipTxt, gstMode === k && styles.miniChipTxtActive]}>{label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={styles.hintTxt}>
                  {gstMode === 'non_gst'
                    ? 'Bill of Supply: no GST on the room.'
                    : gstMode === 'gst_extra'
                    ? `${billSettings.roomGstRate}% GST is added on top of the room rate.`
                    : `The room rate already has ${billSettings.roomGstRate}% GST inside it.`}
                </Text>
              </View>
            )}

            {/* Guest details on the bill (same as /admin check-out) */}
            <View style={styles.cardBox}>
              <TouchableOpacity onPress={() => setShowGuestEdit((p) => !p)} style={styles.hdr}>
                <Text style={styles.secTitle}>GUEST DETAILS ON BILL</Text>
                <Text style={styles.linkTxt}>{showGuestEdit ? 'Close' : 'Edit'}</Text>
              </TouchableOpacity>
              {showGuestEdit ? (
                <View>
                  <Text style={styles.lbl}>Guest name</Text>
                  <TextInput value={gName} onChangeText={setGName} style={styles.input} />
                  <Text style={styles.lbl}>Company name</Text>
                  <TextInput value={gCompany} onChangeText={setGCompany} style={styles.input} placeholder="Optional" placeholderTextColor="#ABA397" />
                  <Text style={styles.lbl}>Company GSTIN</Text>
                  <TextInput
                    value={gGstin}
                    onChangeText={(t) => setGGstin(t.toUpperCase())}
                    autoCapitalize="characters"
                    maxLength={15}
                    style={styles.input}
                    placeholder="15 characters, optional"
                    placeholderTextColor="#ABA397"
                  />
                  <Text style={styles.lbl}>Address</Text>
                  <TextInput value={gAddress} onChangeText={setGAddress} style={styles.input} placeholder="Optional" placeholderTextColor="#ABA397" />
                  <View style={styles.twoCol}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.lbl}>Check-in time</Text>
                      <TextInput value={gInTime} onChangeText={setGInTime} style={styles.input} placeholder="HH:MM" placeholderTextColor="#ABA397" maxLength={5} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.lbl}>Check-out time</Text>
                      <TextInput value={gOutTime} onChangeText={setGOutTime} style={styles.input} placeholder="HH:MM" placeholderTextColor="#ABA397" maxLength={5} />
                    </View>
                  </View>
                  <Text style={styles.hintTxt}>Changes are saved on the stay and printed on the bill. Time in 24-hour form, e.g. 14:30.</Text>
                </View>
              ) : (
                <Text style={styles.hintTxt} numberOfLines={2}>
                  {gName || booking.guestName}
                  {gCompany ? ` · ${gCompany}` : ''}
                  {gGstin ? ` · GSTIN ${gGstin}` : ''}
                </Text>
              )}
            </View>

            {/* Extra / Damage / Late Checkout / Discount Adjustments */}
            <View style={styles.cardBox}>
              <Text style={styles.secTitle}>BILL ADJUSTMENTS &amp; DAMAGES</Text>
              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.lbl}>Extra Charges (₹)</Text>
                  <TextInput value={extraAmt} onChangeText={setExtraAmt} keyboardType="numeric" style={styles.input} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.lbl}>Damage / Fine (₹)</Text>
                  <TextInput value={damageAmt} onChangeText={setDamageAmt} keyboardType="numeric" style={styles.input} />
                </View>
              </View>
              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.lbl}>Late Check-Out (₹)</Text>
                  <TextInput value={lateCoAmt} onChangeText={setLateCoAmt} keyboardType="numeric" style={styles.input} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.lbl}>Discount (₹)</Text>
                  <TextInput value={discount} onChangeText={setDiscount} keyboardType="numeric" style={styles.input} />
                </View>
              </View>
              <View style={styles.twoCol}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.lbl}>Billable nights</Text>
                  <TextInput
                    value={nightsText}
                    onChangeText={(t) => {
                      setNightsText(t.replace(/[^0-9]/g, ''));
                      setGuestPaysText('');
                    }}
                    keyboardType="number-pad"
                    placeholder={`${billedNights || '-'} (auto)`}
                    placeholderTextColor="#ABA397"
                    style={styles.input}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.lbl}>Guest pays (final ₹)</Text>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <TextInput
                      value={guestPaysText}
                      onChangeText={(t) => setGuestPaysText(t.replace(/[^0-9.]/g, ''))}
                      keyboardType="numeric"
                      placeholder={formatMoney(b.grandTotal)}
                      placeholderTextColor="#ABA397"
                      style={[styles.input, { flex: 1 }]}
                    />
                    <TouchableOpacity onPress={applyGuestPays} style={styles.applyBtn} accessibilityLabel="Apply guest pays amount">
                      <Check size={14} color="#fff" />
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
              <Text style={styles.hintTxt}>
                Billable nights: leave empty to count from the dates. Guest pays: the difference becomes a discount and GST is worked out again.
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setGuestPaysText('');
                  setTariffTarget({
                    mode: 'tariff',
                    stayId: checkin?.id || booking.id,
                    guestName: booking.guestName || 'Guest',
                    roomNumber: booking.roomNumber,
                    checkin: (checkin as any) || null,
                    booking: booking as any,
                  });
                }}
                style={[styles.hybridChip, { alignSelf: 'flex-start', marginTop: 8 }]}
              >
                <Text style={styles.hybridChipTxt}>Change night-wise tariff</Text>
              </TouchableOpacity>
            </View>

            {/* Full Folio Summary */}
            <View style={styles.summaryBox}>
              <View style={styles.sumRow}>
                <Text style={styles.sumLbl}>Room &amp; Stay Charges</Text>
                <Text style={styles.sumVal}>
                  ₹{formatMoney(b.legacy.roomCharges + b.legacy.extraBedCharges + b.legacy.extraPersonCharges + b.legacy.earlyCheckInCharges + b.legacy.lateCheckOutCharges)}
                </Text>
              </View>
              {b.legacy.foodCharges > 0 ? (
                <View style={styles.sumRow}>
                  <Text style={styles.sumLbl}>Food / POS Charges (Pre-Tax)</Text>
                  <Text style={styles.sumVal}>₹{formatMoney(b.legacy.foodCharges)}</Text>
                </View>
              ) : null}
              {b.legacy.waterCharges > 0 ? (
                <View style={styles.sumRow}>
                  <Text style={styles.sumLbl}>Water Bottles</Text>
                  <Text style={styles.sumVal}>₹{formatMoney(b.legacy.waterCharges)}</Text>
                </View>
              ) : null}
              {b.legacy.laundryCharges + b.legacy.serviceCharges + b.legacy.otherCharges + b.legacy.fineCharges > 0 ? (
                <View style={styles.sumRow}>
                  <Text style={styles.sumLbl}>Services / Damages / Other</Text>
                  <Text style={styles.sumVal}>
                    ₹{formatMoney(b.legacy.laundryCharges + b.legacy.serviceCharges + b.legacy.otherCharges + b.legacy.fineCharges)}
                  </Text>
                </View>
              ) : null}
              {b.discount > 0 ? (
                <View style={styles.sumRow}>
                  <Text style={styles.sumLbl}>Less Discount</Text>
                  <Text style={[styles.sumVal, { color: COLORS.emerald }]}>− ₹{formatMoney(b.discount)}</Text>
                </View>
              ) : null}
              {b.totalTax > 0 ? (
                <View style={styles.sumRow}>
                  <Text style={styles.sumLbl}>CGST + SGST</Text>
                  <Text style={styles.sumVal}>₹{formatMoney(b.totalTax)}</Text>
                </View>
              ) : null}
              <View style={[styles.sumRow, styles.sumTotalRow]}>
                <Text style={styles.sumTotalLbl}>Final Grand Total</Text>
                <Text style={styles.sumTotalVal}>₹{formatMoney(b.grandTotal)}</Text>
              </View>
              <View style={styles.sumRow}>
                <Text style={styles.sumLbl}>Prior Advance Paid</Text>
                <Text style={[styles.sumVal, { color: COLORS.emerald }]}>₹{formatMoney(b.receipts)}</Text>
              </View>
              <View style={styles.sumRow}>
                <Text style={styles.sumLbl}>Net Balance Due</Text>
                <Text style={[styles.sumVal, { color: b.balance > 0 ? COLORS.rose : COLORS.emerald, fontWeight: '800' }]}>
                  ₹{formatMoney(b.balance)}
                </Text>
              </View>
            </View>

            {/* SEPARATE FOOD & ROOM BILL SPLIT (When Food Charges Exist!) */}
            {hasFood ? (
              <View style={styles.splitFoodBanner}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Utensils size={14} color={COLORS.goldDark} />
                      <Text style={styles.splitFoodTitle}>
                        Food Bill Detected (₹{formatMoney(splitCalc.foodOnly.grandTotal)})
                      </Text>
                    </View>
                    <Text style={styles.splitFoodSub}>
                      Generate separate Room Invoice (no food) &amp; Food Invoice (-F) with independent payments.
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={toggleSplitFood}
                    style={[styles.splitToggleBtn, splitFoodRoom && styles.splitToggleBtnOn]}
                  >
                    <Text style={[styles.splitToggleTxt, splitFoodRoom && { color: COLORS.emerald }]}>
                      {splitFoodRoom ? '✓ Split ON' : 'Split Food Bill'}
                    </Text>
                  </TouchableOpacity>
                </View>

                {splitFoodRoom ? (
                  <View style={{ gap: 10, marginTop: 8 }}>
                    {/* 1. Room Bill Only */}
                    <View style={styles.splitSubCard}>
                      <View style={styles.hdr}>
                        <Text style={styles.subCardTitle}>1. Room Bill (Food ₹0)</Text>
                        <Text style={[styles.subCardAmt, { color: COLORS.rose }]}>
                          Due ₹{formatMoney(splitCalc.roomDue)}
                        </Text>
                      </View>
                      <Text style={styles.subCardMeta}>
                        Room Total ₹{formatMoney(splitCalc.roomOnly.grandTotal)} · Prior Adv ₹{formatMoney(splitCalc.priorForRoom)}
                      </Text>
                      <View style={styles.hdr}>
                        <TouchableOpacity
                          onPress={() => {
                            setRoomIsHybrid((p) => !p);
                            if (!roomIsHybrid) setRoomHybridRows(makeInitialSplit(splitCalc.roomDue));
                          }}
                          style={[styles.hybridChip, roomIsHybrid && styles.hybridChipActive]}
                        >
                          <Split size={12} color={roomIsHybrid ? COLORS.activePillText : COLORS.espresso} />
                          <Text style={[styles.hybridChipTxt, roomIsHybrid && { color: COLORS.activePillText }]}>
                            {roomIsHybrid ? 'Hybrid Split ON' : 'Hybrid Split'}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => {
                            if (roomIsHybrid) setRoomHybridRows(makeInitialSplit(splitCalc.roomDue));
                            else setRoomSingleAmt(String(splitCalc.roomDue));
                          }}
                        >
                          <Text style={styles.linkTxt}>Settle Full Room Due</Text>
                        </TouchableOpacity>
                      </View>
                      {roomIsHybrid ? (
                        renderHybridEditor(roomHybridRows, setRoomHybridRows, splitCalc.roomDue)
                      ) : (
                        <>
                          <View style={styles.hybridModes}>
                            {PAY_MODES.map((m) => (
                              <TouchableOpacity
                                key={m}
                                onPress={() => setRoomSingleMode(m)}
                                style={[styles.miniChip, roomSingleMode === m && styles.miniChipActive]}
                              >
                                <Text style={[styles.miniChipTxt, roomSingleMode === m && styles.miniChipTxtActive]}>
                                  {m === 'Bank Transfer' ? 'Bank' : m}
                                </Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                          <TextInput
                            value={roomSingleAmt}
                            onChangeText={setRoomSingleAmt}
                            keyboardType="numeric"
                            placeholder="Room Pay Amount ₹"
                            style={[styles.input, { marginBottom: 0 }]}
                          />
                          <PaymentModeDetailsCard hotel={hotel} value={roomSingleMode} amount={Number(roomSingleAmt) || 0} variant="checkout" compact />
                        </>
                      )}
                    </View>

                    {/* 2. Food Bill Only */}
                    <View style={styles.splitSubCard}>
                      <View style={styles.hdr}>
                        <Text style={styles.subCardTitle}>2. Separate Food Invoice (-F)</Text>
                        <Text style={[styles.subCardAmt, { color: COLORS.goldDark }]}>
                          Due ₹{formatMoney(splitCalc.foodDue)}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => setFoodGstEnabled((p) => !p)}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
                      >
                        {foodGstEnabled ? <CheckSquare size={15} color={COLORS.emerald} /> : <Square size={15} color={COLORS.textSecondary} />}
                        <Text style={styles.subCardMeta}>
                          Include Food GST ({billSettings.foodGstRate || 5}%) · Food Total ₹{formatMoney(splitCalc.foodOnly.grandTotal)}
                        </Text>
                      </TouchableOpacity>
                      <View style={styles.hdr}>
                        <TouchableOpacity
                          onPress={() => {
                            setFoodIsHybrid((p) => !p);
                            if (!foodIsHybrid) setFoodHybridRows(makeInitialSplit(splitCalc.foodDue));
                          }}
                          style={[styles.hybridChip, foodIsHybrid && styles.hybridChipActive]}
                        >
                          <Split size={12} color={foodIsHybrid ? COLORS.activePillText : COLORS.espresso} />
                          <Text style={[styles.hybridChipTxt, foodIsHybrid && { color: COLORS.activePillText }]}>
                            {foodIsHybrid ? 'Hybrid Split ON' : 'Hybrid Split'}
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => {
                            if (foodIsHybrid) setFoodHybridRows(makeInitialSplit(splitCalc.foodDue));
                            else setFoodSingleAmt(String(splitCalc.foodDue));
                          }}
                        >
                          <Text style={styles.linkTxt}>Settle Full Food Due</Text>
                        </TouchableOpacity>
                      </View>
                      {foodIsHybrid ? (
                        renderHybridEditor(foodHybridRows, setFoodHybridRows, splitCalc.foodDue)
                      ) : (
                        <>
                          <View style={styles.hybridModes}>
                            {PAY_MODES.map((m) => (
                              <TouchableOpacity
                                key={m}
                                onPress={() => setFoodSingleMode(m)}
                                style={[styles.miniChip, foodSingleMode === m && styles.miniChipActive]}
                              >
                                <Text style={[styles.miniChipTxt, foodSingleMode === m && styles.miniChipTxtActive]}>
                                  {m === 'Bank Transfer' ? 'Bank' : m}
                                </Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                          <TextInput
                            value={foodSingleAmt}
                            onChangeText={setFoodSingleAmt}
                            keyboardType="numeric"
                            placeholder="Food Pay Amount ₹"
                            style={[styles.input, { marginBottom: 0 }]}
                          />
                          <PaymentModeDetailsCard hotel={hotel} value={foodSingleMode} amount={Number(foodSingleAmt) || 0} variant="checkout" compact />
                        </>
                      )}
                    </View>
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* COMBINED PAYMENT CLEARANCE (Single OR Hybrid Split Mode) */}
            {!(splitFoodRoom && hasFood) ? (
              <View style={styles.cardBox}>
                <View style={styles.hdr}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <CreditCard size={14} color={COLORS.goldDark} />
                    <Text style={styles.secTitle}>FINAL PAYMENT CLEARANCE</Text>
                  </View>
                  {b.balance > 0 ? (
                    <TouchableOpacity
                      onPress={() => {
                        const next = !isHybrid;
                        setIsHybrid(next);
                        if (next) setHybridRows(makeInitialSplit(b.balance));
                      }}
                      style={[styles.hybridChip, isHybrid && styles.hybridChipActive]}
                    >
                      <Split size={12} color={isHybrid ? COLORS.activePillText : COLORS.espresso} />
                      <Text style={[styles.hybridChipTxt, isHybrid && { color: COLORS.activePillText }]}>
                        {isHybrid ? 'Hybrid Split ON' : 'Hybrid / Split Pay'}
                      </Text>
                    </TouchableOpacity>
                  ) : null}
                </View>

                {excessRetained > 0 ? (
                  <View style={[styles.lockedBanner, { backgroundColor: COLORS.blueSoft, borderColor: '#BBD6F2' }]}>
                    <Text style={[styles.lockedTxt, { color: COLORS.blue }]}>
                      Excess Advance Paid: ₹{formatMoney(excessRetained)} (Retained Guest Credit / Refundable)
                    </Text>
                  </View>
                ) : b.balance <= 0 ? (
                  <View style={[styles.lockedBanner, { backgroundColor: COLORS.emeraldSoft, borderColor: COLORS.emeraldBorder }]}>
                    <Check size={14} color={COLORS.emerald} />
                    <Text style={[styles.lockedTxt, { color: COLORS.emerald }]}>
                      Full Bill Already Settled (₹0 Due). Ready to finalize checkout!
                    </Text>
                  </View>
                ) : isHybrid ? (
                  renderHybridEditor(hybridRows, setHybridRows, b.balance)
                ) : (
                  <>
                    <View style={styles.hybridModes}>
                      {PAY_MODES.map((pm) => {
                        const active = singleMethod === pm;
                        return (
                          <TouchableOpacity
                            key={pm}
                            onPress={() => setSingleMethod(pm)}
                            style={[styles.miniChip, active && styles.miniChipActive]}
                          >
                            <Text style={[styles.miniChipTxt, active && styles.miniChipTxtActive]}>
                              {pm === 'Bank Transfer' ? 'Bank' : pm}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                    <View style={styles.twoCol}>
                      <View style={{ flex: 1 }}>
                        <View style={styles.hdr}>
                          <Text style={styles.lbl}>Collect Now (₹)</Text>
                          <TouchableOpacity onPress={() => setSingleAmount(String(r2(b.balance)))}>
                            <Text style={styles.linkTxt}>Full Due</Text>
                          </TouchableOpacity>
                        </View>
                        <TextInput
                          value={singleAmount}
                          onChangeText={setSingleAmount}
                          keyboardType="numeric"
                          style={[styles.input, { marginBottom: 0 }]}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.lbl}>UTR / Ref (Optional)</Text>
                        <TextInput
                          value={singleRef}
                          onChangeText={setSingleRef}
                          placeholder="Ref no."
                          placeholderTextColor="#ABA397"
                          style={[styles.input, { marginBottom: 0 }]}
                        />
                      </View>
                    </View>
                    <PaymentModeDetailsCard hotel={hotel} value={singleMethod} amount={Number(singleAmount) || 0} variant="checkout" />
                  </>
                )}
              </View>
            ) : null}

            {/* Remaining Balance & Credit Checkout Toggle */}
            {remainingAfter > 0.5 ? (
              <TouchableOpacity
                onPress={() => setAllowCredit((p) => !p)}
                style={[styles.checkRow, allowCredit && { borderColor: COLORS.amber, backgroundColor: COLORS.amberSoft }]}
              >
                {allowCredit ? <CheckSquare size={17} color={COLORS.amber} /> : <Square size={17} color={COLORS.textSecondary} />}
                <Text style={styles.checkRowTxt}>
                  Allow Credit / Pending Checkout (₹{formatMoney(remainingAfter)} remains Pending Due)
                </Text>
              </TouchableOpacity>
            ) : null}
          </ScrollView>

          <View style={styles.footRow}>
            <TouchableOpacity onPress={onClose} style={styles.cancelBtn}>
              <Text style={styles.cancelTxt}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={submitting}
              onPress={handleSubmit}
              style={[styles.confirmBtn, submitting && { opacity: 0.7 }]}
            >
              {submitting ? (
                <ActivityIndicator color={COLORS.espresso} />
              ) : (
                <Text style={styles.confirmTxt}>
                  {splitFoodRoom && hasFood
                    ? `Finalize Split Checkout · ₹${formatMoney(totalCollectingNow)}`
                    : `Complete Checkout · ₹${formatMoney(totalCollectingNow)}`}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
      <StayTariffSheet target={tariffTarget} onClose={() => setTariffTarget(null)} />
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(18, 15, 11, 0.58)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 16,
    paddingTop: 10,
    gap: 10,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#DDD6C7',
    alignSelf: 'center',
  },
  hdr: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: COLORS.goldDark,
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    color: COLORS.textPrimary,
  },
  sub: {
    fontSize: 11.5,
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lockedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 11,
    backgroundColor: COLORS.amberSoft,
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
  },
  lockedTxt: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.amber,
    flex: 1,
  },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 11,
    borderRadius: 12,
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  checkRowTxt: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.textPrimary,
    flex: 1,
  },
  cardBox: {
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.card,
    padding: 12,
    gap: 8,
  },
  secTitle: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.6,
    color: COLORS.textSecondary,
  },
  twoCol: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
  },
  lbl: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textSecondary,
    marginBottom: 4,
  },
  input: {
    minWidth: 0,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 10,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textPrimary,
    marginBottom: 4,
  },
  summaryBox: {
    backgroundColor: '#FAF7F0',
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
    borderRadius: RADII.card,
    padding: 12,
    gap: 5,
  },
  sumRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  sumLbl: {
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  sumVal: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  sumTotalRow: {
    borderTopWidth: 1,
    borderTopColor: '#E5DAC3',
    paddingTop: 6,
    marginTop: 2,
  },
  sumTotalLbl: {
    fontSize: 13.5,
    fontWeight: '800',
    color: COLORS.espresso,
  },
  sumTotalVal: {
    fontSize: 16,
    fontWeight: '900',
    color: COLORS.espresso,
    fontVariant: ['tabular-nums'],
  },
  splitFoodBanner: {
    backgroundColor: COLORS.cream,
    borderWidth: 1.5,
    borderColor: COLORS.gold,
    borderRadius: RADII.card,
    padding: 12,
    gap: 6,
  },
  splitFoodTitle: {
    fontSize: 12.5,
    fontWeight: '800',
    color: COLORS.espresso,
  },
  splitFoodSub: {
    fontSize: 11,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  splitToggleBtn: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: COLORS.gold,
  },
  splitToggleBtnOn: {
    backgroundColor: COLORS.emeraldSoft,
    borderWidth: 1,
    borderColor: COLORS.emeraldBorder,
  },
  splitToggleTxt: {
    fontSize: 11,
    fontWeight: '800',
    color: COLORS.espresso,
  },
  splitSubCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 10,
    gap: 7,
  },
  subCardTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.espresso,
  },
  subCardAmt: {
    fontSize: 12.5,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  subCardMeta: {
    fontSize: 11,
    color: COLORS.textSecondary,
  },
  hybridChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  hybridChipActive: {
    backgroundColor: COLORS.activePillBg,
    borderColor: COLORS.activePillBorder,
  },
  hybridChipTxt: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.espresso,
  },
  hybridBox: {
    gap: 8,
  },
  hybridRow: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 11,
    padding: 8,
    gap: 6,
  },
  hybridModes: {
    flexDirection: 'row',
    gap: 5,
  },
  miniChip: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  miniChipActive: {
    backgroundColor: COLORS.activePillBg,
    borderColor: COLORS.activePillBorder,
  },
  miniChipTxt: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  miniChipTxtActive: {
    color: COLORS.activePillText,
    fontWeight: '800',
  },
  delRowBtn: {
    width: 34,
    height: 38,
    borderRadius: 9,
    backgroundColor: COLORS.roseSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hybridFoot: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  addRowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
  },
  addRowTxt: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.goldDark,
  },
  hybridSumTxt: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.espresso,
    fontVariant: ['tabular-nums'],
  },
  hintTxt: { fontSize: 11, color: COLORS.textSecondary, marginTop: 6, lineHeight: 15 },
  applyBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: COLORS.emerald,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkTxt: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.emerald,
  },
  footRow: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 4,
  },
  cancelBtn: {
    flex: 0.75,
    height: 46,
    borderRadius: RADII.button,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceWarm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelTxt: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  confirmBtn: {
    flex: 1.65,
    height: 46,
    borderRadius: RADII.button,
    backgroundColor: COLORS.gold,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  confirmTxt: {
    fontSize: 13.5,
    fontWeight: '800',
    color: COLORS.espresso,
  },
});
