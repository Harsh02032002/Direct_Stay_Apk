/**
 * DirectStay Mobile — Live v2 End-to-End Data + Calculation Test
 * Runs the SAME flows / payloads / bill engine the mobile app uses, against https://directstay.online.
 *
 * Usage:  npx -y tsx scripts/live-e2e-test.ts
 */
import { calculateBill, normalizeBillSettings, r2, BillCharge } from '../src/utils/billCalculator';
import { buildStayBill } from '../src/utils/stayBilling';
import { excludeSettledFoodOrders } from '../src/utils/settledFood';

const API = 'https://directstay.online';
const USER = process.env.DS_USER || '';
const PASS = process.env.DS_PASS || '';

type Any = Record<string, any>;
const results: Array<{ test: string; check: string; expected: any; actual: any; pass: boolean }> = [];

function check(test: string, chk: string, expected: any, actual: any, tol = 0.5) {
  const pass =
    typeof expected === 'number' && typeof actual === 'number'
      ? Math.abs(expected - actual) <= tol
      : expected === actual;
  results.push({ test, check: chk, expected, actual, pass });
  console.log(`${pass ? '  PASS' : '  FAIL'} | ${test} | ${chk} | expected=${expected} actual=${actual}`);
}

function istToday(offsetDays = 0): string {
  const d = new Date(Date.now() + 5.5 * 3600 * 1000 + offsetDays * 86400000);
  return d.toISOString().slice(0, 10);
}

let session: Any = {};
function headers(extra: Any = {}) {
  return {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'x-session-token': session.token,
    'x-user-role': session.rawRole || 'Admin',
    'x-hotel-id': session.hotelId,
    'x-target-hotel-id': session.hotelId,
    'x-user-name': session.username,
    ...extra,
  };
}

