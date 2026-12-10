/**
 * DirectStay POS Billing Engine — 1:1 parity with Web /admin `@directstay/shared/billing/posBilling`.
 */
import { r2 } from './billCalculator';

export interface PosBillItemInput {
  itemId: string;
  name: string;
  qty: number;
  unitPrice: number;
  taxRate?: number;
  itemDiscount?: number;
}

export interface PosBillInput {
  items: PosBillItemInput[];
  packagingCharge?: number;
  discountType?: 'Percent' | 'Fixed';
  discountValue?: number;
  gstEnabled?: boolean;
  defaultGstRate?: number;
  negotiatedFinalTotal?: number | null;
}

export interface PosBillResult {
  rawItemsSubtotal: number;
  itemDiscountsTotal: number;
  netItemsSubtotal: number;
  packagingCharge: number;
  subtotal: number;
  orderDiscount: number;
  totalDiscount: number;
  taxableAmount: number;
  taxAmount: number;
  cgst: number;
  sgst: number;
  grandTotal: number;
  effectiveGstRate: number;
  settlementAdjustment: number;
}

export function resolveOrderItemName(item: any): string {
  if (!item) return 'Menu Item';
  return String(item.name || item.itemName || item.title || item.dishName || 'Menu Item').trim();
}

export function resolveOrderItemQty(item: any): number {
  const q = Number(item?.qty ?? item?.quantity ?? 1);
  return Number.isFinite(q) && q > 0 ? q : 1;
}

export function resolveOrderItemPrice(item: any): number {
  const p = Number(item?.price ?? item?.unitPrice ?? item?.rate ?? 0);
  return Number.isFinite(p) ? r2(p) : 0;
}

export function cleanOrderItemBaseName(rawName?: string): string {
  return String(rawName || '')
    .replace(/\s*\([^)]*\)\s*$/, '')
    .replace(/\s*\[[^\]]*\]\s*$/, '')
    .trim();
}

export function parseMenuPairText(raw?: string): Array<{ name: string; price: number }> {
  if (!raw || !raw.trim()) return [];
  return raw
    .split(',')
    .map((chunk) => chunk.trim())
    .filter(Boolean)
    .map((chunk) => {
      const idx = chunk.lastIndexOf(':');
      if (idx <= 0) return { name: chunk, price: 0 };
      const name = chunk.slice(0, idx).trim();
      const price = Math.max(0, Number(chunk.slice(idx + 1).trim()) || 0);
      return { name, price: r2(price) };
    })
    .filter((p) => Boolean(p.name));
}

export function getConfiguredMenuUnitPrice(
  item: { price: number; variants?: Array<{ name: string; price: number }>; addons?: Array<{ name: string; price: number }> },
  variantName?: string,
  selectedAddons?: string[]
): { basePrice: number; addonsTotal: number; configuredUnitPrice: number } {
  const matchedVariant = variantName
    ? (item.variants || []).find(
        (v) => String(v.name || '').trim().toLowerCase() === variantName.trim().toLowerCase()
      )
    : undefined;
  const basePrice = r2(
    matchedVariant && Number(matchedVariant.price) > 0
      ? Number(matchedVariant.price)
      : Number(item.price || 0)
  );
  const addonsTotal = r2(
    (selectedAddons || []).reduce((sum, aName) => {
      const found = (item.addons || []).find(
        (a) => String(a.name || '').trim().toLowerCase() === aName.trim().toLowerCase()
      );
      return sum + (Number(found?.price) || 0);
    }, 0)
  );
  return { basePrice, addonsTotal, configuredUnitPrice: r2(basePrice + addonsTotal) };
}

