import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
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
import { toast } from '../utils/toast';
import { getTodayIst } from '../utils/reportingDates';
import { SingleDateCalendarModal, formatDdmmyyyy } from '../components/DateTimePickers';
import { fetchOtaRateCalendarApi, saveOtaRateCalendarApi, saveOtaRatePlansApi } from '../api/directStayApi';

/**
 * Channel Manager → Rate Calendar, same as /admin: for every room category the rooms left, Stop Sell and the
 * Base / Extra Adult / Extra Child OTA rate of each meal plan by date. Everything is read from and saved to the
 * server (/api/ota/state, /api/ota/rate-calendar, /api/ota/rate-plans), which also writes the audit log.
 * These rates are only for the OTAs: front desk tariffs and bills do not change.
 */

type RateField = 'base' | 'extraAdult' | 'extraChild';
interface PlanDef {
  code: string;
  name: string;
  builtIn?: boolean;
}
interface DayCell {
  date: string;
  availableRooms: number;
  stopSell: boolean;
}
interface CatRow {
  categoryName: string;
  totalRooms: number;
  basePrice?: number;
  daily: DayCell[];
}

const BUILT_IN: PlanDef[] = [
  { code: 'EP', name: 'Room only', builtIn: true },
  { code: 'CP', name: 'Room with breakfast', builtIn: true },
  { code: 'MAP', name: 'Breakfast + lunch or dinner', builtIn: true },
  { code: 'AP', name: 'Breakfast, lunch and dinner', builtIn: true },
];
const FIELDS: Array<{ f: RateField; label: string }> = [
  { f: 'base', label: 'Base Rate' },
  { f: 'extraAdult', label: 'Extra Adult' },
  { f: 'extraChild', label: 'Extra Child' },
];
const WEEKDAYS = [
  { n: 1, l: 'Mon' },
  { n: 2, l: 'Tue' },
  { n: 3, l: 'Wed' },
  { n: 4, l: 'Thu' },
  { n: 5, l: 'Fri' },
  { n: 6, l: 'Sat' },
  { n: 0, l: 'Sun' },
];
const LABEL_W = 96;
const COL_W = 66;
const ROW_H = 40;

const addDays = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const weekdayOf = (ymd: string) => new Date(`${ymd}T00:00:00Z`).getUTCDay();
const isWeekend = (ymd: string) => weekdayOf(ymd) === 0 || weekdayOf(ymd) === 6;
const WD = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const dayMonth = (ymd: string) => `${Number(ymd.slice(8, 10))} ${MON[Number(ymd.slice(5, 7)) - 1]}`;
const inr = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const sameCat = (a: unknown, b: unknown) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const normaliseCode = (v: string) => v.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 12);

/** OTA rate when the calendar has none: date override, weekday/weekend rate, else the room rate. */
function standardRate(rules: any[], cat: string, fallback: number, date: string): number {
  const rule = rules.find((r) => sameCat(r?.pmsCategoryName, cat));
  if (!rule) return fallback;
  const ov = (Array.isArray(rule.seasonalOverrides) ? rule.seasonalOverrides : []).find(
    (o: any) => o && o.startDate <= date && o.endDate >= date && Number(o.price) > 0
  );
  if (ov) return Number(ov.price);
  const r = Number(isWeekend(date) ? rule.weekendRate || rule.otaBasePrice : rule.weekdayRate || rule.otaBasePrice);
  return r > 0 ? r : fallback;
}

