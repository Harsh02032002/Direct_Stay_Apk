import React, { useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { usePms } from '../context/PmsContext';
import { COLORS } from '../theme/colors';
import { toast } from '../utils/toast';
import {
  IN_HOUSE_STAGES,
  LAUNDRY_MODE_LABEL,
  LINEN_LOCATIONS,
  LINEN_LOCATION_LABEL,
  LinenLaundryType,
  LinenLocation,
  isLinenBatch,
  isLinenTracked,
  laundryModeOf,
  laundryTypesAllowed,
  linenBatchPending,
  linenItemPending,
  linenStockOf,
  unassignedInRooms,
} from '../utils/linenStock';

/**
 * Hotel linen (bedsheets, towels...) by location, same as /admin → Housekeeping → Laundry → Linen Stock.
 * Every change goes to the server (/api/laundry/linen/*), which keeps the counts.
 */

type Tab = 'stock' | 'rooms' | 'send' | 'batches';
const MANAGERS = new Set(['SuperAdmin', 'Owner', 'Admin', 'Manager']);
const PAYERS = new Set(['SuperAdmin', 'Owner', 'Admin', 'Manager', 'Accountant']);
const PAY_METHODS = ['Cash', 'UPI', 'Bank Transfer', 'Card'];
const inr = (n: number) => `₹${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-IN')}`;
const toInt = (v: string) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const itemsFrom = (qty: Record<string, string>) =>
  Object.entries(qty)
    .map(([productId, v]) => ({ productId, qty: toInt(v) }))
    .filter((i) => i.qty > 0);

const Chip: React.FC<{ label: string; active: boolean; onPress: () => void }> = ({ label, active, onPress }) => (
  <TouchableOpacity onPress={onPress} style={[s.chip, active && s.chipOn]}>
    <Text style={[s.chipText, active && s.chipTextOn]}>{label}</Text>
  </TouchableOpacity>
);

export const LinenLaundryDesk: React.FC = () => {
  const { state, session, hotelProfile, runLinenAction, payLaundryExpense } = usePms();
  const role = String(session?.rawRole || session?.role || '');
  const isManager = MANAGERS.has(role);
  const canPay = PAYERS.has(role);
  const mode = laundryModeOf(hotelProfile as any);
  const allowed = laundryTypesAllowed(mode);
  const [tab, setTab] = useState<Tab>('stock');
  const [busy, setBusy] = useState(false);

  const linen = useMemo(() => (state.inventoryProducts as any[]).filter(isLinenTracked), [state.inventoryProducts]);
  const others = useMemo(() => (state.inventoryProducts as any[]).filter((p) => !isLinenTracked(p)), [state.inventoryProducts]);
  const batches = useMemo(
    () =>
      (state.laundryOrders as any[])
        .filter(isLinenBatch)
        .sort((a, b) => String(b.createdAt || b.date).localeCompare(String(a.createdAt || a.date))),
    [state.laundryOrders]
  );
  const openCount = batches.filter((b) => linenBatchPending(b) > 0).length;

  const run = async (action: string, body: Record<string, any>, okMsg: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      const res = await runLinenAction(action, body);
      if (!res.ok) {
        Alert.alert('Not saved', res.error || 'Could not save the laundry change.');
        return false;
      }
      toast.success(okMsg);
      return true;
    } finally {
      setBusy(false);
    }
  };

  const totals = useMemo(() => {
    const t: Record<LinenLocation, number> = { clean: 0, inRooms: 0, dirty: 0, inHouseLaundry: 0, outsideLaundry: 0, damaged: 0, missing: 0 };
    for (const p of linen) {
      const st = linenStockOf(p);
      for (const l of LINEN_LOCATIONS) t[l] += st[l];
    }
    return t;
  }, [linen]);
  const shownLocations = LINEN_LOCATIONS.filter(
    (l) => (l !== 'inHouseLaundry' || allowed.includes('In-House')) && (l !== 'outsideLaundry' || allowed.includes('Outside'))
  );

  return (
    <View style={{ gap: 10 }}>
      <View style={s.card}>
        <Text style={s.cardTitle}>Hotel Linen Laundry</Text>
        <Text style={s.muted}>
          Laundry type: {LAUNDRY_MODE_LABEL[mode]}. Change it in /admin → Property Setup → Laundry Settings.
        </Text>
        <View style={s.totalsGrid}>
          {shownLocations.map((l) => (
            <View key={l} style={s.totalBox}>
              <Text style={s.totalLabel}>{LINEN_LOCATION_LABEL[l]}</Text>
              <Text style={s.totalValue}>{totals[l]}</Text>
            </View>
          ))}
        </View>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        <Chip label="Linen Stock" active={tab === 'stock'} onPress={() => setTab('stock')} />
        <Chip label="Rooms" active={tab === 'rooms'} onPress={() => setTab('rooms')} />
        <Chip label="Send to Laundry" active={tab === 'send'} onPress={() => setTab('send')} />
        <Chip label={`Batches (${openCount} open)`} active={tab === 'batches'} onPress={() => setTab('batches')} />
      </ScrollView>

      {tab === 'stock' && <StockTab linen={linen} others={others} isManager={isManager} busy={busy} run={run} />}
      {tab === 'rooms' && <RoomsTab linen={linen} rooms={state.rooms as any[]} busy={busy} run={run} />}
      {tab === 'send' && (
        <SendTab
          linen={linen}
          allowed={allowed}
          suppliers={(state.vendors as any[]) || []}
          staffNames={((state.staff as any[]) || []).filter((x) => x.status !== 'On Leave').map((x) => String(x.name || '')).filter(Boolean)}
          busy={busy}
          run={run}
          onSent={() => setTab('batches')}
        />
      )}
      {tab === 'batches' && (
        <BatchesTab
          batches={batches}
          expenses={(state.expenses as any[]) || []}
          canPay={canPay}
          busy={busy}
          setBusy={setBusy}
          run={run}
          pay={payLaundryExpense}
        />
      )}
    </View>
  );
};

