import React, { useMemo, useState } from 'react';
import {
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { usePms } from '../context/PmsContext';
import { COLORS } from '../theme/colors';
import { SingleDateCalendarModal, formatDdmmyyyy } from '../components/DateTimePickers';
import { addDaysIst, getTodayIst } from '../utils/reportingDates';
import { withStandaloneCheckins } from '../utils/dashboardMetrics';
import { toast } from '../utils/toast';
import {
  BanquetHall,
  BanquetSlot,
  SLOT_LABEL,
  banquetBill,
  buildHallBookingRecord,
  findHallClash,
  freeRoomsFor,
  hallRentFor,
  hotelHalls,
  isHallBooking,
  normalizeHall,
  slotHours,
  timeToMin,
} from '../utils/banquet';
import { findHallInvoice, hasOwnHallBill } from '../utils/hallOnly';
import {
  MEAL_TYPES,
  MENU_TYPES,
  buildSelectedMenu,
  finalizeFunctionGuestCount,
  functionModuleEnabled,
  hotelAdvancePercent,
  hotelFunctionMenu,
  hotelFunctionPackages,
  packageLimitIssues,
  renderFunctionProspectusHtml,
  renderKitchenSheetHtml,
  selectedItemCount,
  selectedMenuText,
  suggestedAdvance,
} from '../utils/functionMenu';
import { mobilePrint } from '../utils/mobilePrint';
import { renderInvoiceHtml } from '../utils/printTemplates';
import { buildInvoiceViewAndPrintData } from './InvoicesScreen';

const money = (n: number) => `₹${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-IN')}`;
const EVENT_TYPES = ['Wedding', 'Reception', 'Birthday', 'Engagement', 'Meeting / Conference', 'Party', 'Other'];
const PAY_METHODS = ['Cash', 'UPI', 'Card', 'Bank Transfer'];
const nowTimeLabel = () => {
  const d = new Date();
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
};

/* ------------------------------------------------------------------ */
/* Halls: Rooms -> Banquet Halls                                       */
/* ------------------------------------------------------------------ */

const EMPTY_HALL = {
  id: '',
  name: '',
  capacity: '',
  floor: '',
  fullDayRent: '',
  halfDayRent: '',
  hourlyRent: '',
  perPlateRate: '',
  gstRate: '18',
  active: true,
  notes: '',
};

export const BanquetHallsTab: React.FC = () => {
  const { state, hotelProfile, updateHotelProfileSettings, savePosAdvanceBookings, ensureHallInvoice } = usePms();
  const [invoiceView, setInvoiceView] = useState<any | null>(null);
  const [invoiceBusy, setInvoiceBusy] = useState('');
  const openHallInvoice = async (b: any) => {
    setInvoiceBusy(b.id);
    try {
      const res = await ensureHallInvoice(b);
      if (!res.ok || !res.invoice) {
        toast.error(res.error || 'The invoice could not be made. Please try again.', 'Hall Invoice');
        return;
      }
      setInvoiceView(res.invoice);
    } finally {
      setInvoiceBusy('');
    }
  };
  const hallInvoiceHtml = (inv: any) => renderInvoiceHtml(buildInvoiceViewAndPrintData(inv, state as any, hotelProfile as any));
  const halls = hotelHalls(hotelProfile);
  const fnOn = functionModuleEnabled(hotelProfile);
  const [countFor, setCountFor] = useState<any | null>(null);
  const [actualGuests, setActualGuests] = useState('');
  const printFn = (html: string, title: string) => mobilePrint.viewPdfFromHtml(html, title);
  const [form, setForm] = useState<any | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [settleTarget, setSettleTarget] = useState<any | null>(null);
  const [settleMethod, setSettleMethod] = useState('Cash');
  const hallBookings = useMemo(
    () =>
      (state.posAdvanceBookings || [])
        .filter(isHallBooking)
        .sort((a: any, b: any) => String(a.eventDate).localeCompare(String(b.eventDate))),
    [state.posAdvanceBookings]
  );

  const saveHall = async () => {
    if (!form) return;
    const name = String(form.name || '').trim();
    if (!name) return Alert.alert('Hall Name', 'Enter the hall name.');
    if (!(Number(form.capacity) > 0)) return Alert.alert('Capacity', 'Enter how many guests the hall can hold.');
    if (!(Number(form.fullDayRent) > 0 || Number(form.halfDayRent) > 0 || Number(form.hourlyRent) > 0)) {
      return Alert.alert('Hall Rent', 'Enter at least one rent: full day, half day or per hour.');
    }
    const dup = halls.find((h) => h.name.toLowerCase() === name.toLowerCase() && h.id !== form.id);
    if (dup) return Alert.alert('Duplicate', `A hall named "${dup.name}" already exists.`);
    const hall = normalizeHall({ ...form, name, id: form.id || `HALL-${Date.now()}` });
    const next = form.id ? halls.map((h) => (h.id === form.id ? hall : h)) : [...halls, hall];
    await updateHotelProfileSettings({ banquetHalls: next });
    toast.success(`${hall.name} saved.`, 'Banquet Hall');
    setForm(null);
  };

  const toggleHall = async (h: BanquetHall) => {
    const next = halls.map((x) => (x.id === h.id ? { ...x, active: !x.active } : x));
    await updateHotelProfileSettings({ banquetHalls: next });
  };

  const updateBooking = async (id: string, patch: (b: any) => any) => {
    const list = state.posAdvanceBookings || [];
    const next = list.map((b: any) => (b.id === id ? { ...patch(b), updatedAt: new Date().toISOString() } : b));
    const res = await savePosAdvanceBookings(next);
    if (!res.ok) toast.error(res.error || 'Could not save on the server.', 'Not Saved');
    return res.ok;
  };

  const saveGuestCount = async () => {
    const b = countFor;
    if (!b) return;
    const n = Math.round(Number(actualGuests) || 0);
    if (!(n > 0)) return Alert.alert('Final Guest Count', 'Enter how many guests actually came.');
    const updated = finalizeFunctionGuestCount(b, n, new Date().toISOString(), 'Mobile App', hotelProfile);
    const ok = await updateBooking(b.id, () => updated);
    if (!ok) return;
    // Keep an issued hall invoice in step (same number, new amounts).
    if (findHallInvoice((state.invoices || []) as any[], String(b.id))) await ensureHallInvoice(updated);
    toast.success(`${b.bookingNumber}: final bill ${money(updated.totalAmount)}, balance ${money(updated.balanceAmount)}.`, 'Final Count');
    setCountFor(null);
  };

  const settle = async () => {
    const b = settleTarget;
    if (!b) return;
    const bal = Number(b.balanceAmount) || 0;
    const ok = await updateBooking(b.id, (x) => ({
      ...x,
      advanceAmount: Number(x.totalAmount) || 0,
      balanceAmount: 0,
      paymentStatus: 'Paid',
      status: 'Completed',
      payments: [
        ...(Array.isArray(x.payments) ? x.payments : []),
        ...(bal > 0
          ? [
              {
                id: `FAP-${Date.now()}`,
                method: settleMethod,
                amount: bal,
                date: getTodayIst(),
                time: nowTimeLabel(),
                recordedBy: 'Mobile App',
                paymentType: 'Balance',
              },
            ]
          : []),
      ],
    }));
    if (ok) toast.success(`${money(bal)} received for ${b.bookingNumber}.`, 'Settled');
    setSettleTarget(null);
  };

  const cancelBooking = (b: any) => {
    Alert.alert('Cancel Hall Booking?', `${b.bookingNumber} • ${b.hallName} on ${formatDdmmyyyy(b.eventDate)}. The hall becomes free again.`, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Cancel Booking',
        style: 'destructive',
        onPress: () => updateBooking(b.id, (x) => ({ ...x, status: 'Cancelled' })),
      },
    ]);
  };

  const f = (k: string) => (v: string) => setForm((p: any) => ({ ...p, [k]: v }));

  return (
    <ScrollView contentContainerStyle={{ padding: 12, paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
      <View style={st.card}>
        <View style={st.rowBetween}>
          <Text style={st.title}>Banquet Halls ({halls.length})</Text>
          <TouchableOpacity style={st.smallBtn} onPress={() => setForm({ ...EMPTY_HALL })}>
            <Text style={st.smallBtnText}>+ Add Hall</Text>
          </TouchableOpacity>
        </View>
        {halls.length === 0 ? (
          <Text style={st.muted}>No hall added yet. Add your banquet hall, lawn or meeting room with its capacity and price.</Text>
        ) : (
          halls.map((h) => (
            <View key={h.id} style={[st.item, !h.active && { opacity: 0.55 }]}>
              <View style={{ flex: 1 }}>
                <Text style={st.itemTitle}>
                  {h.name} {h.active ? '' : '(Closed)'}
                </Text>
                <Text style={st.itemSub}>
                  Up to {h.capacity} guests{h.floor ? ` • ${h.floor}` : ''}
                </Text>
                <Text style={st.itemSub}>
                  {[
                    h.fullDayRent ? `Full day ${money(h.fullDayRent)}` : '',
                    h.halfDayRent ? `Half day ${money(h.halfDayRent)}` : '',
                    h.hourlyRent ? `${money(h.hourlyRent)}/hr` : '',
                    h.perPlateRate ? `Plate ${money(h.perPlateRate)}` : '',
                    `GST ${h.gstRate}%`,
                  ]
                    .filter(Boolean)
                    .join(' • ')}
                </Text>
              </View>
              <View style={{ gap: 6 }}>
                <TouchableOpacity
                  style={st.ghostBtn}
                  onPress={() =>
                    setForm({
                      ...h,
                      capacity: String(h.capacity),
                      fullDayRent: String(h.fullDayRent || ''),
                      halfDayRent: String(h.halfDayRent || ''),
                      hourlyRent: String(h.hourlyRent || ''),
                      perPlateRate: String(h.perPlateRate || ''),
                      gstRate: String(h.gstRate),
                    })
                  }
                >
                  <Text style={st.ghostBtnText}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity style={st.ghostBtn} onPress={() => toggleHall(h)}>
                  <Text style={st.ghostBtnText}>{h.active ? 'Close' : 'Open'}</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))
        )}
      </View>

      <View style={st.card}>
        <View style={st.rowBetween}>
          <Text style={st.title}>Hall Bookings ({hallBookings.length})</Text>
          <TouchableOpacity
            style={st.smallBtn}
            onPress={() => {
              if (!halls.some((h) => h.active)) return Alert.alert('No Hall', 'Add a banquet hall first.');
              setWizardOpen(true);
            }}
          >
            <Text style={st.smallBtnText}>+ Book Hall</Text>
          </TouchableOpacity>
        </View>
        {hallBookings.length === 0 ? (
          <Text style={st.muted}>No hall booking yet.</Text>
        ) : (
          hallBookings.map((b: any) => {
            const cancelled = /cancel/i.test(String(b.status));
            const bal = Number(b.balanceAmount) || 0;
            return (
              <View key={b.id} style={[st.item, cancelled && { opacity: 0.5 }]}>
                <View style={{ flex: 1 }}>
                  <Text style={st.itemTitle}>
                    {b.bookingNumber} • {b.hallName}
                  </Text>
                  <Text style={st.itemSub}>
                    {formatDdmmyyyy(b.eventDate)} • {b.eventTime} • {b.pax} guests
                  </Text>
                  <Text style={st.itemSub}>
                    {b.eventType}
                    {b.eventName ? `: ${b.eventName}` : ''} • {b.guestOrGroupName} • {b.mobile}
                  </Text>
                  {Array.isArray(b.linkedRoomBookingIds) && b.linkedRoomBookingIds.length > 0 ? (
                    <Text style={st.itemSub}>Rooms booking: {b.linkedRoomBookingIds.join(', ')}</Text>
                  ) : null}
                  <Text style={[st.itemSub, { color: COLORS.textPrimary, fontWeight: '700' }]}>
                    {b.billedOnStay
                      ? `Hall ${money(b.hallRent)} + Food ${money(b.foodAmount)} on the room bill`
                      : `Total ${money(b.totalAmount)} • Paid ${money((Number(b.totalAmount) || 0) - bal)} • Balance ${money(bal)}`}
                  </Text>
                  {b.isFunctionBooking ? (
                    <Text style={st.itemSub}>
                      {[b.mealType, b.menuType, b.packageName ? `Package ${b.packageName}` : '', b.minGuaranteePax ? `Min guarantee ${b.minGuaranteePax}` : '', b.actualGuests ? `Final count ${b.actualGuests}` : '', b.selectedMenu ? `${selectedItemCount(b.selectedMenu)} menu items` : '']
                        .filter(Boolean)
                        .join(' • ')}
                    </Text>
                  ) : null}
                  <Text style={[st.badge, cancelled ? st.badgeRed : bal <= 0 ? st.badgeGreen : st.badgeGold]}>{b.status}</Text>
                </View>
                {b.billedOnStay ? (
                  <Text style={[st.itemSub, { maxWidth: 110, textAlign: 'right' }]}>On room bill{b.billedStayId ? ` (${b.billedStayId})` : ''}. Collect at check-out.</Text>
                ) : !cancelled ? (
                  <View style={{ gap: 6 }}>
                    {hasOwnHallBill(b) ? (
                      <TouchableOpacity
                        style={[st.smallBtn, { backgroundColor: COLORS.espresso }]}
                        disabled={invoiceBusy === b.id}
                        onPress={() => openHallInvoice(b)}
                        testID={`hall-invoice-${b.bookingNumber}`}
                      >
                        <Text style={st.smallBtnText}>{invoiceBusy === b.id ? '...' : 'Invoice'}</Text>
                      </TouchableOpacity>
                    ) : null}
                    {fnOn && b.isFunctionBooking ? (
                      <>
                        <TouchableOpacity style={st.ghostBtn} onPress={() => printFn(renderFunctionProspectusHtml({ hotel: hotelProfile, booking: b }), `Prospectus ${b.bookingNumber}`)} testID={`fn-prospectus-${b.bookingNumber}`}>
                          <Text style={st.ghostBtnText}>Prospectus</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={st.ghostBtn} onPress={() => printFn(renderKitchenSheetHtml({ hotel: hotelProfile, booking: b }), `Kitchen ${b.bookingNumber}`)} testID={`fn-kitchen-${b.bookingNumber}`}>
                          <Text style={st.ghostBtnText}>Kitchen</Text>
                        </TouchableOpacity>
                        {b.status !== 'Completed' ? (
                          <TouchableOpacity style={st.ghostBtn} onPress={() => { setCountFor(b); setActualGuests(String(b.actualGuests || b.pax || '')); }} testID={`fn-count-${b.bookingNumber}`}>
                            <Text style={st.ghostBtnText}>Final Count</Text>
                          </TouchableOpacity>
                        ) : null}
                      </>
                    ) : null}
                    {b.status !== 'Completed' ? (
                    <>
                    <TouchableOpacity style={st.smallBtn} onPress={() => setSettleTarget(b)}>
                      <Text style={st.smallBtnText}>Settle</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={st.ghostBtn} onPress={() => cancelBooking(b)}>
                      <Text style={[st.ghostBtnText, { color: '#B42318' }]}>Cancel</Text>
                    </TouchableOpacity>
                    </>
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })
        )}
      </View>

      {/* Add / edit hall */}
      <Modal visible={Boolean(form)} transparent animationType="slide" onRequestClose={() => setForm(null)}>
        <View style={st.backdrop}>
          <ScrollView style={st.sheet} contentContainerStyle={{ paddingBottom: 30 }} keyboardShouldPersistTaps="handled">
            <Text style={st.title}>{form?.id ? 'Edit Banquet Hall' : 'Add Banquet Hall'}</Text>
            <Text style={st.label}>Hall Name *</Text>
            <TextInput style={st.input} value={form?.name} onChangeText={f('name')} placeholder="e.g. Grand Hall / Lawn" placeholderTextColor={COLORS.textMuted} />
            <View style={st.row2}>
              <View style={{ flex: 1 }}>
                <Text style={st.label}>Capacity (guests) *</Text>
                <TextInput style={st.input} value={form?.capacity} onChangeText={f('capacity')} keyboardType="numeric" placeholder="200" placeholderTextColor={COLORS.textMuted} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={st.label}>Floor</Text>
                <TextInput style={st.input} value={form?.floor} onChangeText={f('floor')} placeholder="Ground Floor" placeholderTextColor={COLORS.textMuted} />
              </View>
            </View>
            <Text style={st.sectionHint}>Hall rent (fill the ones you charge)</Text>
            <View style={st.row2}>
              <View style={{ flex: 1 }}>
                <Text style={st.label}>Full Day ₹</Text>
                <TextInput style={st.input} value={form?.fullDayRent} onChangeText={f('fullDayRent')} keyboardType="numeric" placeholder="25000" placeholderTextColor={COLORS.textMuted} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={st.label}>Half Day ₹</Text>
                <TextInput style={st.input} value={form?.halfDayRent} onChangeText={f('halfDayRent')} keyboardType="numeric" placeholder="15000" placeholderTextColor={COLORS.textMuted} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={st.label}>Per Hour ₹</Text>
                <TextInput style={st.input} value={form?.hourlyRent} onChangeText={f('hourlyRent')} keyboardType="numeric" placeholder="3000" placeholderTextColor={COLORS.textMuted} />
              </View>
            </View>
            <View style={st.row2}>
              <View style={{ flex: 1 }}>
                <Text style={st.label}>Per Plate ₹ (food)</Text>
                <TextInput style={st.input} value={form?.perPlateRate} onChangeText={f('perPlateRate')} keyboardType="numeric" placeholder="500" placeholderTextColor={COLORS.textMuted} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={st.label}>GST %</Text>
                <TextInput style={st.input} value={form?.gstRate} onChangeText={f('gstRate')} keyboardType="numeric" placeholder="18" placeholderTextColor={COLORS.textMuted} />
              </View>
            </View>
            <Text style={st.label}>Notes</Text>
            <TextInput style={st.input} value={form?.notes} onChangeText={f('notes')} placeholder="AC, stage, parking…" placeholderTextColor={COLORS.textMuted} />
            <View style={[st.row2, { marginTop: 8 }]}>
              <TouchableOpacity style={[st.ghostBtn, { flex: 1 }]} onPress={() => setForm(null)}>
                <Text style={st.ghostBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[st.primaryBtn, { flex: 1 }]} onPress={saveHall}>
                <Text style={st.primaryBtnText}>Save Hall</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* Settle balance */}
      {/* Hall tax invoice: same number series and bill as /admin → Event Bookings → Invoice */}
      <Modal visible={Boolean(invoiceView)} transparent animationType="fade" onRequestClose={() => setInvoiceView(null)}>
        <View style={st.backdrop}>
          <View style={[st.sheet, { maxHeight: undefined }]} testID="hall-invoice-sheet">
            <Text style={st.title}>Hall Invoice {invoiceView?.invoiceNumber || ''}</Text>
            <Text style={st.itemSub}>
              {invoiceView?.guestName} • {invoiceView?.roomNumber}
            </Text>
            <Text style={[st.itemSub, { color: COLORS.textPrimary, fontWeight: '700', marginTop: 4 }]}>
              Total {money(invoiceView?.totalAmount ?? invoiceView?.finalAmount)} • Paid {money(invoiceView?.advancePaid ?? invoiceView?.paidAmount)} • Balance{' '}
              {money(invoiceView?.pendingAmount)} • {invoiceView?.invoiceStatus}
            </Text>
            <View style={{ gap: 8, marginTop: 14 }}>
              <TouchableOpacity style={st.smallBtn} onPress={() => invoiceView && mobilePrint.viewPdfFromHtml(hallInvoiceHtml(invoiceView), `Invoice ${invoiceView.invoiceNumber}`)}>
                <Text style={[st.smallBtnText, { textAlign: 'center' }]}>View PDF</Text>
              </TouchableOpacity>
              <TouchableOpacity style={st.smallBtn} onPress={() => invoiceView && mobilePrint.sharePdfFromHtml(hallInvoiceHtml(invoiceView), `Invoice ${invoiceView.invoiceNumber}`)}>
                <Text style={[st.smallBtnText, { textAlign: 'center' }]}>Share PDF (WhatsApp / Email)</Text>
              </TouchableOpacity>
              <TouchableOpacity style={st.smallBtn} onPress={() => invoiceView && mobilePrint.printHtml(hallInvoiceHtml(invoiceView), `Invoice ${invoiceView.invoiceNumber}`)}>
                <Text style={[st.smallBtnText, { textAlign: 'center' }]}>Print</Text>
              </TouchableOpacity>
              <TouchableOpacity style={st.ghostBtn} onPress={() => setInvoiceView(null)}>
                <Text style={st.ghostBtnText}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={Boolean(settleTarget)} transparent animationType="fade" onRequestClose={() => setSettleTarget(null)}>
        <View style={st.backdrop}>
          <View style={st.sheet}>
            <Text style={st.title}>Settle {settleTarget?.bookingNumber}</Text>
            <Text style={st.itemSub}>Balance to receive: {money(settleTarget?.balanceAmount)}</Text>
            <Text style={st.label}>Payment Method</Text>
            <View style={st.chips}>
              {PAY_METHODS.map((m) => (
                <TouchableOpacity key={m} onPress={() => setSettleMethod(m)} style={[st.chip, settleMethod === m && st.chipOn]}>
                  <Text style={[st.chipText, settleMethod === m && st.chipTextOn]}>{m}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={[st.row2, { marginTop: 10 }]}>
              <TouchableOpacity style={[st.ghostBtn, { flex: 1 }]} onPress={() => setSettleTarget(null)}>
                <Text style={st.ghostBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[st.primaryBtn, { flex: 1 }]} onPress={settle}>
                <Text style={st.primaryBtnText}>Receive & Complete</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={Boolean(countFor)} transparent animationType="fade" onRequestClose={() => setCountFor(null)}>
        <View style={st.backdrop}>
          <View style={st.sheet}>
            <Text style={st.title}>Final guest count • {countFor?.bookingNumber}</Text>
            <Text style={st.itemSub}>
              Expected {countFor?.expectedGuests ?? countFor?.pax}
              {countFor?.minGuaranteePax ? ` • minimum guarantee ${countFor.minGuaranteePax}` : ''} • {money(countFor?.ratePerPax)} per plate. Plates are never billed below the guarantee.
            </Text>
            <Text style={st.label}>Guests who actually came *</Text>
            <TextInput style={st.input} value={actualGuests} onChangeText={setActualGuests} keyboardType="numeric" placeholderTextColor={COLORS.textMuted} testID="fn-actual-guests" />
            {countFor && Number(actualGuests) > 0
              ? (() => {
                  const p = finalizeFunctionGuestCount(countFor, Number(actualGuests), '', '', hotelProfile);
                  return (
                    <View style={{ marginTop: 6 }}>
                      <Line k="Plates billed" v={String(p.chargeablePax)} />
                      <Line k="New total" v={money(p.totalAmount)} />
                      <Line k="Paid so far" v={money(p.advanceAmount)} />
                      <Line k="Balance" v={money(p.balanceAmount)} bold />
                    </View>
                  );
                })()
              : null}
            <View style={[st.row2, { marginTop: 10 }]}>
              <TouchableOpacity style={[st.ghostBtn, { flex: 1 }]} onPress={() => setCountFor(null)}>
                <Text style={st.ghostBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[st.primaryBtn, { flex: 1 }]} onPress={saveGuestCount} testID="fn-count-save">
                <Text style={st.primaryBtnText}>Save final count</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      <BanquetBookingWizard visible={wizardOpen} onClose={() => setWizardOpen(false)} />
    </ScrollView>
  );
};

/* ------------------------------------------------------------------ */
/* Hall booking flow                                                   */
/* ------------------------------------------------------------------ */

const STEPS = ['Event', 'Hall', 'Food', 'Rooms', 'Guest', 'Bill'];

export const BanquetBookingWizard: React.FC<{ visible: boolean; onClose: () => void }> = ({ visible, onClose }) => {
  const { state, session, hotelProfile, savePosAdvanceBookings, createAdvanceBooking } = usePms();
  const today = getTodayIst();
  const halls = hotelHalls(hotelProfile).filter((h) => h.active);

  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [calOpen, setCalOpen] = useState(false);
  // Step 1
  const [eventType, setEventType] = useState('Wedding');
  const [eventName, setEventName] = useState('');
  const [eventDate, setEventDate] = useState(today);
  const [slot, setSlot] = useState<BanquetSlot>('full');
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('16:00');
  const [guests, setGuests] = useState('');
  // Step 2
  const [hallId, setHallId] = useState('');
  // Step 3
  const [plateRate, setPlateRate] = useState('');
  const [focPax, setFocPax] = useState('');
  const [menu, setMenu] = useState('');
  // Step 4
  const [wantRooms, setWantRooms] = useState(false);
  const [roomNights, setRoomNights] = useState('1');
  const [pickedRooms, setPickedRooms] = useState<string[]>([]);
  // Step 5
  const [hostName, setHostName] = useState('');
  const [mobile, setMobile] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [gstNumber, setGstNumber] = useState('');
  const [notes, setNotes] = useState('');
  // Step 6
  const [discount, setDiscount] = useState('');
  const [advance, setAdvance] = useState('');
  const [payMethod, setPayMethod] = useState('UPI');
  // Function / Banquet Menu module (SuperAdmin switch). Menu and packages are set up in /admin.
  const fnOn = functionModuleEnabled(hotelProfile);
  const [mealType, setMealType] = useState('Dinner');
  const [menuType, setMenuType] = useState('Veg');
  const [minGuarantee, setMinGuarantee] = useState('');
  const [rentIncluded, setRentIncluded] = useState(false);
  const [mainPurpose, setMainPurpose] = useState('');
  const [packageId, setPackageId] = useState('');
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [itemNotes, setItemNotes] = useState<Record<string, string>>({});
  const [guestAddress, setGuestAddress] = useState('');
  const fnMenu = useMemo(() => (fnOn ? hotelFunctionMenu(hotelProfile) : []), [fnOn, hotelProfile]);
  const fnPackages = useMemo(() => (fnOn ? hotelFunctionPackages(hotelProfile).filter((p) => p.active) : []), [fnOn, hotelProfile]);
  const pkg = fnPackages.find((p) => p.id === packageId) || null;
  const selectedMenu = useMemo(() => (fnOn ? buildSelectedMenu(fnMenu, picked, itemNotes) : []), [fnOn, fnMenu, picked, itemNotes]);
  const limitIssues = useMemo(() => packageLimitIssues(pkg, fnMenu, selectedMenu), [pkg, fnMenu, selectedMenu]);
  const minG = fnOn ? Math.max(0, Math.round(Number(minGuarantee) || 0)) : 0;
  const advancePct = hotelAdvancePercent(hotelProfile);

  const hall = halls.find((h) => h.id === hallId);
  const guestCount = Math.max(0, Math.round(Number(guests) || 0));
  const hours = slot === 'hourly' ? slotHours(startTime, endTime) : 0;
  const allBookings = (state.posAdvanceBookings || []) as any[];

  const hallStatus = (h: BanquetHall) => {
    const price = fnOn && rentIncluded ? 0 : hallRentFor(h, slot, hours);
    if (price <= 0 && !(fnOn && rentIncluded)) return { ok: false, why: `No ${SLOT_LABEL[slot].toLowerCase()} rent set`, price };
    if (guestCount > h.capacity) return { ok: false, why: `Holds only ${h.capacity} guests`, price };
    const clash = findHallClash(allBookings, { hallId: h.id, date: eventDate, slot, start: startTime, end: endTime });
    if (clash) return { ok: false, why: `Booked: ${clash.bookingNumber} (${clash.eventTime})`, price };
    return { ok: true, why: '', price };
  };

  const checkOut = addDaysIst(eventDate, Math.max(1, Math.round(Number(roomNights) || 1)));
  const freeRooms = useMemo(
    () => freeRoomsFor(state.rooms, withStandaloneCheckins(state).bookings, eventDate, checkOut, today),
    [state, eventDate, checkOut, today]
  );
  const roomRateTotal = pickedRooms.reduce((s, n) => {
    const r = state.rooms.find((x) => String(x.number) === n);
    return s + (Number(r?.rate) || 0);
  }, 0);

  const bill = banquetBill({
    minGuaranteePax: minG,
    hallRent: hall ? (fnOn && rentIncluded ? 0 : hallRentFor(hall, slot, hours)) : 0,
    guests: guestCount,
    focPax: Number(focPax) || 0,
    plateRate: Number(plateRate) || 0,
    discount: Number(discount) || 0,
    gstRate: hall?.gstRate ?? 18,
  });

  const reset = () => {
    setStep(0);
    setEventType('Wedding');
    setEventName('');
    setEventDate(today);
    setSlot('full');
    setStartTime('10:00');
    setEndTime('16:00');
    setGuests('');
    setHallId('');
    setPlateRate('');
    setFocPax('');
    setMenu('');
    setWantRooms(false);
    setRoomNights('1');
    setPickedRooms([]);
    setHostName('');
    setMobile('');
    setCompanyName('');
    setGstNumber('');
    setNotes('');
    setDiscount('');
    setAdvance('');
    setPayMethod('UPI');
    setMealType('Dinner');
    setMenuType('Veg');
    setMinGuarantee('');
    setRentIncluded(false);
    setMainPurpose('');
    setPackageId('');
    setPicked({});
    setItemNotes({});
    setGuestAddress('');
  };
  const close = () => {
    reset();
    onClose();
  };

  const validate = (s: number): string => {
    if (s === 0) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate) || eventDate < today) return 'Choose today or a future event date.';
      if (slot !== 'full') {
        const a = timeToMin(startTime);
        const b = timeToMin(endTime);
        if (a === null || b === null) return 'Enter the time as HH:MM (24 hour), e.g. 18:30.';
        if (b <= a) return 'End time must be after the start time.';
      }
      if (guestCount <= 0) return 'Enter how many guests will come.';
    }
    if (s === 1) {
      if (!hall) return 'Choose a hall.';
      const hs = hallStatus(hall);
      if (!hs.ok) return `${hall.name}: ${hs.why}.`;
    }
    if (s === 2) {
      if ((Number(focPax) || 0) > guestCount) return 'FOC guests cannot be more than total guests.';
    }
    if (s === 3 && wantRooms) {
      if (pickedRooms.length === 0) return 'Pick at least one room, or turn off "Add rooms".';
    }
    if (s === 4) {
      if (!hostName.trim()) return 'Enter the host / guest name.';
      if (mobile.replace(/\D/g, '').length < 10) return 'Enter a valid 10-digit mobile number.';
    }
    if (s === 5) {
      if (bill.total <= 0) return 'Total must be more than ₹0.';
      if ((Number(advance) || 0) > bill.total) return 'Advance cannot be more than the total.';
    }
    return '';
  };

  const next = () => {
    const err = validate(step);
    if (err) return Alert.alert('Check Details', err);
    const go = () => {
      if (step === 1 && hall && !plateRate) setPlateRate(pkg ? String(pkg.ratePerPlate) : hall.perPlateRate ? String(hall.perPlateRate) : '');
      setStep((s) => Math.min(STEPS.length - 1, s + 1));
    };
    if (step === 2 && fnOn && limitIssues.length) {
      return Alert.alert('Package limit', limitIssues.join('\n'), [
        { text: 'Fix menu', style: 'cancel' },
        { text: 'Continue', onPress: go },
      ]);
    }
    go();
  };
  const back = () => (step === 0 ? close() : setStep((s) => s - 1));

  const save = async () => {
    for (let s = 0; s < STEPS.length; s++) {
      const err = validate(s);
      if (err) {
        setStep(s);
        return Alert.alert('Check Details', err);
      }
    }
    if (!hall || !session) return;
    setSaving(true);
    const existing = (state.posAdvanceBookings || []) as any[];
    const record = buildHallBookingRecord({
      hotelId: session.hotelId,
      existing,
      todayStr: today,
      nowIso: new Date().toISOString(),
      timeLabel: nowTimeLabel(),
      recordedBy: session.username || 'Mobile App',
      hall,
      eventName: eventName.trim(),
      eventType,
      eventDate,
      slot,
      startTime,
      endTime,
      guests: guestCount,
      focPax: Number(focPax) || 0,
      plateRate: Number(plateRate) || 0,
      menu: fnOn && selectedMenu.length ? selectedMenuText(selectedMenu) : menu.trim(),
      bill,
      hostName: hostName.trim(),
      mobile: mobile.trim(),
      companyName: companyName.trim(),
      gstNumber: gstNumber.trim().toUpperCase(),
      notes: notes.trim(),
      advanceAmount: Number(advance) || 0,
      paymentMethod: payMethod,
    });
    if (fnOn) {
      Object.assign(record, {
        isFunctionBooking: true,
        mealType,
        menuType,
        minGuaranteePax: minG || undefined,
        expectedGuests: guestCount,
        chargeablePax: bill.chargeablePax,
        hallRentIncluded: rentIncluded || undefined,
        mainHallPurpose: mainPurpose.trim() || undefined,
        packageId: pkg?.id,
        packageName: pkg?.name,
        selectedMenu,
        guestAddress: guestAddress.trim() || undefined,
      });
    }
    const res = await savePosAdvanceBookings([record, ...existing]);
    if (!res.ok) {
      setSaving(false);
      return Alert.alert('Booking Not Saved', res.error || 'Could not save the hall booking on the server.');
    }
    let roomMsg = '';
    if (wantRooms && pickedRooms.length > 0) {
      const rr = await createAdvanceBooking({
        guestName: hostName.trim(),
        mobile: mobile.trim(),
        email: '',
        aadhaarNumber: '',
        address: '',
        companyName: companyName.trim(),
        gstNumber: gstNumber.trim().toUpperCase(),
        roomNumber: pickedRooms[0],
        roomNumbers: pickedRooms,
        checkInDate: eventDate,
        checkOutDate: checkOut,
        adults: 2,
        ratePerNight: Math.round(roomRateTotal / pickedRooms.length) || 0,
        discount: 0,
        withGst: hotelProfile?.isGstEnabled !== false,
        advanceAmount: 0,
        paymentMethod: payMethod,
        bookingSource: 'Direct',
        bookingType: 'Event',
        bookingCategory: 'event',
        groupName: eventName.trim() || `${eventType} - ${hostName.trim()}`,
        eventVenueName: `${hall.name} • ${record.bookingNumber}`,
      });
      if (rr.ok && rr.bookingId) {
        await savePosAdvanceBookings([{ ...record, linkedRoomBookingIds: [rr.bookingId] }, ...existing]);
        roomMsg = ` Rooms ${pickedRooms.join(', ')} booked (#${rr.bookingId}).`;
      } else {
        roomMsg = ` Rooms were NOT booked: ${rr.error || 'server error'}. Book them from Front Desk.`;
      }
    }
    setSaving(false);
    Alert.alert('Hall Booked', `${record.bookingNumber} • ${hall.name} on ${formatDdmmyyyy(eventDate)} • Total ${money(bill.total)}.${roomMsg}`);
    close();
  };

  const chip = (label: string, on: boolean, onPress: () => void, disabled = false) => (
    <TouchableOpacity key={label} disabled={disabled} onPress={onPress} style={[st.chip, on && st.chipOn, disabled && { opacity: 0.4 }]}>
      <Text style={[st.chipText, on && st.chipTextOn]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={back}>
      <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
        <View style={st.header}>
          <TouchableOpacity onPress={back}>
            <Text style={st.headerLink}>{step === 0 ? 'Close' : '‹ Back'}</Text>
          </TouchableOpacity>
          <Text style={st.headerTitle}>{fnOn ? 'Function / Banquet Booking' : 'Event & Banquet Hall'}</Text>
          <Text style={st.headerStep}>
            {step + 1}/{STEPS.length}
          </Text>
        </View>
        <View style={st.stepper}>
          {STEPS.map((s, i) => (
            <View key={s} style={{ alignItems: 'center', flex: 1 }}>
              <View style={[st.dot, i <= step && st.dotOn]}>
                <Text style={[st.dotText, i <= step && { color: '#fff' }]}>{i + 1}</Text>
              </View>
              <Text style={[st.stepLabel, i === step && { color: COLORS.goldDark, fontWeight: '800' }]}>{s}</Text>
            </View>
          ))}
        </View>

        <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 140 }} keyboardShouldPersistTaps="handled">
          {step === 0 && (
            <View style={st.card}>
              <Text style={st.title}>Event Details</Text>
              <Text style={st.label}>Event Type</Text>
              <View style={st.chips}>{EVENT_TYPES.map((t) => chip(t, eventType === t, () => setEventType(t)))}</View>
              <Text style={st.label}>Event Name (optional)</Text>
              <TextInput style={st.input} value={eventName} onChangeText={setEventName} placeholder="e.g. Sharma Wedding Reception" placeholderTextColor={COLORS.textMuted} />
              <Text style={st.label}>Event Date *</Text>
              <TouchableOpacity style={st.input} onPress={() => setCalOpen(true)}>
                <Text style={{ color: COLORS.textPrimary, fontWeight: '700' }}>{formatDdmmyyyy(eventDate)}</Text>
              </TouchableOpacity>
              <Text style={st.label}>Booking For</Text>
              <View style={st.chips}>
                {(['full', 'half', 'hourly'] as BanquetSlot[]).map((s) => chip(SLOT_LABEL[s], slot === s, () => setSlot(s)))}
              </View>
              {slot !== 'full' ? (
                <View style={st.row2}>
                  <View style={{ flex: 1 }}>
                    <Text style={st.label}>From (HH:MM)</Text>
                    <TextInput style={st.input} value={startTime} onChangeText={setStartTime} placeholder="10:00" placeholderTextColor={COLORS.textMuted} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={st.label}>To (HH:MM)</Text>
                    <TextInput style={st.input} value={endTime} onChangeText={setEndTime} placeholder="16:00" placeholderTextColor={COLORS.textMuted} />
                  </View>
                </View>
              ) : null}
              {slot === 'hourly' && hours > 0 ? <Text style={st.muted}>{hours} hours</Text> : null}
              <Text style={st.label}>How many guests (persons) *</Text>
              <TextInput style={st.input} value={guests} onChangeText={setGuests} keyboardType="numeric" placeholder="150" placeholderTextColor={COLORS.textMuted} />
              {fnOn ? (
                <>
                  <Text style={st.label}>Type of meal</Text>
                  <View style={st.chips}>{MEAL_TYPES.map((m) => chip(m, mealType === m, () => setMealType(m)))}</View>
                  <Text style={st.label}>Type of menu</Text>
                  <View style={st.chips}>{MENU_TYPES.map((m) => chip(m, menuType === m, () => setMenuType(m)))}</View>
                  <Text style={st.label}>Minimum guarantee (pax)</Text>
                  <TextInput style={st.input} value={minGuarantee} onChangeText={setMinGuarantee} keyboardType="numeric" placeholder="e.g. 120" placeholderTextColor={COLORS.textMuted} testID="fn-min-guarantee" />
                </>
              ) : null}
            </View>
          )}

          {step === 1 && (
            <View style={st.card}>
              <Text style={st.title}>Choose Hall</Text>
              <Text style={st.muted}>
                {formatDdmmyyyy(eventDate)} • {slot === 'full' ? 'Full Day' : `${startTime} - ${endTime}`} • {guestCount} guests
              </Text>
              {halls.length === 0 ? <Text style={st.muted}>No hall added. Add one in Rooms → Banquet Halls.</Text> : null}
              {fnOn ? (
                <>
                  <View style={st.chips}>
                    {chip('Separate hall rent', !rentIncluded, () => setRentIncluded(false))}
                    {chip('Hall rent included in plate', rentIncluded, () => setRentIncluded(true))}
                  </View>
                  <Text style={st.label}>What happens in this hall (optional)</Text>
                  <TextInput style={st.input} value={mainPurpose} onChangeText={setMainPurpose} placeholder="e.g. Engagement" placeholderTextColor={COLORS.textMuted} />
                </>
              ) : null}
              {halls.map((h) => {
                const hs = hallStatus(h);
                const on = hallId === h.id;
                return (
                  <TouchableOpacity key={h.id} disabled={!hs.ok} onPress={() => setHallId(h.id)} style={[st.item, on && st.itemOn, !hs.ok && { opacity: 0.5 }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={st.itemTitle}>{h.name}</Text>
                      <Text style={st.itemSub}>Up to {h.capacity} guests{h.floor ? ` • ${h.floor}` : ''}</Text>
                      <Text style={[st.itemSub, { color: hs.ok ? '#067647' : '#B42318', fontWeight: '700' }]}>
                        {hs.ok ? `Available • ${fnOn && rentIncluded ? 'rent included' : `${SLOT_LABEL[slot]} ${money(hs.price)}`}` : hs.why}
                      </Text>
                    </View>
                    <Text style={{ fontSize: 18 }}>{on ? '●' : '○'}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {step === 2 && (
            <View style={st.card}>
              <Text style={st.title}>Food / Package (optional)</Text>
              <View style={st.row2}>
                <View style={{ flex: 1 }}>
                  <Text style={st.label}>Per Plate ₹</Text>
                  <TextInput style={st.input} value={plateRate} onChangeText={setPlateRate} keyboardType="numeric" placeholder="0 = no food" placeholderTextColor={COLORS.textMuted} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={st.label}>FOC guests</Text>
                  <TextInput style={st.input} value={focPax} onChangeText={setFocPax} keyboardType="numeric" placeholder="0" placeholderTextColor={COLORS.textMuted} />
                </View>
              </View>
              {fnOn ? (
                <>
                  {fnPackages.length > 0 ? (
                    <>
                      <Text style={st.label}>Menu package (optional)</Text>
                      <View style={st.chips}>
                        {chip('No package', !packageId, () => setPackageId(''))}
                        {fnPackages.map((p) =>
                          chip(`${p.name} • ${money(p.ratePerPlate)}`, packageId === p.id, () => {
                            setPackageId(p.id);
                            setPlateRate(String(p.ratePerPlate));
                            if (p.menuType === 'Veg') setMenuType('Veg');
                          })
                        )}
                      </View>
                    </>
                  ) : null}
                  <Text style={st.label}>Tick the dishes ({selectedItemCount(selectedMenu)} ticked)</Text>
                  {fnMenu
                    .filter((c) => !(menuType === 'Veg' && c.diet === 'nonveg'))
                    .map((c) => {
                      const items = c.items.filter((i) => i.active !== false);
                      const count = items.filter((i) => picked[i.id]).length;
                      const limit = pkg?.limits?.[c.id] || 0;
                      const over = limit > 0 && count > limit;
                      return (
                        <View key={c.id} style={[st.item, { flexDirection: 'column', alignItems: 'stretch' }, over && { borderColor: '#B42318', backgroundColor: '#FEF3F2' }]}>
                          <Text style={[st.itemTitle, over && { color: '#B42318' }]}>
                            {c.name} {limit ? `(${count}/${limit})` : count ? `(${count})` : ''}
                          </Text>
                          <View style={st.chips}>
                            {items.map((i) => chip(`${picked[i.id] ? '✓ ' : ''}${i.name}`, Boolean(picked[i.id]), () => setPicked((p) => ({ ...p, [i.id]: !p[i.id] }))))}
                          </View>
                          {items
                            .filter((i) => picked[i.id])
                            .map((i) => (
                              <TextInput
                                key={i.id}
                                style={[st.input, { marginTop: 6, paddingVertical: 6 }]}
                                value={itemNotes[i.id] || ''}
                                onChangeText={(v) => setItemNotes((n) => ({ ...n, [i.id]: v }))}
                                placeholder={`Note for ${i.name} (e.g. 2 pc)`}
                                placeholderTextColor={COLORS.textMuted}
                              />
                            ))}
                        </View>
                      );
                    })}
                  {limitIssues.map((t) => (
                    <Text key={t} style={[st.muted, { color: '#B42318', fontWeight: '800' }]}>⚠ {t}</Text>
                  ))}
                </>
              ) : (
                <>
                  <Text style={st.label}>Menu</Text>
                  <TextInput style={[st.input, { minHeight: 60 }]} multiline value={menu} onChangeText={setMenu} placeholder="Veg buffet, welcome drink, sweets…" placeholderTextColor={COLORS.textMuted} />
                </>
              )}
              <Text style={st.muted}>
                Food: {bill.chargeablePax} × {money(Number(plateRate) || 0)} = {money(bill.foodAmount)}
                {minG > 0 && bill.chargeablePax > Math.max(0, guestCount - (Number(focPax) || 0)) ? ` (minimum guarantee ${minG})` : ''}
              </Text>
            </View>
          )}

          {step === 3 && (
            <View style={st.card}>
              <Text style={st.title}>Add Rooms (optional)</Text>
              <Text style={st.muted}>Book rooms for the event guests. They are saved as a normal room reservation (Event type).</Text>
              <View style={st.chips}>
                {chip('No rooms', !wantRooms, () => setWantRooms(false))}
                {chip('Add rooms', wantRooms, () => setWantRooms(true))}
              </View>
              {wantRooms ? (
                <>
                  <Text style={st.label}>Nights (check-in {formatDdmmyyyy(eventDate)})</Text>
                  <TextInput
                    style={st.input}
                    value={roomNights}
                    onChangeText={(v) => {
                      setRoomNights(v);
                      setPickedRooms([]);
                    }}
                    keyboardType="numeric"
                    placeholder="1"
                    placeholderTextColor={COLORS.textMuted}
                  />
                  <Text style={st.muted}>
                    Check-out {formatDdmmyyyy(checkOut)} • {freeRooms.length} rooms free
                  </Text>
                  <View style={st.chips}>
                    {freeRooms.map((r: any) => {
                      const n = String(r.number);
                      const on = pickedRooms.includes(n);
                      return chip(`${n} • ${r.category || ''} ${money(r.rate)}`, on, () =>
                        setPickedRooms((p) => (on ? p.filter((x) => x !== n) : [...p, n]))
                      );
                    })}
                  </View>
                  {pickedRooms.length > 0 ? (
                    <Text style={st.muted}>
                      {pickedRooms.length} room(s) • room bill is made separately at check-out.
                    </Text>
                  ) : null}
                </>
              ) : null}
            </View>
          )}

          {step === 4 && (
            <View style={st.card}>
              <Text style={st.title}>Guest Details</Text>
              <Text style={st.label}>Host / Guest Name *</Text>
              <TextInput style={st.input} value={hostName} onChangeText={setHostName} placeholder="Full name" placeholderTextColor={COLORS.textMuted} />
              <Text style={st.label}>Mobile *</Text>
              <TextInput style={st.input} value={mobile} onChangeText={setMobile} keyboardType="phone-pad" placeholder="10-digit mobile" placeholderTextColor={COLORS.textMuted} />
              {fnOn ? (
                <>
                  <Text style={st.label}>Address</Text>
                  <TextInput style={st.input} value={guestAddress} onChangeText={setGuestAddress} placeholderTextColor={COLORS.textMuted} />
                </>
              ) : null}
              <Text style={st.label}>Company (optional)</Text>
              <TextInput style={st.input} value={companyName} onChangeText={setCompanyName} placeholderTextColor={COLORS.textMuted} />
              <Text style={st.label}>GSTIN (optional)</Text>
              <TextInput style={st.input} value={gstNumber} onChangeText={setGstNumber} autoCapitalize="characters" placeholderTextColor={COLORS.textMuted} />
              <Text style={st.label}>Notes (decoration, DJ, stage…)</Text>
              <TextInput style={st.input} value={notes} onChangeText={setNotes} placeholderTextColor={COLORS.textMuted} />
            </View>
          )}

          {step === 5 && (
            <View style={st.card}>
              <Text style={st.title}>Bill & Advance</Text>
              <Line k={`Hall rent • ${hall?.name || ''} (${SLOT_LABEL[slot]}${slot === 'hourly' ? `, ${hours} hr` : ''})`} v={money(bill.hallRent)} />
              <Line k={`Food • ${bill.chargeablePax} × ${money(Number(plateRate) || 0)}`} v={money(bill.foodAmount)} />
              <Text style={st.label}>Discount ₹</Text>
              <TextInput style={st.input} value={discount} onChangeText={setDiscount} keyboardType="numeric" placeholder="0" placeholderTextColor={COLORS.textMuted} />
              <Line k="Taxable amount" v={money(bill.subtotal)} />
              <Line k={`CGST ${bill.gstRate / 2}%`} v={money(bill.cgst)} />
              <Line k={`SGST ${bill.gstRate / 2}%`} v={money(bill.sgst)} />
              <Line k="Total" v={money(bill.total)} bold />
              {wantRooms && pickedRooms.length > 0 ? (
                <Text style={st.muted}>
                  + Rooms {pickedRooms.join(', ')} (about {money(roomRateTotal)}/night) billed separately at check-out.
                </Text>
              ) : null}
              <Text style={st.label}>Advance Received ₹</Text>
              <TextInput style={st.input} value={advance} onChangeText={setAdvance} keyboardType="numeric" placeholder="0" placeholderTextColor={COLORS.textMuted} />
              {fnOn && advancePct > 0 && bill.total > 0 ? (
                <TouchableOpacity style={[st.ghostBtn, { marginTop: 6 }]} onPress={() => setAdvance(String(suggestedAdvance(bill.total, advancePct)))} testID="fn-suggested-advance">
                  <Text style={st.ghostBtnText}>Use {advancePct}% advance: {money(suggestedAdvance(bill.total, advancePct))}</Text>
                </TouchableOpacity>
              ) : null}
              <View style={st.chips}>{PAY_METHODS.map((m) => chip(m, payMethod === m, () => setPayMethod(m)))}</View>
              <Line k="Balance" v={money(Math.max(0, bill.total - (Number(advance) || 0)))} bold />
            </View>
          )}
        </ScrollView>

        <View style={st.footer}>
          <View style={{ flex: 1 }}>
            <Text style={st.muted}>Total</Text>
            <Text style={{ fontSize: 17, fontWeight: '900', color: COLORS.textPrimary }}>{money(bill.total)}</Text>
          </View>
          {step < STEPS.length - 1 ? (
            <TouchableOpacity style={[st.primaryBtn, { minWidth: 150 }]} onPress={next}>
              <Text style={st.primaryBtnText}>Next: {STEPS[step + 1]} ›</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={[st.primaryBtn, { minWidth: 150 }, saving && { opacity: 0.6 }]} disabled={saving} onPress={save}>
              <Text style={st.primaryBtnText}>{saving ? 'Saving…' : 'Confirm Booking'}</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
      <SingleDateCalendarModal
        visible={calOpen}
        title="Event date"
        value={eventDate}
        minDate={today}
        onClose={() => setCalOpen(false)}
        onSelectDate={(d) => {
          setEventDate(d);
          setPickedRooms([]);
          setCalOpen(false);
        }}
      />
    </Modal>
  );
};

const Line: React.FC<{ k: string; v: string; bold?: boolean }> = ({ k, v, bold }) => (
  <View style={[st.rowBetween, { paddingVertical: 4 }]}>
    <Text style={[st.itemSub, { flex: 1 }, bold && { color: COLORS.textPrimary, fontWeight: '900', fontSize: 14 }]}>{k}</Text>
    <Text style={[{ color: COLORS.textPrimary, fontWeight: '700' }, bold && { fontWeight: '900', fontSize: 15 }]}>{v}</Text>
  </View>
);

const st = StyleSheet.create({
  card: { backgroundColor: '#FFFFFF', borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, padding: 12, marginBottom: 12 },
  title: { fontSize: 15, fontWeight: '900', color: COLORS.textPrimary, marginBottom: 6 },
  muted: { fontSize: 12, color: COLORS.textSecondary, marginVertical: 4 },
  sectionHint: { fontSize: 11, fontWeight: '800', color: COLORS.goldDark, marginTop: 8, letterSpacing: 0.5 },
  label: { fontSize: 11.5, fontWeight: '800', color: COLORS.textSecondary, marginTop: 8, marginBottom: 4 },
  input: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 9, fontSize: 13.5, color: COLORS.textPrimary, backgroundColor: '#FFFFFF' },
  row2: { flexDirection: 'row', gap: 8 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: 12, borderWidth: 1, borderColor: COLORS.borderLight, marginTop: 8, backgroundColor: COLORS.surfaceWarm },
  itemOn: { borderColor: COLORS.goldDark, backgroundColor: COLORS.goldSoft },
  itemTitle: { fontSize: 13.5, fontWeight: '800', color: COLORS.textPrimary },
  itemSub: { fontSize: 12, color: COLORS.textSecondary, marginTop: 2 },
  badge: { alignSelf: 'flex-start', marginTop: 5, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8, fontSize: 11, fontWeight: '800', overflow: 'hidden' },
  badgeGold: { backgroundColor: COLORS.goldSoft, color: COLORS.goldDark },
  badgeGreen: { backgroundColor: '#ECFDF3', color: '#067647' },
  badgeRed: { backgroundColor: '#FEF3F2', color: '#B42318' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  chip: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#FFFFFF' },
  chipOn: { backgroundColor: COLORS.activePillBg, borderColor: COLORS.activePillBorder },
  chipText: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary },
  chipTextOn: { color: COLORS.activePillText },
  smallBtn: { backgroundColor: COLORS.goldDark, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10 },
  smallBtnText: { color: '#FFFFFF', fontWeight: '800', fontSize: 12 },
  ghostBtn: { borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10, alignItems: 'center', backgroundColor: '#FFFFFF' },
  ghostBtnText: { color: COLORS.textPrimary, fontWeight: '700', fontSize: 12 },
  primaryBtn: { backgroundColor: COLORS.goldDark, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12, alignItems: 'center' },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '900', fontSize: 13.5 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 16, maxHeight: '90%' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingTop: 16, paddingBottom: 10, backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: COLORS.border },
  headerLink: { color: COLORS.goldDark, fontWeight: '800', fontSize: 14 },
  headerTitle: { fontSize: 15.5, fontWeight: '900', color: COLORS.textPrimary },
  headerStep: { color: COLORS.textSecondary, fontWeight: '700' },
  stepper: { flexDirection: 'row', paddingHorizontal: 8, paddingVertical: 10, backgroundColor: '#FFFFFF' },
  dot: { width: 24, height: 24, borderRadius: 12, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' },
  dotOn: { backgroundColor: COLORS.goldDark, borderColor: COLORS.goldDark },
  dotText: { fontSize: 11, fontWeight: '800', color: COLORS.textSecondary },
  stepLabel: { fontSize: 10.5, color: COLORS.textSecondary, marginTop: 3 },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, paddingBottom: 22, backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: COLORS.border },
});
