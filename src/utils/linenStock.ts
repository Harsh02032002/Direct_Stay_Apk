// Copied from directstay-v2 packages/shared/src/laundry/linenStock.ts (same rules as the server). Keep in step.
/**
 * Hotel linen (bedsheets, towels, ...) tracked by location, on the inventory product itself.
 *
 * Every piece of a tracked product is in exactly one place: clean stock, a room, dirty stock, the in-house
 * laundry, an outside laundry vendor, damaged, or missing. Moving linen never changes the total; only a
 * stock-in (purchase) or a write-off does. These rules run on the server inside the state write lock; the
 * screens use the same functions to show what is possible.
 */

type AnyRec = Record<string, any>;

export type LinenLocation = 'clean' | 'inRooms' | 'dirty' | 'inHouseLaundry' | 'outsideLaundry' | 'damaged' | 'missing';

export const LINEN_LOCATIONS: LinenLocation[] = [
  'clean',
  'inRooms',
  'dirty',
  'inHouseLaundry',
  'outsideLaundry',
  'damaged',
  'missing',
];

export const LINEN_LOCATION_LABEL: Record<LinenLocation, string> = {
  clean: 'Clean Stock',
  inRooms: 'In Rooms',
  dirty: 'Dirty Stock',
  inHouseLaundry: 'In-House Laundry',
  outsideLaundry: 'Outside Laundry',
  damaged: 'Damaged',
  missing: 'Missing',
};

export interface LinenStock {
  clean: number;
  inRooms: number;
  dirty: number;
  inHouseLaundry: number;
  outsideLaundry: number;
  damaged: number;
  missing: number;
  /** Pieces placed in each room (part of inRooms). Opening stock in rooms can stay unassigned. */
  byRoom: Record<string, number>;
}

export type LaundryMode = 'inhouse' | 'outside' | 'both';
export type LinenLaundryType = 'In-House' | 'Outside';

export const LAUNDRY_MODE_LABEL: Record<LaundryMode, string> = {
  inhouse: 'In-House Laundry',
  outside: 'Outside Laundry',
  both: 'Both',
};

/** The hotel's laundry set-up (Property Setup → Laundry Settings). Not chosen yet = both workflows shown. */
export function laundryModeOf(hotel: AnyRec | null | undefined): LaundryMode {
  const v = String(hotel?.laundryMode || '').toLowerCase();
  return v === 'inhouse' || v === 'outside' ? v : 'both';
}

export function laundryTypesAllowed(mode: LaundryMode): LinenLaundryType[] {
  if (mode === 'inhouse') return ['In-House'];
  if (mode === 'outside') return ['Outside'];
  return ['In-House', 'Outside'];
}

export class LinenStockError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LinenStockError';
  }
}

const whole = (v: unknown): number => {
  const x = Math.floor(Number(v));
  return Number.isFinite(x) && x > 0 ? x : 0;
};

export function emptyLinenStock(): LinenStock {
  return { clean: 0, inRooms: 0, dirty: 0, inHouseLaundry: 0, outsideLaundry: 0, damaged: 0, missing: 0, byRoom: {} };
}

export function normalizeLinenStock(raw: unknown): LinenStock {
  const r = (raw && typeof raw === 'object' ? raw : {}) as AnyRec;
  const out = emptyLinenStock();
  for (const loc of LINEN_LOCATIONS) out[loc] = whole(r[loc]);
  const byRoom: Record<string, number> = {};
  if (r.byRoom && typeof r.byRoom === 'object') {
    for (const [room, qty] of Object.entries(r.byRoom as AnyRec)) {
      const q = whole(qty);
      if (room && q > 0) byRoom[String(room)] = q;
    }
  }
  // Never more pieces assigned to rooms than are in rooms.
  let assigned = Object.values(byRoom).reduce((s, q) => s + q, 0);
  if (assigned > out.inRooms) {
    for (const room of Object.keys(byRoom).sort()) {
      if (assigned <= out.inRooms) break;
      const cut = Math.min(byRoom[room], assigned - out.inRooms);
      byRoom[room] -= cut;
      assigned -= cut;
      if (byRoom[room] <= 0) delete byRoom[room];
    }
  }
  out.byRoom = byRoom;
  return out;
}

/** All pieces the hotel owns, wherever they are. */
export function linenTotal(s: LinenStock): number {
  return LINEN_LOCATIONS.reduce((sum, loc) => sum + (s[loc] || 0), 0);
}

export function isLinenTracked(product: AnyRec | null | undefined): boolean {
  return Boolean(product && product.linenTracked === true && product.linenStock && typeof product.linenStock === 'object');
}

export function linenStockOf(product: AnyRec | null | undefined): LinenStock {
  return normalizeLinenStock(product?.linenStock);
}

/** Pieces counted in rooms but not yet placed in a named room (opening stock). */
export function unassignedInRooms(s: LinenStock): number {
  return Math.max(0, s.inRooms - Object.values(s.byRoom).reduce((x, q) => x + q, 0));
}

/** How many pieces can be taken out of a location (for a room: what that room holds plus unassigned ones). */
export function availableAt(s: LinenStock, from: LinenLocation, room?: string): number {
  if (from === 'inRooms') return (room ? s.byRoom[room] || 0 : 0) + unassignedInRooms(s);
  return s[from] || 0;
}

