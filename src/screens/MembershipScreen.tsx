import React from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet, Linking } from 'react-native';
import { BadgeCheck, CalendarClock, CreditCard, ReceiptText } from 'lucide-react-native';
import { usePms } from '../context/PmsContext';
import { COLORS, RADII } from '../theme/colors';
import { PageTitleBar, formatInr } from '../components/DesignSystemUI';
import { getTodayIst } from '../utils/reportingDates';

const RENEW_URL = 'https://directstay.online/admin';

function ymd(value?: string): string {
  return String(value || '').slice(0, 10);
}

function prettyDate(value?: string): string {
  const d = ymd(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return '—';
  const [y, m, day] = d.split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${day} ${months[m - 1]} ${y}`;
}

/** Whole days from today (IST) to the end date; negative once expired. */
function daysLeft(end?: string): number | null {
  const d = ymd(end);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const today = Date.parse(`${getTodayIst()}T00:00:00Z`);
  const endMs = Date.parse(`${d}T00:00:00Z`);
  return Math.round((endMs - today) / 86400000);
}

export const MembershipScreen: React.FC<{ hotelLocation: string }> = ({ hotelLocation }) => {
  const { hotelProfile } = usePms();
  const h: any = hotelProfile || {};
  const left = daysLeft(h.subscriptionEndDate);
  const expired = String(h.subscriptionStatus || '').toLowerCase() === 'expired' || (left !== null && left < 0);
  const soon = !expired && left !== null && left <= 30;
  const statusText = expired ? 'Expired' : h.subscriptionStatus || 'Active';
  const tone = expired
    ? { bg: COLORS.roseSoft, border: COLORS.roseBorder, text: COLORS.rose }
    : soon
    ? { bg: '#FFF6E5', border: '#F2D08A', text: '#9A6A0F' }
    : { bg: '#EAF6EE', border: '#BFE3CB', text: '#2E7D4F' };

  const payments: any[] = Array.isArray(h.subscriptionPayments) ? [...h.subscriptionPayments] : [];
  payments.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const invoices: any[] = Array.isArray(h.subscriptionInvoices) ? h.subscriptionInvoices : [];

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={{ marginHorizontal: -16 }}>
        <PageTitleBar location={hotelLocation} title="Membership" />
      </View>

      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
            <BadgeCheck size={20} color={COLORS.goldDark} />
            <Text style={styles.planName} numberOfLines={1}>
              {h.subscriptionPlan || 'DirectStay plan'}
            </Text>
          </View>
          <View style={[styles.pill, { backgroundColor: tone.bg, borderColor: tone.border }]}>
            <Text style={[styles.pillText, { color: tone.text }]}>{statusText}</Text>
          </View>
        </View>

        <View style={styles.statRow}>
          <View style={styles.stat}>
            <Text style={styles.statLbl}>Started</Text>
            <Text style={styles.statVal}>{prettyDate(h.subscriptionActivatedAt || h.trialStartDate)}</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statLbl}>Valid till</Text>
            <Text style={styles.statVal}>{prettyDate(h.subscriptionEndDate)}</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statLbl}>Days left</Text>
            <Text style={[styles.statVal, { color: tone.text }]}>
              {left === null ? '—' : left < 0 ? `Expired ${Math.abs(left)}d ago` : String(left)}
            </Text>
          </View>
        </View>

        {Number(h.subscriptionPrice || 0) > 0 ? (
          <Text style={styles.muted}>Plan price: {formatInr(Number(h.subscriptionPrice))}</Text>
        ) : null}

        {(expired || soon) && (
          <View style={[styles.alert, { backgroundColor: tone.bg, borderColor: tone.border }]}>
            <CalendarClock size={16} color={tone.text} />
            <Text style={[styles.alertText, { color: tone.text }]}>
              {expired
                ? 'Your membership has ended. Renew to keep using DirectStay without interruption.'
                : `Your membership ends in ${left} day${left === 1 ? '' : 's'}. Renew early to avoid a break.`}
            </Text>
          </View>
        )}

        {h.renewalRequest ? (
          <Text style={styles.muted}>
            Renewal request sent{h.renewalRequest.status ? ` · ${h.renewalRequest.status}` : ''}. DirectStay will confirm it after checking the payment.
          </Text>
        ) : null}

        <TouchableOpacity activeOpacity={0.85} onPress={() => Linking.openURL(RENEW_URL)} style={styles.goldBtn}>
          <CreditCard size={15} color={COLORS.espresso} />
          <Text style={styles.goldBtnText}>{expired || soon ? 'Renew now' : 'Renew / upgrade plan'}</Text>
        </TouchableOpacity>
        <Text style={styles.hint}>Opens the DirectStay admin panel, where you can pay by UPI and submit the UTR.</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.secTitle}>Payment history ({payments.length})</Text>
        {payments.length === 0 ? (
          <Text style={styles.muted}>No membership payments yet.</Text>
        ) : (
          payments.map((p, i) => (
            <View key={p.id || i} style={[styles.payRow, i > 0 && styles.divider]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.payTitle}>{p.packageName || h.subscriptionPlan || 'Plan payment'}</Text>
                <Text style={styles.muted}>
                  {prettyDate(p.createdAt)}
                  {p.paymentMethod ? ` · ${p.paymentMethod}` : ''}
                  {p.utrNumber ? ` · UTR ${p.utrNumber}` : ''}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={styles.payAmt}>{formatInr(Number(p.totalAmount || p.amount || 0))}</Text>
                <Text style={styles.muted}>{p.status || 'Pending'}</Text>
              </View>
            </View>
          ))
        )}
      </View>

      {invoices.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.secTitle}>Membership invoices ({invoices.length})</Text>
          {invoices.map((iv, i) => (
            <View key={iv.id || iv.invoiceNumber || i} style={[styles.payRow, i > 0 && styles.divider]}>
              <ReceiptText size={16} color={COLORS.goldDark} />
              <View style={{ flex: 1 }}>
                <Text style={styles.payTitle}>{iv.invoiceNumber || 'Invoice'}</Text>
                <Text style={styles.muted}>{prettyDate(iv.invoiceDate || iv.createdAt)}</Text>
              </View>
              <Text style={styles.payAmt}>{formatInr(Number(iv.totalAmount || iv.amount || 0))}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 16, paddingBottom: 28, gap: 12 },
  card: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.card,
    padding: 14,
    gap: 10,
  },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  planName: { fontSize: 16, fontWeight: '700', color: COLORS.textPrimary, flexShrink: 1 },
  pill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1 },
  pillText: { fontSize: 11, fontWeight: '700' },
  statRow: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, backgroundColor: COLORS.cream, borderRadius: 10, padding: 9, gap: 3 },
  statLbl: { fontSize: 10.5, color: COLORS.textSecondary, fontWeight: '600' },
  statVal: { fontSize: 12.5, color: COLORS.textPrimary, fontWeight: '700' },
  muted: { fontSize: 11.5, color: COLORS.textSecondary },
  hint: { fontSize: 10.5, color: COLORS.textMuted, textAlign: 'center' },
  alert: { flexDirection: 'row', gap: 8, alignItems: 'center', padding: 10, borderRadius: 10, borderWidth: 1 },
  alertText: { flex: 1, fontSize: 11.5, fontWeight: '600' },
  goldBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: COLORS.gold,
    borderWidth: 1.5,
    borderColor: COLORS.goldDark,
  },
  goldBtnText: { fontSize: 13, fontWeight: '800', color: COLORS.espresso },
  secTitle: { fontSize: 14, fontWeight: '600', color: COLORS.textPrimary },
  payRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  divider: { borderTopWidth: 1, borderTopColor: COLORS.border },
  payTitle: { fontSize: 12.5, fontWeight: '700', color: COLORS.textPrimary },
  payAmt: { fontSize: 12.5, fontWeight: '800', color: COLORS.textPrimary },
});