async function post(path: string, body: Any, extraHeaders: Any = {}) {
  const res = await fetch(`${API}${path}`, { method: 'POST', headers: headers(extraHeaders), body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, ok: res.ok && json?.success !== false, json };
}

async function getState(): Promise<Any> {
  const res = await fetch(`${API}/api/db/state?hotelId=${session.hotelId}&_t=${Date.now()}`, { headers: headers() });
  const json = await res.json();
  const raw = json?.data || json || {};
  const by = (arr: any) => (Array.isArray(arr) ? arr.filter((x: Any) => x && (!x.hotelId || x.hotelId === session.hotelId)) : []);
  return {
    hotels: raw.hotels || [],
    rooms: by(raw.rooms),
    bookings: by(raw.bookings),
    checkins: by(raw.checkins),
    invoices: by(raw.invoices),
    posOrders: by(raw.posOrders),
    posItems: by(raw.posItems),
    laundryOrders: by(raw.laundryOrders),
    waterBottles: by(raw.waterBottles),
    travelAgents: by(raw.travelAgents),
  };
}

/** Exact copy of FrontDeskScreen resolveBkgCat (Reservations list segment chips) */
function resolveResCat(b: Any) {
  const raw = String(b.bookingCategory || b.bookingType || '').toLowerCase();
  if (raw.includes('event') || raw.includes('banquet') || b.eventVenueName) return 'event';
  if (raw.includes('group') || b.groupName || (Array.isArray(b.roomNumbers) && b.roomNumbers.length > 1)) return 'group';
  if (raw.includes('corp') || b.companyName) return 'corporate';
  return 'individual';
}
const isPendingReservation = (b: Any) => !b.isCheckedIn && !b.isCompleted && b.status !== 'Cancelled' && b.status !== 'Checked Out';

/** Mirrors PmsContext.createAdvanceBooking (single combined booking, multi-room, hybrid payments) */
async function createAdvanceBooking(state: Any, settings: Any, input: Any) {
  const today = istToday();
  const nights = Math.max(1, Math.round((new Date(input.checkOutDate).getTime() - new Date(input.checkInDate).getTime()) / 86400000));
  const rooms: string[] = input.roomNumbers;
  const pays = input.payments.filter((p: Any) => p.amount > 0).map((p: Any, i: number) => ({ id: `ADV-${Date.now()}-${i}`, amount: r2(p.amount), method: p.method, date: today }));
  const adv = r2(pays.reduce((s: number, p: Any) => s + p.amount, 0));
  const roomCharges: BillCharge[] = rooms.map((rn) => {
    const rm = state.rooms.find((r: Any) => r.number === rn);
    const rate = rooms.length > 1 && rm?.rate ? Number(rm.rate) : Number(input.ratePerNight);
    return { id: `room-${rn}`, kind: 'room', description: `Room ${rn} Charges`, amount: r2(rate * nights), rate, nights, roomNumber: rn };
  });
  const roomGross = r2(roomCharges.reduce((s, c) => s + c.amount, 0));
  const bill = calculateBill({
    charges: roomCharges,
    payments: pays,
    discount: 0,
    gstEnabled: true,
    settings: { ...settings, roomRateIncludesGst: false },
  });
  const prefix = input.bookingCategory === 'group' ? 'GRP-BKG' : input.bookingCategory === 'event' ? 'EVT-BKG' : 'BKG';
  const id = `${prefix}-${Date.now().toString().slice(-6)}`;
  const agentComm = input.travelAgentName ? r2((roomGross * (input.commissionPct || 0)) / 100) : undefined;
  const booking: Any = {
    id,
    bookingNo: id,
    hotelId: session.hotelId,
    guestName: input.guestName,
    customerName: input.guestName,
    mobile: input.mobile,
    email: '',
    checkInDate: input.checkInDate,
    arrivalTime: input.arrivalTime || '12:00 PM',
    checkOutDate: input.checkOutDate,
    departureTime: '11:00 AM',
    nights,
    adults: 2,
    children: 0,
    roomNumber: rooms.join(', '),
    roomNumbers: rooms,
    roomType: state.rooms.find((r: Any) => r.number === rooms[0])?.category || 'Deluxe',
    bookingAmount: roomGross,
    roomSubtotal: roomGross,
    discountAmount: 0,
    gstRate: bill.headlineGstRate,
    gstAmount: bill.totalTax,
    isWithoutGst: false,
    gstInvoice: true,
    taxRate: bill.headlineGstRate,
    taxAmount: bill.totalTax,
    totalPayable: bill.grandTotal,
    advanceAmount: adv,
    amountPaid: adv,
    dueAmount: bill.balance,
    paymentMethod: pays.length > 1 ? pays.map((p: Any) => p.method).join(' + ') : pays[0]?.method || 'UPI',
    payments: pays.map((p: Any) => ({ id: p.id, amount: p.amount, paymentMethod: p.method, date: p.date, notes: 'Advance Payment' })),
    paymentStatus: bill.balance <= 0 ? 'Fully Paid' : adv > 0 ? 'Partially Paid' : 'Unpaid',
    bookingSource: input.bookingSource || 'Direct',
    bookingType: input.bookingType,
    bookingCategory: input.bookingCategory,
    groupName: input.groupName,
    eventVenueName: input.eventVenueName,
    travelAgentName: input.travelAgentName,
    agentCommission: agentComm,
    status: 'Confirmed',
    isCheckedIn: false,
    isCompleted: false,
    bookingDate: today,
    notes: '[E2E TEST]',
  };
  const fresh = await getState();
  const sync = await post('/api/db/sync', { data: { bookings: [booking, ...fresh.bookings] } });
  return { booking, bill, sync, agentComm };
}

async function main() {
  console.log('=== DirectStay Mobile Live v2 E2E Test ===');
  const login = await fetch(`${API}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ username: USER, password: PASS, portalMode: 'admin' }),
  });
  const lj = await login.json();
  if (!lj?.token) throw new Error(`Login failed: ${JSON.stringify(lj)}`);
  session = { token: lj.token, rawRole: lj.rawRole || lj.role, hotelId: lj.hotelId || lj.hotel?.id, username: lj.username || USER };
  console.log(`Logged in as ${session.username} @ ${session.hotelId}`);

  let state = await getState();
  const hotel = state.hotels.find((h: Any) => h.id === session.hotelId) || {};
  const settings = normalizeBillSettings(hotel);
  console.log(`Room GST ${settings.roomGstRate}% | Food GST ${settings.foodGstRate}% | Rooms ${state.rooms.length}`);

  const occupiedNums = new Set<string>();
  state.bookings
    .filter((b: Any) => (b.isCheckedIn || b.status === 'Checked In') && !b.isCompleted)
    .forEach((b: Any) => String(b.roomNumber || '').split(',').forEach((x) => occupiedNums.add(x.trim())));
  const freeRooms = state.rooms.filter(
    (r: Any) => !occupiedNums.has(r.number) && ['Available', 'Clean', 'Reserved'].includes(r.status)
  );
  const allRooms = state.rooms.map((r: Any) => r.number);
  console.log(`Free rooms: ${freeRooms.map((r: Any) => r.number).join(', ') || '(none)'}`);
  const tmr = istToday(1);
  const dayAfter = istToday(2);

  // ---------- TEST 1: Advance (future) + Travel Agent + Hybrid ----------
  console.log('\n--- TEST 1: Future Advance Booking + Travel Agent 10% + Hybrid UPI 500 + Cash 500 ---');
  const t1 = await createAdvanceBooking(state, settings, {
    guestName: 'Test Adv Agent',
    mobile: '9876543211',
    roomNumbers: [allRooms[0]],
    checkInDate: tmr,
    checkOutDate: dayAfter,
    arrivalTime: '02:00 PM',
    ratePerNight: 2000,
    bookingSource: 'Travel Agent',
    travelAgentName: 'Sharma Travels',
    commissionPct: 10,
    bookingType: 'Individual',
    bookingCategory: 'individual',
    payments: [{ amount: 500, method: 'UPI' }, { amount: 500, method: 'Cash' }],
  });
  check('T1 Advance', 'Sync to server', true, t1.sync.ok);
  check('T1 Advance', 'Room tariff', 2000, t1.bill.legacy.roomCharges);
  check('T1 Advance', 'GST 5%', 100, t1.bill.totalTax);
  check('T1 Advance', 'Total payable', 2100, t1.bill.grandTotal);
  check('T1 Advance', 'Advance (hybrid)', 1000, t1.bill.receipts);
  check('T1 Advance', 'Balance due', 1100, t1.bill.balance);
  check('T1 Advance', 'Agent commission', 200, t1.agentComm);

  // ---------- TEST 2: Group multi-room ----------
  console.log('\n--- TEST 2: Group Booking (2 rooms, tomorrow, adv 1000) ---');
  const g1 = allRooms[1] || allRooms[0];
  const g2 = allRooms[2] || allRooms[0];
  const gr1 = Number(state.rooms.find((r: Any) => r.number === g1)?.rate || 0);
  const gr2 = Number(state.rooms.find((r: Any) => r.number === g2)?.rate || 0);
  const t2 = await createAdvanceBooking(state, settings, {
    guestName: 'Test Group Lead',
    mobile: '9876543212',
    roomNumbers: [g1, g2],
    checkInDate: tmr,
    checkOutDate: dayAfter,
    ratePerNight: gr1,
    bookingSource: 'Direct',
    bookingType: 'Group',
    bookingCategory: 'group',
    groupName: 'Verma Family Group',
    payments: [{ amount: 1000, method: 'UPI' }],
  });
  const gExpRoom = r2(gr1 + gr2);
  const gExpTax = r2(gExpRoom * (settings.roomGstRate / 100));
  check('T2 Group', 'Sync to server', true, t2.sync.ok);
  check('T2 Group', `Room tariff (${g1} ₹${gr1} + ${g2} ₹${gr2})`, gExpRoom, t2.bill.legacy.roomCharges);
  check('T2 Group', 'GST', gExpTax, t2.bill.totalTax);
  check('T2 Group', 'Total payable', r2(gExpRoom + gExpTax), t2.bill.grandTotal);
  check('T2 Group', 'Balance due', r2(gExpRoom + gExpTax - 1000), t2.bill.balance);

  // ---------- TEST 3: Event / Banquet ----------
  console.log('\n--- TEST 3: Event / Banquet (₹5000, adv 2000) ---');
  const t3 = await createAdvanceBooking(state, settings, {
    guestName: 'Test Event Host',
    mobile: '9876543213',
    roomNumbers: [allRooms[3] || allRooms[0]],
    checkInDate: tmr,
    checkOutDate: dayAfter,
    ratePerNight: 5000,
    bookingSource: 'Direct',
    bookingType: 'Event',
    bookingCategory: 'event',
    eventVenueName: 'Royal Banquet Hall',
    payments: [{ amount: 2000, method: 'Card' }],
  });
  check('T3 Event', 'Sync to server', true, t3.sync.ok);
  check('T3 Event', 'Total payable', 5250, t3.bill.grandTotal);
  check('T3 Event', 'Balance due', 3250, t3.bill.balance);

  // ---------- Verify lists (re-fetched from server) ----------
  console.log('\n--- Verify Reservations / Groups & Events lists (server data) ---');
  state = await getState();
  const pending = state.bookings.filter(isPendingReservation);
  const f1 = pending.find((b: Any) => b.id === t1.booking.id);
  const f2 = pending.find((b: Any) => b.id === t2.booking.id);
  const f3 = pending.find((b: Any) => b.id === t3.booking.id);
  check('Lists', 'T1 in All Reservations', true, Boolean(f1));
  check('Lists', 'T1 segment', 'individual', f1 ? resolveResCat(f1) : 'missing');
  check('Lists', 'T1 agent saved', 'Sharma Travels', f1?.travelAgentName);
  check('Lists', 'T1 server total', 2100, Number(f1?.totalPayable));
  check('Lists', 'T2 in Reservations → Group chip', 'group', f2 ? resolveResCat(f2) : 'missing');
  check('Lists', 'T2 groupName saved', 'Verma Family Group', f2?.groupName);
  check('Lists', 'T2 both rooms saved', `${g1}, ${g2}`, (f2?.roomNumbers || []).join(', '));
  check('Lists', 'T3 in Reservations → Event chip', 'event', f3 ? resolveResCat(f3) : 'missing');
  check('Lists', 'T3 venue saved', 'Royal Banquet Hall', f3?.eventVenueName);

  // ---------- TEST 4: Walk-in check-in today (v2 authoritative) ----------
  console.log('\n--- TEST 4: Walk-In Check-In Today (v2 /api/billing/stays/checkin) ---');
  const wRoom = freeRooms[0]?.number;
  if (!wRoom) {
    console.log('  SKIP: no free room for walk-in today.');
  } else {
    const today = istToday();
    const ciId = `CHK-${Date.now().toString().slice(-6)}`;
    const grc = await post('/api/grc/allocate', { hotelId: session.hotelId, checkinId: ciId, prefix: settings.grcPrefix });
    const grcNumber = grc.json?.grcNumber || '';
    const ciPays = [{ id: `CI-PAY-${Date.now()}`, amount: 500, method: 'UPI', date: today }];
    const ciPreview = calculateBill({
      charges: [{ id: `room-${wRoom}`, kind: 'room', description: 'Room', amount: 2000, rate: 2000, nights: 1, roomNumber: wRoom }],
      payments: ciPays,
      discount: 0,
      gstEnabled: true,
      settings: { ...settings, roomRateIncludesGst: false },
    });
    const checkin: Any = {
      id: ciId,
      hotelId: session.hotelId,
      bookingId: ciId,
      grcNumber,
      guestName: 'Test Walkin Split',
      mobile: '9876543214',
      phone: '9876543214',
      idType: 'Aadhaar Card',
      aadhaarNumber: '',
      idNumber: '',
      address: 'E2E Test',
      nationality: 'Indian',
      bookingType: 'Individual',
      bookingCategory: 'individual',
      bookingSource: 'Walk-in',
      roomNumber: wRoom,
      roomRate: 2000,
      nights: 1,
      checkInDate: today,
      arrivalTime: '12:00 PM',
      checkOutDate: istToday(1),
      departureTime: '11:00 AM',
      adults: 2,
      children: 0,
      discount: 0,
      advanceAmount: 500,
      paymentMethod: 'UPI',
      payments: ciPays.map((p) => ({ id: p.id, amount: p.amount, paymentMethod: p.method, date: p.date, notes: 'Check-In Payment' })),
      gstRate: ciPreview.headlineGstRate,
      gstAmount: ciPreview.totalTax,
      isWithoutGst: false,
      status: 'Active',
      bookedRooms: [{ roomNumber: wRoom, rate: 2000, ratePerNight: 2000 }],
    };
    const ci = await post(
      '/api/billing/stays/checkin',
      {
        hotelId: session.hotelId,
        idempotencyKey: `e2e-ci-${ciId}`,
        bookingId: ciId,
        checkin,
        roomNumber: wRoom,
        roomNumbers: [wRoom],
        checkInDate: today,
        checkOutDate: istToday(1),
        ratePerNight: 2000,
        discount: 0,
        advanceAmount: 500,
        paymentMethod: 'UPI',
        payments: ciPays,
        gstMode: 'gst_extra',
      },
      { 'x-idempotency-key': `e2e-ci-${ciId}` }
    );
    check('T4 Check-In', `v2 check-in HTTP (${ci.status})`, true, ci.ok);
    if (!ci.ok) console.log('   error:', ci.json?.error);

    state = await getState();
    const bk = state.bookings.find((b: Any) => b.id === ciId);
    const ck = state.checkins.find((c: Any) => c.id === ciId);
    const isClosed = (c: Any) => Boolean(c?.checkedOutDateTime) || c?.isCheckedOut === true || /checked.?out/i.test(String(c?.status || ''));
    check('T4 Check-In', 'Appears In-House (app merged stays)', true, Boolean(ck && !isClosed(ck)));
    check('T4 Check-In', 'GRC allocated', true, Boolean(ck?.grcNumber || bk?.grcNumber));
    const inHouseBill = buildStayBill({ booking: bk, checkin: ck, posOrders: state.posOrders, laundryOrders: state.laundryOrders, waterBottles: state.waterBottles, rooms: state.rooms, settings }).bill;
    check('T4 Check-In', 'In-House Bill', 2100, inHouseBill.grandTotal);
    check('T4 Check-In', 'In-House Paid', 500, inHouseBill.receipts);
    check('T4 Check-In', 'In-House Due', 1600, inHouseBill.balance);
    check('T4 Check-In', 'POS dropdown would list room', true, Boolean(ck && String(ck.roomNumber).split(',').map((s: string) => s.trim()).includes(wRoom)));

    // ---------- TEST 5: POS Room Service post-to-room ----------
    console.log('\n--- TEST 5: POS Room Service → Post to Room Folio (v2 /api/pos/orders) ---');
    const item = state.posItems[0] || { id: 'e2e-item', name: 'Test Thali', price: 150 };
    const price = Number(item.price) || 150;
    const foodTax = r2((price * settings.foodGstRate) / 100);
    const posId = `POS-${Date.now().toString().slice(-6)}`;
    const order: Any = {
      id: posId,
      orderNumber: `KOT-${Date.now().toString().slice(-5)}`,
      hotelId: session.hotelId,
      bookingId: ciId,
      checkInId: ciId,
      checkinId: ciId,
      orderType: 'Room Service',
      roomNumber: wRoom,
      guestName: 'Test Walkin Split',
      customerName: 'Test Walkin Split',
      items: [{ itemId: item.id, name: item.name, itemName: item.name, quantity: 1, qty: 1, price, menuPrice: price, total: price, taxRate: settings.foodGstRate, kitchenStation: 'Main Kitchen', itemStatus: 'Pending' }],
      subtotal: price,
      discount: 0,
      taxAmount: foodTax,
      gstAmount: foodTax,
      gstRate: settings.foodGstRate,
      isWithoutGst: false,
      totalAmount: r2(price + foodTax),
      grandTotal: r2(price + foodTax),
      postToRoomBill: true,
      isPaid: false,
      amountPaid: 0,
      balanceDue: r2(price + foodTax),
      paymentStatus: 'Unpaid (Room Folio)',
      paymentMethod: 'Room Charge',
      payments: [],
      status: 'KOT Sent',
      kotStatus: 'KOT Sent',
      date: today,
      createdAt: new Date().toISOString(),
    };
    const pos = await post('/api/pos/orders', { hotelId: session.hotelId, idempotencyKey: `e2e-${posId}`, order }, { 'x-idempotency-key': `e2e-${posId}` });
    check('T5 POS', `v2 POS order HTTP (${pos.status})`, true, pos.ok);
    if (!pos.ok) console.log('   error:', pos.json?.error);

    state = await getState();
    const bk2 = state.bookings.find((b: Any) => b.id === ciId);
    const ck2 = state.checkins.find((c: Any) => c.id === ciId);
    const preCo = buildStayBill({ booking: bk2, checkin: ck2, posOrders: state.posOrders, laundryOrders: state.laundryOrders, waterBottles: state.waterBottles, rooms: state.rooms, settings });
    check('T5 POS', `Food pre-tax on folio (${item.name})`, price, preCo.bill.legacy.foodCharges);
    console.log(`   Folio now: Grand ₹${preCo.bill.grandTotal} | Paid ₹${preCo.bill.receipts} | Due ₹${preCo.bill.balance}`);

    // ---------- TEST 6: Split Room & Food checkout + Hybrid ----------
    console.log('\n--- TEST 6: Split Room & Food Checkout + Hybrid (v2 /api/billing/checkout/finalize) ---');
    const nonFood = preCo.folio.charges.filter((c) => c.kind !== 'food');
    const foodCh = preCo.folio.charges.filter((c) => c.kind === 'food');
    const roomOnly = calculateBill({ charges: nonFood, payments: [], discount: 0, gstEnabled: true, settings });
    const foodOnly = calculateBill({ charges: foodCh, payments: [], discount: 0, gstEnabled: true, settings: { ...settings, roomGstRate: settings.foodGstRate, taxOnAncillary: true, roomRateIncludesGst: false } });
    const roomDue = r2(roomOnly.grandTotal - Math.min(preCo.bill.receipts, roomOnly.grandTotal));
    const foodDue = foodOnly.grandTotal;
    console.log(`   Expected Room bill ₹${roomOnly.grandTotal} (due ₹${roomDue}) | Food bill ₹${foodOnly.grandTotal} (due ₹${foodDue})`);
    const halfRoom = r2(Math.round(roomDue / 2));
    const coTag = `E2E-CO-${Date.now()}`;
    const splitRoomPayments = [
      { id: `${coTag}-room-1`, amount: halfRoom, method: 'UPI', date: today, note: 'Room Bill Settlement' },
      { id: `${coTag}-room-2`, amount: r2(roomDue - halfRoom), method: 'Cash', date: today, note: 'Room Bill Settlement' },
    ];
    const splitFoodPayments = [{ id: `${coTag}-food-1`, amount: foodDue, method: 'Cash', date: today, note: 'Food Bill Settlement' }];
    const co = await post(
      '/api/billing/checkout/finalize',
      {
        hotelId: session.hotelId,
        idempotencyKey: `e2e-co-${ciId}-${Date.now()}`,
        bookingId: ciId,
        checkinId: ciId,
        checkOutDate: today,
        gstMode: 'gst_extra',
        overrideGstRate: settings.roomGstRate,
        overrideFoodGstRate: settings.foodGstRate,
        discountOverride: 0,
        additionalCharges: [],
        additionalPayments: [],
        splitRoomAndFood: true,
        splitRoomPayments,
        splitFoodPayments,
        foodGstEnabled: true,
      }
    );
    check('T6 Checkout', `v2 split checkout HTTP (${co.status})`, true, co.ok);
    if (!co.ok) console.log('   error:', co.json?.error);
    const inv = co.json?.invoice || co.json?.primaryInvoice || (co.json?.invoices || [])[0];
    const finv = co.json?.foodInvoice || (co.json?.invoices || []).find((i: Any) => String(i.invoiceNumber || '').includes('-F'));
    console.log(`   Server invoices: Room=${inv?.invoiceNumber} ₹${inv?.finalAmount ?? inv?.grandTotal} | Food=${finv?.invoiceNumber} ₹${finv?.finalAmount ?? finv?.grandTotal}`);
    if (inv) check('T6 Checkout', 'Server Room invoice total', roomOnly.grandTotal, Number(inv.finalAmount ?? inv.grandTotal ?? inv.totalAmount));
    if (finv) check('T6 Checkout', 'Server Food invoice total', foodOnly.grandTotal, Number(finv.finalAmount ?? finv.grandTotal ?? finv.totalAmount));

    state = await getState();
    const ck3 = state.checkins.find((c: Any) => c.id === ciId);
    check('T6 Checkout', 'Stay checked-out', true, isClosed(ck3));
    const roomInvSrv = state.invoices.find((i: Any) => i.id === inv?.id);
    if (roomInvSrv) {
      check('T6 Checkout', 'Room invoice paid (no double count)', roomOnly.grandTotal, Number(roomInvSrv.advancePaid ?? roomInvSrv.paidAmount ?? 0));
      check('T6 Checkout', 'Room invoice balance', 0, Number(roomInvSrv.pendingAmount ?? 0));
    }
    const roomStat = state.rooms.find((r: Any) => r.number === wRoom)?.status;
    check('T6 Checkout', `Room ${wRoom} marked Dirty`, 'Dirty', roomStat);
    const stayInvs = state.invoices.filter((i: Any) => (i.bookingId === ciId || i.checkInId === ciId) && i.invoiceStatus !== 'Superseded');
    console.log(`   Invoices on server for stay: ${stayInvs.map((i: Any) => `${i.invoiceNumber}(₹${i.finalAmount})`).join(', ')}`);

    // ---------- TEST 7: Undo checkout ----------
    console.log('\n--- TEST 7: Undo Checkout (v2 /api/billing/checkout/undo) ---');
    const undo = await post('/api/billing/checkout/undo', { hotelId: session.hotelId, stayId: ciId, bookingId: ciId, checkinId: ciId, invoiceId: inv?.id, reason: 'E2E undo test' });
    check('T7 Undo', `v2 undo HTTP (${undo.status})`, true, undo.ok);
    if (!undo.ok) console.log('   error:', undo.json?.error);
    state = await getState();
    const ck4 = state.checkins.find((c: Any) => c.id === ciId);
    check('T7 Undo', 'Back to In-House', true, Boolean(ck4 && !isClosed(ck4)));
    const postUndo = buildStayBill({ booking: undefined as any, checkin: ck4, posOrders: excludeSettledFoodOrders(state.posOrders, state.invoices, [ciId], [wRoom]), laundryOrders: state.laundryOrders, waterBottles: state.waterBottles, rooms: state.rooms, settings }).bill;
    console.log(`   After undo folio: Grand ₹${postUndo.grandTotal} | Paid ₹${postUndo.receipts} | Due ₹${postUndo.balance}`);
    check('T7 Undo', 'Room receipts retained once (500 adv + room settle)', r2(500 + roomDue), postUndo.receipts);
    check('T7 Undo', 'Settled -F food excluded → Due', 0, postUndo.balance);
    check('T7 Undo', `Room ${wRoom} Occupied again`, 'Occupied', state.rooms.find((r: Any) => r.number === wRoom)?.status);
  }

  const passed = results.filter((r) => r.pass).length;
  console.log(`\n=== RESULT: ${passed}/${results.length} checks passed ===`);
  console.log(`Created IDs: ${t1.booking.id}, ${t2.booking.id}, ${t3.booking.id}`);
}

main().catch((e) => {
  console.error('FATAL', e);
  process.exit(1);
});