export function computePosBill(input: PosBillInput): PosBillResult {
  const gstEnabled = input.gstEnabled !== false;
  const defaultGstRate = Math.max(0, Number(input.defaultGstRate ?? 5));
  const packagingCharge = r2(Math.max(0, Number(input.packagingCharge || 0)));

  let rawItemsSubtotal = 0;
  let itemDiscountsTotal = 0;
  const lineNets: Array<{ net: number; taxRate: number }> = [];

  for (const it of input.items || []) {
    const qty = Math.max(0, Number(it.qty) || 0);
    const unit = Math.max(0, Number(it.unitPrice) || 0);
    const gross = r2(qty * unit);
    const disc = r2(Math.min(gross, Math.max(0, Number(it.itemDiscount) || 0)));
    const net = r2(Math.max(0, gross - disc));
    rawItemsSubtotal = r2(rawItemsSubtotal + gross);
    itemDiscountsTotal = r2(itemDiscountsTotal + disc);
    lineNets.push({
      net,
      taxRate: it.taxRate !== undefined ? Math.max(0, Number(it.taxRate) || 0) : defaultGstRate,
    });
  }

  const netItemsSubtotal = r2(Math.max(0, rawItemsSubtotal - itemDiscountsTotal));
  const subtotal = r2(netItemsSubtotal + packagingCharge);

  const discVal = Math.max(0, Number(input.discountValue || 0));
  const orderDiscount =
    input.discountType === 'Percent'
      ? r2(Math.min(subtotal, (subtotal * Math.min(100, discVal)) / 100))
      : r2(Math.min(subtotal, discVal));

  const taxablePreNegotiation = r2(Math.max(0, subtotal - orderDiscount));

  const factor = subtotal > 0 ? taxablePreNegotiation / subtotal : 0;
  let taxAmount = 0;
  if (gstEnabled && taxablePreNegotiation > 0) {
    const itemsTax = lineNets.reduce(
      (sum, ln) => sum + ((ln.net * factor * ln.taxRate) / 100),
      0
    );
    const pkgTax = (packagingCharge * factor * defaultGstRate) / 100;
    taxAmount = r2(itemsTax + pkgTax);
  }

  let grandTotal = r2(taxablePreNegotiation + taxAmount);
  let taxableAmount = taxablePreNegotiation;
  let settlementAdjustment = 0;

  if (
    input.negotiatedFinalTotal !== undefined &&
    input.negotiatedFinalTotal !== null &&
    Number.isFinite(Number(input.negotiatedFinalTotal)) &&
    Number(input.negotiatedFinalTotal) >= 0
  ) {
    const target = r2(Number(input.negotiatedFinalTotal));
    settlementAdjustment = r2(grandTotal - target);
    grandTotal = target;
    if (gstEnabled && defaultGstRate > 0) {
      taxableAmount = r2(target / (1 + defaultGstRate / 100));
      taxAmount = r2(Math.max(0, target - taxableAmount));
    } else {
      taxableAmount = target;
      taxAmount = 0;
    }
  }

  const cgst = r2(taxAmount / 2);
  const sgst = r2(taxAmount - cgst);
  const totalDiscount = r2(itemDiscountsTotal + orderDiscount + Math.max(0, settlementAdjustment));
  const effectiveGstRate =
    gstEnabled && taxableAmount > 0 ? r2((taxAmount / taxableAmount) * 100) : 0;

  return {
    rawItemsSubtotal,
    itemDiscountsTotal,
    netItemsSubtotal,
    packagingCharge,
    subtotal,
    orderDiscount,
    totalDiscount,
    taxableAmount,
    taxAmount,
    cgst,
    sgst,
    grandTotal,
    effectiveGstRate,
    settlementAdjustment,
  };
}

export function resolvePayStatus(
  grandTotal: number,
  amountPaid: number,
  postToRoom: boolean
): 'Paid' | 'Partially Paid' | 'Unpaid' | 'Unpaid (Room Folio)' {
  if (postToRoom) return 'Unpaid (Room Folio)';
  const gt = r2(Math.max(0, Number(grandTotal) || 0));
  const paid = r2(Math.max(0, Number(amountPaid) || 0));
  if (gt <= 0 || paid >= gt - 0.5) return 'Paid';
  if (paid > 0.5) return 'Partially Paid';
  return 'Unpaid';
}