type Run = (action: string, body: Record<string, any>, okMsg: string) => Promise<boolean>;

// ------------------------------------------------------------------ stock

const StockTab: React.FC<{ linen: any[]; others: any[]; isManager: boolean; busy: boolean; run: Run }> = ({ linen, others, isManager, busy, run }) => {
  const [setupId, setSetupId] = useState('');
  const [open, setOpen] = useState<Record<string, string>>({});
  const [fix, setFix] = useState<{ productId: string; kind: 'adjust' | 'writeoff'; from: LinenLocation; to: LinenLocation; qty: string; reason: string } | null>(null);
  const setupProduct = others.find((p) => p.id === setupId);

  return (
    <View style={{ gap: 10 }}>
      <View style={s.card}>
        <Text style={s.cardTitle}>Linen items</Text>
        {linen.length === 0 && <Text style={s.muted}>No linen item set up yet. {isManager ? 'Set one up below.' : 'Ask a manager to set one up.'}</Text>}
        {linen.map((p) => {
          const st = linenStockOf(p);
          return (
            <View key={p.id} style={s.rowCard}>
              <Text style={s.itemName}>
                {p.name} <Text style={s.muted}>· total {p.currentStock} {p.unit || 'pcs'}</Text>
              </Text>
              <Text style={s.small}>
                Clean {st.clean} · In rooms {st.inRooms} · Dirty {st.dirty} · In-house laundry {st.inHouseLaundry} · Outside {st.outsideLaundry} · Damaged{' '}
                {st.damaged} · Missing {st.missing}
              </Text>
              {isManager && (
                <View style={s.btnRow}>
                  <TouchableOpacity onPress={() => setFix({ productId: p.id, kind: 'adjust', from: 'damaged', to: 'clean', qty: '', reason: '' })}>
                    <Text style={s.link}>Correct</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => setFix({ productId: p.id, kind: 'writeoff', from: 'damaged', to: 'clean', qty: '', reason: '' })}>
                    <Text style={[s.link, { color: COLORS.rose }]}>Write off</Text>
                  </TouchableOpacity>
                </View>
              )}
              {fix && fix.productId === p.id && (
                <View style={s.formBox}>
                  <Text style={s.label}>{fix.kind === 'adjust' ? 'Move pieces from' : 'Write off from'}</Text>
                  <View style={s.wrap}>
                    {(fix.kind === 'adjust' ? (['clean', 'dirty', 'damaged', 'missing'] as LinenLocation[]) : (['damaged', 'missing'] as LinenLocation[])).map((l) => (
                      <Chip key={l} label={LINEN_LOCATION_LABEL[l]} active={fix.from === l} onPress={() => setFix({ ...fix, from: l })} />
                    ))}
                  </View>
                  {fix.kind === 'adjust' && (
                    <>
                      <Text style={s.label}>To</Text>
                      <View style={s.wrap}>
                        {(['clean', 'dirty', 'damaged', 'missing'] as LinenLocation[])
                          .filter((l) => l !== fix.from)
                          .map((l) => (
                            <Chip key={l} label={LINEN_LOCATION_LABEL[l]} active={fix.to === l} onPress={() => setFix({ ...fix, to: l })} />
                          ))}
                      </View>
                    </>
                  )}
                  <TextInput style={s.input} keyboardType="numeric" placeholder="Pieces" value={fix.qty} onChangeText={(v) => setFix({ ...fix, qty: v })} />
                  <TextInput style={s.input} placeholder="Reason (required)" value={fix.reason} onChangeText={(v) => setFix({ ...fix, reason: v })} />
                  <View style={s.btnRow}>
                    <TouchableOpacity
                      disabled={busy}
                      style={[s.primaryBtn, { flex: 1 }]}
                      onPress={async () => {
                        const body =
                          fix.kind === 'adjust'
                            ? { productId: fix.productId, from: fix.from, to: fix.to === fix.from ? 'clean' : fix.to, qty: toInt(fix.qty), reason: fix.reason }
                            : { productId: fix.productId, from: fix.from, qty: toInt(fix.qty), reason: fix.reason };
                        const ok = await run(fix.kind, body, fix.kind === 'adjust' ? 'Linen moved.' : 'Linen written off.');
                        if (ok) setFix(null);
                      }}
                    >
                      <Text style={s.primaryBtnText}>Save</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={[s.ghostBtn, { flex: 1 }]} onPress={() => setFix(null)}>
                      <Text style={s.ghostBtnText}>Cancel</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          );
        })}
      </View>

      {isManager && (
        <View style={s.card}>
          <Text style={s.cardTitle}>Set up a linen item</Text>
          <Text style={s.muted}>Choose an existing inventory item (e.g. Bedsheet), then count where the pieces are today.</Text>
          {others.length === 0 ? (
            <Text style={s.muted}>Add the item in Inventory first.</Text>
          ) : (
            <View style={s.wrap}>
              {others.map((p) => (
                <Chip
                  key={p.id}
                  label={`${p.name} (${p.currentStock})`}
                  active={setupId === p.id}
                  onPress={() => {
                    setSetupId(p.id);
                    setOpen({});
                  }}
                />
              ))}
            </View>
          )}
          {setupProduct && (
            <>
              {(['clean', 'inRooms', 'dirty', 'damaged'] as const).map((l) => (
                <View key={l} style={s.qtyRow}>
                  <Text style={[s.itemName, { flex: 1 }]}>{LINEN_LOCATION_LABEL[l]}</Text>
                  <TextInput
                    style={[s.input, s.qtyInput]}
                    keyboardType="numeric"
                    placeholder={l === 'clean' ? String(setupProduct.currentStock) : '0'}
                    value={open[l] ?? ''}
                    onChangeText={(v) => setOpen({ ...open, [l]: v })}
                  />
                </View>
              ))}
              <Text style={s.muted}>If Clean is left empty, the rest of the item's current stock is counted as Clean.</Text>
              <TouchableOpacity
                disabled={busy}
                style={s.primaryBtn}
                onPress={async () => {
                  const opening: Record<string, number> = {};
                  for (const [k, v] of Object.entries(open)) if (v !== '') opening[k] = Math.max(0, Math.floor(Number(v) || 0));
                  const ok = await run('setup', { productId: setupId, tracked: true, opening }, 'Linen tracking turned on.');
                  if (ok) {
                    setSetupId('');
                    setOpen({});
                  }
                }}
              >
                <Text style={s.primaryBtnText}>Turn on linen tracking</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      )}
    </View>
  );
};

// ------------------------------------------------------------------ rooms

const QtyRows: React.FC<{ linen: any[]; qty: Record<string, string>; setQty: (q: Record<string, string>) => void; max: (p: any) => number }> = ({
  linen,
  qty,
  setQty,
  max,
}) => (
  <View style={{ gap: 6 }}>
    {linen.map((p) => (
      <View key={p.id} style={s.qtyRow}>
        <Text style={[s.itemName, { flex: 1 }]}>
          {p.name} <Text style={s.muted}>(max {max(p)})</Text>
        </Text>
        <TextInput style={[s.input, s.qtyInput]} keyboardType="numeric" placeholder="0" value={qty[p.id] ?? ''} onChangeText={(v) => setQty({ ...qty, [p.id]: v })} />
      </View>
    ))}
  </View>
);

const RoomsTab: React.FC<{ linen: any[]; rooms: any[]; busy: boolean; run: Run }> = ({ linen, rooms, busy, run }) => {
  const [mode, setMode] = useState<'collect' | 'issue'>('collect');
  const [room, setRoom] = useState('');
  const [qty, setQty] = useState<Record<string, string>>({});
  if (!linen.length) return <View style={s.card}><Text style={s.muted}>Set up linen items first (Linen Stock tab).</Text></View>;
  const max = (p: any) => {
    const st = linenStockOf(p);
    return mode === 'issue' ? st.clean : (room ? st.byRoom[room] || 0 : 0) + unassignedInRooms(st);
  };
  return (
    <View style={s.card}>
      <View style={s.wrap}>
        <Chip label="Collect dirty linen" active={mode === 'collect'} onPress={() => setMode('collect')} />
        <Chip label="Place clean linen" active={mode === 'issue'} onPress={() => setMode('issue')} />
      </View>
      <Text style={s.label}>Room</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {rooms.map((r) => (
          <Chip key={String(r.id || r.number)} label={String(r.number)} active={room === String(r.number)} onPress={() => setRoom(String(r.number))} />
        ))}
      </ScrollView>
      <Text style={s.muted}>
        {mode === 'collect' ? 'Used linen from the room goes to Dirty Stock.' : 'Clean linen from Clean Stock is placed in the room.'}
      </Text>
      <QtyRows linen={linen} qty={qty} setQty={setQty} max={max} />
      <TouchableOpacity
        disabled={busy}
        style={s.primaryBtn}
        onPress={async () => {
          if (!room) return Alert.alert('Choose the room');
          const items = itemsFrom(qty);
          if (!items.length) return Alert.alert('Enter how many pieces');
          const ok = await run(mode, { roomNumber: room, items }, mode === 'collect' ? `Room ${room}: dirty linen collected.` : `Room ${room}: clean linen placed.`);
          if (ok) setQty({});
        }}
      >
        <Text style={s.primaryBtnText}>{mode === 'collect' ? 'Save collection' : 'Save placement'}</Text>
      </TouchableOpacity>
    </View>
  );
};

// ------------------------------------------------------------------ send

const SendTab: React.FC<{
  linen: any[];
  allowed: LinenLaundryType[];
  suppliers: any[];
  staffNames: string[];
  busy: boolean;
  run: Run;
  onSent: () => void;
}> = ({ linen, allowed, suppliers, staffNames, busy, run, onSent }) => {
  const [type, setType] = useState<LinenLaundryType>(allowed[0]);
  const [vendorId, setVendorId] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [staffName, setStaffName] = useState('');
  const [qty, setQty] = useState<Record<string, string>>({});
  const [rate, setRate] = useState<Record<string, string>>({});
  const [notes, setNotes] = useState('');
  if (!linen.length) return <View style={s.card}><Text style={s.muted}>Set up linen items first (Linen Stock tab).</Text></View>;
  const estimate = linen.reduce((sum, p) => sum + toInt(qty[p.id] || '') * (Number(rate[p.id]) || 0), 0);
  return (
    <View style={s.card}>
      {allowed.length > 1 && (
        <View style={s.wrap}>
          {allowed.map((t) => (
            <Chip key={t} label={t === 'In-House' ? 'In-House Laundry' : 'Outside Laundry'} active={type === t} onPress={() => setType(t)} />
          ))}
        </View>
      )}
      {type === 'Outside' ? (
        <>
          <Text style={s.label}>Vendor</Text>
          <View style={s.wrap}>
            {suppliers.map((v) => (
              <Chip key={v.id} label={String(v.name || v.vendorName || v.id)} active={vendorId === v.id} onPress={() => setVendorId(vendorId === v.id ? '' : v.id)} />
            ))}
          </View>
          {!vendorId && <TextInput style={s.input} placeholder="Vendor name, e.g. City Dhobi Ghat" value={vendorName} onChangeText={setVendorName} />}
        </>
      ) : (
        <>
          <Text style={s.label}>Staff who will wash</Text>
          {staffNames.length > 0 && (
            <View style={s.wrap}>
              {staffNames.slice(0, 12).map((n) => (
                <Chip key={n} label={n} active={staffName === n} onPress={() => setStaffName(n)} />
              ))}
            </View>
          )}
          <TextInput style={s.input} placeholder="Choose above or type a name" value={staffName} onChangeText={setStaffName} />
        </>
      )}
      <Text style={s.label}>Items from Dirty Stock</Text>
      {linen.map((p) => (
        <View key={p.id} style={s.qtyRow}>
          <Text style={[s.itemName, { flex: 1 }]}>
            {p.name} <Text style={s.muted}>(dirty {linenStockOf(p).dirty})</Text>
          </Text>
          <TextInput style={[s.input, s.qtyInput]} keyboardType="numeric" placeholder="Send" value={qty[p.id] ?? ''} onChangeText={(v) => setQty({ ...qty, [p.id]: v })} />
          {type === 'Outside' && (
            <TextInput style={[s.input, s.qtyInput]} keyboardType="numeric" placeholder="₹/pc" value={rate[p.id] ?? ''} onChangeText={(v) => setRate({ ...rate, [p.id]: v })} />
          )}
        </View>
      ))}
      <TextInput style={s.input} placeholder="Notes, e.g. 2 bedsheets have stains" value={notes} onChangeText={setNotes} />
      {type === 'Outside' && estimate > 0 && <Text style={s.muted}>Estimated bill: {inr(estimate)} (confirm the real bill when it comes).</Text>}
      <TouchableOpacity
        disabled={busy}
        style={s.primaryBtn}
        onPress={async () => {
          const items = itemsFrom(qty);
          if (!items.length) return Alert.alert('Enter how many pieces to send');
          const ratePerPiece: Record<string, number> = {};
          for (const i of items) if (Number(rate[i.productId]) > 0) ratePerPiece[i.productId] = Number(rate[i.productId]);
          const vendor = suppliers.find((v) => v.id === vendorId);
          const ok = await run(
            'send',
            {
              laundryType: type,
              vendorId: vendorId || undefined,
              vendorName: vendor ? String(vendor.name || vendor.vendorName || '') : vendorName,
              assignedStaff: staffName,
              items,
              ratePerPiece,
              notes,
            },
            `Sent to ${type === 'Outside' ? 'outside laundry' : 'in-house laundry'}.`
          );
          if (ok) {
            setQty({});
            setRate({});
            setNotes('');
            onSent();
          }
        }}
      >
        <Text style={s.primaryBtnText}>Send to laundry</Text>
      </TouchableOpacity>
    </View>
  );
};

// ------------------------------------------------------------------ batches

const BatchesTab: React.FC<{
  batches: any[];
  expenses: any[];
  canPay: boolean;
  busy: boolean;
  setBusy: (b: boolean) => void;
  run: Run;
  pay: (expenseId: string, amount: number, paymentMethod: string) => Promise<{ ok: boolean; error?: string }>;
}> = ({ batches, expenses, canPay, busy, setBusy, run, pay }) => {
  const [show, setShow] = useState<'open' | 'all'>('open');
  const [receiving, setReceiving] = useState<string | null>(null);
  const [recv, setRecv] = useState<Record<string, { clean: string; damaged: string; missing: string }>>({});
  const [costing, setCosting] = useState<string | null>(null);
  const [cost, setCost] = useState({ amount: '', billNumber: '', notes: '', paidNow: false, paymentMethod: 'Cash' });
  const [paying, setPaying] = useState<string | null>(null);
  const [payForm, setPayForm] = useState({ amount: '', paymentMethod: 'Cash' });
  const expenseById = useMemo(() => new Map(expenses.map((e) => [e.id, e])), [expenses]);
  const list = show === 'open' ? batches.filter((b) => linenBatchPending(b) > 0 || !b.expenseId) : batches;

  return (
    <View style={{ gap: 10 }}>
      <View style={s.wrap}>
        <Chip label="Open" active={show === 'open'} onPress={() => setShow('open')} />
        <Chip label="All batches" active={show === 'all'} onPress={() => setShow('all')} />
      </View>
      {list.length === 0 && (
        <View style={s.card}>
          <Text style={s.muted}>No laundry batches here.</Text>
        </View>
      )}
      {list.map((b) => {
        const items: any[] = b.linenItems || [];
        const pending = linenBatchPending(b);
        const exp = b.expenseId ? expenseById.get(b.expenseId) : undefined;
        const type: LinenLaundryType = b.laundryType === 'Outside' ? 'Outside' : 'In-House';
        const due = exp ? Number(exp.outstandingAmount ?? exp.amount) || 0 : 0;
        return (
          <View key={b.id} style={s.card}>
            <Text style={s.itemName}>
              {b.orderNumber} · {type === 'Outside' ? `Outside: ${b.vendorName || ''}` : `In-House${b.assignedStaff ? ` · ${b.assignedStaff}` : ''}`}
            </Text>
            <Text style={[s.small, { color: pending ? COLORS.amber : COLORS.emerald, fontWeight: '700' }]}>
              {pending ? `${b.linenStatus === 'Partially Returned' ? 'Partly back' : 'Sent'} · ${pending} pending` : 'All back'}
              {type === 'In-House' && pending > 0 ? ` · Stage: ${b.stage || 'Sent'}` : ''} · {b.date}
            </Text>
            {items.map((i) => (
              <Text key={i.productId} style={s.small}>
                {i.name}: sent {i.quantity}, clean {i.cleanQty || 0}
                {i.damagedQty ? `, damaged ${i.damagedQty}` : ''}
                {i.missingQty ? `, missing ${i.missingQty}` : ''}
                {linenItemPending(i) ? `, pending ${linenItemPending(i)}` : ''}
              </Text>
            ))}
            <Text style={s.muted}>
              {exp
                ? `${exp.expenseNo || exp.id}: ${inr(exp.amount)} · paid ${inr(exp.amountPaid || 0)} · due ${inr(due)} · ${exp.approvalStatus || exp.status || ''}`
                : b.estimatedAmount > 0
                ? `Estimate ${inr(b.estimatedAmount)}; bill not entered yet.`
                : 'Bill / cost not entered yet.'}
            </Text>

            {type === 'In-House' && pending > 0 && (
              <View style={s.wrap}>
                {IN_HOUSE_STAGES.map((st) => (
                  <Chip
                    key={st}
                    label={st}
                    active={(b.stage || 'Sent') === st}
                    onPress={() => run('stage', { orderId: b.id, stage: st, assignedStaff: b.assignedStaff }, `${b.orderNumber}: ${st}.`)}
                  />
                ))}
              </View>
            )}
            <View style={s.btnRow}>
              {pending > 0 && (
                <TouchableOpacity
                  style={[s.primaryBtn, { flex: 1, backgroundColor: COLORS.emerald }]}
                  onPress={() => {
                    setReceiving(receiving === b.id ? null : b.id);
                    setRecv(Object.fromEntries(items.map((i) => [i.productId, { clean: String(linenItemPending(i)), damaged: '', missing: '' }])));
                  }}
                >
                  <Text style={s.primaryBtnText}>Receive</Text>
                </TouchableOpacity>
              )}
              {!exp && (
                <TouchableOpacity
                  style={[s.ghostBtn, { flex: 1 }]}
                  onPress={() => {
                    setCosting(costing === b.id ? null : b.id);
                    setCost({ amount: String(b.estimatedAmount || ''), billNumber: '', notes: '', paidNow: false, paymentMethod: 'Cash' });
                  }}
                >
                  <Text style={s.ghostBtnText}>{type === 'Outside' ? 'Enter vendor bill' : 'Record cost'}</Text>
                </TouchableOpacity>
              )}
              {exp && canPay && due > 0 && (exp.approvalStatus || exp.status) === 'Approved' && (
                <TouchableOpacity
                  style={[s.ghostBtn, { flex: 1 }]}
                  onPress={() => {
                    setPaying(paying === b.id ? null : b.id);
                    setPayForm({ amount: String(due), paymentMethod: 'Cash' });
                  }}
                >
                  <Text style={s.ghostBtnText}>Pay</Text>
                </TouchableOpacity>
              )}
            </View>

            {receiving === b.id && (
              <View style={s.formBox}>
                <Text style={s.muted}>How many came back clean, damaged or missing.</Text>
                {items
                  .filter((i) => linenItemPending(i) > 0)
                  .map((i) => (
                    <View key={i.productId} style={{ gap: 4 }}>
                      <Text style={s.itemName}>
                        {i.name} <Text style={s.muted}>({linenItemPending(i)} pending)</Text>
                      </Text>
                      <View style={s.qtyRow}>
                        {(['clean', 'damaged', 'missing'] as const).map((k) => (
                          <TextInput
                            key={k}
                            style={[s.input, { flex: 1 }]}
                            keyboardType="numeric"
                            placeholder={k === 'clean' ? 'Clean' : k === 'damaged' ? 'Damaged' : 'Missing'}
                            value={recv[i.productId]?.[k] ?? ''}
                            onChangeText={(v) =>
                              setRecv({ ...recv, [i.productId]: { ...(recv[i.productId] || { clean: '', damaged: '', missing: '' }), [k]: v } })
                            }
                          />
                        ))}
                      </View>
                    </View>
                  ))}
                <TouchableOpacity
                  disabled={busy}
                  style={[s.primaryBtn, { backgroundColor: COLORS.emerald }]}
                  onPress={async () => {
                    const rows = Object.entries(recv).map(([productId, v]) => ({
                      productId,
                      cleanQty: toInt(v.clean),
                      damagedQty: toInt(v.damaged),
                      missingQty: toInt(v.missing),
                    }));
                    const ok = await run('receive', { orderId: b.id, items: rows }, `${b.orderNumber}: received.`);
                    if (ok) setReceiving(null);
                  }}
                >
                  <Text style={s.primaryBtnText}>Save receipt</Text>
                </TouchableOpacity>
              </View>
            )}

            {costing === b.id && (
              <View style={s.formBox}>
                <TextInput style={s.input} keyboardType="numeric" placeholder="Amount ₹ *" value={cost.amount} onChangeText={(v) => setCost({ ...cost, amount: v })} />
                {type === 'Outside' && (
                  <TextInput style={s.input} placeholder="Vendor bill no." value={cost.billNumber} onChangeText={(v) => setCost({ ...cost, billNumber: v })} />
                )}
                <TextInput
                  style={s.input}
                  placeholder={type === 'Outside' ? 'Notes' : 'Notes, e.g. detergent, electricity'}
                  value={cost.notes}
                  onChangeText={(v) => setCost({ ...cost, notes: v })}
                />
                {canPay && (
                  <View style={s.wrap}>
                    <Chip label={cost.paidNow ? 'Paid now ✓' : 'Paid now?'} active={cost.paidNow} onPress={() => setCost({ ...cost, paidNow: !cost.paidNow })} />
                    {cost.paidNow &&
                      PAY_METHODS.map((m) => <Chip key={m} label={m} active={cost.paymentMethod === m} onPress={() => setCost({ ...cost, paymentMethod: m })} />)}
                  </View>
                )}
                <TouchableOpacity
                  disabled={busy}
                  style={s.primaryBtn}
                  onPress={async () => {
                    const ok = await run(
                      'cost',
                      {
                        orderId: b.id,
                        amount: Number(cost.amount),
                        billNumber: cost.billNumber,
                        notes: cost.notes,
                        paidNow: cost.paidNow,
                        paymentMethod: cost.paymentMethod,
                      },
                      'Laundry expense added to Finance.'
                    );
                    if (ok) setCosting(null);
                  }}
                >
                  <Text style={s.primaryBtnText}>Confirm cost (adds a Laundry expense)</Text>
                </TouchableOpacity>
                {!canPay && <Text style={s.muted}>A manager / accounts will approve and pay it in Finance.</Text>}
              </View>
            )}

            {paying === b.id && exp && (
              <View style={s.formBox}>
                <TextInput style={s.input} keyboardType="numeric" placeholder="Pay ₹" value={payForm.amount} onChangeText={(v) => setPayForm({ ...payForm, amount: v })} />
                <View style={s.wrap}>
                  {PAY_METHODS.map((m) => (
                    <Chip key={m} label={m} active={payForm.paymentMethod === m} onPress={() => setPayForm({ ...payForm, paymentMethod: m })} />
                  ))}
                </View>
                <TouchableOpacity
                  disabled={busy}
                  style={s.primaryBtn}
                  onPress={async () => {
                    setBusy(true);
                    const res = await pay(exp.id, Number(payForm.amount) || 0, payForm.paymentMethod);
                    setBusy(false);
                    if (!res.ok) return Alert.alert('Not saved', res.error || 'Could not save the payment.');
                    toast.success('Payment saved.');
                    setPaying(null);
                  }}
                >
                  <Text style={s.primaryBtnText}>Save payment</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
};

const s = StyleSheet.create({
  card: { backgroundColor: COLORS.card, borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, padding: 14, gap: 8 },
  cardTitle: { fontSize: 15, fontWeight: '800', color: COLORS.textPrimary },
  muted: { fontSize: 12, color: COLORS.textMuted },
  small: { fontSize: 12, color: COLORS.textSecondary },
  label: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary, marginTop: 4 },
  itemName: { fontSize: 13, fontWeight: '700', color: COLORS.textPrimary },
  totalsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  totalBox: { width: '31%', backgroundColor: COLORS.surfaceWarm, borderRadius: 12, borderWidth: 1, borderColor: COLORS.borderLight, padding: 8 },
  totalLabel: { fontSize: 10, fontWeight: '700', color: COLORS.textMuted, textTransform: 'uppercase' },
  totalValue: { fontSize: 18, fontWeight: '800', color: COLORS.textPrimary },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.card },
  chipOn: { backgroundColor: COLORS.activePillBg, borderColor: COLORS.activePillBorder },
  chipText: { fontSize: 12, fontWeight: '700', color: COLORS.textSecondary },
  chipTextOn: { color: COLORS.activePillText },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  rowCard: { borderTopWidth: 1, borderTopColor: COLORS.divider, paddingTop: 8, gap: 4 },
  btnRow: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  link: { fontSize: 12, fontWeight: '800', color: COLORS.goldDark },
  formBox: { backgroundColor: COLORS.surfaceWarm, borderRadius: 12, borderWidth: 1, borderColor: COLORS.borderLight, padding: 10, gap: 8 },
  input: {
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    color: COLORS.textPrimary,
    backgroundColor: COLORS.card,
  },
  qtyRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  qtyInput: { width: 72, textAlign: 'center' },
  primaryBtn: { backgroundColor: COLORS.espresso, borderRadius: 12, paddingVertical: 11, alignItems: 'center' },
  primaryBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  ghostBtn: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, paddingVertical: 10, alignItems: 'center', backgroundColor: COLORS.card },
  ghostBtnText: { color: COLORS.textPrimary, fontSize: 13, fontWeight: '700' },
});
