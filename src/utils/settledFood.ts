import { Invoice, PosOrder } from '../types/pms';

/**
 * After a Split Room & Food checkout, the server finalizes a separate Food invoice (-F).
 * If that checkout is later undone, the -F invoice stays settled (web /admin parity:
 * "Separate Food Invoice already finalized & paid — excluded from re-billing").
 * This helper removes those already-settled POS orders from the stay folio preview.
 */
export function excludeSettledFoodOrders(
  posOrders: PosOrder[],
  invoices: Invoice[],
  stayIds: Array<string | undefined | null>,
  roomNumbers: string[] = []
): PosOrder[] {
  const ids = new Set(stayIds.filter(Boolean).map(String));
  if (ids.size === 0) return posOrders;
  const settledFood = invoices.filter((inv: any) => {
    if (!inv) return false;
    const status = String(inv.invoiceStatus || '').toLowerCase();
    if (status === 'superseded' || status === 'cancelled' || inv.isSuperseded) return false;
    if (inv.documentType === 'CreditNote' || inv.invoiceType === 'Credit Note') return false;
    const isFood =
      String(inv.invoiceNumber || '').toUpperCase().endsWith('-F') ||
      String(inv.invoiceScope || '').toLowerCase() === 'food_only' ||
      String(inv.id || '').startsWith('INV-FOOD-');
    if (!isFood) return false;
    return ids.has(String(inv.bookingId || '')) || ids.has(String(inv.checkInId || ''));
  });
  if (settledFood.length === 0) return posOrders;

  const cutoffMs = Math.max(
    ...settledFood.map((inv: any) => {
      const t = new Date(inv.finalizedAt || inv.createdAt || inv.updatedAt || '').getTime();
      return Number.isFinite(t) ? t : Number.POSITIVE_INFINITY;
    })
  );
  const roomSet = new Set(roomNumbers.map((r) => String(r).trim()).filter(Boolean));

  return posOrders.filter((o: any) => {
    const belongs =
      ids.has(String(o.bookingId || '')) ||
      ids.has(String(o.checkInId || o.checkinId || '')) ||
      (o.postToRoomBill && roomSet.has(String(o.roomNumber || '').trim()));
    if (!belongs) return true;
    const t = new Date(o.createdAt || o.dateTime || '').getTime();
    if (!Number.isFinite(t) || !Number.isFinite(cutoffMs)) return false;
    return t > cutoffMs;
  });
}

/**
 * Money still owed on a stay's separate food bills (-F). Those bills are not part of the room
 * check-out total, so the check-out screen must remind staff to collect them.
 */
export function pendingSeparateFoodBills(
  invoices: Invoice[],
  stayIds: Array<string | undefined | null>
): { due: number; numbers: string[] } {
  const ids = new Set(stayIds.filter(Boolean).map(String));
  let due = 0;
  const numbers: string[] = [];
  if (ids.size === 0) return { due, numbers };
  invoices.forEach((inv: any) => {
    if (!inv || String(inv.id || '').startsWith('FOLIO-')) return;
    const status = String(inv.invoiceStatus || '').toLowerCase();
    if (status === 'superseded' || status === 'cancelled' || inv.isSuperseded || inv.isCancelled) return;
    if (inv.documentType === 'CreditNote' || inv.invoiceType === 'Credit Note' || inv.isCreditNote) return;
    const isFood =
      String(inv.invoiceNumber || '').toUpperCase().endsWith('-F') ||
      String(inv.invoiceScope || '').toLowerCase() === 'food_only' ||
      String(inv.id || '').startsWith('INV-FOOD-');
    if (!isFood) return;
    if (!(ids.has(String(inv.bookingId || '')) || ids.has(String(inv.checkInId || inv.checkinId || '')))) return;
    const gross = Math.max(0, Number(inv.finalAmount ?? inv.grandTotal ?? inv.totalAmount ?? 0) || 0);
    const paid = Math.max(
      0,
      Number(inv.paidAmount ?? inv.amountPaid ?? (String(inv.paymentStatus || '').toLowerCase() === 'paid' ? gross : 0)) || 0
    );
    const owed = Math.round((gross - paid) * 100) / 100;
    if (owed > 0.009) {
      due = Math.round((due + owed) * 100) / 100;
      numbers.push(String(inv.invoiceNumber || inv.id || ''));
    }
  });
  return { due, numbers };
}
