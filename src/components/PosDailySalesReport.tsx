// POS -> Daily Sales: one day's sales with Table / Takeaway / Room Service tabs and every bill in full,
// built with the same code as /admin (utils/dailySalesReport.ts). Read-only.
import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Printer } from 'lucide-react-native';
import { COLORS } from '../theme/colors';
import {
  buildPosDailySalesReport,
  countPosOrdersByType,
  formatReportDay,
  renderPosDailySalesReportHtml,
  type PosDailySalesOrderType,
} from '../utils/dailySalesReport';
import { mobilePrint } from '../utils/mobilePrint';
import { addDaysIst, getTodayIst } from '../utils/reportingDates';

const inr = (n: number) => `₹${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

const TABS: Array<{ id: '' | PosDailySalesOrderType; label: string }> = [
  { id: '', label: 'All bills' },
  { id: 'Dine In', label: 'Table' },
  { id: 'Takeaway', label: 'Takeaway' },
  { id: 'Room Service', label: 'Room Service' },
];

export const PosDailySalesReport: React.FC<{
  orders: any[];
  menuItems?: Array<{ id: string; category?: string }>;
  hotelName?: string;
  printedBy?: string;
}> = ({ orders, menuItems, hotelName, printedBy }) => {
  const today = getTodayIst();
  const [day, setDay] = useState(today);
  const [type, setType] = useState<'' | PosDailySalesOrderType>('');
  const [open, setOpen] = useState<string>('');

  const report = useMemo(
    () => buildPosDailySalesReport({ orders: orders || [], day, menuItems, ...(type ? { orderType: type } : {}) }),
    [orders, day, menuItems, type]
  );
  const counts = useMemo(() => countPosOrdersByType(orders || [], day), [orders, day]);
  const allCount = Object.values(counts).reduce((s, n) => s + n, 0);

  const print = () =>
    mobilePrint.printHtml(
      renderPosDailySalesReportHtml(report, { hotelName, printedBy, printedAt: new Date().toLocaleString('en-IN') }),
      `Daily Sales ${day}`
    );

  return (
    <View style={styles.card}>
      <View style={styles.rowBetween}>
        <Text style={styles.title}>Daily Sales Report</Text>
        <TouchableOpacity onPress={print} style={styles.printBtn} accessibilityLabel="Print daily sales report">
          <Printer size={13} color={COLORS.textPrimary} />
          <Text style={styles.printTxt}>Print</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.dayRow}>
        <TouchableOpacity onPress={() => setDay(addDaysIst(day, -1))} style={styles.dayBtn} accessibilityLabel="Previous day">
          <ChevronLeft size={16} color={COLORS.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.dayTxt}>
          {formatReportDay(day)}
          {day === today ? ' (Today)' : ''}
        </Text>
        <TouchableOpacity
          onPress={() => day < today && setDay(addDaysIst(day, 1))}
          disabled={day >= today}
          style={[styles.dayBtn, day >= today && { opacity: 0.35 }]}
          accessibilityLabel="Next day"
        >
          <ChevronRight size={16} color={COLORS.textPrimary} />
        </TouchableOpacity>
      </View>

      <View style={styles.tabs}>
        {TABS.map((t) => {
          const n = t.id ? counts[t.id] || 0 : allCount;
          const on = type === t.id;
          return (
            <TouchableOpacity key={t.label} onPress={() => setType(t.id)} style={[styles.tab, on && styles.tabOn]}>
              <Text style={[styles.tabTxt, on && styles.tabTxtOn]}>
                {t.label} ({n})
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={styles.kpis}>
        <View style={styles.kpi}>
          <Text style={styles.kpiLbl}>Net sales</Text>
          <Text style={styles.kpiVal}>{inr(report.netSales)}</Text>
        </View>
        <View style={styles.kpi}>
          <Text style={styles.kpiLbl}>Bills</Text>
          <Text style={styles.kpiVal}>{report.orderCount}</Text>
        </View>
        <View style={styles.kpi}>
          <Text style={styles.kpiLbl}>Collected</Text>
          <Text style={[styles.kpiVal, { color: COLORS.emerald }]}>{inr(report.collected)}</Text>
        </View>
        <View style={styles.kpi}>
          <Text style={styles.kpiLbl}>To collect</Text>
          <Text style={[styles.kpiVal, { color: report.due.amount > 0 ? COLORS.rose : COLORS.textPrimary }]}>
            {inr(report.due.amount)}
          </Text>
        </View>
      </View>

      <View style={styles.sumBox}>
        <Line label="Subtotal" value={inr(report.subtotal)} />
        {report.discount > 0 ? <Line label="Discount" value={`− ${inr(report.discount)}`} /> : null}
        {report.packaging > 0 ? <Line label="Packaging" value={inr(report.packaging)} /> : null}
        <Line label={`GST (CGST ${inr(report.cgst)} + SGST ${inr(report.sgst)})`} value={inr(report.tax)} />
        {report.payments.map((p) => (
          <Line key={p.label} label={`${p.label} (${p.count})`} value={inr(p.amount)} />
        ))}
        {report.roomFolio.count > 0 ? (
          <Line label={`Charged to room bill (${report.roomFolio.count})`} value={inr(report.roomFolio.amount)} />
        ) : null}
        {report.cancelled.count > 0 ? (
          <Line label={`Cancelled (${report.cancelled.count})`} value={inr(report.cancelled.amount)} />
        ) : null}
      </View>

      <Text style={styles.secTitle}>BILLS</Text>
      {report.orders.length === 0 ? <Text style={styles.empty}>No bills on this day.</Text> : null}
      {report.orders.map((o) => {
        const isOpen = open === o.id;
        return (
          <View key={o.id} style={styles.bill}>
            <TouchableOpacity onPress={() => setOpen(isOpen ? '' : o.id)} style={styles.billHead}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.billNo} numberOfLines={1}>
                  {o.orderNumber} · {o.time} · {o.place || o.orderType}
                </Text>
                <Text style={styles.billSub} numberOfLines={1}>
                  {o.customer || 'Walk-in'} · {o.payment || o.paymentStatus}
                  {o.due > 0 ? ` · due ${inr(o.due)}` : ''}
                </Text>
              </View>
              <Text style={styles.billAmt}>{inr(o.amount)}</Text>
              {isOpen ? <ChevronUp size={15} color={COLORS.textSecondary} /> : <ChevronDown size={15} color={COLORS.textSecondary} />}
            </TouchableOpacity>
            {isOpen ? (
              <View style={styles.billBody}>
                {o.items.map((it, i) => (
                  <View key={i} style={styles.itemRow}>
                    <Text style={styles.itemName} numberOfLines={2}>
                      {it.qty} × {it.name}
                      {it.detail ? ` (${it.detail})` : ''}
                    </Text>
                    <Text style={styles.itemAmt}>{inr(it.amount)}</Text>
                  </View>
                ))}
                <View style={styles.divider} />
                <Line label="Subtotal" value={inr(o.subtotal)} />
                {o.discount > 0 ? <Line label={`Discount${o.discountReason ? ` (${o.discountReason})` : ''}`} value={`− ${inr(o.discount)}`} /> : null}
                {o.packaging > 0 ? <Line label="Packaging" value={inr(o.packaging)} /> : null}
                <Line label={`${o.billCategory}${o.gstRate ? ` ${o.gstRate}%` : ''}`} value={inr(o.tax)} />
                <Line label="Bill total" value={inr(o.amount)} strong />
                {o.paymentLines.map((p, i) => (
                  <Line
                    key={i}
                    label={`${p.method}${p.reference ? ` · ${p.reference}` : ''}${p.time ? ` · ${p.time}` : ''}${p.staff ? ` · ${p.staff}` : ''}`}
                    value={inr(p.amount)}
                  />
                ))}
                {o.roomBill > 0 ? <Line label="Charged to room bill" value={inr(o.roomBill)} /> : null}
                {o.due > 0 ? <Line label="Still to collect" value={inr(o.due)} /> : null}
                <Text style={styles.meta}>
                  {[
                    o.waiter ? `Waiter: ${o.waiter}` : '',
                    o.pax ? `Guests: ${o.pax}` : '',
                    o.phone ? `Phone: ${o.phone}` : '',
                    o.company ? `Company: ${o.company}` : '',
                    o.gstin ? `GSTIN: ${o.gstin}` : '',
                    o.kotStatus ? `Kitchen: ${o.kotStatus}` : '',
                    o.qr ? 'QR menu order' : '',
                    o.notes ? `Note: ${o.notes}` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
};

const Line: React.FC<{ label: string; value: string; strong?: boolean }> = ({ label, value, strong }) => (
  <View style={styles.line}>
    <Text style={[styles.lineLbl, strong && styles.strong]} numberOfLines={2}>
      {label}
    </Text>
    <Text style={[styles.lineVal, strong && styles.strong]}>{value}</Text>
  </View>
);

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    marginBottom: 12,
    gap: 10,
  },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 15, fontWeight: '800', color: COLORS.textPrimary },
  printBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  printTxt: { fontSize: 12, fontWeight: '700', color: COLORS.textPrimary },
  dayRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  dayBtn: { width: 34, height: 34, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center' },
  dayTxt: { fontSize: 13.5, fontWeight: '700', color: COLORS.textPrimary },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tab: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: COLORS.border },
  tabOn: { backgroundColor: COLORS.espresso, borderColor: COLORS.espresso },
  tabTxt: { fontSize: 12, fontWeight: '700', color: COLORS.textPrimary },
  tabTxtOn: { color: '#FFFFFF' },
  kpis: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kpi: { flexBasis: '47%', flexGrow: 1, backgroundColor: '#FAF7F0', borderRadius: 12, padding: 10 },
  kpiLbl: { fontSize: 11, color: COLORS.textSecondary },
  kpiVal: { fontSize: 16, fontWeight: '800', color: COLORS.textPrimary, marginTop: 2 },
  sumBox: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: 10 },
  secTitle: { fontSize: 11, fontWeight: '800', letterSpacing: 1, color: COLORS.textSecondary, marginTop: 2 },
  empty: { fontSize: 12.5, color: COLORS.textSecondary },
  bill: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, overflow: 'hidden' },
  billHead: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10 },
  billNo: { fontSize: 12.5, fontWeight: '700', color: COLORS.textPrimary },
  billSub: { fontSize: 11, color: COLORS.textSecondary, marginTop: 1 },
  billAmt: { fontSize: 13, fontWeight: '800', color: COLORS.textPrimary },
  billBody: { borderTopWidth: 1, borderTopColor: COLORS.border, padding: 10, backgroundColor: '#FCFBF8' },
  itemRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, paddingVertical: 2 },
  itemName: { flex: 1, fontSize: 12, color: COLORS.textPrimary },
  itemAmt: { fontSize: 12, fontWeight: '700', color: COLORS.textPrimary },
  divider: { height: 1, backgroundColor: COLORS.border, marginVertical: 6 },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, paddingVertical: 2 },
  lineLbl: { flex: 1, fontSize: 12, color: COLORS.textSecondary },
  lineVal: { fontSize: 12, fontWeight: '700', color: COLORS.textPrimary },
  strong: { fontWeight: '800', color: COLORS.textPrimary, fontSize: 13 },
  meta: { fontSize: 11, color: COLORS.textSecondary, marginTop: 6, lineHeight: 15 },
});
