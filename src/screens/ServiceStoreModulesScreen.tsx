import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
} from 'react-native';
import { foodAdvanceView } from '../utils/foodAdvance';
import { CheckCircle2, Plus, Sparkles, UtensilsCrossed, Boxes, Globe2, Droplets } from 'lucide-react-native';
import { usePms } from '../context/PmsContext';
import { LinenLaundryDesk } from './LinenLaundryModule';
import { OtaRateCalendar } from './OtaRateCalendar';
import { COLORS } from '../theme/colors';
import { SubTabStrip } from '../components/SubTabStrip';
import { DateFilterBar, matchesQuickDateFilter, QuickDateFilter } from '../components/DateFilterBar';
import { formatMoney, normalizeBillSettings, r2 } from '../utils/billCalculator';
import { getTodayIst } from '../utils/reportingDates';

interface Props {
  moduleId: 'housekeeping' | 'inventory' | 'otaManager';
  /** Opens a sub-module directly (from the More menu). */
  initialSubTab?: string;
  initialNavTick?: number;
}

export const ServiceStoreModulesScreen: React.FC<Props> = ({ moduleId, initialSubTab, initialNavTick }) => {
  const {
    state,
    hotelProfile,
    markHousekeepingTaskStatus,
    addHousekeepingTask,
    addLaundryOrder,
    addLostFoundItem,
    addWaterBottleLog,
    updateRoomStatusOrRate,
    createPosOrder,
    addPosMenuItem,
    updatePosOrderStatus,
    addPosAdvanceBooking,
    addInventoryProduct,
    adjustInventoryStock,
    addInventoryPurchase,
    addVendorRecord,
    addTravelAgent,
    upsertOtaChannel,
  } = usePms();

  const billSettings = normalizeBillSettings(hotelProfile);

  const [dateFilter, setDateFilter] = useState<QuickDateFilter>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // Housekeeping state
  const [hkTab, setHkTab] = useState<'cleaning' | 'water' | 'laundry' | 'lostfound'>('cleaning');
  const [hkRoom, setHkRoom] = useState(state.rooms[0]?.number || '101');
  const [hkStaff, setHkStaff] = useState('Housekeeping Team');
  const [wbTotal, setWbTotal] = useState('3');
  const [wbFree, setWbFree] = useState('1');
  const [wbRate, setWbRate] = useState(String(billSettings.waterBottleRate || 20));
  const [lnGuest, setLnGuest] = useState('');
  const [lnDesc, setLnDesc] = useState('Shirts & Trousers');
  const [lnAmt, setLnAmt] = useState('250');
  const [lfItem, setLfItem] = useState('');
  const [lfRoom, setLfRoom] = useState('101');

  // POS state (Complete 7-Tab POS Terminal: Billing, KDS, Orders, Advance Food, Menu, QR, Summary)
  const [posTab, setPosTab] = useState<
    'terminal' | 'kds' | 'orders' | 'advance_food' | 'menu' | 'qr' | 'summary'
  >('terminal');
  const [advGuest, setAdvGuest] = useState('');
  const [advPhone, setAdvPhone] = useState('');
  const [advDate, setAdvDate] = useState(getTodayIst());
  const [advPax, setAdvPax] = useState('10');
  const [advMenu, setAdvMenu] = useState('');
  const [advTotal, setAdvTotal] = useState('');
  const [advPaid, setAdvPaid] = useState('');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [posRoom, setPosRoom] = useState(state.rooms[0]?.number || '101');
  const [postToRoom, setPostToRoom] = useState(true);
  const [menuName, setMenuName] = useState('');
  const [menuCat, setMenuCat] = useState('');
  const [menuSubCat, setMenuSubCat] = useState('');
  const [menuPrice, setMenuPrice] = useState('220');

  // Inventory state
  const [invTab, setInvTab] = useState<'stock' | 'po' | 'vendors'>('stock');
  const [prodName, setProdName] = useState('');
  const [prodStock, setProdStock] = useState('20');
  const [prodPrice, setProdPrice] = useState('100');
  const [poSupplier, setPoSupplier] = useState('');
  const [poItem, setPoItem] = useState('');
  const [poQty, setPoQty] = useState('10');
  const [poCost, setPoCost] = useState('1500');
  const [vndName, setVndName] = useState('');
  const [vndPhone, setVndPhone] = useState('');
  const [vndCat, setVndCat] = useState('Housekeeping & Linen');

  // OTA state
  const [otaTab, setOtaTab] = useState<'calendar' | 'channels' | 'agents' | 'feed'>('calendar');

  useEffect(() => {
    if (!initialSubTab) return;
    if (moduleId === 'housekeeping' && ['cleaning', 'water', 'laundry', 'lostfound'].includes(initialSubTab)) {
      setHkTab(initialSubTab as any);
    } else if (moduleId === 'inventory' && ['stock', 'po', 'vendors'].includes(initialSubTab)) {
      setInvTab(initialSubTab as any);
    } else if (moduleId === 'otaManager' && ['calendar', 'channels', 'agents', 'feed'].includes(initialSubTab)) {
      setOtaTab(initialSubTab as any);
    }
  }, [moduleId, initialSubTab, initialNavTick]);
  const [otaName, setOtaName] = useState('MakeMyTrip / Goibibo');
  const [otaComm, setOtaComm] = useState('15');
  const [agName, setAgName] = useState('');
  const [agAgency, setAgAgency] = useState('');
  const [agMobile, setAgMobile] = useState('');
  const [agComm, setAgComm] = useState('10');

  // ---------------- 1. HOUSEKEEPING ----------------
  if (moduleId === 'housekeeping') {
    const dirtyRooms = state.rooms.filter((r) => r.status === 'Dirty');
    const waterRecords = state.waterBottles.filter(
      (w) => w.recordType !== 'service_catalog' && w.recordType !== 'service_allocation'
    );
    const filteredLogs = state.cleaningLogs.filter((l) => {
      if (!matchesQuickDateFilter(l.date, dateFilter, fromDate, toDate)) return false;
      if (searchQuery.trim()) {
        return `${l.roomNumber} ${l.assignedStaff} ${l.notes}`
          .toLowerCase()
          .includes(searchQuery.toLowerCase());
      }
      return true;
    });

    const totalBtl = Math.max(0, Math.floor(Number(wbTotal) || 0));
    const freeBtl = Math.max(0, Math.floor(Number(wbFree) || 0));
    const chgBtl = Math.max(0, totalBtl - freeBtl);
    const rateBtl = Math.max(0, Number(wbRate) || 0);
    const chgAmt = r2(chgBtl * rateBtl);

    return (
      <View style={styles.root}>
        <SubTabStrip
          activeId={hkTab}
          onSelect={(id) => setHkTab(id as any)}
          tabs={[
            {
              id: 'cleaning',
              label: 'Room Cleaning Queue',
              count: dirtyRooms.length + state.cleaningLogs.filter((l) => l.status !== 'Completed').length,
              Icon: Sparkles,
            },
            { id: 'water', label: 'Water Bottles', count: waterRecords.length, Icon: Droplets },
            { id: 'laundry', label: 'Laundry Desk', count: state.laundryOrders.length },
            { id: 'lostfound', label: 'Lost & Found', count: state.lostAndFound.length },
          ]}
        />
        <DateFilterBar
          activeFilter={dateFilter}
          onChangeFilter={setDateFilter}
          fromDate={fromDate}
          toDate={toDate}
          onChangeFromDate={setFromDate}
          onChangeToDate={setToDate}
          searchQuery={searchQuery}
          onChangeSearch={setSearchQuery}
          searchPlaceholder="Search room, staff, item..."
        />
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {/* 1-Row Horizontally Swipeable Housekeeping KPI Strip */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.hkKpiRow}
          >
            {[
              {
                label: 'Dirty Rooms',
                val: dirtyRooms.length,
                bg: COLORS.amberSoft,
                color: COLORS.amber,
                tab: 'cleaning' as const,
              },
              {
                label: 'Clean / Ready',
                val: state.rooms.filter((r) => r.status === 'Available' || r.status === 'Clean')
                  .length,
                bg: COLORS.emeraldSoft,
                color: COLORS.emerald,
                tab: 'cleaning' as const,
              },
              {
                label: 'Pending Tasks',
                val: state.cleaningLogs.filter((l) => l.status !== 'Completed').length,
                bg: COLORS.blueSoft,
                color: COLORS.blue,
                tab: 'cleaning' as const,
              },
              {
                label: 'Water Logs',
                val: waterRecords.length,
                bg: '#EFF6FF',
                color: '#1D4ED8',
                tab: 'water' as const,
              },
              {
                label: 'Laundry',
                val: state.laundryOrders.length,
                bg: '#FAF3E0',
                color: COLORS.goldDark,
                tab: 'laundry' as const,
              },
              {
                label: 'Lost & Found',
                val: state.lostAndFound.length,
                bg: COLORS.roseSoft,
                color: COLORS.rose,
                tab: 'lostfound' as const,
              },
            ].map((s) => (
              <TouchableOpacity
                key={s.label}
                activeOpacity={0.82}
                onPress={() => setHkTab(s.tab)}
                style={[styles.hkKpiCard, { backgroundColor: s.bg }]}
              >
                <Text style={[styles.hkKpiVal, { color: s.color }]}>{s.val}</Text>
                <Text style={styles.hkKpiLabel} numberOfLines={1}>
                  {s.label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {hkTab === 'cleaning' && (
            <>
              {dirtyRooms.length > 0 && (
                <View style={[styles.card, { borderColor: COLORS.amber }]}>
                  <Text style={styles.cardTitle}>
                    Dirty Rooms Needing Cleaning ({dirtyRooms.length})
                  </Text>
                  {dirtyRooms.map((rm) => (
                    <View key={rm.id} style={styles.rowItem}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.rowTitle}>
                          Room {rm.number} ({rm.category})
                        </Text>
                        <Text style={styles.rowSub}>Marked Dirty — Checkout / Turnaround</Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => updateRoomStatusOrRate(rm.id, 'Available')}
                        style={[styles.smallBtn, { backgroundColor: COLORS.emeraldSoft, borderWidth: 1, borderColor: COLORS.emeraldBorder }]}
                      >
                        <CheckCircle2 size={13} color={COLORS.emerald} />
                        <Text style={[styles.smallBtnText, { color: COLORS.emerald }]}>Mark Clean</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              )}

              <View style={styles.card}>
                <Text style={styles.cardTitle}>Assign Cleaning Task</Text>
                <View style={styles.twoCol}>
                  <TextInput
                    value={hkRoom}
                    onChangeText={setHkRoom}
                    placeholder="Room No (e.g. 101)"
                    style={[styles.input, { flex: 1 }]}
                  />
                  <TextInput
                    value={hkStaff}
                    onChangeText={setHkStaff}
                    placeholder="Staff Name"
                    style={[styles.input, { flex: 1.3 }]}
                  />
                </View>
                <TouchableOpacity
                  onPress={async () => {
                    await addHousekeepingTask({
                      roomNumber: hkRoom || '101',
                      assignedStaff: hkStaff || 'Housekeeping',
                      cleaningType: 'Daily Cleaning',
                    });
                    Alert.alert('Task Assigned', `Room ${hkRoom} added to cleaning queue.`);
                  }}
                  style={styles.primaryBtn}
                >
                  <Text style={styles.primaryBtnText}>+ Assign Housekeeping Task</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.card}>
                <Text style={styles.cardTitle}>Housekeeping Log ({filteredLogs.length})</Text>
                {filteredLogs.length === 0 ? (
                  <Text style={styles.emptyText}>No cleaning tasks for selected filter.</Text>
                ) : (
                  filteredLogs.map((log) => (
                    <View key={log.id} style={styles.rowItem}>
                      <View style={{ flex: 1, marginRight: 8 }}>
                        <Text style={styles.rowTitle}>
                          Room {log.roomNumber} • {log.cleaningType || 'Cleaning'}
                        </Text>
                        <Text style={styles.rowSub}>
                          {log.date} • {log.assignedStaff} • {log.status}
                        </Text>
                      </View>
                      {log.status !== 'Completed' && (
                        <TouchableOpacity
                          onPress={() =>
                            markHousekeepingTaskStatus(log.id, 'Completed', log.roomNumber)
                          }
                          style={[styles.smallBtn, { backgroundColor: COLORS.emeraldSoft, borderWidth: 1, borderColor: COLORS.emeraldBorder }]}
                        >
                          <Text style={[styles.smallBtnText, { color: COLORS.emerald }]}>Done</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  ))
                )}
              </View>
            </>
          )}

          {hkTab === 'water' && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Water Bottle Delivery & Folio Calculator</Text>
              <View style={styles.twoCol}>
                <TextInput
                  value={hkRoom}
                  onChangeText={setHkRoom}
                  placeholder="Room No *"
                  style={[styles.input, { flex: 1 }]}
                />
                <TextInput
                  value={wbTotal}
                  onChangeText={setWbTotal}
                  keyboardType="numeric"
                  placeholder="Total Bottles"
                  style={[styles.input, { flex: 1 }]}
                />
              </View>
              <View style={styles.twoCol}>
                <TextInput
                  value={wbFree}
                  onChangeText={setWbFree}
                  keyboardType="numeric"
                  placeholder="Free Bottles"
                  style={[styles.input, { flex: 1 }]}
                />
                <TextInput
                  value={wbRate}
                  onChangeText={setWbRate}
                  keyboardType="numeric"
                  placeholder="Rate ₹"
                  style={[styles.input, { flex: 1 }]}
                />
              </View>
              <View
                style={{
                  backgroundColor: '#EFF6FF',
                  borderRadius: 10,
                  padding: 10,
                  marginBottom: 10,
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#1E3A8A' }}>
                  {totalBtl} Total − {freeBtl} Free = {chgBtl} Chargeable × ₹{rateBtl}
                </Text>
                <Text style={{ fontSize: 14, fontWeight: '900', color: COLORS.blue }}>
                  ₹{formatMoney(chgAmt)}
                </Text>
              </View>
              <TouchableOpacity
                onPress={async () => {
                  if (!hkRoom.trim() || totalBtl <= 0) return;
                  await addWaterBottleLog({
                    roomNumber: hkRoom.trim(),
                    totalBottles: totalBtl,
                    complimentaryQty: freeBtl,
                    chargeableQty: chgBtl,
                    ratePerBottle: rateBtl,
                  });
                  Alert.alert(
                    'Saved',
                    `Room ${hkRoom}: ${chgBtl} chargeable bottle(s) (₹${formatMoney(chgAmt)}) synced.`
                  );
                }}
                style={styles.primaryBtn}
              >
                <Text style={styles.primaryBtnText}>+ Log Water Bottles</Text>
              </TouchableOpacity>
              {waterRecords
                .filter((w) => matchesQuickDateFilter(w.date, dateFilter, fromDate, toDate))
                .map((w) => {
                  const free = Number(w.complimentaryCount ?? w.complimentaryQty ?? 0);
                  const chg = Number(w.extraChargeableCount ?? w.chargeableQty ?? w.quantity ?? 0);
                  const amt = Number(w.chargeAmount ?? w.totalAmount ?? w.totalCharge ?? w.amount ?? 0);
                  return (
                    <View key={w.id} style={styles.rowItem}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.rowTitle}>
                          Rm {w.roomNumber} — {w.guestName || 'Guest'}
                        </Text>
                        <Text style={styles.rowSub}>
                          Free {free} • Chargeable {chg} • {w.date}
                        </Text>
                      </View>
                      <Text style={styles.amtText}>₹{formatMoney(amt)}</Text>
                    </View>
                  );
                })}
            </View>
          )}

          {hkTab === 'laundry' && <LinenLaundryDesk />}

          {hkTab === 'laundry' && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Guest Laundry (charged to room)</Text>
              <View style={styles.twoCol}>
                <TextInput
                  value={hkRoom}
                  onChangeText={setHkRoom}
                  placeholder="Room No"
                  style={[styles.input, { flex: 1 }]}
                />
                <TextInput
                  value={lnGuest}
                  onChangeText={setLnGuest}
                  placeholder="Guest Name"
                  style={[styles.input, { flex: 1.5 }]}
                />
              </View>
              <View style={styles.twoCol}>
                <TextInput
                  value={lnDesc}
                  onChangeText={setLnDesc}
                  placeholder="Items"
                  style={[styles.input, { flex: 1.5 }]}
                />
                <TextInput
                  value={lnAmt}
                  onChangeText={setLnAmt}
                  keyboardType="numeric"
                  placeholder="Amount ₹"
                  style={[styles.input, { flex: 1 }]}
                />
              </View>
              <TouchableOpacity
                onPress={async () => {
                  await addLaundryOrder({
                    roomNumber: hkRoom || '101',
                    guestName: lnGuest || 'In-House Guest',
                    itemsSummary: lnDesc,
                    amount: Number(lnAmt) || 0,
                  });
                  setLnGuest('');
                  Alert.alert('Saved', 'Laundry order synced live.');
                }}
                style={styles.primaryBtn}
              >
                <Text style={styles.primaryBtnText}>+ Add Laundry Ticket</Text>
              </TouchableOpacity>

              {state.laundryOrders.map((o) => (
                <View key={o.id} style={styles.rowItem}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>
                      Rm {o.roomNumber} — {o.guestName || 'Guest'}
                    </Text>
                    <Text style={styles.rowSub}>{o.itemsSummary || 'Laundry'}</Text>
                  </View>
                  <Text style={styles.amtText}>₹{o.amount}</Text>
                </View>
              ))}
            </View>
          )}

          {hkTab === 'lostfound' && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Lost & Found Register</Text>
              <View style={styles.twoCol}>
                <TextInput
                  value={lfItem}
                  onChangeText={setLfItem}
                  placeholder="Found Item Name"
                  style={[styles.input, { flex: 1.5 }]}
                />
                <TextInput
                  value={lfRoom}
                  onChangeText={setLfRoom}
                  placeholder="Room / Area"
                  style={[styles.input, { flex: 1 }]}
                />
              </View>
              <TouchableOpacity
                onPress={async () => {
                  if (!lfItem.trim()) return;
                  await addLostFoundItem({
                    itemName: lfItem,
                    roomNumber: lfRoom,
                    foundBy: 'Housekeeping',
                  });
                  setLfItem('');
                }}
                style={styles.primaryBtn}
              >
                <Text style={styles.primaryBtnText}>+ Log Found Item</Text>
              </TouchableOpacity>
              {state.lostAndFound.map((lf) => (
                <View key={lf.id} style={styles.rowItem}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>{lf.itemName}</Text>
                    <Text style={styles.rowSub}>
                      Location: {lf.roomNumber || 'Lobby'} • {lf.date}
                    </Text>
                  </View>
                  <Text style={styles.badgeTag}>{lf.status}</Text>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      </View>
    );
  }

  // ---------------- 2. POS TERMINAL & FOOD (superseded by dedicated PosScreen.tsx) ----------------
  if ((moduleId as string) === 'pos') {
    const LEGACY_PLACEHOLDER_DISH = /^(prantha dish|beverages special|light special|heavy special)$/i;
    const cleanPosItems = state.posItems.filter(
      (it) => it && !LEGACY_PLACEHOLDER_DISH.test(String(it.name || '').trim())
    );
    const posCategories = Array.isArray(state.posCategories) ? state.posCategories : [];
    const categoryNames = Array.from(
      new Set([
        ...posCategories.map((c) => c.name).filter(Boolean),
        ...cleanPosItems.map((it) => it.category).filter(Boolean),
      ])
    );
    const activeCat = menuCat || categoryNames[0] || '';
    const matchedCatObj = posCategories.find(
      (c) => String(c.name || '').toLowerCase() === String(activeCat).toLowerCase()
    );
    const subCategoryOptions = Array.isArray(matchedCatObj?.subcategories)
      ? matchedCatObj!.subcategories!.filter(Boolean)
      : [];

    const selectedItems = cleanPosItems
      .filter((it) => (cart[it.id] || 0) > 0)
      .map((it) => ({
        itemId: it.id,
        name: it.name,
        quantity: cart[it.id],
        price: it.price,
      }));
    const cartTotal = selectedItems.reduce((s, i) => s + i.price * i.quantity, 0);

    return (
      <View style={styles.root}>
        <SubTabStrip
          activeId={posTab}
          onSelect={(id) => setPosTab(id as any)}
          tabs={[
            { id: 'terminal', label: 'POS Billing / KOT', Icon: UtensilsCrossed },
            {
              id: 'kds',
              label: 'Kitchen KDS',
              count: state.posOrders.filter((o) => o.status !== 'Served' && o.status !== 'Paid').length,
            },
            { id: 'orders', label: 'Food Orders', count: state.posOrders.length },
            { id: 'advance_food', label: 'Advance Food', count: state.posAdvanceBookings.length },
            { id: 'menu', label: 'Menu Master', count: cleanPosItems.length },
            { id: 'qr', label: 'Digital Menu QR' },
            { id: 'summary', label: 'F&B Sales' },
          ]}
        />
        {posTab === 'orders' && (
          <DateFilterBar
            activeFilter={dateFilter}
            onChangeFilter={setDateFilter}
            fromDate={fromDate}
            toDate={toDate}
            onChangeFromDate={setFromDate}
            onChangeToDate={setToDate}
            searchQuery={searchQuery}
            onChangeSearch={setSearchQuery}
            searchPlaceholder="Search order room, guest..."
          />
        )}
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {posTab === 'terminal' && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Restaurant & Room Service KOT</Text>
              <View style={styles.twoCol}>
                <TextInput
                  value={posRoom}
                  onChangeText={setPosRoom}
                  placeholder="Room / Table No"
                  style={[styles.input, { flex: 1 }]}
                />
                <TouchableOpacity
                  onPress={() => setPostToRoom((p) => !p)}
                  style={[
                    styles.toggleBtn,
                    postToRoom && { backgroundColor: COLORS.gold, borderColor: COLORS.goldDark },
                  ]}
                >
                  <Text
                    style={[
                      styles.toggleBtnText,
                      postToRoom && { color: COLORS.espresso },
                    ]}
                  >
                    {postToRoom ? 'Post to Room Folio' : 'Direct Cash/UPI'}
                  </Text>
                </TouchableOpacity>
              </View>

              {cleanPosItems.length === 0 ? (
                <Text style={styles.emptyText}>
                  No menu items yet. Open "Menu Master" tab above to add dishes.
                </Text>
              ) : (
                cleanPosItems.map((item) => {
                  const qty = cart[item.id] || 0;
                  return (
                    <View key={item.id} style={styles.rowItem}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.rowTitle}>{item.name}</Text>
                        <Text style={styles.rowSub}>
                          {item.category}
                          {item.subcategory ? ` • ${item.subcategory}` : ''} • ₹{item.price}
                        </Text>
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <TouchableOpacity
                          onPress={() =>
                            setCart((p) => ({ ...p, [item.id]: Math.max(0, (p[item.id] || 0) - 1) }))
                          }
                          style={styles.qtyBtn}
                        >
                          <Text style={styles.qtyBtnText}>-</Text>
                        </TouchableOpacity>
                        <Text style={styles.qtyVal}>{qty}</Text>
                        <TouchableOpacity
                          onPress={() =>
                            setCart((p) => ({ ...p, [item.id]: (p[item.id] || 0) + 1 }))
                          }
                          style={styles.qtyBtn}
                        >
                          <Text style={styles.qtyBtnText}>+</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })
              )}

              {selectedItems.length > 0 && (
                <TouchableOpacity
                  onPress={async () => {
                    const res = await createPosOrder({
                      roomNumber: posRoom,
                      items: selectedItems,
                      postToRoom,
                      paymentMethod: 'UPI',
                    });
                    if (res.ok) {
                      setCart({});
                      Alert.alert('KOT Punched', `Order ₹${cartTotal} synced live!`);
                    }
                  }}
                  style={[styles.primaryBtn, { marginTop: 12 }]}
                >
                  <Text style={styles.primaryBtnText}>
                    Punch KOT Order • ₹{cartTotal.toLocaleString('en-IN')}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {posTab === 'orders' && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>All Food Orders ({state.posOrders.length})</Text>
              {state.posOrders
                .filter((o) => {
                  if (!matchesQuickDateFilter(o.date || o.dateTime, dateFilter, fromDate, toDate)) {
                    return false;
                  }
                  if (searchQuery.trim()) {
                    const q = searchQuery.toLowerCase();
                    return `${o.roomNumber || ''} ${o.guestName || ''} ${o.orderNumber || ''}`
                      .toLowerCase()
                      .includes(q);
                  }
                  return true;
                })
                .map((ord) => (
                  <View key={ord.id} style={styles.rowItem}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle}>
                        {ord.roomNumber ? `Room ${ord.roomNumber}` : 'Walk-In Table'} •{' '}
                        {ord.paymentStatus || ord.status}
                      </Text>
                      <Text style={styles.rowSub}>
                        {(ord.items || []).map((i) => `${i.name} ×${i.quantity}`).join(', ')}
                      </Text>
                    </View>
                    <Text style={styles.amtText}>₹{ord.totalAmount}</Text>
                  </View>
                ))}
            </View>
          )}

          {posTab === 'menu' && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Add Dish to Menu Master</Text>
              <TextInput
                value={menuName}
                onChangeText={setMenuName}
                placeholder="Dish Name (e.g. Paneer Tikka)"
                style={styles.input}
              />

              {/* Dynamic Food Categories from POS Categories Master */}
              {categoryNames.length > 0 && (
                <View style={{ marginBottom: 8 }}>
                  <Text style={[styles.rowSub, { marginBottom: 4, fontWeight: '700' }]}>
                    Select Category
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      {categoryNames.map((catName) => {
                        const isSel = activeCat === catName;
                        return (
                          <TouchableOpacity
                            key={catName}
                            onPress={() => {
                              setMenuCat(catName);
                              setMenuSubCat('');
                            }}
                            style={[
                              styles.toggleBtn,
                              { paddingHorizontal: 10, paddingVertical: 6 },
                              isSel && { backgroundColor: COLORS.gold, borderColor: COLORS.goldDark },
                            ]}
                          >
                            <Text
                              style={[
                                styles.toggleBtnText,
                                { fontSize: 11 },
                                isSel && { color: COLORS.espresso },
                              ]}
                            >
                              {catName}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </ScrollView>
                </View>
              )}

              {/* Dynamic Sub-Categories for Selected Category */}
              {subCategoryOptions.length > 0 && (
                <View style={{ marginBottom: 8 }}>
                  <Text style={[styles.rowSub, { marginBottom: 4, fontWeight: '700' }]}>
                    Select Sub-Category
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      {subCategoryOptions.map((subName) => {
                        const isSel = menuSubCat === subName;
                        return (
                          <TouchableOpacity
                            key={subName}
                            onPress={() => setMenuSubCat(isSel ? '' : subName)}
                            style={[
                              styles.toggleBtn,
                              { paddingHorizontal: 10, paddingVertical: 6 },
                              isSel && { backgroundColor: COLORS.activePillBg, borderColor: COLORS.activePillBorder },
                            ]}
                          >
                            <Text
                              style={[
                                styles.toggleBtnText,
                                { fontSize: 11 },
                                isSel && { color: COLORS.activePillText },
                              ]}
                            >
                              {subName}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </ScrollView>
                </View>
              )}

              <View style={styles.twoCol}>
                <TextInput
                  value={activeCat}
                  onChangeText={setMenuCat}
                  placeholder="Category"
                  style={[styles.input, { flex: 1.2 }]}
                />
                <TextInput
                  value={menuPrice}
                  onChangeText={setMenuPrice}
                  keyboardType="numeric"
                  placeholder="Price ₹"
                  style={[styles.input, { flex: 1 }]}
                />
              </View>
              <TouchableOpacity
                onPress={async () => {
                  if (!menuName.trim()) return;
                  await addPosMenuItem({
                    name: menuName,
                    category: activeCat || 'Main Course',
                    subcategory: menuSubCat || undefined,
                    price: Number(menuPrice) || 150,
                  });
                  setMenuName('');
                  Alert.alert('Saved', 'Product added to POS Menu Master.');
                }}
                style={styles.primaryBtn}
              >
                <Text style={styles.primaryBtnText}>+ Save Menu Item</Text>
              </TouchableOpacity>

              {cleanPosItems.length > 0 && (
                <View style={{ marginTop: 12 }}>
                  <Text style={[styles.rowSub, { fontWeight: '700', marginBottom: 6 }]}>
                    Active Products ({cleanPosItems.length})
                  </Text>
                  {cleanPosItems.map((it) => (
                    <View key={it.id} style={styles.rowItem}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.rowTitle}>{it.name}</Text>
                        <Text style={styles.rowSub}>
                          {it.category}
                          {it.subcategory ? ` → ${it.subcategory}` : ''}
                        </Text>
                      </View>
                      <Text style={styles.amtText}>₹{it.price}</Text>
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}

          {posTab === 'kds' && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Live Kitchen Display System (KDS / KOT)</Text>
              {state.posOrders.filter((o) => o.status !== 'Served' && o.status !== 'Paid').length === 0 ? (
                <Text style={styles.emptyText}>All kitchen KOT tickets are served! No pending tickets.</Text>
              ) : (
                state.posOrders
                  .filter((o) => o.status !== 'Served' && o.status !== 'Paid')
                  .map((ord) => {
                    const nextStatus =
                      ord.status === 'Pending' || !ord.status
                        ? 'Preparing'
                        : ord.status === 'Preparing'
                        ? 'Ready'
                        : 'Served';
                    return (
                      <View key={ord.id} style={styles.rowItem}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.rowTitle}>
                            {ord.orderNumber || 'KOT'} • {ord.roomNumber ? `Rm ${ord.roomNumber}` : 'Dine-In'} ({ord.status || 'Pending'})
                          </Text>
                          <Text style={styles.rowSub}>
                            {(ord.items || []).map((i) => `${i.name} ×${i.quantity}`).join(', ') || 'Food Order'}
                          </Text>
                        </View>
                        <TouchableOpacity
                          onPress={() => updatePosOrderStatus(ord.id, nextStatus)}
                          style={[styles.smallBtn, { backgroundColor: COLORS.emeraldSoft, borderWidth: 1, borderColor: COLORS.emeraldBorder }]}
                        >
                          <Text style={[styles.smallBtnText, { color: COLORS.emerald }]}>Mark {nextStatus} →</Text>
                        </TouchableOpacity>
                      </View>
                    );
                  })
              )}
            </View>
          )}

          {posTab === 'advance_food' && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>
                Advance Food &amp; Party Bookings ({state.posAdvanceBookings.length})
              </Text>
              <View style={styles.twoCol}>
                <TextInput
                  value={advGuest}
                  onChangeText={setAdvGuest}
                  placeholder="Guest / Host Name"
                  style={[styles.input, { flex: 1.2 }]}
                />
                <TextInput
                  value={advPhone}
                  onChangeText={setAdvPhone}
                  keyboardType="phone-pad"
                  placeholder="Mobile"
                  style={[styles.input, { flex: 1 }]}
                />
              </View>
              <View style={styles.twoCol}>
                <TextInput
                  value={advDate}
                  onChangeText={setAdvDate}
                  placeholder="Event YYYY-MM-DD"
                  style={[styles.input, { flex: 1.2 }]}
                />
                <TextInput
                  value={advPax}
                  onChangeText={setAdvPax}
                  keyboardType="numeric"
                  placeholder="Guests"
                  style={[styles.input, { flex: 0.7 }]}
                />
              </View>
              <TextInput
                value={advMenu}
                onChangeText={setAdvMenu}
                placeholder="Menu Summary (e.g. Dinner Buffet / Thali × 15)"
                style={styles.input}
              />
              <View style={styles.twoCol}>
                <TextInput
                  value={advTotal}
                  onChangeText={setAdvTotal}
                  keyboardType="numeric"
                  placeholder="Total ₹"
                  style={[styles.input, { flex: 1 }]}
                />
                <TextInput
                  value={advPaid}
                  onChangeText={setAdvPaid}
                  keyboardType="numeric"
                  placeholder="Advance ₹"
                  style={[styles.input, { flex: 1 }]}
                />
              </View>
              <TouchableOpacity
                onPress={async () => {
                  if (!advGuest.trim() || !Number(advTotal)) {
                    Alert.alert('Missing Details', 'Enter guest name and total amount.');
                    return;
                  }
                  if (advDate.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(advDate.trim())) {
                    Alert.alert('Invalid Date', 'Enter the event date as YYYY-MM-DD.');
                    return;
                  }
                  if ((Number(advPaid) || 0) > Number(advTotal)) {
                    Alert.alert('Invalid Amount', 'Advance cannot be more than the total.');
                    return;
                  }
                  const res = await addPosAdvanceBooking({
                    guestName: advGuest.trim(),
                    phone: advPhone.trim(),
                    eventDate: advDate.trim(),
                    guestsCount: Number(advPax) || 1,
                    menuSummary: advMenu.trim(),
                    totalAmount: Number(advTotal),
                    advanceAmount: Number(advPaid) || 0,
                    paymentMethod: 'UPI',
                  });
                  if (!res.ok) {
                    Alert.alert('Booking Not Saved', res.error || 'Could not save the booking on the server.');
                    return;
                  }
                  setAdvGuest('');
                  setAdvPhone('');
                  setAdvMenu('');
                  setAdvTotal('');
                  setAdvPaid('');
                  Alert.alert('Saved', 'Advance food booking synced live.');
                }}
                style={[styles.primaryBtn, { marginBottom: 10 }]}
              >
                <Text style={styles.primaryBtnText}>+ Save Advance Food Booking</Text>
              </TouchableOpacity>
              {state.posAdvanceBookings.map((ab: any) => (
                <View key={ab.id} style={styles.rowItem}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>
                      {foodAdvanceView(ab).name} ({foodAdvanceView(ab).pax || 1} Pax)
                    </Text>
                    <Text style={styles.rowSub}>
                      {ab.eventDate || ab.bookingDate} • {foodAdvanceView(ab).menu || 'Food Booking'}
                    </Text>
                  </View>
                  <Text style={styles.amtText}>₹{ab.totalAmount || 0}</Text>
                </View>
              ))}
            </View>
          )}

          {posTab === 'qr' && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Digital Menu QR &amp; Room Ordering Link</Text>
              <Text style={styles.rowSub}>
                Share your live contactless digital menu link with in-house &amp; restaurant guests:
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
                  {`https://directstay.online/menu/${encodeURIComponent(hotelProfile?.id || 'hotel')}`}
                </Text>
              </View>
              <Text style={styles.rowSub}>
                Active Menu Items Published: {cleanPosItems.length} across {categoryNames.length} categories.
              </Text>
            </View>
          )}

          {posTab === 'summary' && (() => {
            const totalFbSales = state.posOrders.reduce(
              (s, o) => s + (Number(o.grandTotal ?? o.totalAmount) || 0),
              0
            );
            const roomPosted = state.posOrders
              .filter((o) => Boolean((o as any).postedToRoom || (o as any).postToRoom || o.roomNumber))
              .reduce((s, o) => s + (Number(o.grandTotal ?? o.totalAmount) || 0), 0);
            const directSettled = Math.max(0, totalFbSales - roomPosted);
            return (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>F&amp;B Sales Summary</Text>
                <View style={styles.rowItem}>
                  <Text style={styles.rowTitle}>Total POS Orders</Text>
                  <Text style={styles.amtText}>{state.posOrders.length}</Text>
                </View>
                <View style={styles.rowItem}>
                  <Text style={styles.rowTitle}>Gross F&amp;B Revenue</Text>
                  <Text style={styles.amtText}>₹{totalFbSales.toLocaleString('en-IN')}</Text>
                </View>
                <View style={styles.rowItem}>
                  <Text style={styles.rowTitle}>Posted to Room Folios</Text>
                  <Text style={styles.amtText}>₹{roomPosted.toLocaleString('en-IN')}</Text>
                </View>
                <View style={styles.rowItem}>
                  <Text style={styles.rowTitle}>Direct Counter Settled</Text>
                  <Text style={[styles.amtText, { color: COLORS.emerald }]}>
                    ₹{directSettled.toLocaleString('en-IN')}
                  </Text>
                </View>
              </View>
            );
          })()}
        </ScrollView>
      </View>
    );
  }

  // ---------------- 3. INVENTORY STORE ----------------
  if (moduleId === 'inventory') {
    const lowStock = state.inventoryProducts.filter(
      (p) => Number(p.currentStock) <= Number(p.minStockLevel || 5)
    );
    return (
      <View style={styles.root}>
        <SubTabStrip
          activeId={invTab}
          onSelect={(id) => setInvTab(id as any)}
          tabs={[
            {
              id: 'stock',
              label: 'Stock & Alerts',
              count: lowStock.length || state.inventoryProducts.length,
              Icon: Boxes,
            },
            { id: 'po', label: 'Purchase Orders', count: state.inventoryPurchases.length },
            { id: 'vendors', label: 'Verified Vendors', count: state.vendors.length },
          ]}
        />
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {invTab === 'stock' && (
            <>
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Add Inventory Item</Text>
                <TextInput
                  value={prodName}
                  onChangeText={setProdName}
                  placeholder="Item Name (e.g. Bath Towels / Mineral Water)"
                  style={styles.input}
                />
                <View style={styles.twoCol}>
                  <TextInput
                    value={prodStock}
                    onChangeText={setProdStock}
                    keyboardType="numeric"
                    placeholder="Opening Qty"
                    style={[styles.input, { flex: 1 }]}
                  />
                  <TextInput
                    value={prodPrice}
                    onChangeText={setProdPrice}
                    keyboardType="numeric"
                    placeholder="Unit Cost ₹"
                    style={[styles.input, { flex: 1 }]}
                  />
                </View>
                <TouchableOpacity
                  onPress={async () => {
                    if (!prodName.trim()) return;
                    await addInventoryProduct({
                      name: prodName,
                      category: 'Housekeeping',
                      unit: 'pcs',
                      currentStock: Number(prodStock) || 0,
                      minStockLevel: 5,
                      unitPrice: Number(prodPrice) || 0,
                    });
                    setProdName('');
                  }}
                  style={styles.primaryBtn}
                >
                  <Text style={styles.primaryBtnText}>+ Add Stock Item</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.card}>
                <Text style={styles.cardTitle}>
                  Live Store Inventory ({state.inventoryProducts.length})
                </Text>
                {state.inventoryProducts.map((p) => {
                  const isLow = Number(p.currentStock) <= Number(p.minStockLevel || 5);
                  return (
                    <View key={p.id} style={styles.rowItem}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.rowTitle}>{p.name}</Text>
                        <Text style={[styles.rowSub, isLow && { color: COLORS.rose }]}>
                          Stock: {p.currentStock} {p.unit || 'pcs'}{' '}
                          {isLow ? '• LOW STOCK' : ''}
                        </Text>
                      </View>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <TouchableOpacity
                          onPress={() => adjustInventoryStock(p.id, -1)}
                          style={styles.qtyBtn}
                        >
                          <Text style={styles.qtyBtnText}>-1</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => adjustInventoryStock(p.id, 5)}
                          style={styles.qtyBtn}
                        >
                          <Text style={styles.qtyBtnText}>+5</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })}
              </View>
            </>
          )}

          {invTab === 'po' && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Record Purchase Order (Stock IN)</Text>
              <TextInput
                value={poSupplier}
                onChangeText={setPoSupplier}
                placeholder="Supplier Name"
                style={styles.input}
              />
              <TextInput
                value={poItem}
                onChangeText={setPoItem}
                placeholder="Item Purchased"
                style={styles.input}
              />
              <View style={styles.twoCol}>
                <TextInput
                  value={poQty}
                  onChangeText={setPoQty}
                  keyboardType="numeric"
                  placeholder="Qty"
                  style={[styles.input, { flex: 1 }]}
                />
                <TextInput
                  value={poCost}
                  onChangeText={setPoCost}
                  keyboardType="numeric"
                  placeholder="Total ₹"
                  style={[styles.input, { flex: 1 }]}
                />
              </View>
              <TouchableOpacity
                onPress={async () => {
                  if (!poItem.trim()) return;
                  await addInventoryPurchase({
                    supplierName: poSupplier || 'General Vendor',
                    itemName: poItem,
                    quantity: Number(poQty) || 1,
                    totalAmount: Number(poCost) || 0,
                  });
                  setPoItem('');
                }}
                style={styles.primaryBtn}
              >
                <Text style={styles.primaryBtnText}>+ Save Purchase Order</Text>
              </TouchableOpacity>

              <DateFilterBar
                activeFilter={dateFilter}
                onChangeFilter={setDateFilter}
                fromDate={fromDate}
                toDate={toDate}
                onChangeFromDate={setFromDate}
                onChangeToDate={setToDate}
                searchQuery={searchQuery}
                onChangeSearch={setSearchQuery}
                searchPlaceholder="Search supplier, item..."
                embedded
              />
              {state.inventoryPurchases
                .filter((po: any) => matchesQuickDateFilter(po.date || po.createdAt, dateFilter, fromDate, toDate))
                .filter((po: any) => !searchQuery.trim() || `${po.supplier || po.supplierName || ''} ${po.itemName || po.item || ''}`.toLowerCase().includes(searchQuery.trim().toLowerCase()))
                .map((po) => (
                <View key={po.id} style={styles.rowItem}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>
                      {po.itemName} (×{po.quantity})
                    </Text>
                    <Text style={styles.rowSub}>
                      {po.supplierName} • {po.date}
                    </Text>
                  </View>
                  <Text style={styles.amtText}>₹{po.totalAmount}</Text>
                </View>
              ))}
            </View>
          )}

          {invTab === 'vendors' && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Verified Suppliers & Vendors</Text>
              <TextInput
                value={vndName}
                onChangeText={setVndName}
                placeholder="Vendor Name"
                style={styles.input}
              />
              <View style={styles.twoCol}>
                <TextInput
                  value={vndPhone}
                  onChangeText={setVndPhone}
                  keyboardType="phone-pad"
                  placeholder="Mobile"
                  style={[styles.input, { flex: 1 }]}
                />
                <TextInput
                  value={vndCat}
                  onChangeText={setVndCat}
                  placeholder="Supply Category"
                  style={[styles.input, { flex: 1.2 }]}
                />
              </View>
              <TouchableOpacity
                onPress={async () => {
                  if (!vndName.trim()) return;
                  await addVendorRecord({
                    name: vndName,
                    phone: vndPhone,
                    category: vndCat,
                  });
                  setVndName('');
                }}
                style={styles.primaryBtn}
              >
                <Text style={styles.primaryBtnText}>+ Add Supplier</Text>
              </TouchableOpacity>
              {state.vendors.map((v) => (
                <View key={v.id} style={styles.rowItem}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>{v.name}</Text>
                    <Text style={styles.rowSub}>
                      {v.category} • {v.phone}
                    </Text>
                  </View>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      </View>
    );
  }

  // ---------------- 4. OTA CHANNEL MANAGER ----------------
  const otaBookings = state.bookings.filter(
    (b) => b.bookingSource && !['Direct', 'Walk-in'].includes(b.bookingSource)
  );

  return (
    <View style={styles.root}>
      <SubTabStrip
        activeId={otaTab}
        onSelect={(id) => setOtaTab(id as any)}
        tabs={[
          { id: 'calendar', label: 'Rate Calendar' },
          { id: 'channels', label: 'Connected OTAs', count: state.otaChannels.length, Icon: Globe2 },
          { id: 'agents', label: 'Travel Agents', count: state.travelAgents.length },
          { id: 'feed', label: 'OTA Bookings', count: otaBookings.length },
        ]}
      />
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {otaTab === 'calendar' && <OtaRateCalendar />}
        {otaTab === 'channels' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Connect / Sync OTA Channel</Text>
            <View style={styles.twoCol}>
              <TextInput
                value={otaName}
                onChangeText={setOtaName}
                placeholder="OTA Name (MMT / Booking.com)"
                style={[styles.input, { flex: 1.5 }]}
              />
              <TextInput
                value={otaComm}
                onChangeText={setOtaComm}
                keyboardType="numeric"
                placeholder="Comm %"
                style={[styles.input, { flex: 0.8 }]}
              />
            </View>
            <TouchableOpacity
              onPress={async () => {
                await upsertOtaChannel({
                  name: otaName,
                  commissionPct: Number(otaComm) || 15,
                  status: 'Connected',
                });
                Alert.alert('Synced', `${otaName} channel active.`);
              }}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryBtnText}>Sync OTA Channel</Text>
            </TouchableOpacity>
            {state.otaChannels.map((ch) => (
              <View key={ch.id} style={styles.rowItem}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{ch.name}</Text>
                  <Text style={styles.rowSub}>Commission: {ch.commissionPct || 15}%</Text>
                </View>
                <Text style={[styles.badgeTag, { color: COLORS.emerald }]}>CONNECTED</Text>
              </View>
            ))}
          </View>
        )}

        {otaTab === 'agents' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Travel Agents & Corporate Partners</Text>
            <View style={styles.twoCol}>
              <TextInput
                value={agName}
                onChangeText={setAgName}
                placeholder="Agent Name"
                style={[styles.input, { flex: 1 }]}
              />
              <TextInput
                value={agAgency}
                onChangeText={setAgAgency}
                placeholder="Agency Name"
                style={[styles.input, { flex: 1 }]}
              />
            </View>
            <View style={styles.twoCol}>
              <TextInput
                value={agMobile}
                onChangeText={setAgMobile}
                keyboardType="phone-pad"
                placeholder="Mobile"
                style={[styles.input, { flex: 1 }]}
              />
              <TextInput
                value={agComm}
                onChangeText={setAgComm}
                keyboardType="numeric"
                placeholder="Commission %"
                style={[styles.input, { flex: 1 }]}
              />
            </View>
            <TouchableOpacity
              onPress={async () => {
                if (!agName.trim()) return;
                await addTravelAgent({
                  name: agName,
                  agencyName: agAgency || agName,
                  phone: agMobile,
                  commissionRate: Number(agComm) || 10,
                });
                setAgName('');
              }}
              style={styles.primaryBtn}
            >
              <Text style={styles.primaryBtnText}>+ Add Travel Agent</Text>
            </TouchableOpacity>
            {state.travelAgents.map((ag) => (
              <View key={ag.id} style={styles.rowItem}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>
                    {ag.name} ({ag.agencyName || 'Partner'})
                  </Text>
                  <Text style={styles.rowSub}>
                    {ag.phone} • Commission: {ag.commissionRate || 0}%
                  </Text>
                </View>
              </View>
            ))}
          </View>
        )}

        {otaTab === 'feed' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>OTA & Agency Booking Feed</Text>
            <DateFilterBar
              activeFilter={dateFilter}
              onChangeFilter={setDateFilter}
              fromDate={fromDate}
              toDate={toDate}
              onChangeFromDate={setFromDate}
              onChangeToDate={setToDate}
              searchQuery={searchQuery}
              onChangeSearch={setSearchQuery}
              searchPlaceholder="Search guest, OTA, room..."
              embedded
              showForward
              showUpcoming
              />
            {otaBookings.length === 0 ? (
              <Text style={styles.emptyText}>No external OTA bookings recorded yet.</Text>
            ) : (
              otaBookings
                .filter((b) => matchesQuickDateFilter(b.checkInDate || b.bookingDate, dateFilter, fromDate, toDate))
                .filter((b) => !searchQuery.trim() || `${b.guestName} ${b.bookingSource || ''} ${b.roomNumber || ''} ${b.mobile || ''}`.toLowerCase().includes(searchQuery.trim().toLowerCase()))
                .map((b) => (
                <View key={b.id} style={styles.rowItem}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>
                      {b.guestName} • Rm {b.roomNumber}
                    </Text>
                    <Text style={styles.rowSub}>
                      {b.bookingSource} • {b.checkInDate} → {b.checkOutDate}
                    </Text>
                  </View>
                  <Text style={styles.amtText}>₹{b.totalPayable || b.bookingAmount || 0}</Text>
                </View>
              ))
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  scroll: { padding: 12, gap: 12, paddingBottom: 28 },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.textPrimary,
    marginBottom: 10,
  },
  twoCol: { flexDirection: 'row', gap: 8 },
  hkKpiRow: {
    flexDirection: 'row',
    gap: 8,
    paddingBottom: 2,
  },
  hkKpiCard: {
    width: 112,
    borderRadius: 13,
    paddingHorizontal: 11,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.05)',
  },
  hkKpiVal: { fontSize: 17, fontWeight: '900' },
  hkKpiLabel: { fontSize: 10.5, fontWeight: '700', color: COLORS.textSecondary, marginTop: 2 },
  input: {
    height: 43,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: '#FCFAF6',
    paddingHorizontal: 11,
    paddingVertical: 0,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textPrimary,
    marginBottom: 9,
  },
  primaryBtn: {
    minHeight: 44,
    borderRadius: 12,
    backgroundColor: COLORS.gold,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: COLORS.goldDark,
    marginBottom: 6,
  },
  primaryBtnText: { fontSize: 12.5, fontWeight: '800', color: COLORS.espresso },
  rowItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#F2EDE3',
    gap: 8,
  },
  rowTitle: { fontSize: 13, fontWeight: '800', color: COLORS.textPrimary },
  rowSub: { fontSize: 11, color: COLORS.textSecondary, marginTop: 2 },
  amtText: { fontSize: 13.5, fontWeight: '900', color: COLORS.goldDark },
  badgeTag: { fontSize: 10.5, fontWeight: '800', color: COLORS.goldDark },
  smallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
  },
  smallBtnText: { fontSize: 11, fontWeight: '800', color: '#FFFFFF' },
  toggleBtn: {
    flex: 1.2,
    height: 43,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  toggleBtnText: { fontSize: 11.5, fontWeight: '800', color: COLORS.textPrimary },
  qtyBtn: {
    minWidth: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#F1EEE8',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  qtyBtnText: { fontSize: 13, fontWeight: '900', color: COLORS.espresso },
  qtyVal: { fontSize: 13, fontWeight: '800', minWidth: 18, textAlign: 'center' },
  emptyText: { fontSize: 12, color: COLORS.textMuted, paddingVertical: 10 },
});
