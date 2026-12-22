import React, { useMemo, useState } from 'react';
import {
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { MessageCircle, Phone, Plus, X } from 'lucide-react-native';
import { COLORS } from '../theme/colors';
import { Booking, GuestCheckIn } from '../types/pms';
import { DateFilterBar, QuickDateFilter, matchesQuickDateFilter, normalizeFilterDate } from './DateFilterBar';
import { getTodayIst } from '../utils/reportingDates';
import { openWhatsAppSafe } from '../utils/iosPlatformHelpers';

export type BoardTab = 'arrivals' | 'inhouse' | 'departures' | 'dues' | 'checkedout';
export type BoardKind = 'arrival' | 'inhouse' | 'checkedout';

export interface BoardBill {
  total: number;
  paid: number;
  balance: number;
  room: number;
  food: number;
  laundry: number;
  water: number;
  other: number;
  discount: number;
  gst: number;
  gstLabel: string;
}

export interface BoardItem {
  key: string;
  kind: BoardKind;
  booking: Booking;
  checkin?: GuestCheckIn;
  invoiceId?: string;
  invoiceNumber?: string;
  /** Date the guest checked out (checked-out stays). */
  checkedOutOn?: string;
  bill: BoardBill;
  payments: Array<{ amount: number; method: string; date: string; note?: string }>;
  hasFoodBill: boolean;
  canUndo?: boolean;
}

export interface BoardActions {
  onCheckIn: (b: Booking) => void;
  onEditReservation: (b: Booking) => void;
  onCancelReservation: (b: Booking) => void;
  onSettle: (item: BoardItem) => void;
  onCheckout: (b: Booking) => void;
  onEditStay: (b: Booking) => void;
  onPrintGrc: (item: BoardItem) => void;
  onExtend: (b: Booking) => void;
  onLateCheckOut?: (b: Booking) => void;
  onTransfer: (b: Booking) => void;
  onWater: (b: Booking) => void;
  onEditCheckout: (item: BoardItem) => void;
  onFoodBill: (item: BoardItem) => void;
  onUndoCheckout: (item: BoardItem) => void;
  onNew: () => void;
}

const money = (n: number) => {
  const v = Math.round(Number(n || 0) * 100) / 100;
  return `₹${v.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(v) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayMon = (raw?: string) => {
  const d = normalizeFilterDate(raw);
  const m = d.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return { day: '--', mon: '' };
  return { day: m[3], mon: MONTHS[Number(m[2]) - 1] || '' };
};

const initials = (name?: string) =>
  String(name || 'G')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || 'G';

const pax = (b: Booking) => {
  const a = Number((b as any).adults || (b as any).numberOfGuests || 0);
  const c = Number((b as any).children || 0);
  if (!a && !c) return '';
  return `${a || 1} Adult${(a || 1) > 1 ? 's' : ''}${c ? ` + ${c} Child` : ''}`;
};

const TABS: Array<{ id: BoardTab; label: string }> = [
  { id: 'arrivals', label: 'Arrivals' },
  { id: 'inhouse', label: 'In-house' },
  { id: 'departures', label: 'Departures' },
  { id: 'dues', label: 'Dues' },
  { id: 'checkedout', label: 'Checked-out' },
];

/** Filters one tab of the board. Departures "Today" also keeps overdue stays. */
export function boardItemsFor(
  tab: BoardTab,
  items: BoardItem[],
  filter: QuickDateFilter,
  from: string,
  to: string,
  query: string
): BoardItem[] {
  const today = getTodayIst();
  const q = query.trim().toLowerCase();
  return items
    .filter((it) => {
      const b = it.booking;
      if (tab === 'arrivals') {
        if (it.kind !== 'arrival') return false;
        const ci = normalizeFilterDate(b.checkInDate);
        if (filter === 'today') return Boolean(ci) && ci <= today;
        return matchesQuickDateFilter(b.checkInDate, filter, from, to);
      }
      if (tab === 'inhouse') return it.kind === 'inhouse';
      if (tab === 'departures') {
        if (it.kind !== 'inhouse') return false;
        const co = normalizeFilterDate(b.checkOutDate);
        if (filter === 'today') return Boolean(co) && co <= today;
        return matchesQuickDateFilter(b.checkOutDate, filter, from, to);
      }
      if (tab === 'dues') {
        if (it.kind === 'arrival' || it.bill.balance <= 0) return false;
        if (filter === 'today') return true;
        return matchesQuickDateFilter(it.checkedOutOn || b.checkOutDate, filter, from, to);
      }
      if (it.kind !== 'checkedout') return false;
      return matchesQuickDateFilter(it.checkedOutOn || b.checkOutDate, filter, from, to);
    })
    .filter((it) => {
      if (!q) return true;
      const b = it.booking;
      return `${b.guestName} ${b.roomNumber} ${b.mobile || ''} ${b.id} ${it.invoiceNumber || ''}`
        .toLowerCase()
        .includes(q);
    })
    .sort((a, b) => {
      const key = (it: BoardItem) =>
        tab === 'arrivals'
          ? String(it.booking.checkInDate || '')
          : tab === 'departures'
          ? String(it.booking.checkOutDate || '')
          : tab === 'inhouse'
          ? String(it.booking.roomNumber || '').padStart(6, '0')
          : String(it.checkedOutOn || it.booking.checkOutDate || '');
      const r = key(a).localeCompare(key(b));
      return tab === 'checkedout' || tab === 'dues' ? -r : r;
    });
}

interface GuestBoardProps {
  items: BoardItem[];
  actions: BoardActions;
  initialTab?: BoardTab;
  tabNonce?: number;
}

export const GuestBoard: React.FC<GuestBoardProps> = ({ items, actions, initialTab, tabNonce }) => {
  const [tab, setTab] = useState<BoardTab>(initialTab || 'arrivals');
  const [filter, setFilter] = useState<QuickDateFilter>('today');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [query, setQuery] = useState('');
  const [detail, setDetail] = useState<BoardItem | null>(null);

  React.useEffect(() => {
    if (initialTab) setTab(initialTab);
  }, [initialTab, tabNonce]);

  const counts = useMemo(() => {
    const out: Record<BoardTab, number> = { arrivals: 0, inhouse: 0, departures: 0, dues: 0, checkedout: 0 };
    TABS.forEach((t) => {
      out[t.id] = boardItemsFor(t.id, items, filter, from, to, query).length;
    });
    return out;
  }, [items, filter, from, to, query]);

  const list = useMemo(
    () => boardItemsFor(tab, items, filter, from, to, query),
    [tab, items, filter, from, to, query]
  );

  // Keep the open detail in sync with fresh data after an action.
  const liveDetail = detail ? items.find((i) => i.key === detail.key) || detail : null;

  const afterClose = (fn: () => void) => {
    setDetail(null);
    setTimeout(fn, 320);
  };

  const dateNote =
    tab === 'inhouse'
      ? 'All guests staying right now'
      : tab === 'arrivals' && filter === 'today'
      ? 'Arriving today + late arrivals not checked in yet'
      : tab === 'departures' && filter === 'today'
      ? 'Due out today + overdue'
      : tab === 'dues' && filter === 'today'
      ? 'Every unpaid bill (in-house and checked-out)'
      : '';

  return (
    <View style={{ flex: 1 }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0, flexShrink: 0 }}
        contentContainerStyle={styles.tabsRow}
      >
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <TouchableOpacity
              key={t.id}
              onPress={() => setTab(t.id)}
              style={[styles.tab, active && styles.tabActive]}
              activeOpacity={0.85}
            >
              <Text style={[styles.tabText, active && styles.tabTextActive]}>{t.label}</Text>
              <View style={[styles.tabCount, active && styles.tabCountActive]}>
                <Text style={[styles.tabCountText, active && { color: COLORS.espresso }]}>
                  {counts[t.id]}
                </Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {tab !== 'inhouse' ? (
        <DateFilterBar
          activeFilter={filter}
          onChangeFilter={setFilter}
          fromDate={from}
          toDate={to}
          onChangeFromDate={setFrom}
          onChangeToDate={setTo}
          searchQuery={query}
          onChangeSearch={setQuery}
          showForward={tab === 'arrivals' || tab === 'departures'}
          searchPlaceholder="Search guest, mobile, room..."
        />
      ) : (
        <DateFilterBar
          activeFilter="all"
          onChangeFilter={() => {}}
          searchQuery={query}
          onChangeSearch={setQuery}
          searchOnly
          searchPlaceholder="Search guest, mobile, room..."
        />
      )}
      {dateNote ? <Text style={styles.note}>{dateNote}</Text> : null}

      <ScrollView contentContainerStyle={styles.list}>
        {list.length === 0 ? (
          <View style={styles.empty}>
            <Text style={styles.emptyTitle}>No guests here</Text>
            <Text style={styles.emptySub}>
              {tab === 'arrivals'
                ? 'No arrivals for this date. Try Tomorrow or Next 7 days.'
                : 'Try another date or tab.'}
            </Text>
          </View>
        ) : (
          list.map((it) => (
            <GuestCard
              key={it.key}
              item={it}
              tab={tab}
              onOpen={() => setDetail(it)}
              actions={actions}
            />
          ))
        )}
        <View style={{ height: 90 }} />
      </ScrollView>

      <TouchableOpacity style={styles.fab} onPress={actions.onNew} activeOpacity={0.85}>
        <Plus size={20} color={COLORS.espresso} />
        <Text style={styles.fabText}>New booking</Text>
      </TouchableOpacity>

      <StayDetailSheet
        item={liveDetail}
        onClose={() => setDetail(null)}
        actions={actions}
        afterClose={afterClose}
      />
    </View>
  );
};

const statusOf = (it: BoardItem) => {
  const today = getTodayIst();
  const b = it.booking;
  if (it.kind === 'arrival') {
    const st = String(b.status || 'Confirmed');
    const pending = /pending/i.test(st);
    return {
      label: pending ? 'Pending' : normalizeFilterDate(b.checkInDate) < today ? 'Late arrival' : 'Confirmed',
      fg: pending ? COLORS.amber : normalizeFilterDate(b.checkInDate) < today ? COLORS.rose : COLORS.emerald,
      bg: pending ? COLORS.amberSoft : normalizeFilterDate(b.checkInDate) < today ? COLORS.roseSoft : COLORS.emeraldSoft,
    };
  }
  if (it.kind === 'inhouse') {
    const co = normalizeFilterDate(b.checkOutDate);
    if (co && co < today) return { label: 'Overdue', fg: COLORS.rose, bg: COLORS.roseSoft };
    if (co === today) return { label: 'Due out today', fg: COLORS.amber, bg: COLORS.amberSoft };
    return { label: 'In-house', fg: COLORS.blue, bg: COLORS.blueSoft };
  }
  if (it.bill.balance > 0) return { label: 'Payment due', fg: COLORS.rose, bg: COLORS.roseSoft };
  return { label: 'Checked out', fg: COLORS.neutral, bg: COLORS.neutralSoft };
};

const callGuest = (mobile?: string) => {
  const m = String(mobile || '').replace(/\D/g, '').slice(-10);
  if (m.length === 10) void Linking.openURL(`tel:${m}`);
};
const whatsAppGuest = (mobile?: string, name?: string) => {
  const m = String(mobile || '').replace(/\D/g, '').slice(-10);
  if (m.length === 10) void openWhatsAppSafe(`91${m}`, `Namaste ${name || ''},`.replace(' ,', ','));
};

const GuestCard: React.FC<{
  item: BoardItem;
  tab: BoardTab;
  onOpen: () => void;
  actions: BoardActions;
}> = ({ item, tab, onOpen, actions }) => {
  const b = item.booking;
  const inD = dayMon(b.checkInDate);
  const outD = dayMon(b.checkOutDate);
  const st = statusOf(item);
  const hasMobile = String(b.mobile || '').replace(/\D/g, '').length >= 10;

  let primary: { label: string; onPress: () => void; tone: 'green' | 'gold' | 'dark' } | null = null;
  if (item.kind === 'arrival') primary = { label: 'Check-in', onPress: () => actions.onCheckIn(b), tone: 'green' };
  else if (item.kind === 'inhouse') {
    primary =
      tab === 'departures' || item.bill.balance <= 0
        ? { label: 'Check-out', onPress: () => actions.onCheckout(b), tone: 'dark' }
        : { label: 'Settle', onPress: () => actions.onSettle(item), tone: 'gold' };
  } else if (item.bill.balance > 0) primary = { label: 'Settle', onPress: () => actions.onSettle(item), tone: 'gold' };

  return (
    <Pressable onPress={onOpen} style={({ pressed }) => [styles.card, pressed && { opacity: 0.9 }]}>
      <View style={styles.dateCol}>
        <Text style={styles.dateDay}>{inD.day}</Text>
        <Text style={styles.dateMon}>{inD.mon}</Text>
        <View style={styles.dateLine} />
        <Text style={styles.dateDay}>{outD.day}</Text>
        <Text style={styles.dateMon}>{outD.mon}</Text>
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <View style={styles.rowBetween}>
          <Text style={styles.name} numberOfLines={1}>
            {b.guestName || b.customerName || 'Guest'}
          </Text>
          <View style={[styles.pill, { backgroundColor: st.bg }]}>
            <Text style={[styles.pillText, { color: st.fg }]}>{st.label}</Text>
          </View>
        </View>
        <Text style={styles.sub} numberOfLines={1}>
          {b.roomNumber ? `Room ${b.roomNumber}` : 'Room not assigned'}
          {pax(b) ? ` · ${pax(b)}` : ''}
          {b.bookingSource ? ` · ${b.bookingSource}` : ''}
        </Text>
        <View style={styles.rowBetween}>
          <Text style={styles.amount}>
            Total {money(item.bill.total)}
            {'  '}
            <Text style={{ color: item.bill.balance > 0 ? COLORS.rose : COLORS.emerald }}>
              {item.bill.balance > 0 ? `Bal ${money(item.bill.balance)}` : 'Paid'}
            </Text>
          </Text>
        </View>
        <View style={[styles.rowBetween, { marginTop: 4 }]}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {hasMobile ? (
              <>
                <TouchableOpacity style={styles.iconBtn} onPress={() => callGuest(b.mobile)}>
                  <Phone size={14} color={COLORS.espresso} />
                </TouchableOpacity>
                <TouchableOpacity style={styles.iconBtn} onPress={() => whatsAppGuest(b.mobile, b.guestName)}>
                  <MessageCircle size={14} color={COLORS.emerald} />
                </TouchableOpacity>
              </>
            ) : null}
          </View>
          {primary ? (
            <TouchableOpacity
              onPress={primary.onPress}
              style={[
                styles.primaryBtn,
                primary.tone === 'green' && { backgroundColor: COLORS.emerald },
                primary.tone === 'gold' && { backgroundColor: COLORS.gold },
                primary.tone === 'dark' && { backgroundColor: COLORS.espresso },
              ]}
            >
              <Text
                style={[
                  styles.primaryBtnText,
                  primary.tone === 'gold' && { color: COLORS.espresso },
                ]}
              >
                {primary.label}
              </Text>
            </TouchableOpacity>
          ) : (
            <Text style={styles.openHint}>Details ›</Text>
          )}
        </View>
      </View>
    </Pressable>
  );
};

type DetailTab = 'overview' | 'guest' | 'charges' | 'payments';

const StayDetailSheet: React.FC<{
  item: BoardItem | null;
  onClose: () => void;
  actions: BoardActions;
  afterClose: (fn: () => void) => void;
}> = ({ item, onClose, actions, afterClose }) => {
  const [dtab, setDtab] = useState<DetailTab>('overview');
  React.useEffect(() => {
    if (item) setDtab('overview');
  }, [item?.key]);
  if (!item) return null;
  const b = item.booking;
  const st = statusOf(item);
  const chk = item.checkin as any;
  const row = (label: string, value?: string | number | null) =>
    value === undefined || value === null || value === '' ? null : (
      <View style={styles.kvRow} key={label}>
        <Text style={styles.kvLabel}>{label}</Text>
        <Text style={styles.kvValue}>{String(value)}</Text>
      </View>
    );

  const buttons: Array<{ label: string; onPress: () => void; tone?: 'green' | 'gold' | 'dark' | 'rose' }> = [];
  if (item.kind === 'arrival') {
    buttons.push({ label: 'Check-in', tone: 'green', onPress: () => afterClose(() => actions.onCheckIn(b)) });
    buttons.push({ label: 'Edit', onPress: () => afterClose(() => actions.onEditReservation(b)) });
    buttons.push({ label: 'Print GRC', onPress: () => afterClose(() => actions.onPrintGrc(item)) });
    buttons.push({ label: 'Cancel / No-show', tone: 'rose', onPress: () => afterClose(() => actions.onCancelReservation(b)) });
  } else if (item.kind === 'inhouse') {
    if (item.bill.balance > 0) buttons.push({ label: 'Settle', tone: 'gold', onPress: () => afterClose(() => actions.onSettle(item)) });
    buttons.push({ label: 'Check-out', tone: 'dark', onPress: () => afterClose(() => actions.onCheckout(b)) });
    buttons.push({ label: 'Edit stay', onPress: () => afterClose(() => actions.onEditStay(b)) });
    buttons.push({ label: 'Continue / Extend', onPress: () => afterClose(() => actions.onExtend(b)) });
    if (actions.onLateCheckOut) buttons.push({ label: 'Late check-out', onPress: () => afterClose(() => actions.onLateCheckOut!(b)) });
    buttons.push({ label: 'Transfer room', onPress: () => afterClose(() => actions.onTransfer(b)) });
    buttons.push({ label: 'Water', onPress: () => afterClose(() => actions.onWater(b)) });
    buttons.push({ label: 'Print GRC', onPress: () => afterClose(() => actions.onPrintGrc(item)) });
  } else {
    if (item.bill.balance > 0) buttons.push({ label: 'Settle', tone: 'gold', onPress: () => afterClose(() => actions.onSettle(item)) });
    buttons.push({ label: 'Edit check-out', onPress: () => afterClose(() => actions.onEditCheckout(item)) });
    if (item.hasFoodBill) buttons.push({ label: 'Food bill', onPress: () => afterClose(() => actions.onFoodBill(item)) });
    if (item.canUndo) buttons.push({ label: 'Undo checkout', tone: 'rose', onPress: () => afterClose(() => actions.onUndoCheckout(item)) });
  }

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.sheetHead}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{initials(b.guestName)}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.sheetName} numberOfLines={1}>
                {b.guestName || 'Guest'}
              </Text>
              <Text style={styles.sub}>
                {b.mobile || 'No mobile'} · {b.roomNumber ? `Room ${b.roomNumber}` : 'No room'}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <X size={18} color={COLORS.espresso} />
            </TouchableOpacity>
          </View>
          <View style={[styles.pill, { backgroundColor: st.bg, alignSelf: 'flex-start', marginHorizontal: 16 }]}>
            <Text style={[styles.pillText, { color: st.fg }]}>{st.label}</Text>
          </View>

          <View style={styles.dtabs}>
            {(['overview', 'guest', 'charges', 'payments'] as DetailTab[]).map((t) => (
              <TouchableOpacity key={t} onPress={() => setDtab(t)} style={[styles.dtab, dtab === t && styles.dtabActive]}>
                <Text style={[styles.dtabText, dtab === t && styles.dtabTextActive]}>
                  {t === 'overview' ? 'Overview' : t === 'guest' ? 'Guest' : t === 'charges' ? 'Charges' : 'Payments'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          <ScrollView style={{ maxHeight: 360 }} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 12 }}>
            {dtab === 'overview' ? (
              <>
                {row('Booking ID', b.id)}
                {row('GRC / Invoice', chk?.grcNumber || item.invoiceNumber)}
                {row('Check-in', `${b.checkInDate || '-'}${(b as any).arrivalTime ? ` ${(b as any).arrivalTime}` : ''}`)}
                {row('Check-out', `${b.checkOutDate || '-'}${(b as any).departureTime ? ` ${(b as any).departureTime}` : ''}`)}
                {row('Checked out on', item.checkedOutOn)}
                {row('Nights', (b as any).nights)}
                {row('Guests', pax(b))}
                {row('Booking type', (b as any).bookingCategory || (b as any).bookingType)}
                {row('Source', b.bookingSource)}
                {row('Payment mode', b.paymentMethod)}
                <View style={styles.totalBox}>
                  {row('Total', money(item.bill.total))}
                  {row('Paid', money(item.bill.paid))}
                  <View style={styles.kvRow}>
                    <Text style={[styles.kvLabel, { fontWeight: '800' }]}>Balance</Text>
                    <Text style={[styles.kvValue, { color: item.bill.balance > 0 ? COLORS.rose : COLORS.emerald, fontWeight: '900' }]}>
                      {money(item.bill.balance)}
                    </Text>
                  </View>
                </View>
              </>
            ) : null}
            {dtab === 'guest' ? (
              <>
                {row('Name', b.guestName)}
                {row('Mobile', b.mobile)}
                {row('Email', b.email)}
                {row('Address', b.address)}
                {row('ID type', b.idType || chk?.idType)}
                {row('ID number', b.idNumber || b.aadhaarNumber || chk?.idNumber)}
                {row('Company', b.companyName)}
                {row('GSTIN', b.gstNumber)}
                {row('Nationality', chk?.nationality)}
              </>
            ) : null}
            {dtab === 'charges' ? (
              <>
                {row('Room charges', money(item.bill.room))}
                {item.bill.food ? row('Food (POS)', money(item.bill.food)) : null}
                {item.bill.laundry ? row('Laundry', money(item.bill.laundry)) : null}
                {item.bill.water ? row('Water', money(item.bill.water)) : null}
                {item.bill.other ? row('Other / extras', money(item.bill.other)) : null}
                {item.bill.discount ? row('Discount', `- ${money(item.bill.discount)}`) : null}
                {row(item.bill.gstLabel || 'GST', money(item.bill.gst))}
                <View style={styles.totalBox}>{row('Bill total', money(item.bill.total))}</View>
              </>
            ) : null}
            {dtab === 'payments' ? (
              item.payments.length === 0 ? (
                <Text style={styles.emptySub}>No payments recorded yet.</Text>
              ) : (
                item.payments.map((p, i) => (
                  <View key={`${p.date}-${i}`} style={styles.kvRow}>
                    <Text style={styles.kvLabel}>
                      {p.method || 'Payment'}
                      {p.date ? ` · ${String(p.date).slice(0, 10)}` : ''}
                      {p.note ? ` · ${p.note}` : ''}
                    </Text>
                    <Text style={[styles.kvValue, { color: COLORS.emerald }]}>{money(p.amount)}</Text>
                  </View>
                ))
              )
            ) : null}
          </ScrollView>

          <View style={styles.actionBar}>
            {buttons.map((bt) => (
              <TouchableOpacity
                key={bt.label}
                onPress={bt.onPress}
                style={[
                  styles.actBtn,
                  bt.tone === 'green' && { backgroundColor: COLORS.emerald, borderColor: COLORS.emerald },
                  bt.tone === 'gold' && { backgroundColor: COLORS.gold, borderColor: COLORS.gold },
                  bt.tone === 'dark' && { backgroundColor: COLORS.espresso, borderColor: COLORS.espresso },
                  bt.tone === 'rose' && { backgroundColor: COLORS.roseSoft, borderColor: COLORS.roseBorder },
                ]}
              >
                <Text
                  style={[
                    styles.actBtnText,
                    (bt.tone === 'green' || bt.tone === 'dark') && { color: '#FFFFFF' },
                    bt.tone === 'rose' && { color: COLORS.rose },
                  ]}
                >
                  {bt.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  tabsRow: { paddingHorizontal: 16, paddingTop: 10, gap: 8, flexDirection: 'row' },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 36,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.card,
  },
  tabActive: { backgroundColor: COLORS.espresso, borderColor: COLORS.espresso },
  tabText: { fontSize: 12.5, fontWeight: '700', color: COLORS.textSecondary },
  tabTextActive: { color: '#FFFFFF' },
  tabCount: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: COLORS.cream, alignItems: 'center', justifyContent: 'center' },
  tabCountActive: { backgroundColor: COLORS.gold },
  tabCountText: { fontSize: 11, fontWeight: '800', color: COLORS.textSecondary },
  note: { fontSize: 11, color: COLORS.textMuted, paddingHorizontal: 16, marginTop: -2 },
  list: { padding: 16, paddingTop: 8, gap: 10 },
  empty: { alignItems: 'center', paddingVertical: 40, gap: 4 },
  emptyTitle: { fontSize: 14, fontWeight: '800', color: COLORS.textPrimary },
  emptySub: { fontSize: 12, color: COLORS.textSecondary, textAlign: 'center' },
  card: {
    flexDirection: 'row',
    gap: 12,
    padding: 12,
    borderRadius: 16,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  dateCol: {
    width: 50,
    borderRadius: 12,
    backgroundColor: COLORS.cream,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
  },
  dateDay: { fontSize: 16, fontWeight: '900', color: COLORS.espresso, lineHeight: 18 },
  dateMon: { fontSize: 10, fontWeight: '700', color: COLORS.goldDark },
  dateLine: { width: 1.5, height: 10, backgroundColor: COLORS.goldBorder, marginVertical: 3 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  name: { flex: 1, fontSize: 14.5, fontWeight: '800', color: COLORS.textPrimary },
  sub: { fontSize: 11.5, color: COLORS.textSecondary },
  amount: { fontSize: 12, fontWeight: '700', color: COLORS.textPrimary },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  pillText: { fontSize: 10.5, fontWeight: '800' },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: COLORS.surface,
  },
  primaryBtn: { paddingHorizontal: 16, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  primaryBtnText: { fontSize: 12.5, fontWeight: '800', color: '#FFFFFF' },
  openHint: { fontSize: 12, fontWeight: '700', color: COLORS.goldDark },
  fab: {
    position: 'absolute',
    right: 16,
    bottom: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 48,
    paddingHorizontal: 18,
    borderRadius: 24,
    backgroundColor: COLORS.gold,
    elevation: 6,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  fabText: { fontSize: 13.5, fontWeight: '800', color: COLORS.espresso },
  backdrop: { flex: 1, backgroundColor: 'rgba(20,14,8,0.45)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: COLORS.bg, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingTop: 14, paddingBottom: 18, gap: 10 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: COLORS.cream, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 15, fontWeight: '900', color: COLORS.goldDark },
  sheetName: { fontSize: 17, fontWeight: '900', color: COLORS.textPrimary },
  closeBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.border },
  dtabs: { flexDirection: 'row', marginHorizontal: 16, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  dtab: { flex: 1, alignItems: 'center', paddingVertical: 9, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  dtabActive: { borderBottomColor: COLORS.gold },
  dtabText: { fontSize: 12.5, fontWeight: '700', color: COLORS.textSecondary },
  dtabTextActive: { color: COLORS.espresso, fontWeight: '900' },
  kvRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: COLORS.borderLight },
  kvLabel: { flex: 1, fontSize: 12.5, color: COLORS.textSecondary },
  kvValue: { flexShrink: 1, fontSize: 12.5, fontWeight: '700', color: COLORS.textPrimary, textAlign: 'right' },
  totalBox: { marginTop: 8, padding: 10, borderRadius: 12, backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.border },
  actionBar: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingTop: 6, borderTopWidth: 1, borderTopColor: COLORS.border },
  actBtn: { paddingHorizontal: 14, height: 38, borderRadius: 11, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.card, alignItems: 'center', justifyContent: 'center' },
  actBtnText: { fontSize: 12.5, fontWeight: '800', color: COLORS.espresso },
});
