import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Plus, Trash2, X, Calendar, Clock } from 'lucide-react-native';
import { COLORS } from '../theme/colors';
import { r2 } from '../utils/billCalculator';
import { getTodayIst } from '../utils/reportingDates';
import { SingleDateCalendarModal, TimeClockModal, formatDdmmyyyy } from './DateTimePickers';

type GstMode = 'non_gst' | 'gst_extra' | 'including_gst';
type PayStage = 'Advance Deposit' | 'Settle Balance' | 'Room Service';

interface PayRow {
  id: string;
  date: string;
  method: string;
  paymentType: PayStage;
  amount: string;
  notes: string;
}
interface ChargeRow {
  id: string;
  category: string;
  description: string;
  amount: number;
  [k: string]: any;
}

export interface EditCheckoutTarget {
  booking: any;
  checkin?: any;
  invoice?: any;
  roomFallbackRate?: number;
}

interface Props {
  target: EditCheckoutTarget | null;
  defaultGstRate?: number;
  onClose: () => void;
  onSave: (payload: Record<string, any>) => Promise<{ ok: boolean; error?: string }>;
}

const ID_TYPES = ['Aadhaar', 'Passport', 'Driving License', 'Voter ID', 'Other'];
const MODES = ['Cash', 'UPI', 'Card', 'Bank Transfer'];
const CHARGE_CATS = ['Laundry', 'Water Bottle', 'Food', 'Extra Bed', 'Late Checkout', 'Damage', 'Other'];
const GST_MODES: Array<{ id: GstMode; label: string }> = [
  { id: 'non_gst', label: 'Without GST' },
  { id: 'gst_extra', label: 'GST extra' },
  { id: 'including_gst', label: 'Incl. GST' },
];

const pad2 = (n: number) => String(n).padStart(2, '0');

function toYmd(v?: string): string {
  if (!v) return '';
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(s) && !s.includes('T')) return s.slice(0, 10);
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s.slice(0, 10);
  // IST calendar day
  const ist = new Date(d.getTime() + 5.5 * 3600000);
  return `${ist.getUTCFullYear()}-${pad2(ist.getUTCMonth() + 1)}-${pad2(ist.getUTCDate())}`;
}

/** Any time-ish value ("02:30 PM", "14:30", ISO datetime) → "HH:mm" (24h) or ''. */
function toTime24(v?: string): string {
  if (!v) return '';
  const s = String(v).trim();
  const ampm = s.match(/^(\d{1,2}):(\d{2})\s*([AaPp][Mm])$/);
  if (ampm) {
    let h = Number(ampm[1]) % 12;
    if (/p/i.test(ampm[3])) h += 12;
    return `${pad2(h)}:${ampm[2]}`;
  }
  const hm = s.match(/^(\d{1,2}):(\d{2})(:\d{2})?$/);
  if (hm) return `${pad2(Number(hm[1]))}:${hm[2]}`;
  if (s.includes('T')) {
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return '';
    const ist = new Date(d.getTime() + 5.5 * 3600000);
    return `${pad2(ist.getUTCHours())}:${pad2(ist.getUTCMinutes())}`;
  }
  return '';
}

function to12(t24: string): { clock: string; meridiem: 'AM' | 'PM' } {
  const [h, m] = (t24 || '12:00').split(':').map((x) => Number(x));
  const mer: 'AM' | 'PM' = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return { clock: `${pad2(h12)}:${pad2(m || 0)}`, meridiem: mer };
}
function from12(clock: string, mer: 'AM' | 'PM'): string {
  const [h, m] = clock.split(':').map((x) => Number(x));
  let hh = h % 12;
  if (mer === 'PM') hh += 12;
  return `${pad2(hh)}:${pad2(m || 0)}`;
}
function label12(t24: string): string {
  if (!t24) return 'Set time';
  const { clock, meridiem } = to12(t24);
  return `${clock} ${meridiem}`;
}

