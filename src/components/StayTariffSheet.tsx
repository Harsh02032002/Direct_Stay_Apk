import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CalendarPlus, Clock, Lock, X } from 'lucide-react-native';
import { COLORS, RADII } from '../theme/colors';
import { usePms } from '../context/PmsContext';
import { toast } from '../utils/toast';
import { getTodayIst } from '../utils/reportingDates';
import {
  addDaysYmd,
  canOverrideTariff,
  daysBetweenYmd,
  lateCheckOutPolicyOf,
  minutesToClockLabel,
  checkInMinutesOfDay,
  quoteLateCheckOut,
  stayNightSchedule,
  type NightRow,
} from '../utils/stayTariff';
import { SingleDateCalendarModal, TimeClockModal } from './DateTimePickers';

/** 'tariff' = change night rates only (no new check-out date), opened from the check-out screen. */
export type StayTariffMode = 'extend' | 'late' | 'tariff';

export interface StayTariffTarget {
  mode: StayTariffMode;
  /** The check-in id (or the booking id when there is no check-in record yet). */
  stayId: string;
  guestName: string;
  roomNumber?: string;
  checkin: Record<string, any> | null;
  booking: Record<string, any> | null;
}

const fmtDate = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}` : d);
const dayName = (d: string) => {
  const t = new Date(d + 'T00:00:00Z');
  return Number.isNaN(t.getTime()) ? '' : t.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' });
};
const inr = (v: number) => `₹${(Math.round(v * 100) / 100).toLocaleString('en-IN')}`;
const LATE_TIMES = ['13:00', '14:00', '16:00', '18:00'];
const num = (t: string) => t.replace(/[^0-9.]/g, '');

/**
 * Continue / Extend Stay (new check-out date, a rate for every added night) and Late Check-Out (leaving
 * time + one fee) for an in-house guest. Same server endpoints and rules as /admin: the server checks the
 * room is free, keeps the same booking and payments and writes the audit log; this sheet only shows and
 * sends what the desk chose.
 */
export const StayTariffSheet: React.FC<{ target: StayTariffTarget | null; onClose: () => void }> = ({ target, onClose }) =>
  // Mounted only while open, so every opening starts from the guest's current stay.
  target ? <StayTariffSheetBody key={`${target.mode}:${target.stayId}`} target={target} onClose={onClose} /> : null;

const StayTariffSheetBody: React.FC<{ target: StayTariffTarget; onClose: () => void }> = ({ target, onClose }) => {
  const insets = useSafeAreaInsets();
  const { session, hotelProfile, extendStay, setLateCheckOut } = usePms();
  const visible = Boolean(target);
  const mode = target?.mode || 'extend';
  const isRates = mode === 'extend' || mode === 'tariff';
  const canOverride = canOverrideTariff(session?.role);

  const current = useMemo(() => stayNightSchedule(target?.checkin || target?.booking || {}, target?.booking), [target]);
  const currentCheckOut = String(target?.checkin?.checkOutDate || target?.booking?.checkOutDate || '').slice(0, 10);
  const today = getTodayIst();
  // A guest who stayed past the planned date is extended from today.
  const extendBase = currentCheckOut && currentCheckOut > today ? currentCheckOut : today;

  const [newCheckOut, setNewCheckOut] = useState('');
  const [edited, setEdited] = useState<Record<string, string>>({});
  const [bulkRate, setBulkRate] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [pickDate, setPickDate] = useState(false);
  const [pickTime, setPickTime] = useState(false);

  const policy = useMemo(() => lateCheckOutPolicyOf(hotelProfile as any), [hotelProfile]);
  const recordedTime = String(target?.checkin?.lateCheckOutTime || '');
  const recordedFee = Number(target?.checkin?.lateCheckOutCharge) || 0;
  const [lateTime, setLateTime] = useState('16:00');
  const [feeText, setFeeText] = useState('');
  const [reason, setReason] = useState('');

  useEffect(() => {
    if (!target) return;
    setNewCheckOut(target.mode === 'extend' ? addDaysYmd(extendBase, 1) : currentCheckOut);
    setEdited({});
    setBulkRate('');
    setErrorMsg('');
    setLateTime(recordedTime || '16:00');
    setFeeText(recordedFee > 0 ? String(recordedFee) : '');
    setReason('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  const lastRate = current.rows.length ? current.rows[current.rows.length - 1].rate : current.baseRate;
  const addedDays = Math.max(0, daysBetweenYmd(currentCheckOut, newCheckOut) || 0);
  const firstAdded = addDaysYmd(current.firstNight, current.nights);
  const rows: Array<NightRow & { added: boolean }> = useMemo(() => {
    const list = current.rows.map((r) => ({ ...r, added: false }));
    for (let i = 0; i < addedDays; i++) list.push({ date: addDaysYmd(firstAdded, i), rate: lastRate, added: true });
    return list.map((r) => {
      const typed = edited[r.date];
      const v = typed !== undefined && typed.trim() !== '' ? Number(typed) : r.rate;
      return { ...r, rate: Number.isFinite(v) && v >= 0 ? v : r.rate };
    });
  }, [current, addedDays, firstAdded, lastRate, edited]);
  const roomTotal = rows.reduce((s, r) => s + r.rate, 0);
  const currentTotal = current.rows.reduce((s, r) => s + r.rate, 0);

  const quote = quoteLateCheckOut(policy, lateTime, lastRate);
  const fee = feeText.trim() === '' ? quote.policyFee : Number(feeText);
  const isOverride = policy.enabled && feeText.trim() !== '' && Number(feeText) !== quote.policyFee;
  const policyText = !policy.enabled
    ? 'No automatic late check-out rule is set. Enter the fee. (Settings → Policies → Late Check-Out on /admin)'
    : policy.mode === 'hourly'
    ? `Hotel rule: ${inr(policy.hourlyRate)} per hour after ${policy.standardLabel}.`
    : policy.mode === 'fixed'
    ? `Hotel rule: flat ${inr(policy.fixedRate)} after ${policy.standardLabel}.`
    : `Hotel rule: ${policy.percentOfRate}% of the night rate after ${policy.standardLabel}.`;

  const saveExtend = async () => {
    if (!target) return;
    setErrorMsg('');
    if (!addedDays && !Object.keys(edited).length) {
      setErrorMsg('Pick a later check-out date or change a night rate.');
      return;
    }
    const nightRates = rows
      .filter((r) => r.added || edited[r.date] !== undefined)
      .map((r) => ({ date: r.date, rate: Math.round(r.rate * 100) / 100 }));
    setBusy(true);
    const res = await extendStay({ stayId: target.stayId, newCheckOutDate: newCheckOut, nightRates });
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Could not extend the stay.');
      return;
    }
    const due = Math.max(0, Number(res.data?.bill?.balance) || 0);
    toast.success(
      addedDays
        ? `Stay extended to ${fmtDate(newCheckOut)} (${res.data?.nights ?? rows.length} nights). Due ${inr(due)}.`
        : `Night rates saved. Due ${inr(due)}.`,
      addedDays ? 'Stay extended' : 'Tariff updated'
    );
    onClose();
  };

  const saveLate = async (remove = false) => {
    if (!target) return;
    setErrorMsg('');
    if (!remove && quote.minutesLate <= 0) {
      setErrorMsg(`Pick a time after the hotel's check-out time (${policy.standardLabel}).`);
      return;
    }
    if (!remove && (!Number.isFinite(fee) || fee < 0)) {
      setErrorMsg('Enter a valid late check-out fee.');
      return;
    }
    if (!remove && isOverride && !canOverride) {
      setErrorMsg('Only an Admin, Owner or Manager can change the policy fee.');
      return;
    }
    setBusy(true);
    const res = await setLateCheckOut({
      stayId: target.stayId,
      checkOutTime: lateTime,
      ...(remove ? { remove: true } : feeText.trim() !== '' ? { charge: Number(feeText) } : {}),
      reason: reason.trim() || undefined,
    });
    setBusy(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Could not save late check-out.');
      return;
    }
    const due = Math.max(0, Number(res.data?.bill?.balance) || 0);
    toast.success(
      remove
        ? `Late check-out removed. Due ${inr(due)}.`
        : `Late check-out at ${res.data?.lateCheckOut?.label || quote.actualLabel}: fee ${inr(Number(res.data?.lateCheckOut?.charge) || 0)}. Due ${inr(due)}.`,
      'Late check-out'
    );
    onClose();
  };

  const lateMins = checkInMinutesOfDay(lateTime);
  const clock12 = lateMins === null ? '04:00' : minutesToClockLabel(lateMins).split(' ')[0].padStart(5, '0');
  const mer: 'AM' | 'PM' = lateMins !== null && lateMins < 12 * 60 ? 'AM' : 'PM';

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={{ flex: 1 }} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom + 14, 22) }]}>
          <View style={styles.handle} />
          <View style={styles.hdr}>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {isRates ? <CalendarPlus size={16} color={COLORS.emerald} /> : <Clock size={16} color={COLORS.amber} />}
                <Text style={styles.title}>{mode === 'tariff' ? 'Change Night Tariff' : mode === 'extend' ? 'Continue / Extend Stay' : 'Late Check-Out'}</Text>
              </View>
              <Text style={styles.sub} numberOfLines={2}>
                {target?.guestName} · Room {target?.roomNumber || '-'} · In {fmtDate(String(target?.checkin?.checkInDate || target?.booking?.checkInDate || '').slice(0, 10))} · Out {fmtDate(currentCheckOut)}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn} accessibilityLabel="Close">
              <X size={16} color={COLORS.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={{ maxHeight: 520 }} keyboardShouldPersistTaps="handled">
            {isRates ? (
              <>
                {mode === 'extend' ? (
                <>
                <Text style={styles.lbl}>NEW CHECK-OUT DATE</Text>
                <View style={styles.rowWrap}>
                  <TouchableOpacity onPress={() => setPickDate(true)} style={styles.dateBtn}>
                    <Text style={styles.dateText}>{fmtDate(newCheckOut)}</Text>
                  </TouchableOpacity>
                  {[1, 2, 3].map((nn) => {
                    const d = addDaysYmd(extendBase, nn);
                    const on = d === newCheckOut;
                    return (
                      <TouchableOpacity key={nn} onPress={() => setNewCheckOut(d)} style={[styles.chip, on && styles.chipOnGreen]}>
                        <Text style={[styles.chipText, on && styles.chipTextOn]}>+{nn} night{nn > 1 ? 's' : ''}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {addedDays > 0 ? (
                  <View style={styles.bulkBox}>
                    <Text style={styles.bulkLbl}>Rate for all added nights (₹)</Text>
                    <TextInput
                      value={bulkRate}
                      onChangeText={(t) => {
                        const v = num(t);
                        setBulkRate(v);
                        setEdited((prev) => {
                          const next = { ...prev };
                          rows.filter((r) => r.added).forEach((r) => {
                            if (v.trim() === '') delete next[r.date];
                            else next[r.date] = v;
                          });
                          return next;
                        });
                      }}
                      keyboardType="numeric"
                      placeholder={String(lastRate)}
                      placeholderTextColor="#ABA397"
                      style={styles.bulkInput}
                    />
                    <Text style={styles.hint}>Blank = same as last night ({inr(lastRate)}).</Text>
                  </View>
                ) : null}
                </>
                ) : null}

                <Text style={[styles.lbl, { marginTop: 12 }]}>NIGHT-WISE ROOM TARIFF</Text>
                <View style={styles.table}>
                  {rows.map((r) => {
                    const locked = !r.added && !canOverride;
                    return (
                      <View key={r.date} style={[styles.tr, r.added && { backgroundColor: COLORS.emeraldSoft }]}>
                        <Text style={styles.td}>
                          {fmtDate(r.date)} <Text style={styles.tdMuted}>{dayName(r.date)}</Text>
                        </Text>
                        {r.added ? (
                          <Text style={styles.addedPill}>Added</Text>
                        ) : locked ? (
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                            <Lock size={11} color={COLORS.textMuted} />
                            <Text style={styles.tdMuted}>agreed</Text>
                          </View>
                        ) : (
                          <View />
                        )}
                        <TextInput
                          value={edited[r.date] ?? String(r.rate)}
                          editable={!locked}
                          onChangeText={(t) => setEdited((prev) => ({ ...prev, [r.date]: num(t) }))}
                          keyboardType="numeric"
                          accessibilityLabel={`Rate for the night of ${fmtDate(r.date)}`}
                          style={[styles.rateInput, locked && styles.rateInputLocked]}
                        />
                      </View>
                    );
                  })}
                  <View style={[styles.tr, styles.trTotal]}>
                    <Text style={[styles.td, { fontWeight: '800' }]}>
                      Room tariff, {rows.length} night{rows.length === 1 ? '' : 's'} (before tax)
                    </Text>
                    <Text style={[styles.td, { fontWeight: '800', textAlign: 'right' }]}>{inr(roomTotal)}</Text>
                  </View>
                </View>
                <Text style={styles.hint}>
                  Was {inr(currentTotal)} for {current.nights} night{current.nights === 1 ? '' : 's'}. Same booking, same guest and payments.
                  GST, advance and payments are applied on the bill.
                  {!canOverride ? ' Nights already on the stay can be changed by an Admin, Owner or Manager.' : ''}
                </Text>
              </>
            ) : (
              <>
                <Text style={styles.policyBox}>{policyText}</Text>
                {recordedFee > 0 ? (
                  <Text style={styles.hint}>
                    Already recorded: {recordedTime || '—'} · {inr(recordedFee)}
                  </Text>
                ) : null}
                <Text style={[styles.lbl, { marginTop: 10 }]}>GUEST LEAVES AT</Text>
                <View style={styles.rowWrap}>
                  {LATE_TIMES.map((t) => {
                    const on = lateTime === t;
                    return (
                      <TouchableOpacity key={t} onPress={() => setLateTime(t)} style={[styles.chip, on && styles.chipOnAmber]}>
                        <Text style={[styles.chipText, on && styles.chipTextOn]}>{quoteLateCheckOut(policy, t, lastRate).actualLabel}</Text>
                      </TouchableOpacity>
                    );
                  })}
                  <TouchableOpacity onPress={() => setPickTime(true)} style={[styles.chip, !LATE_TIMES.includes(lateTime) && styles.chipOnAmber]}>
                    <Text style={[styles.chipText, !LATE_TIMES.includes(lateTime) && styles.chipTextOn]}>
                      {LATE_TIMES.includes(lateTime) ? 'Other time' : quote.actualLabel}
                    </Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.hint}>
                  Hotel check-out time {policy.standardLabel}
                  {quote.minutesLate > 0 ? ` · ${quote.hoursLate} hour${quote.hoursLate === 1 ? '' : 's'} late` : ' · not late'}
                  {policy.enabled && quote.minutesLate > 0 ? ` · policy fee ${inr(quote.policyFee)}` : ''}
                </Text>
                <Text style={[styles.lbl, { marginTop: 10 }]}>LATE CHECK-OUT FEE (₹)</Text>
                <TextInput
                  value={feeText}
                  onChangeText={(t) => setFeeText(num(t))}
                  keyboardType="numeric"
                  placeholder={policy.enabled ? String(quote.policyFee) : 'e.g. 1000'}
                  placeholderTextColor="#ABA397"
                  style={styles.textInput}
                />
                {isOverride ? (
                  <>
                    <Text style={[styles.lbl, { marginTop: 10 }]}>REASON FOR A DIFFERENT FEE</Text>
                    <TextInput
                      value={reason}
                      onChangeText={setReason}
                      placeholder="e.g. regular guest"
                      placeholderTextColor="#ABA397"
                      style={styles.textInput}
                    />
                    {!canOverride ? <Text style={styles.err}>Only an Admin, Owner or Manager can change the policy fee.</Text> : null}
                  </>
                ) : null}
                <Text style={styles.hint}>
                  This adds one "Late Check-Out Charges" line to the bill. No extra night is added, and the room stays occupied until you
                  press Check-Out.
                </Text>
              </>
            )}
            {errorMsg ? <Text style={styles.err}>{errorMsg}</Text> : null}
          </ScrollView>

          <View style={styles.footer}>
            {mode === 'late' && recordedFee > 0 ? (
              <TouchableOpacity disabled={busy} onPress={() => saveLate(true)} style={styles.secondaryBtn}>
                <Text style={styles.secondaryText}>Remove</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity disabled={busy} onPress={onClose} style={styles.secondaryBtn}>
                <Text style={styles.secondaryText}>Cancel</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              disabled={busy}
              onPress={() => (isRates ? saveExtend() : saveLate(false))}
              style={[styles.primaryBtn, busy && { opacity: 0.6 }]}
            >
              {busy ? (
                <ActivityIndicator color={COLORS.espresso} />
              ) : (
                <Text style={styles.primaryText}>
                  {isRates ? (addedDays ? `Extend to ${fmtDate(newCheckOut)}` : 'Save night rates') : `Add late check-out ${inr(Number.isFinite(fee) ? fee : 0)}`}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>

      <SingleDateCalendarModal
        visible={pickDate}
        title="New check-out date"
        value={newCheckOut}
        minDate={currentCheckOut}
        onClose={() => setPickDate(false)}
        onSelectDate={(ymd) => {
          setNewCheckOut(ymd < currentCheckOut ? currentCheckOut : ymd);
          setPickDate(false);
        }}
      />
      <TimeClockModal
        visible={pickTime}
        title="Guest leaves at"
        clock={clock12}
        meridiem={mer}
        onClose={() => setPickTime(false)}
        onConfirm={(clock, meridiem) => {
          const m = checkInMinutesOfDay(`${clock} ${meridiem}`);
          if (m !== null) setLateTime(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
          setPickTime(false);
        }}
      />
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(38,33,27,0.45)' },
  sheet: {
    backgroundColor: COLORS.card,
    borderTopLeftRadius: RADII.sheet,
    borderTopRightRadius: RADII.sheet,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  handle: { alignSelf: 'center', width: 42, height: 4, borderRadius: 2, backgroundColor: COLORS.border, marginBottom: 10 },
  hdr: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 10 },
  title: { fontSize: 16, fontWeight: '800', color: COLORS.textPrimary },
  sub: { fontSize: 11.5, color: COLORS.textSecondary, marginTop: 2 },
  closeBtn: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.surfaceWarm },
  lbl: { fontSize: 10.5, fontWeight: '800', color: COLORS.textSecondary, letterSpacing: 0.4, marginBottom: 6 },
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  dateBtn: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: RADII.input, borderWidth: 1, borderColor: COLORS.goldBorder, backgroundColor: COLORS.goldSoft },
  dateText: { fontSize: 13.5, fontWeight: '800', color: COLORS.textPrimary },
  chip: { paddingHorizontal: 11, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.card },
  chipOnGreen: { backgroundColor: COLORS.emerald, borderColor: COLORS.emerald },
  chipOnAmber: { backgroundColor: COLORS.amber, borderColor: COLORS.amber },
  chipText: { fontSize: 12, fontWeight: '800', color: COLORS.textPrimary },
  chipTextOn: { color: '#FFFFFF' },
  bulkBox: { marginTop: 12, padding: 10, borderRadius: 12, borderWidth: 1, borderColor: COLORS.emeraldBorder, backgroundColor: COLORS.emeraldSoft, gap: 6 },
  bulkLbl: { fontSize: 12, fontWeight: '700', color: COLORS.emerald },
  bulkInput: { borderWidth: 1, borderColor: COLORS.emeraldBorder, borderRadius: 10, backgroundColor: COLORS.card, paddingHorizontal: 10, paddingVertical: 8, fontSize: 14, fontWeight: '800', color: COLORS.textPrimary },
  table: { borderWidth: 1, borderColor: COLORS.borderLight, borderRadius: 12, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 10, paddingVertical: 6, borderTopWidth: 1, borderTopColor: COLORS.divider },
  trTotal: { backgroundColor: COLORS.goldSoft },
  td: { flex: 1, fontSize: 12.5, fontWeight: '700', color: COLORS.textPrimary },
  tdMuted: { fontSize: 11, fontWeight: '500', color: COLORS.textMuted },
  addedPill: { fontSize: 10, fontWeight: '800', color: '#FFFFFF', backgroundColor: COLORS.emerald, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, overflow: 'hidden' },
  rateInput: { width: 92, textAlign: 'right', borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6, fontSize: 13, fontWeight: '800', color: COLORS.textPrimary, backgroundColor: COLORS.card },
  rateInputLocked: { backgroundColor: COLORS.surfaceWarm, color: COLORS.textMuted },
  hint: { fontSize: 11.5, color: COLORS.textSecondary, marginTop: 8, lineHeight: 16 },
  policyBox: { fontSize: 12, color: COLORS.goldDark, backgroundColor: COLORS.amberSoft, borderWidth: 1, borderColor: COLORS.amberBorder, borderRadius: 12, padding: 10, lineHeight: 17 },
  textInput: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADII.input, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, fontWeight: '700', color: COLORS.textPrimary, backgroundColor: COLORS.card },
  err: { color: COLORS.rose, fontSize: 12, fontWeight: '700', marginTop: 10 },
  footer: { flexDirection: 'row', gap: 10, marginTop: 14 },
  secondaryBtn: { flex: 1, paddingVertical: 13, borderRadius: RADII.button, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center' },
  secondaryText: { fontSize: 13.5, fontWeight: '800', color: COLORS.textPrimary },
  primaryBtn: { flex: 2, paddingVertical: 13, borderRadius: RADII.button, backgroundColor: COLORS.gold, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontSize: 13.5, fontWeight: '800', color: COLORS.espresso },
});
