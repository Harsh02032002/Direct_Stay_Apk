/**
 * DirectStay POS Printable HTML Templates (80mm Thermal KOT, 80mm Food Bill, A4 Food Tax Invoice, QR Standee).
 * Used with `mobilePrint.printHtml` and `mobilePrint.sharePdfFromHtml`.
 */
import type { HotelProfile, PosOrder } from '../types/pms';
import { formatMoney as formatMoneyRaw } from './billCalculator';
const formatMoney = (n: number | undefined | null): string => `₹${formatMoneyRaw(Number(n) || 0)}`;
import { computePosDisplayTaxBreakdown, resolveOrderItemName, resolveOrderItemPrice, resolveOrderItemQty } from './posBilling';

const esc = (s: unknown): string =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

export function renderPosKotThermalHtml(order: PosOrder, hotel: HotelProfile | null): string {
  const outlet = hotel?.posOutletName || hotel?.name || 'DirectStay Kitchen';
  const targetLabel = order.roomNumber
    ? `ROOM ${order.roomNumber}`
    : order.tableNumber
    ? `TABLE ${order.tableNumber}`
    : order.orderType;
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /><title>KOT ${esc(order.orderNumber || order.id)}</title>
<style>
  @page { size: 80mm auto; margin: 3mm; }
  body { font-family: 'Courier New', monospace; width: 72mm; margin: 0 auto; color: #000; font-size: 12px; }
  .c { text-align: center; }
  .b { font-weight: 800; }
  .line { border-top: 1px dashed #000; margin: 6px 0; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 3px 0; vertical-align: top; }
  .qty { text-align: right; font-weight: 800; font-size: 14px; }
</style></head>
<body>
  <div class="c b" style="font-size:15px;">KITCHEN ORDER TICKET (KOT)</div>
  <div class="c">${esc(outlet)}</div>
  <div class="line"></div>
  <div><b>KOT #:</b> ${esc((order as any).kotNumber || order.orderNumber || order.id)}</div>
  <div><b>MODE:</b> ${esc(order.orderType)} &bull; <b>${esc(targetLabel)}</b></div>
  <div><b>GUEST:</b> ${esc(order.guestName || 'Walk-in')}</div>
  ${(order as any).waiterName ? `<div><b>WAITER:</b> ${esc((order as any).waiterName)}</div>` : ''}
  <div><b>TIME:</b> ${esc(order.dateTime || order.date || '')}</div>
  <div class="line"></div>
  <table>
    <tr><td class="b">ITEM</td><td class="qty">QTY</td></tr>
    ${(order.items || [])
      .map(
        (it: any) =>
          `<tr><td><b>${esc(resolveOrderItemName(it))}</b>${it.variant ? ` (${esc(it.variant)})` : ''}${
            it.notes ? `<br/><small>Note: ${esc(it.notes)}</small>` : ''
          }</td><td class="qty">x${resolveOrderItemQty(it)}</td></tr>`
      )
      .join('')}
  </table>
  ${
    (order as any).instructions
      ? `<div class="line"></div><div><b>INSTRUCTIONS:</b> ${esc((order as any).instructions)}</div>`
      : ''
  }
  <div class="line"></div>
  <div class="c">*** DirectStay POS Kitchen Copy ***</div>
</body></html>`;
}

export function renderPosFoodInvoiceHtml(
  order: PosOrder,
  hotel: HotelProfile | null,
  format: 'thermal' | 'a4' = 'thermal'
): string {
  // Restaurant name, logo and FSSAI number from POS settings (same as /admin food bills).
  const outlet =
    String(hotel?.posRestaurantName || '').trim() || hotel?.posOutletName || hotel?.name || 'DirectStay Restaurant';
  const logo = String(hotel?.posLogoUrl || hotel?.logoUrl || '').trim();
  const safeLogo = /^(https:\/\/|data:image\/)/i.test(logo) ? logo : '';
  const fssai = String(hotel?.posFssaiNumber || '').trim();
  const tax = computePosDisplayTaxBreakdown(order, hotel?.foodGstRate ?? 5);
  const targetLabel = order.roomNumber
    ? `Room ${order.roomNumber}`
    : order.tableNumber
    ? `Table ${order.tableNumber}`
    : order.orderType;

  if (format === 'a4') {
    return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /><title>Food Invoice ${esc(order.orderNumber || order.id)}</title>
<style>
  @page { size: A4 portrait; margin: 14mm; }
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; color: #17120F; font-size: 12px; margin: 0; }
  .head { display: flex; justify-content: space-between; border-bottom: 2px solid #C49A3A; padding-bottom: 12px; margin-bottom: 14px; }
  .brand { font-size: 20px; font-weight: 800; }
  .meta { color: #57534E; font-size: 11px; margin-top: 3px; }
  .badge { background: #17120F; color: #F5D88A; padding: 6px 12px; border-radius: 8px; font-weight: 800; font-size: 12px; display: inline-block; }
  table { width: 100%; border-collapse: collapse; margin-top: 12px; }
  th { background: #17120F; color: #F5D88A; padding: 8px; text-align: left; font-size: 11px; }
  td { border-bottom: 1px solid #E7E5E4; padding: 8px; }
  .r { text-align: right; }
  .summary { width: 280px; margin-left: auto; margin-top: 14px; border: 1px solid #E8DEC8; border-radius: 10px; padding: 10px 14px; background: #FAF7F0; }
  .srow { display: flex; justify-content: space-between; padding: 4px 0; }
  .sgrand { border-top: 1.5px solid #C49A3A; margin-top: 6px; padding-top: 8px; font-size: 15px; font-weight: 800; }
</style></head>
<body>
  <div class="head">
    <div style="display:flex;gap:12px;align-items:flex-start;">
      ${safeLogo ? `<img src="${esc(safeLogo)}" alt="" style="max-height:64px;max-width:120px;object-fit:contain;" />` : ''}
      <div>
      <div class="brand">${esc(outlet)}</div>
      ${hotel?.address ? `<div class="meta">${esc(hotel.address)}</div>` : ''}
      ${hotel?.phoneNumber || hotel?.phone ? `<div class="meta">Ph: ${esc(hotel.phoneNumber || hotel.phone)}</div>` : ''}
      ${hotel?.gstNumber ? `<div class="meta"><b>GSTIN:</b> ${esc(hotel.gstNumber)} &bull; SAC ${esc(hotel.fnbSacCode || '996331')}</div>` : ''}
      ${fssai ? `<div class="meta"><b>FSSAI Lic. No.:</b> ${esc(fssai)}</div>` : ''}
      </div>
    </div>
    <div style="text-align:right">
      <div class="badge">${tax.isNoGst ? 'FOOD BILL OF SUPPLY' : 'F&amp;B TAX INVOICE'}</div>
      <div class="meta" style="margin-top:8px;"><b>Invoice #:</b> ${esc(order.orderNumber || order.id)}</div>
      <div class="meta"><b>Date:</b> ${esc(order.dateTime || order.date || '')}</div>
      <div class="meta"><b>Mode:</b> ${esc(order.orderType)} (${esc(targetLabel)})</div>
      <div class="meta"><b>Guest:</b> ${esc(order.guestName || 'Walk-in Guest')}</div>
    </div>
  </div>
  <table>
    <thead><tr><th>#</th><th>Item Description</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Amount</th></tr></thead>
    <tbody>
      ${(order.items || [])
        .map((it: any, idx: number) => {
          const qty = resolveOrderItemQty(it);
          const rate = resolveOrderItemPrice(it);
          const total = Number(it.total ?? rate * qty);
          return `<tr><td>${idx + 1}</td><td><b>${esc(resolveOrderItemName(it))}</b>${
            it.variant ? ` (${esc(it.variant)})` : ''
          }</td><td class="r">${qty}</td><td class="r">${formatMoney(rate)}</td><td class="r"><b>${formatMoney(total)}</b></td></tr>`;
        })
        .join('')}
    </tbody>
  </table>
  <div class="summary">
    <div class="srow"><span>Subtotal</span><b>${formatMoney(tax.subtotal)}</b></div>
    ${tax.discount > 0 ? `<div class="srow"><span>Discount</span><b>-${formatMoney(tax.discount)}</b></div>` : ''}
    ${tax.packaging > 0 ? `<div class="srow"><span>Packaging</span><b>${formatMoney(tax.packaging)}</b></div>` : ''}
    ${
      !tax.isNoGst
        ? `<div class="srow"><span>CGST (${tax.halfGstPct}%)</span><b>${formatMoney(tax.cgst)}</b></div>
           <div class="srow"><span>SGST (${tax.halfGstPct}%)</span><b>${formatMoney(tax.sgst)}</b></div>`
        : ''
    }
    <div class="srow sgrand"><span>Grand Total</span><span>${formatMoney(tax.grandTotal)}</span></div>
    <div class="srow" style="font-size:11px;color:#57534E;"><span>Status (${esc(order.paymentMethod || 'Cash')})</span><b>${esc(order.paymentStatus)}</b></div>
  </div>
  <p style="margin-top:24px;text-align:center;color:#78716C;font-size:11px;">Thank you for dining with ${esc(outlet)}!</p>
</body></html>`;
  }

  // 80mm Thermal Food Bill
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /><title>Bill ${esc(order.orderNumber || order.id)}</title>
<style>
  @page { size: 80mm auto; margin: 3mm; }
  body { font-family: 'Courier New', monospace; width: 72mm; margin: 0 auto; color: #000; font-size: 11.5px; }
  .c { text-align: center; } .b { font-weight: 800; } .r { text-align: right; }
  .line { border-top: 1px dashed #000; margin: 6px 0; }
  table { width: 100%; border-collapse: collapse; }
  td { padding: 2.5px 0; }
</style></head>
<body>
  ${safeLogo ? `<div class="c"><img src="${esc(safeLogo)}" alt="" style="max-height:44px;max-width:60mm;object-fit:contain;" /></div>` : ''}
  <div class="c b" style="font-size:14px;">${esc(outlet)}</div>
  ${hotel?.address ? `<div class="c" style="font-size:10px;">${esc(hotel.address)}</div>` : ''}
  ${hotel?.gstNumber ? `<div class="c" style="font-size:10px;">GSTIN: ${esc(hotel.gstNumber)}</div>` : ''}
  ${fssai ? `<div class="c" style="font-size:10px;">FSSAI Lic. No.: ${esc(fssai)}</div>` : ''}
  <div class="line"></div>
  <div><b>Bill #:</b> ${esc(order.orderNumber || order.id)}</div>
  <div><b>Date:</b> ${esc(order.dateTime || order.date || '')}</div>
  <div><b>Mode:</b> ${esc(order.orderType)} • ${esc(targetLabel)}</div>
  <div><b>Guest:</b> ${esc(order.guestName || 'Walk-in')}</div>
  <div class="line"></div>
  <table>
    <tr class="b"><td>ITEM</td><td class="r">QTY</td><td class="r">AMT</td></tr>
    ${(order.items || [])
      .map((it: any) => {
        const qty = resolveOrderItemQty(it);
        const amt = Number(it.total ?? resolveOrderItemPrice(it) * qty);
        return `<tr><td>${esc(resolveOrderItemName(it))}</td><td class="r">${qty}</td><td class="r">${formatMoney(amt)}</td></tr>`;
      })
      .join('')}
  </table>
  <div class="line"></div>
  <table>
    <tr><td>Subtotal</td><td class="r">${formatMoney(tax.subtotal)}</td></tr>
    ${tax.discount > 0 ? `<tr><td>Discount</td><td class="r">-${formatMoney(tax.discount)}</td></tr>` : ''}
    ${tax.packaging > 0 ? `<tr><td>Packaging</td><td class="r">${formatMoney(tax.packaging)}</td></tr>` : ''}
    ${
      !tax.isNoGst
        ? `<tr><td>CGST (${tax.halfGstPct}%)</td><td class="r">${formatMoney(tax.cgst)}</td></tr>
           <tr><td>SGST (${tax.halfGstPct}%)</td><td class="r">${formatMoney(tax.sgst)}</td></tr>`
        : ''
    }
    <tr class="b" style="font-size:14px;"><td>GRAND TOTAL</td><td class="r">${formatMoney(tax.grandTotal)}</td></tr>
    <tr><td>Payment (${esc(order.paymentMethod || 'Cash')})</td><td class="r">${esc(order.paymentStatus)}</td></tr>
  </table>
  <div class="line"></div>
  <div class="c">Thank you! Visit Again</div>
</body></html>`;
}

export function renderDigitalMenuQrStandeeHtml(params: {
  hotelName: string;
  outletName: string;
  menuUrl: string;
  qrImageUrl: string;
  tableOrRoomLabel?: string;
}): string {
  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /><title>Digital Menu QR Standee</title>
<style>
  @page { size: A5 portrait; margin: 12mm; }
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif; text-align: center; color: #17120F; background: #FAF7F0; padding: 24px; }
  .card { border: 3px solid #C49A3A; background: #FFF; border-radius: 20px; padding: 28px 22px; max-width: 360px; margin: 0 auto; }
  .brand { font-size: 22px; font-weight: 900; color: #17120F; }
  .outlet { font-size: 13px; color: #8A6518; font-weight: 700; margin-top: 4px; text-transform: uppercase; letter-spacing: 1px; }
  .qr { width: 220px; height: 220px; margin: 20px auto; border: 6px solid #17120F; border-radius: 14px; padding: 8px; background: #FFF; }
  .cta { background: #17120F; color: #F5D88A; font-weight: 800; padding: 10px 18px; border-radius: 12px; display: inline-block; font-size: 13px; }
  .url { font-size: 10px; color: #78716C; margin-top: 12px; word-break: break-all; }
</style></head>
<body>
  <div class="card">
    <div class="brand">${esc(params.hotelName)}</div>
    <div class="outlet">${esc(params.outletName)}</div>
    ${params.tableOrRoomLabel ? `<div style="margin-top:8px;font-weight:800;font-size:15px;">${esc(params.tableOrRoomLabel)}</div>` : ''}
    <img class="qr" src="${esc(params.qrImageUrl)}" alt="Digital Menu QR" />
    <div class="cta">SCAN FOR DIGITAL F&amp;B MENU</div>
    <div class="url">${esc(params.menuUrl)}</div>
  </div>
</body></html>`;
}

/**
 * Separate Food Bill for a stay (like /admin's "Food Bill" button): every
 * non-voided POS order posted to this stay, item-wise, with food GST, on one A4 bill.
 * Returns null when the stay has no food orders.
 */
export function renderStayFoodBillHtml(params: {
  posOrders: PosOrder[];
  stayIds: Array<string | undefined | null>;
  roomNumber?: string;
  checkInDate?: string;
  checkOutDate?: string;
  guestName?: string;
  billNumber?: string;
  hotel: HotelProfile | null;
}): string | null {
  const ids = new Set(params.stayIds.filter(Boolean).map(String));
  const rooms = String(params.roomNumber || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const inRange = (o: any) => {
    const d = String(o.date || o.orderDate || o.dateTime || '').slice(0, 10);
    if (!d || !params.checkInDate) return true;
    return d >= params.checkInDate && (!params.checkOutDate || d <= params.checkOutDate);
  };
  const orders = (params.posOrders || []).filter((o: any) => {
    const st = String(o.status || '').toLowerCase();
    const ks = String(o.kotStatus || '').toLowerCase();
    if (o.isVoided || o.voidedAt || o.isCancelled || st === 'void' || st === 'voided' || st === 'cancelled' || ks === 'cancelled') return false;
    if (o.bookingId && ids.has(String(o.bookingId))) return true;
    if (o.checkInId && ids.has(String(o.checkInId))) return true;
    return (
      !o.bookingId &&
      o.orderType === 'Room Service' &&
      rooms.includes(String(o.roomNumber || '').trim()) &&
      inRange(o)
    );
  });
  if (orders.length === 0) return null;
  const sum = (k: string) => orders.reduce((s, o: any) => s + (Number(o[k]) || 0), 0);
  const taxAmount = orders.reduce((s, o: any) => s + (Number(o.taxAmount ?? o.gstAmount) || 0), 0);
  const grand = orders.reduce((s, o: any) => s + (Number(o.grandTotal ?? o.totalAmount) || 0), 0);
  const paid = sum('amountPaid');
  const firstRate = orders.find((o: any) => Number(o.gstRate) > 0) as any;
  const merged: any = {
    id: params.billNumber || 'FOOD',
    orderNumber: params.billNumber ? `${params.billNumber}-FOOD` : `FOOD-${orders.length}`,
    orderType: 'Room Service',
    roomNumber: params.roomNumber,
    guestName: params.guestName,
    date: [params.checkInDate, params.checkOutDate].filter(Boolean).join(' → '),
    items: orders.flatMap((o: any) => o.items || []),
    subtotal: sum('subtotal'),
    discount: sum('discount'),
    packagingCharge: sum('packagingCharge'),
    taxAmount,
    gstRate: firstRate ? Number(firstRate.gstRate) : undefined,
    isWithoutGst: taxAmount <= 0,
    totalAmount: grand,
    grandTotal: grand,
    amountPaid: paid,
    paymentMethod: 'Room Folio',
    paymentStatus: `${orders.length} order${orders.length > 1 ? 's' : ''} · ${orders.map((o: any) => o.orderNumber || o.id).join(', ')}`,
  };
  return renderPosFoodInvoiceHtml(merged, params.hotel, 'a4');
}