export const OtaRateCalendar: React.FC = () => {
  const { session, state } = usePms() as any;
  const today = getTodayIst();
  const [startDate, setStartDate] = useState(today);
  const [days, setDays] = useState(7);
  const [catFilter, setCatFilter] = useState('all');
  const [rows, setRows] = useState<CatRow[]>([]);
  const [dates, setDates] = useState<string[]>([]);
  const [allocs, setAllocs] = useState<any[]>([]);
  const [rules, setRules] = useState<any[]>([]);
  const [plans, setPlans] = useState<PlanDef[]>(BUILT_IN);
  const [shown, setShown] = useState<string[]>(['EP', 'CP']);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [busyKey, setBusyKey] = useState('');
  const [edit, setEdit] = useState<{ cat: string; plan: string; field: RateField; date: string } | null>(null);
  const [editText, setEditText] = useState('');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [plansOpen, setPlansOpen] = useState(false);
  const [pickStart, setPickStart] = useState(false);

  const load = useCallback(async () => {
    if (!session?.hotelId) return;
    setLoading(true);
    setLoadError('');
    const r = await fetchOtaRateCalendarApi(session, startDate, days);
    setLoading(false);
    if (!r.ok) {
      setLoadError(r.error || 'Could not load the rate calendar.');
      return;
    }
    const m = r.data?.inventoryMatrix || {};
    setRows(Array.isArray(m.dateWiseByCategory) ? m.dateWiseByCategory : []);
    setDates(Array.isArray(m.dates) && m.dates.length ? m.dates : Array.from({ length: days }, (_, i) => addDays(startDate, i)));
    setAllocs(Array.isArray(r.data?.inventoryAllocations) ? r.data.inventoryAllocations : []);
    setRules(Array.isArray(r.data?.rateRules) ? r.data.rateRules : []);
    if (Array.isArray(r.data?.ratePlans) && r.data.ratePlans.length) setPlans(r.data.ratePlans);
  }, [session, startDate, days]);

  useEffect(() => {
    load();
  }, [load]);

  const cellRows = useMemo(() => {
    const m = new Map<string, any>();
    for (const a of allocs) {
      if (!a || a.kind === 'ratePlans' || (a.channelId || 'ALL') !== 'ALL' || !a.date) continue;
      m.set(`${String(a.pmsCategoryName || '').trim().toLowerCase()}|${a.date}`, a);
    }
    return m;
  }, [allocs]);
  const rowOf = (cat: string, date: string) => cellRows.get(`${cat.trim().toLowerCase()}|${date}`);

  const roomRateOf = (cat: CatRow) =>
    Number((state?.rooms || []).find((r: any) => sameCat(r.category, cat.categoryName))?.rate) || Number(cat.basePrice) || 0;

  const saveEdit = async () => {
    if (!edit) return;
    const cell = edit;
    const text = editText.trim();
    if (!text) {
      setEdit(null);
      return;
    }
    const n = Number(text);
    if (!Number.isFinite(n) || n < 0 || (cell.field === 'base' && n <= 0)) {
      toast.error(cell.field === 'base' ? 'Base rate must be above ₹0.' : 'Enter ₹0 or more.');
      return;
    }
    setEdit(null);
    setBusyKey(`${cell.cat}|${cell.plan}|${cell.field}|${cell.date}`);
    const r = await saveOtaRateCalendarApi(session, {
      categories: [cell.cat],
      planCode: cell.plan,
      startDate: cell.date,
      endDate: cell.date,
      values: { [cell.field]: n },
    });
    setBusyKey('');
    if (!r.ok) {
      toast.error(r.error || 'Could not save the rate.');
      return;
    }
    toast.success(`${cell.cat} ${cell.plan} ${FIELDS.find((x) => x.f === cell.field)?.label} on ${dayMonth(cell.date)}: ${inr(n)}`);
    load();
  };

  const toggleStop = async (cat: string, date: string, stop: boolean) => {
    setBusyKey(`${cat}|stop|${date}`);
    const r = await saveOtaRateCalendarApi(session, { categories: [cat], startDate: date, endDate: date, stopSell: stop });
    setBusyKey('');
    if (!r.ok) {
      toast.error(r.error || 'Could not change Stop Sell.');
      return;
    }
    toast.success(`${cat}: ${stop ? 'Stop Sell on' : 'open for sale'} for ${dayMonth(date)}.`);
    load();
  };

  const planList = plans.filter((p) => shown.includes(p.code));
  const shownRows = catFilter === 'all' ? rows : rows.filter((c) => c.categoryName === catFilter);
  const cellBg = (d: string) => (d === today ? COLORS.goldSoft : isWeekend(d) ? COLORS.neutralSoft : COLORS.card);

  return (
    <View testID="ota-rate-calendar">
      <View style={s.card}>
        <Text style={s.title}>Rate Calendar</Text>
        <Text style={s.sub}>
          OTA rates by date, room category and meal plan. Tap a box to change one date, or use Bulk Update for a date range.
          Front desk tariffs and bills do not change.
        </Text>

        <View style={s.btnRow}>
          <TouchableOpacity style={s.btnGhost} onPress={() => setPlansOpen(true)} testID="ota-plans-btn">
            <Text style={s.btnGhostText}>Plans</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.btnGold} onPress={() => setBulkOpen(true)} testID="ota-bulk-btn">
            <Text style={s.btnGoldText}>Bulk Update</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.btnGhost} onPress={load} testID="ota-cal-refresh">
            <Text style={s.btnGhostText}>{loading ? '…' : '⟳ Refresh'}</Text>
          </TouchableOpacity>
        </View>

        <View style={s.btnRow}>
          <TouchableOpacity style={s.navBtn} onPress={() => setStartDate((d) => addDays(d, -days))}>
            <Text style={s.navText}>‹</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.dateBtn} onPress={() => setPickStart(true)}>
            <Text style={s.dateText}>{formatDdmmyyyy(startDate)}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.navBtn} onPress={() => setStartDate((d) => addDays(d, days))}>
            <Text style={s.navText}>›</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.chip} onPress={() => setStartDate(today)}>
            <Text style={s.chipText}>Today</Text>
          </TouchableOpacity>
        </View>

        <View style={s.chipRow}>
          {[7, 14, 30].map((n) => (
            <TouchableOpacity key={n} style={[s.chip, days === n && s.chipOn]} onPress={() => setDays(n)}>
              <Text style={[s.chipText, days === n && s.chipTextOn]}>{n} days</Text>
            </TouchableOpacity>
          ))}
        </View>

        <Text style={s.label}>Room category</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chipRow}>
          {['all', ...rows.map((r) => r.categoryName)].map((c) => (
            <TouchableOpacity key={c} style={[s.chip, catFilter === c && s.chipOn]} onPress={() => setCatFilter(c)}>
              <Text style={[s.chipText, catFilter === c && s.chipTextOn]}>{c === 'all' ? 'All categories' : c}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        <Text style={s.label}>Plans shown</Text>
        <View style={s.chipRow}>
          {plans.map((p) => {
            const on = shown.includes(p.code);
            return (
              <TouchableOpacity
                key={p.code}
                testID={`ota-plan-chip-${p.code}`}
                style={[s.chip, on && s.chipOn]}
                onPress={() => setShown((x) => (on ? x.filter((c) => c !== p.code) : [...x, p.code]))}
              >
                <Text style={[s.chipText, on && s.chipTextOn]}>{p.code}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {loadError ? (
        <View style={[s.card, { borderColor: COLORS.roseBorder, backgroundColor: COLORS.roseSoft }]}>
          <Text style={{ color: COLORS.rose, fontWeight: '700' }}>{loadError}</Text>
        </View>
      ) : null}
      {loading && !rows.length ? <ActivityIndicator style={{ marginTop: 20 }} color={COLORS.goldDark} /> : null}
      {!loading && !loadError && !rows.length ? (
        <View style={s.card}>
          <Text style={s.sub}>No room categories yet. Add rooms in Property Setup first.</Text>
        </View>
      ) : null}

      {shownRows.map((cat) => {
        const roomRate = roomRateOf(cat);
        const labels: Array<{ key: string; text: string; head?: boolean; sub?: string }> = [
          { key: 'dates', text: '' },
          { key: 'left', text: 'Rooms left' },
          { key: 'stop', text: 'Stop Sell' },
        ];
        for (const p of planList) {
          labels.push({ key: `h-${p.code}`, text: p.code, head: true, sub: p.name });
          for (const f of FIELDS) labels.push({ key: `${p.code}-${f.f}`, text: f.label });
        }
        return (
          <View key={cat.categoryName} style={s.catCard} testID={`ota-cal-cat-${cat.categoryName}`}>
            <Text style={s.catName}>{cat.categoryName}</Text>
            <Text style={s.catSub}>
              {cat.totalRooms} rooms · room rate {inr(roomRate)}
            </Text>
            <View style={{ flexDirection: 'row', marginTop: 8 }}>
              <View style={{ width: LABEL_W }}>
                {labels.map((l) => (
                  <View key={l.key} style={[s.labelCell, l.head && s.planHead, l.key === 'dates' && { height: 46 }]}>
                    <Text style={l.head ? s.planCode : s.rowLabel} numberOfLines={1}>
                      {l.text}
                    </Text>
                    {l.sub ? (
                      <Text style={s.planName} numberOfLines={1}>
                        {l.sub}
                      </Text>
                    ) : null}
                  </View>
                ))}
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator>
                <View>
                  <View style={{ flexDirection: 'row' }}>
                    {dates.map((d) => (
                      <View key={d} style={[s.dateCell, { backgroundColor: cellBg(d) }]}>
                        <Text style={s.wd}>{WD[weekdayOf(d)]}</Text>
                        <Text style={s.dn}>{Number(d.slice(8, 10))}</Text>
                        <Text style={s.wd}>{MON[Number(d.slice(5, 7)) - 1]}</Text>
                      </View>
                    ))}
                  </View>
                  <View style={{ flexDirection: 'row' }}>
                    {dates.map((d) => {
                      const day = cat.daily?.find((x) => x.date === d);
                      return (
                        <View key={d} style={[s.cell, { backgroundColor: cellBg(d) }]}>
                          <Text style={[s.cellText, { fontWeight: '800' }, (day?.availableRooms ?? 0) <= 0 && { color: COLORS.rose }]}>
                            {day ? day.availableRooms : '–'}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                  <View style={{ flexDirection: 'row' }}>
                    {dates.map((d) => {
                      const stop = Boolean(rowOf(cat.categoryName, d)?.stopSell || cat.daily?.find((x) => x.date === d)?.stopSell);
                      const busy = busyKey === `${cat.categoryName}|stop|${d}`;
                      return (
                        <TouchableOpacity
                          key={d}
                          testID={`ota-stop-${cat.categoryName}-${d}`}
                          style={[s.cell, { backgroundColor: cellBg(d) }]}
                          disabled={busy}
                          onPress={() => toggleStop(cat.categoryName, d, !stop)}
                        >
                          {busy ? (
                            <ActivityIndicator size="small" color={COLORS.goldDark} />
                          ) : stop ? (
                            <View style={s.stopPill}>
                              <Text style={s.stopText}>STOP</Text>
                            </View>
                          ) : (
                            <Text style={s.openText}>Open</Text>
                          )}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  {planList.map((p) => (
                    <View key={p.code}>
                      <View style={[s.planHead, { width: COL_W * dates.length }]} />
                      {FIELDS.map((f) => (
                        <View key={f.f} style={{ flexDirection: 'row' }}>
                          {dates.map((d) => {
                            const v = Number(rowOf(cat.categoryName, d)?.rates?.[p.code]?.[f.f]);
                            const set = Number.isFinite(v) && v > 0;
                            const busy = busyKey === `${cat.categoryName}|${p.code}|${f.f}|${d}`;
                            const shownVal = set ? inr(v) : f.f === 'base' ? inr(standardRate(rules, cat.categoryName, roomRate, d)) : '—';
                            return (
                              <TouchableOpacity
                                key={d}
                                testID={`ota-cell-${cat.categoryName}-${p.code}-${f.f}-${d}`}
                                style={[s.cell, { backgroundColor: cellBg(d) }]}
                                onPress={() => {
                                  setEdit({ cat: cat.categoryName, plan: p.code, field: f.f, date: d });
                                  setEditText(set ? String(v) : '');
                                }}
                              >
                                {busy ? (
                                  <ActivityIndicator size="small" color={COLORS.goldDark} />
                                ) : (
                                  <Text style={[s.cellText, set ? s.setText : s.greyText]}>{shownVal}</Text>
                                )}
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      ))}
                    </View>
                  ))}
                </View>
              </ScrollView>
            </View>
          </View>
        );
      })}

      {rows.length ? (
        <Text style={[s.sub, { marginHorizontal: 4, marginBottom: 12 }]}>
          Bold rates are set on this calendar. Grey rates are not set for that plan: the OTAs get the standard rate. Send
          rates to the OTAs from /admin → Channel Manager → Push to OTAs.
        </Text>
      ) : null}

      <SingleDateCalendarModal
        visible={pickStart}
        title="From date"
        value={startDate}
        onClose={() => setPickStart(false)}
        onSelectDate={(d) => {
          setStartDate(d);
          setPickStart(false);
        }}
      />

      <Modal visible={!!edit} transparent animationType="fade" onRequestClose={() => setEdit(null)}>
        <View style={s.backdrop}>
          <View style={s.sheet} testID="ota-edit-sheet">
            {edit ? (
              <>
                <Text style={s.sheetTitle}>
                  {edit.cat} · {edit.plan}
                </Text>
                <Text style={s.sub}>
                  {FIELDS.find((x) => x.f === edit.field)?.label} on {formatDdmmyyyy(edit.date)}
                </Text>
                <TextInput
                  testID="ota-edit-input"
                  value={editText}
                  onChangeText={(t) => setEditText(t.replace(/[^0-9.]/g, ''))}
                  keyboardType="numeric"
                  placeholder="₹"
                  autoFocus
                  style={s.input}
                />
                <View style={s.btnRow}>
                  <TouchableOpacity style={[s.btnGhost, { flex: 1 }]} onPress={() => setEdit(null)}>
                    <Text style={s.btnGhostText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[s.btnGold, { flex: 1 }]} onPress={saveEdit} testID="ota-edit-save">
                    <Text style={s.btnGoldText}>Save</Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : null}
          </View>
        </View>
      </Modal>

      <BulkUpdateSheet
        visible={bulkOpen}
        onClose={() => setBulkOpen(false)}
        categories={rows.map((r) => r.categoryName)}
        plans={plans}
        today={today}
        onSave={async (body) => {
          const r = await saveOtaRateCalendarApi(session, body);
          if (!r.ok) throw new Error(r.error || 'Could not save.');
          toast.success(`Updated ${r.data?.changedDays || 0} day(s).`);
          setBulkOpen(false);
          load();
        }}
      />

      <PlansSheet
        visible={plansOpen}
        onClose={() => setPlansOpen(false)}
        plans={plans}
        onSave={async (custom) => {
          const r = await saveOtaRatePlansApi(session, custom);
          if (!r.ok) throw new Error(r.error || 'Could not save the plans.');
          if (Array.isArray(r.data?.ratePlans)) setPlans(r.data.ratePlans);
          toast.success('Plans saved.');
          setPlansOpen(false);
          load();
        }}
      />
    </View>
  );
};

const BulkUpdateSheet: React.FC<{
  visible: boolean;
  onClose: () => void;
  categories: string[];
  plans: PlanDef[];
  today: string;
  onSave: (body: any) => Promise<void>;
}> = ({ visible, onClose, categories, plans, today, onSave }) => {
  const [cats, setCats] = useState<string[]>([]);
  const [plan, setPlan] = useState('EP');
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(addDays(today, 6));
  const [weekdays, setWeekdays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);
  const [vals, setVals] = useState<Record<RateField, string>>({ base: '', extraAdult: '', extraChild: '' });
  const [ticks, setTicks] = useState<Record<RateField, boolean>>({ base: false, extraAdult: false, extraChild: false });
  const [stopTick, setStopTick] = useState(false);
  const [stopVal, setStopVal] = useState(true);
  const [pick, setPick] = useState<'' | 'from' | 'to'>('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (visible) {
      setCats(categories.length === 1 ? [categories[0]] : []);
      setFrom((f) => (f < today ? today : f));
      setTo((t) => (t < today ? addDays(today, 6) : t));
      setError('');
    }
  }, [visible, categories, today]);

  const submit = async () => {
    setError('');
    if (!cats.length) return setError('Choose a room category.');
    if (from < today) return setError('From date cannot be in the past.');
    if (to < from) return setError('To date must be on or after From date.');
    if (!weekdays.length) return setError('Choose at least one day of the week.');
    const values: Record<string, number> = {};
    for (const f of FIELDS) {
      if (!ticks[f.f]) continue;
      const n = Number(vals[f.f]);
      if (vals[f.f].trim() === '' || !Number.isFinite(n) || n < 0) return setError(`Enter ${f.label}.`);
      if (f.f === 'base' && n <= 0) return setError('Base rate must be above ₹0.');
      values[f.f] = n;
    }
    const hasRate = Object.keys(values).length > 0;
    if (!hasRate && !stopTick) return setError('Tick at least one thing to change.');
    setSaving(true);
    try {
      await onSave({
        categories: cats,
        startDate: from,
        endDate: to,
        weekdays: weekdays.length === 7 ? undefined : weekdays,
        ...(hasRate ? { planCode: plan, values } : {}),
        ...(stopTick ? { stopSell: stopVal } : {}),
      });
    } catch (err: any) {
      setError(err?.message || 'Could not save.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.backdrop}>
        <View style={[s.sheet, { maxHeight: '90%' }]} testID="ota-bulk-sheet">
          <ScrollView keyboardShouldPersistTaps="handled">
            <Text style={s.sheetTitle}>Bulk Update</Text>
            <Text style={s.label}>Room category</Text>
            <View style={s.chipRow}>
              {categories.map((c) => {
                const on = cats.includes(c);
                return (
                  <TouchableOpacity key={c} style={[s.chip, on && s.chipOn]} onPress={() => setCats((x) => (on ? x.filter((y) => y !== c) : [...x, c]))}>
                    <Text style={[s.chipText, on && s.chipTextOn]}>{c}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={s.label}>Meal plan</Text>
            <View style={s.chipRow}>
              {plans.map((p) => (
                <TouchableOpacity key={p.code} style={[s.chip, plan === p.code && s.chipOn]} onPress={() => setPlan(p.code)}>
                  <Text style={[s.chipText, plan === p.code && s.chipTextOn]}>{p.code}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <View style={s.btnRow}>
              <View style={{ flex: 1 }}>
                <Text style={s.label}>From</Text>
                <TouchableOpacity style={s.dateBtn} onPress={() => setPick('from')} testID="ota-bulk-from">
                  <Text style={s.dateText}>{formatDdmmyyyy(from)}</Text>
                </TouchableOpacity>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.label}>To</Text>
                <TouchableOpacity style={s.dateBtn} onPress={() => setPick('to')} testID="ota-bulk-to">
                  <Text style={s.dateText}>{formatDdmmyyyy(to)}</Text>
                </TouchableOpacity>
              </View>
            </View>
            <Text style={s.label}>Days of the week</Text>
            <View style={s.chipRow}>
              {WEEKDAYS.map((w) => {
                const on = weekdays.includes(w.n);
                return (
                  <TouchableOpacity key={w.n} style={[s.chip, on && s.chipOn]} onPress={() => setWeekdays((x) => (on ? x.filter((y) => y !== w.n) : [...x, w.n]))}>
                    <Text style={[s.chipText, on && s.chipTextOn]}>{w.l}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={s.box}>
              {FIELDS.map((f) => (
                <View key={f.f} style={s.fieldRow}>
                  <TouchableOpacity style={s.tickRow} onPress={() => setTicks((t) => ({ ...t, [f.f]: !t[f.f] }))}>
                    <View style={[s.tick, ticks[f.f] && s.tickOn]}>{ticks[f.f] ? <Text style={s.tickMark}>✓</Text> : null}</View>
                    <Text style={s.rowLabel}>{f.label}</Text>
                  </TouchableOpacity>
                  <TextInput
                    value={vals[f.f]}
                    onChangeText={(t) => {
                      setVals((v) => ({ ...v, [f.f]: t.replace(/[^0-9.]/g, '') }));
                      if (t) setTicks((x) => ({ ...x, [f.f]: true }));
                    }}
                    keyboardType="numeric"
                    placeholder="₹"
                    style={[s.input, { flex: 1, marginTop: 0 }]}
                    testID={`ota-bulk-${f.f}`}
                  />
                </View>
              ))}
              <View style={s.fieldRow}>
                <TouchableOpacity style={s.tickRow} onPress={() => setStopTick((x) => !x)} testID="ota-bulk-stop-tick">
                  <View style={[s.tick, stopTick && s.tickOn]}>{stopTick ? <Text style={s.tickMark}>✓</Text> : null}</View>
                  <Text style={s.rowLabel}>Stop Sell</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[s.chip, stopTick && stopVal && s.chipOn]} onPress={() => { setStopTick(true); setStopVal(true); }}>
                  <Text style={[s.chipText, stopTick && stopVal && s.chipTextOn]}>Stop selling</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[s.chip, stopTick && !stopVal && s.chipOn]} onPress={() => { setStopTick(true); setStopVal(false); }}>
                  <Text style={[s.chipText, stopTick && !stopVal && s.chipTextOn]}>Open for sale</Text>
                </TouchableOpacity>
              </View>
            </View>
            {error ? <Text style={s.error}>{error}</Text> : null}
            <View style={s.btnRow}>
              <TouchableOpacity style={[s.btnGhost, { flex: 1 }]} onPress={onClose}>
                <Text style={s.btnGhostText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[s.btnGold, { flex: 1 }]} disabled={saving} onPress={submit} testID="ota-bulk-apply">
                <Text style={s.btnGoldText}>{saving ? 'Saving…' : 'Apply'}</Text>
              </TouchableOpacity>
            </View>
          </ScrollView>
          <SingleDateCalendarModal
            visible={!!pick}
            title={pick === 'from' ? 'From' : 'To'}
            value={pick === 'from' ? from : to}
            minDate={pick === 'to' ? from : today}
            onClose={() => setPick('')}
            onSelectDate={(d) => {
              if (pick === 'from') {
                setFrom(d);
                if (to < d) setTo(d);
              } else setTo(d);
              setPick('');
            }}
          />
        </View>
      </View>
    </Modal>
  );
};

const PlansSheet: React.FC<{
  visible: boolean;
  onClose: () => void;
  plans: PlanDef[];
  onSave: (custom: Array<{ code: string; name: string }>) => Promise<void>;
}> = ({ visible, onClose, plans, onSave }) => {
  const builtIn = new Set(BUILT_IN.map((p) => p.code));
  const [custom, setCustom] = useState<Array<{ code: string; name: string }>>([]);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setCustom(plans.filter((p) => !builtIn.has(p.code)).map((p) => ({ code: p.code, name: p.name })));
      setCode('');
      setName('');
      setError('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, plans]);

  const add = () => {
    const c = normaliseCode(code);
    setError('');
    if (!c) return setError('Enter a short code (like AC).');
    if (builtIn.has(c) || custom.some((p) => p.code === c)) return setError(`${c} is already a plan.`);
    setCustom((x) => [...x, { code: c, name: name.trim() || c }]);
    setCode('');
    setName('');
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.backdrop}>
        <View style={s.sheet} testID="ota-plans-sheet">
          <Text style={s.sheetTitle}>Plans</Text>
          {BUILT_IN.map((p) => (
            <View key={p.code} style={s.planRow}>
              <Text style={s.planRowCode}>{p.code}</Text>
              <Text style={s.planRowName}>{p.name}</Text>
              <Text style={s.builtIn}>built in</Text>
            </View>
          ))}
          {custom.map((p) => (
            <View key={p.code} style={s.planRow}>
              <Text style={s.planRowCode}>{p.code}</Text>
              <Text style={s.planRowName}>{p.name}</Text>
              <TouchableOpacity onPress={() => setCustom((x) => x.filter((y) => y.code !== p.code))}>
                <Text style={{ color: COLORS.rose, fontWeight: '800' }}>Remove</Text>
              </TouchableOpacity>
            </View>
          ))}
          <View style={[s.btnRow, { alignItems: 'flex-end' }]}>
            <View style={{ width: 80 }}>
              <Text style={s.label}>Code</Text>
              <TextInput value={code} onChangeText={(t) => setCode(normaliseCode(t))} placeholder="AC" autoCapitalize="characters" style={s.input} testID="ota-plan-code" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.label}>Name</Text>
              <TextInput value={name} onChangeText={setName} placeholder="All inclusive" style={s.input} testID="ota-plan-name" />
            </View>
            <TouchableOpacity style={[s.btnDark, { marginBottom: 1 }]} onPress={add} testID="ota-plan-add">
              <Text style={s.btnDarkText}>+ Add</Text>
            </TouchableOpacity>
          </View>
          {error ? <Text style={s.error}>{error}</Text> : null}
          <View style={s.btnRow}>
            <TouchableOpacity style={[s.btnGhost, { flex: 1 }]} onPress={onClose}>
              <Text style={s.btnGhostText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[s.btnGold, { flex: 1 }]}
              disabled={saving}
              testID="ota-plans-save"
              onPress={async () => {
                setSaving(true);
                setError('');
                try {
                  await onSave(custom);
                } catch (err: any) {
                  setError(err?.message || 'Could not save the plans.');
                } finally {
                  setSaving(false);
                }
              }}
            >
              <Text style={s.btnGoldText}>{saving ? 'Saving…' : 'Save plans'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const s = StyleSheet.create({
  card: { backgroundColor: COLORS.card, borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, padding: 14, marginBottom: 12 },
  catCard: { backgroundColor: COLORS.card, borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, padding: 12, marginBottom: 12 },
  title: { fontSize: 17, fontWeight: '800', color: COLORS.textPrimary },
  sub: { fontSize: 12, color: COLORS.textSecondary, marginTop: 4, lineHeight: 17 },
  label: { fontSize: 12, fontWeight: '800', color: COLORS.textPrimary, marginTop: 10, marginBottom: 6 },
  btnRow: { flexDirection: 'row', gap: 8, marginTop: 10, alignItems: 'center' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.card },
  chipOn: { backgroundColor: COLORS.activePillBg, borderColor: COLORS.activePillBorder },
  chipText: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary },
  chipTextOn: { color: COLORS.activePillText },
  btnGold: { backgroundColor: COLORS.gold, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, alignItems: 'center' },
  btnGoldText: { fontWeight: '800', color: COLORS.espresso },
  btnGhost: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, alignItems: 'center', backgroundColor: COLORS.card },
  btnGhostText: { fontWeight: '800', color: COLORS.textPrimary },
  btnDark: { backgroundColor: COLORS.espresso, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 11 },
  btnDarkText: { color: COLORS.gold, fontWeight: '800' },
  navBtn: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, width: 38, height: 38, alignItems: 'center', justifyContent: 'center' },
  navText: { fontSize: 18, fontWeight: '800', color: COLORS.textPrimary },
  dateBtn: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, paddingHorizontal: 12, height: 38, justifyContent: 'center', backgroundColor: COLORS.surfaceWarm },
  dateText: { fontWeight: '800', color: COLORS.textPrimary },
  catName: { fontSize: 15, fontWeight: '800', color: COLORS.textPrimary },
  catSub: { fontSize: 11, color: COLORS.textSecondary, marginTop: 2 },
  labelCell: { height: ROW_H, justifyContent: 'center', borderBottomWidth: 1, borderColor: COLORS.divider, paddingRight: 4 },
  rowLabel: { fontSize: 12, fontWeight: '700', color: COLORS.textPrimary },
  planHead: { height: ROW_H, backgroundColor: COLORS.blueSoft, borderBottomWidth: 1, borderColor: COLORS.divider, justifyContent: 'center' },
  planCode: { fontSize: 12, fontWeight: '900', color: COLORS.textPrimary, paddingLeft: 4 },
  planName: { fontSize: 9, color: COLORS.blue, paddingLeft: 4 },
  dateCell: { width: COL_W, height: 46, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 1, borderColor: COLORS.divider },
  wd: { fontSize: 9, fontWeight: '700', color: COLORS.textMuted },
  dn: { fontSize: 14, fontWeight: '900', color: COLORS.textPrimary },
  cell: { width: COL_W, height: ROW_H, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 1, borderColor: COLORS.divider },
  cellText: { fontSize: 12 },
  setText: { fontWeight: '900', color: COLORS.textPrimary },
  greyText: { color: COLORS.textMuted },
  openText: { fontSize: 10, color: COLORS.textMuted, fontWeight: '700' },
  stopPill: { backgroundColor: COLORS.rose, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 3 },
  stopText: { color: '#fff', fontSize: 10, fontWeight: '900' },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: COLORS.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 18 },
  sheetTitle: { fontSize: 17, fontWeight: '800', color: COLORS.textPrimary },
  input: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, marginTop: 10, fontSize: 15, color: COLORS.textPrimary, backgroundColor: COLORS.card },
  box: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: 10, marginTop: 12, gap: 8 },
  fieldRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tickRow: { flexDirection: 'row', alignItems: 'center', gap: 8, width: 120 },
  tick: { width: 20, height: 20, borderRadius: 5, borderWidth: 1.5, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center' },
  tickOn: { backgroundColor: COLORS.blue, borderColor: COLORS.blue },
  tickMark: { color: '#fff', fontSize: 12, fontWeight: '900' },
  error: { color: COLORS.rose, fontWeight: '700', marginTop: 10 },
  planRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderBottomWidth: 1, borderColor: COLORS.divider, gap: 10 },
  planRowCode: { width: 48, fontWeight: '900', color: COLORS.textPrimary },
  planRowName: { flex: 1, color: COLORS.textSecondary },
  builtIn: { fontSize: 10, color: COLORS.textMuted },
});