const cloneStock = (s: LinenStock): LinenStock => ({ ...s, byRoom: { ...s.byRoom } });

function takeFrom(s: LinenStock, from: LinenLocation, qty: number, name: string, room?: string): void {
  const have = availableAt(s, from, room);
  if (qty > have) {
    const where = from === 'inRooms' && room ? `Room ${room}` : LINEN_LOCATION_LABEL[from];
    throw new LinenStockError(`Only ${have} ${name} in ${where}; cannot move ${qty}.`);
  }
  s[from] -= qty;
  if (from === 'inRooms' && room) {
    const inRoom = s.byRoom[room] || 0;
    const fromRoom = Math.min(inRoom, qty);
    if (fromRoom > 0) {
      s.byRoom[room] = inRoom - fromRoom;
      if (s.byRoom[room] <= 0) delete s.byRoom[room];
    }
  }
}

function putTo(s: LinenStock, to: LinenLocation, qty: number, room?: string): void {
  s[to] += qty;
  if (to === 'inRooms' && room) s.byRoom[room] = (s.byRoom[room] || 0) + qty;
}

/** Moves pieces between two locations. Throws LinenStockError when there are not enough pieces. */
export function moveLinen(
  stock: LinenStock,
  from: LinenLocation,
  to: LinenLocation,
  qty: number,
  opts: { name?: string; room?: string } = {}
): LinenStock {
  const q = whole(qty);
  if (q <= 0 || q !== Number(qty)) throw new LinenStockError('Enter a whole number of pieces (1 or more).');
  if (from === to) throw new LinenStockError('Choose two different places.');
  const next = cloneStock(normalizeLinenStock(stock));
  takeFrom(next, from, q, opts.name || 'pieces', opts.room);
  putTo(next, to, q, opts.room);
  return next;
}

/** New pieces (purchase / stock in) go to a location, clean stock by default. */
export function addLinen(stock: LinenStock, to: LinenLocation, qty: number): LinenStock {
  const q = whole(qty);
  if (q <= 0 || q !== Number(qty)) throw new LinenStockError('Enter a whole number of pieces (1 or more).');
  const next = cloneStock(normalizeLinenStock(stock));
  next[to] += q;
  return next;
}

/** Pieces leave the hotel's stock (write-off of damaged / missing, or a stock out from clean). */
export function removeLinen(stock: LinenStock, from: LinenLocation, qty: number, name = 'pieces'): LinenStock {
  const q = whole(qty);
  if (q <= 0 || q !== Number(qty)) throw new LinenStockError('Enter a whole number of pieces (1 or more).');
  const next = cloneStock(normalizeLinenStock(stock));
  takeFrom(next, from, q, name);
  return next;
}

/** The product with new location counts; currentStock always equals the total. */
export function withLinenStock<T extends AnyRec>(product: T, stock: LinenStock): T {
  const s = normalizeLinenStock(stock);
  const total = linenTotal(s);
  const min = Number(product.minimumStock ?? product.minStock ?? 0) || 0;
  return {
    ...product,
    linenTracked: true,
    linenStock: s,
    currentStock: total,
    status: s.clean <= 0 ? 'Out of Stock' : s.clean <= min ? 'Low Stock' : 'In Stock',
  };
}

/**
 * A stock in / stock out from the inventory screens on a linen item: new pieces go to Clean Stock, and a
 * stock out can only take clean pieces. Returns null when there are not enough clean pieces.
 */
export function applyLinenStockInOut<T extends AnyRec>(product: T, type: 'IN' | 'OUT', qty: number): T | null {
  const q = whole(qty);
  if (q <= 0) return product;
  const s = linenStockOf(product);
  if (type === 'IN') return withLinenStock(product, addLinen(s, 'clean', q));
  if (s.clean < q) return null;
  return withLinenStock(product, removeLinen(s, 'clean', q));
}

// ---------------------------------------------------------------- laundry batches

export interface LinenBatchItem {
  productId: string;
  name: string;
  quantity: number;
  cleanQty?: number;
  damagedQty?: number;
  missingQty?: number;
}

export function linenItemPending(i: LinenBatchItem): number {
  return Math.max(0, whole(i.quantity) - whole(i.cleanQty) - whole(i.damagedQty) - whole(i.missingQty));
}

export function linenBatchPending(order: AnyRec | null | undefined): number {
  const items: LinenBatchItem[] = Array.isArray(order?.linenItems) ? order!.linenItems : [];
  return items.reduce((s, i) => s + linenItemPending(i), 0);
}

export function isLinenBatch(order: AnyRec | null | undefined): boolean {
  return Boolean(order && order.orderType === 'Hotel Linen Laundry' && order.serverManaged === true && Array.isArray(order.linenItems));
}

export function laundryLocationOf(type: LinenLaundryType): LinenLocation {
  return type === 'In-House' ? 'inHouseLaundry' : 'outsideLaundry';
}

export const IN_HOUSE_STAGES = ['Sent', 'Washing', 'Drying', 'Ironing', 'Ready'] as const;
export type InHouseStage = (typeof IN_HOUSE_STAGES)[number];