function normalizeMode(m?: string): string {
  const s = String(m || '').toLowerCase();
  if (s.includes('cash')) return 'Cash';
  if (s.includes('card')) return 'Card';
  if (s.includes('bank') || s.includes('neft') || s.includes('imps') || s.includes('transfer')) return 'Bank Transfer';
  return 'UPI';
}

function nightsBetween(a: string, b: string): number {
  if (!a || !b) return 1;
  const d = (new Date(`${b}T00:00:00Z`).getTime() - new Date(`${a}T00:00:00Z`).getTime()) / 86400000;
  return Math.max(1, Math.round(d) || 1);
}

const Chip = ({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) => (
  <TouchableOpacity onPress={onPress} style={[styles.chip, active && styles.chipActive]}>
    <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
  </TouchableOpacity>
);
const Field = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <View style={styles.field}>
    <Text style={styles.label}>{label}</Text>
    {children}
  </View>
);

export const EditCheckoutSheet: React.FC<Props> = ({ target, defaultGstRate, onClose, onSave }) => {
  const insets = useSafeAreaInsets();
  const visible = Boolean(target);

  const [guestName, setGuestName] = useState('');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [gstNo, setGstNo] = useState('');
  const [address, setAddress] = useState('');
  const [idType, setIdType] = useState('Aadhaar');
  const [idNumber, setIdNumber] = useState('');
  const [guests, setGuests] = useState('1');
  const [inDate, setInDate] = useState('');
  const [outDate, setOutDate] = useState('');
  const [inTime, setInTime] = useState('');
  const [outTime, setOutTime] = useState('');
  const [rate, setRate] = useState('');
  const [gstMode, setGstMode] = useState<GstMode>('gst_extra');
  const [discount, setDiscount] = useState('0');
  const [charges, setCharges] = useState<ChargeRow[]>([]);
  const [newCat, setNewCat] = useState('Laundry');
  const [newDesc, setNewDesc] = useState('');
  const [newAmt, setNewAmt] = useState('');
  const [pays, setPays] = useState<PayRow[]>([]);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [datePick, setDatePick] = useState<null | 'in' | 'out' | { payIdx: number }>(null);
  const [timePick, setTimePick] = useState<null | 'in' | 'out'>(null);

  // Prefill from the stay every time a new target opens (same sources as /admin).
  useEffect(() => {
    if (!target) return;
    const b = target.booking || {};
    const g = target.checkin || {};
    const inv = target.invoice || {};
    setGuestName(g.guestName || b.guestName || '');
    setMobile(g.mobile || b.mobile || '');
    setEmail(g.emailAddress || b.email || '');
    setCompany(g.companyName || b.companyName || inv.companyName || '');
    setGstNo(g.gstNumber || b.gstNumber || inv.guestGstNumber || '');
    setAddress(g.address || b.address || inv.billingAddress || '');
    setIdType(g.idType || 'Aadhaar');
    setIdNumber(g.idNumber || b.aadhaarNumber || '');
    setGuests(String(g.numberOfGuests || g.adults || b.adults || 1));
    setInDate(toYmd(g.checkInDate || b.checkInDate));
    setOutDate(toYmd(g.checkOutDate || b.checkOutDate || g.checkedOutDateTime));
    setInTime(toTime24(g.arrivalTime || g.checkInTime || b.checkInTime) || toTime24(inv.arrivalTime));
    setOutTime(toTime24(g.checkedOutDateTime || inv.checkedOutDateTime) || toTime24(inv.departureTime || g.departureTime));
    const r = Number(g.roomRate) > 0 ? Number(g.roomRate) : Number(b.roomRate || target.roomFallbackRate || 0);
    setRate(r > 0 ? String(r) : '');
    const noGst =
      g.isWithoutGst === true ||
      (g.gstRate !== undefined && Number(g.gstRate) <= 0) ||
      inv.isWithoutGst === true ||
      (inv.gstRate !== undefined && Number(inv.gstRate) <= 0);
    setGstMode(noGst ? 'non_gst' : g.roomRateIncludesGst || inv.roomRateIncludesGst ? 'including_gst' : 'gst_extra');
    setDiscount(String(Math.max(0, Number(inv.discount ?? g.discount ?? b.discount ?? b.discountAmount ?? 0) || 0)));
    setCharges(
      (Array.isArray(g.extraCharges) ? g.extraCharges : []).map((c: any, i: number) => ({
        ...c,
        id: String(c.id || `EC-${i}`),
        category: c.category || 'Other',
        description: c.description || c.category || 'Extra Charge',
        amount: Number(c.amount) || 0,
      }))
    );

    const outYmd = toYmd(g.checkedOutDateTime || g.checkOutDate || b.checkOutDate);
    const rows: PayRow[] = [];
    const seen = new Set<string>();
    if (Array.isArray(g.payments) && g.payments.length > 0) {
      g.payments.forEach((p: any, i: number) => {
        const amt = Number(p?.amount) || 0;
        if (amt <= 0) return;
        const dt = toYmd(p.dateTime || p.date || g.checkInDate || outYmd);
        const mode = normalizeMode(p.paymentMethod || p.method);
        const key = `${p.id || i}:${amt}:${mode}:${dt}`;
        if (seen.has(key)) return;
        seen.add(key);
        rows.push({
          id: String(p.id || `edit-pay-${i + 1}`),
          date: dt,
          method: mode,
          paymentType:
            p.paymentType === 'Advance Deposit' ? 'Advance Deposit' : p.paymentType === 'Room Service' ? 'Room Service' : 'Settle Balance',
          amount: String(amt),
          notes: p.notes || p.referenceId || p.referenceNo || '',
        });
      });
    } else if (Array.isArray(inv.paymentHistory)) {
      inv.paymentHistory.forEach((ph: any, i: number) => {
        const amt = Number(ph?.amount) || 0;
        if (amt <= 0) return;
        rows.push({
          id: String(ph.id || `edit-ph-${i + 1}`),
          date: toYmd(ph.date || ph.dateTime || outYmd),
          method: normalizeMode(ph.paymentMethod || ph.method),
          paymentType: String(ph.id || ph.notes || '').toLowerCase().includes('adv') ? 'Advance Deposit' : 'Settle Balance',
          amount: String(amt),
          notes: ph.notes || ph.note || '',
        });
      });
    }
    if (rows.length === 0) {
      const adv = Number(g.advanceAmount || b.advanceAmount || 0);
      if (adv > 0) {
        rows.push({
          id: `PAY-${g.id || b.id}-adv`,
          date: toYmd(g.checkInDate || b.checkInDate),
          method: normalizeMode(b.paymentMethod || g.paymentMethod),
          paymentType: 'Advance Deposit',
          amount: String(adv),
          notes: 'Advance Deposit',
        });
      }
      const extra = Math.max(0, r2(Number(inv.paidAmount || 0) - adv));
      if (extra > 0) {
        rows.push({
          id: `PAY-CO-${g.id || b.id}`,
          date: outYmd,
          method: normalizeMode(inv.paymentMethod || g.paymentMethod),
          paymentType: 'Settle Balance',
          amount: String(extra),
          notes: 'Checkout Settlement',
        });
      }
    }
    setPays(rows);
    setNewDesc('');
    setNewAmt('');
    setReason('');
    setBusy(false);
  }, [target]);

  const gstRate = useMemo(() => {
    const inv = target?.invoice || {};
    return Number(inv.gstRate) > 0 ? Number(inv.gstRate) : Number(defaultGstRate) > 0 ? Number(defaultGstRate) : 5;
  }, [target, defaultGstRate]);

  // Rough live estimate for the person editing; the server computes the final bill.
  const calc = useMemo(() => {
    const nights = nightsBetween(inDate, outDate);
    const roomBase = r2(nights * (Number(rate) || 0));
    const extras = r2(charges.reduce((s, c) => s + (Number(c.amount) || 0), 0));
    const disc = Math.max(0, Number(discount) || 0);
    let gst = 0;
    let room = roomBase;
    if (gstMode === 'gst_extra') gst = r2(Math.max(0, roomBase - disc) * (gstRate / 100));
    if (gstMode === 'including_gst') {
      room = roomBase;
      gst = 0;
    }
    const total = r2(Math.max(0, room - disc) + gst + extras);
    const paid = r2(pays.reduce((s, p) => s + (Number(p.amount) || 0), 0));
    return { nights, roomBase, extras, disc, gst, total, paid, balance: r2(total - paid) };
  }, [inDate, outDate, rate, charges, discount, gstMode, gstRate, pays]);

  const updatePay = (idx: number, patch: Partial<PayRow>) =>
    setPays((prev) => prev.map((p, i) => (i === idx ? { ...p, ...patch } : p)));

  const handleSave = async () => {
    if (!target || busy) return;
    if (!guestName.trim()) {
      Alert.alert('Please check', 'Guest name is required.');
      return;
    }
    if (mobile.trim() && !/^\d{10}$/.test(mobile.replace(/\D/g, '').slice(-10))) {
      Alert.alert('Please check', 'Mobile number should be 10 digits.');
      return;
    }
    if (!inDate || !outDate || outDate < inDate) {
      Alert.alert('Please check', 'Check-out date cannot be before check-in date.');
      return;
    }
    if (!(Number(rate) >= 0)) {
      Alert.alert('Please check', 'Enter a valid room rate.');
      return;
    }
    const b = target.booking || {};
    const g = target.checkin || {};
    const validPays = pays.filter((p) => (Number(p.amount) || 0) > 0);
    const payload: Record<string, any> = {
      stayId: g.id || b.id,
      checkinId: g.id || b.id,
      bookingId: b.id || g.bookingId,
      guestName: guestName.trim(),
      mobile: mobile.trim(),
      emailAddress: email.trim(),
      companyName: company.trim(),
      gstNumber: gstNo.trim().toUpperCase(),
      address: address.trim(),
      idType,
      idNumber: idNumber.trim(),
      numberOfGuests: Math.max(1, Math.floor(Number(guests) || 1)),
      checkInDate: inDate,
      checkOutDate: outDate,
      checkInTime: inTime || undefined,
      checkOutTime: outTime || undefined,
      roomRate: r2(Number(rate) || 0),
      gstMode,
      discount: r2(Math.max(0, Number(discount) || 0)),
      extraCharges: charges
        .filter((c) => Number(c.amount) > 0)
        .map((c) => ({ ...c, amount: r2(Number(c.amount)) })),
      payments: validPays.map((p, idx) => ({
        id: p.id || `PAY-EDIT-${g.id || b.id}-${idx + 1}`,
        amount: r2(Number(p.amount) || 0),
        paymentMethod: p.method,
        paymentType: p.paymentType,
        dateTime: p.date || outDate,
        referenceId: p.notes.trim() || undefined,
        notes:
          p.notes.trim() ||
          (p.paymentType === 'Advance Deposit' ? `Advance Payment (${p.method})` : `Checkout Settlement (${p.method})`),
      })),
      reason: reason.trim() || 'Checkout revised from mobile app',
    };
    setBusy(true);
    const res = await onSave(payload);
    setBusy(false);
    if (!res.ok) {
      Alert.alert('Could not save', res.error || 'Could not revise checkout.');
    }
  };

  if (!target) return null;
  const title = `${target.booking?.guestName || target.checkin?.guestName || 'Guest'} · Rm ${
    target.booking?.roomNumber || target.checkin?.roomNumber || '-'
  }`;

  const pickerDateValue =
    datePick === 'in' ? inDate : datePick === 'out' ? outDate : datePick ? pays[datePick.payIdx]?.date || outDate : '';
  const timeVal = to12(timePick === 'in' ? inTime || '12:00' : outTime || '11:00');

  return (
    <Modal visible={visible} transparent statusBarTranslucent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom + 10, 16) }]}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Edit Check-Out</Text>
              <Text style={styles.subtitle}>{title}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <X size={18} color={COLORS.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 12 }}>
            <Text style={styles.section}>Guest information</Text>
            <Field label="Guest name">
              <TextInput style={styles.input} value={guestName} onChangeText={setGuestName} />
            </Field>
            <View style={styles.row2}>
              <Field label="Mobile">
                <TextInput style={styles.input} value={mobile} onChangeText={setMobile} keyboardType="phone-pad" maxLength={13} />
              </Field>
              <Field label="Guests">
                <TextInput style={styles.input} value={guests} onChangeText={setGuests} keyboardType="number-pad" />
              </Field>
            </View>
            <Field label="Email">
              <TextInput style={styles.input} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" />
            </Field>
            <View style={styles.row2}>
              <Field label="Company">
                <TextInput style={styles.input} value={company} onChangeText={setCompany} />
              </Field>
              <Field label="Guest GSTIN">
                <TextInput style={styles.input} value={gstNo} onChangeText={setGstNo} autoCapitalize="characters" maxLength={15} />
              </Field>
            </View>
            <Field label="Address">
              <TextInput style={[styles.input, { minHeight: 44 }]} value={address} onChangeText={setAddress} multiline />
            </Field>
            <Text style={styles.label}>ID type</Text>
            <View style={styles.chipRow}>
              {ID_TYPES.map((t) => (
                <Chip key={t} label={t} active={idType === t} onPress={() => setIdType(t)} />
              ))}
            </View>
            <Field label="ID number">
              <TextInput style={styles.input} value={idNumber} onChangeText={setIdNumber} autoCapitalize="characters" />
            </Field>

            <Text style={styles.section}>Stay & tariff</Text>
            <View style={styles.row2}>
              <Field label="Check-in date">
                <TouchableOpacity style={styles.pickBtn} onPress={() => setDatePick('in')}>
                  <Calendar size={13} color={COLORS.goldDark} />
                  <Text style={styles.pickText}>{inDate ? formatDdmmyyyy(inDate) : 'Select'}</Text>
                </TouchableOpacity>
              </Field>
              <Field label="Check-in time">
                <TouchableOpacity style={styles.pickBtn} onPress={() => setTimePick('in')}>
                  <Clock size={13} color={COLORS.goldDark} />
                  <Text style={styles.pickText}>{label12(inTime)}</Text>
                </TouchableOpacity>
              </Field>
            </View>
            <View style={styles.row2}>
              <Field label="Check-out date">
                <TouchableOpacity style={styles.pickBtn} onPress={() => setDatePick('out')}>
                  <Calendar size={13} color={COLORS.goldDark} />
                  <Text style={styles.pickText}>{outDate ? formatDdmmyyyy(outDate) : 'Select'}</Text>
                </TouchableOpacity>
              </Field>
              <Field label="Check-out time">
                <TouchableOpacity style={styles.pickBtn} onPress={() => setTimePick('out')}>
                  <Clock size={13} color={COLORS.goldDark} />
                  <Text style={styles.pickText}>{label12(outTime)}</Text>
                </TouchableOpacity>
              </Field>
            </View>
            <View style={styles.row2}>
              <Field label="Room rate / night (₹)">
                <TextInput style={styles.input} value={rate} onChangeText={setRate} keyboardType="decimal-pad" />
              </Field>
              <Field label="Discount (₹)">
                <TextInput style={styles.input} value={discount} onChangeText={setDiscount} keyboardType="decimal-pad" />
              </Field>
            </View>
            <Text style={styles.label}>GST</Text>
            <View style={styles.chipRow}>
              {GST_MODES.map((m) => (
                <Chip key={m.id} label={m.label} active={gstMode === m.id} onPress={() => setGstMode(m.id)} />
              ))}
            </View>

            <Text style={styles.section}>Extra charges</Text>
            {charges.length === 0 ? <Text style={styles.muted}>No extra charges.</Text> : null}
            {charges.map((c, idx) => (
              <View key={c.id} style={styles.listRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.listTitle} numberOfLines={1}>
                    {c.description}
                  </Text>
                  <Text style={styles.muted}>{c.category}</Text>
                </View>
                <Text style={styles.listAmt}>₹{r2(c.amount).toLocaleString('en-IN')}</Text>
                <TouchableOpacity
                  onPress={() => setCharges((prev) => prev.filter((_, i) => i !== idx))}
                  style={styles.iconBtn}
                >
                  <Trash2 size={15} color={COLORS.rose} />
                </TouchableOpacity>
              </View>
            ))}
            <View style={styles.addBox}>
              <View style={styles.chipRow}>
                {CHARGE_CATS.map((c) => (
                  <Chip key={c} label={c} active={newCat === c} onPress={() => setNewCat(c)} />
                ))}
              </View>
              <View style={styles.row2}>
                <Field label="Description">
                  <TextInput style={styles.input} value={newDesc} onChangeText={setNewDesc} placeholder={newCat} />
                </Field>
                <Field label="Amount (₹)">
                  <TextInput style={styles.input} value={newAmt} onChangeText={setNewAmt} keyboardType="decimal-pad" />
                </Field>
              </View>
              <TouchableOpacity
                style={styles.addBtn}
                onPress={() => {
                  const amt = Number(newAmt) || 0;
                  if (amt <= 0) {
                    Alert.alert('Please check', 'Enter the charge amount.');
                    return;
                  }
                  setCharges((prev) => [
                    ...prev,
                    {
                      id: `EC-REV-${Date.now()}`,
                      category: newCat,
                      description: newDesc.trim() || newCat,
                      amount: r2(amt),
                      date: getTodayIst(),
                      sourceType: 'manual',
                    },
                  ]);
                  setNewDesc('');
                  setNewAmt('');
                }}
              >
                <Plus size={14} color={COLORS.espresso} />
                <Text style={styles.addBtnText}>Add charge</Text>
              </TouchableOpacity>
            </View>

            <Text style={styles.section}>Payments</Text>
            {pays.map((p, idx) => (
              <View key={p.id} style={styles.payCard}>
                <View style={styles.chipRow}>
                  <Chip
                    label="Advance"
                    active={p.paymentType === 'Advance Deposit'}
                    onPress={() => updatePay(idx, { paymentType: 'Advance Deposit' })}
                  />
                  <Chip
                    label="Settle balance"
                    active={p.paymentType !== 'Advance Deposit'}
                    onPress={() => updatePay(idx, { paymentType: 'Settle Balance' })}
                  />
                  <View style={{ flex: 1 }} />
                  <TouchableOpacity onPress={() => setPays((prev) => prev.filter((_, i) => i !== idx))} style={styles.iconBtn}>
                    <Trash2 size={15} color={COLORS.rose} />
                  </TouchableOpacity>
                </View>
                <View style={styles.chipRow}>
                  {MODES.map((m) => (
                    <Chip key={m} label={m} active={p.method === m} onPress={() => updatePay(idx, { method: m })} />
                  ))}
                </View>
                <View style={styles.row2}>
                  <Field label="Amount (₹)">
                    <TextInput
                      style={styles.input}
                      value={p.amount}
                      onChangeText={(v) => updatePay(idx, { amount: v })}
                      keyboardType="decimal-pad"
                    />
                  </Field>
                  <Field label="Date">
                    <TouchableOpacity style={styles.pickBtn} onPress={() => setDatePick({ payIdx: idx })}>
                      <Calendar size={13} color={COLORS.goldDark} />
                      <Text style={styles.pickText}>{p.date ? formatDdmmyyyy(p.date) : 'Select'}</Text>
                    </TouchableOpacity>
                  </Field>
                </View>
                <Field label="Ref / note">
                  <TextInput style={styles.input} value={p.notes} onChangeText={(v) => updatePay(idx, { notes: v })} />
                </Field>
              </View>
            ))}
            <TouchableOpacity
              style={styles.addBtn}
              onPress={() =>
                setPays((prev) => [
                  ...prev,
                  {
                    id: `PAY-EDIT-${Date.now()}`,
                    date: outDate || getTodayIst(),
                    method: 'Cash',
                    paymentType: 'Settle Balance',
                    amount: '',
                    notes: '',
                  },
                ])
              }
            >
              <Plus size={14} color={COLORS.espresso} />
              <Text style={styles.addBtnText}>Add payment</Text>
            </TouchableOpacity>

            <Text style={styles.section}>Reason</Text>
            <TextInput
              style={styles.input}
              value={reason}
              onChangeText={setReason}
              placeholder="Why is this checkout being changed?"
            />

            <View style={styles.summary}>
              <View style={styles.sumRow}>
                <Text style={styles.sumLbl}>
                  Room ({calc.nights} night{calc.nights > 1 ? 's' : ''})
                </Text>
                <Text style={styles.sumVal}>₹{calc.roomBase.toLocaleString('en-IN')}</Text>
              </View>
              {calc.disc > 0 ? (
                <View style={styles.sumRow}>
                  <Text style={styles.sumLbl}>Discount</Text>
                  <Text style={styles.sumVal}>− ₹{calc.disc.toLocaleString('en-IN')}</Text>
                </View>
              ) : null}
              {calc.gst > 0 ? (
                <View style={styles.sumRow}>
                  <Text style={styles.sumLbl}>GST {gstRate}%</Text>
                  <Text style={styles.sumVal}>₹{calc.gst.toLocaleString('en-IN')}</Text>
                </View>
              ) : null}
              {calc.extras > 0 ? (
                <View style={styles.sumRow}>
                  <Text style={styles.sumLbl}>Extra charges</Text>
                  <Text style={styles.sumVal}>₹{calc.extras.toLocaleString('en-IN')}</Text>
                </View>
              ) : null}
              <View style={[styles.sumRow, styles.sumTotal]}>
                <Text style={styles.sumLblB}>Estimated bill</Text>
                <Text style={styles.sumValB}>₹{calc.total.toLocaleString('en-IN')}</Text>
              </View>
              <View style={styles.sumRow}>
                <Text style={styles.sumLbl}>Total collected</Text>
                <Text style={styles.sumVal}>₹{calc.paid.toLocaleString('en-IN')}</Text>
              </View>
              <View style={styles.sumRow}>
                <Text style={styles.sumLbl}>{calc.balance >= 0 ? 'Pending balance' : 'Paid extra'}</Text>
                <Text style={[styles.sumVal, { color: calc.balance > 0.5 ? COLORS.rose : COLORS.emerald }]}>
                  ₹{Math.abs(calc.balance).toLocaleString('en-IN')}
                </Text>
              </View>
              <Text style={styles.muted}>Food/POS, water and laundry are added by the server. Final bill is calculated on save.</Text>
            </View>
          </ScrollView>

          <View style={styles.footer}>
            <TouchableOpacity onPress={onClose} style={styles.cancelBtn}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity disabled={busy} onPress={handleSave} style={[styles.saveBtn, busy && { opacity: 0.6 }]}>
              <Text style={styles.saveText}>{busy ? 'Saving…' : 'Save check-out'}</Text>
            </TouchableOpacity>
          </View>
        </View>

        <SingleDateCalendarModal
          visible={Boolean(datePick)}
          title={datePick === 'in' ? 'Check-in date' : datePick === 'out' ? 'Check-out date' : 'Payment date'}
          value={pickerDateValue}
          minDate={datePick === 'out' ? inDate : undefined}
          onClose={() => setDatePick(null)}
          onSelectDate={(ymd) => {
            if (datePick === 'in') setInDate(ymd);
            else if (datePick === 'out') setOutDate(ymd);
            else if (datePick) updatePay(datePick.payIdx, { date: ymd });
            setDatePick(null);
          }}
        />
        <TimeClockModal
          visible={Boolean(timePick)}
          title={timePick === 'in' ? 'Check-in time' : 'Check-out time'}
          clock={timeVal.clock}
          meridiem={timeVal.meridiem}
          onClose={() => setTimePick(null)}
          onConfirm={(clk, mer) => {
            const t = from12(clk, mer);
            if (timePick === 'in') setInTime(t);
            else setOutTime(t);
            setTimePick(null);
          }}
        />
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(15,11,9,0.65)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 16,
    paddingTop: 14,
    maxHeight: '94%',
  },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  title: { fontSize: 17, fontWeight: '800', color: COLORS.textPrimary },
  subtitle: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  closeBtn: { padding: 8, borderRadius: 10, backgroundColor: COLORS.cream },
  section: {
    fontSize: 12,
    fontWeight: '800',
    color: COLORS.goldDark,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: 14,
    marginBottom: 6,
  },
  field: { flex: 1, marginBottom: 8 },
  label: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary, marginBottom: 4 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
    color: COLORS.textPrimary,
    backgroundColor: '#FFFDF9',
  },
  row2: { flexDirection: 'row', gap: 10 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8, alignItems: 'center' },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#FFFFFF',
  },
  chipActive: { backgroundColor: COLORS.espresso, borderColor: COLORS.espresso },
  chipText: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary },
  chipTextActive: { color: '#FFFFFF' },
  pickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 10,
    backgroundColor: '#FFFDF9',
  },
  pickText: { fontSize: 13, fontWeight: '700', color: COLORS.textPrimary },
  muted: { fontSize: 11, color: COLORS.textMuted, marginTop: 2 },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F2EDE3',
  },
  listTitle: { fontSize: 13, fontWeight: '700', color: COLORS.textPrimary },
  listAmt: { fontSize: 13, fontWeight: '800', color: COLORS.textPrimary },
  iconBtn: { padding: 6 },
  addBox: { marginTop: 8, padding: 10, borderRadius: 12, backgroundColor: COLORS.cream },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
    backgroundColor: '#FAF3E0',
    marginTop: 4,
  },
  addBtnText: { fontSize: 13, fontWeight: '800', color: COLORS.espresso },
  payCard: { padding: 10, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, marginBottom: 8 },
  summary: { marginTop: 14, padding: 12, borderRadius: 12, backgroundColor: COLORS.cream },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  sumTotal: { borderTopWidth: 1, borderTopColor: COLORS.goldBorder, marginTop: 4, paddingTop: 6 },
  sumLbl: { fontSize: 13, color: COLORS.textSecondary },
  sumVal: { fontSize: 13, fontWeight: '700', color: COLORS.textPrimary },
  sumLblB: { fontSize: 14, fontWeight: '800', color: COLORS.textPrimary },
  sumValB: { fontSize: 15, fontWeight: '800', color: COLORS.textPrimary },
  footer: { flexDirection: 'row', gap: 10, paddingTop: 10 },
  cancelBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  cancelText: { fontSize: 14, fontWeight: '700', color: COLORS.textSecondary },
  saveBtn: { flex: 1.6, paddingVertical: 13, borderRadius: 12, backgroundColor: COLORS.espresso, alignItems: 'center' },
  saveText: { fontSize: 14, fontWeight: '800', color: '#FFFFFF' },
});