export function dominantMethod(
  payments: Array<{ method?: string; amount?: number }>,
  fallback = 'Cash'
): string {
  const valid = (payments || []).filter((p) => Number(p.amount) > 0);
  if (valid.length === 0) return fallback;
  const distinct = new Set(valid.map((p) => String(p.method || fallback)));
  if (distinct.size > 1) return 'Split Payment';
  return String(valid[0].method || fallback);
}

export function computePosDisplayTaxBreakdown(
  order: any,
  fallbackGstRate = 5
): {
  isNoGst: boolean;
  effectiveGstRate: number;
  halfGstPct: number;
  taxTotal: number;
  cgst: number;
  sgst: number;
  subtotal: number;
  discount: number;
  packaging: number;
  taxableAmount: number;
  grandTotal: number;
  amountPaid: number;
  balanceDue: number;
} {
  const taxRaw = Number(order?.taxAmount ?? order?.gstAmount ?? 0);
  const isNoGst = Boolean(order?.isWithoutGst || taxRaw <= 0);
  const effectiveGstRate = isNoGst
    ? 0
    : Number(order?.gstRate !== undefined ? order.gstRate : fallbackGstRate) || 0;
  const halfGstPct = r2(effectiveGstRate / 2);
  const taxTotal = isNoGst ? 0 : r2(taxRaw);
  const cgst = isNoGst ? 0 : r2(taxTotal / 2);
  const sgst = isNoGst ? 0 : r2(taxTotal - cgst);
  const subtotal = r2(Number(order?.subtotal) || 0);
  const discount = r2(Number(order?.discount) || 0);
  const packaging = r2(Number(order?.packagingCharge) || 0);
  const grandTotal = r2(Number(order?.grandTotal ?? order?.totalAmount) || 0);
  const taxableAmount = isNoGst ? grandTotal : r2(Math.max(0, grandTotal - taxTotal));
  const amountPaid = r2(
    order?.amountPaid !== undefined
      ? Number(order.amountPaid)
      : String(order?.paymentStatus || '').toLowerCase() === 'paid'
      ? grandTotal
      : 0
  );
  const balanceDue = r2(
    order?.balanceDue !== undefined
      ? Math.max(0, Number(order.balanceDue))
      : Math.max(0, grandTotal - amountPaid)
  );
  return {
    isNoGst,
    effectiveGstRate,
    halfGstPct,
    taxTotal,
    cgst,
    sgst,
    subtotal,
    discount,
    packaging,
    taxableAmount,
    grandTotal,
    amountPaid,
    balanceDue,
  };
}

export function computeFoodAdvanceTotals(input: {
  pax: number;
  focPax?: number;
  ratePerPax: number;
  manualSubtotal?: number | null;
  gstEnabled: boolean;
  gstRate: number;
  advancePaid: number;
}): {
  subtotal: number;
  gst: number;
  cgst: number;
  sgst: number;
  total: number;
  balance: number;
} {
  const paidPax = Math.max(0, (Number(input.pax) || 0) - (Number(input.focPax) || 0));
  const subtotal =
    input.manualSubtotal !== undefined && input.manualSubtotal !== null && input.manualSubtotal >= 0
      ? r2(input.manualSubtotal)
      : r2(paidPax * Math.max(0, Number(input.ratePerPax) || 0));
  const rate = input.gstEnabled ? Math.max(0, Number(input.gstRate) || 0) : 0;
  const gst = r2((subtotal * rate) / 100);
  const cgst = r2(gst / 2);
  const sgst = r2(gst - cgst);
  const total = r2(subtotal + gst);
  const balance = r2(Math.max(0, total - Math.max(0, Number(input.advancePaid) || 0)));
  return { subtotal, gst, cgst, sgst, total, balance };
}
