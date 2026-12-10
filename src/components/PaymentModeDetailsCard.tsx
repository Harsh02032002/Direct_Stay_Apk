import React, { useState } from 'react';
import { View, Text, Image, TouchableOpacity, StyleSheet, Linking, Platform } from 'react-native';
import { Building2, CreditCard, Globe, QrCode, ExternalLink } from 'lucide-react-native';
import { COLORS } from '../theme/colors';
import { toast } from '../utils/toast';

/**
 * Mobile port of web /admin `PaymentModeDetailsCard`.
 * Reads hotel "Configuration → Payment Mode" (hotel.paymentModes) and shows the live
 * UPI Scan & Pay QR / Bank account / EDC terminal card for the selected tender.
 */

export interface HotelPaymentMode {
  id: string;
  name: string;
  type: string;
  enabled?: boolean;
  upiId?: string;
  merchantName?: string;
  terminalId?: string;
  bankName?: string;
  accountNumber?: string;
  ifscCode?: string;
  surchargePercent?: number;
}

export type PaymentVariant = 'checkin' | 'checkout';

export interface PaymentOption {
  value: string;
  label: string;
  mode: HotelPaymentMode;
  isCustom: boolean;
}

const SEED_DEMO = {
  upiId: 'directstayhotel@upi',
  terminalId: 'POS-TERM-8891',
  accountNumber: '50200088992211',
  ifscCode: 'HDFC0001234',
};

function stripSeed(m: any): HotelPaymentMode {
  const out = { ...m };
  const eq = (k: keyof typeof SEED_DEMO) =>
    String(out[k] ?? '').trim().toLowerCase() === SEED_DEMO[k].toLowerCase();
  if (eq('upiId')) out.upiId = '';
  if (eq('terminalId')) out.terminalId = '';
  if (eq('accountNumber') || eq('ifscCode')) {
    out.accountNumber = eq('accountNumber') ? '' : out.accountNumber;
    out.ifscCode = eq('ifscCode') ? '' : out.ifscCode;
  }
  return out;
}

export function readHotelPaymentModes(hotel: any): HotelPaymentMode[] {
  const arr = hotel?.paymentModes;
  return Array.isArray(arr)
    ? arr.filter((m: any) => m && typeof m === 'object' && m.id && m.name).map(stripSeed)
    : [];
}

const BUILTIN_LABELS: Record<PaymentVariant, Record<string, string>> = {
  checkin: { Cash: 'Cash', UPI: 'UPI', Card: 'Card', 'Bank Transfer': 'Bank', Online: 'Online' },
  checkout: { Cash: 'Cash', UPI: 'UPI / QR', Card: 'Card', 'Bank Transfer': 'Bank', Online: 'Online' },
};

const DEFAULT_OPTIONS = ['Cash', 'UPI', 'Card', 'Bank Transfer'];

export function buildPaymentOptions(
  modes: HotelPaymentMode[],
  variant: PaymentVariant = 'checkin'
): { configured: boolean; options: PaymentOption[]; hybridAllowed: boolean } {
  const options: PaymentOption[] = [];
  const seen = new Set<string>();
  let hybridAllowed = true;
  for (const m of modes) {
    if (m.id === 'pay-split') {
      if (m.enabled === false) hybridAllowed = false;
      continue;
    }
    if (m.enabled === false) continue;
    if (m.id === 'pay-corp' || m.type === 'Corporate') continue;
    const isBuiltin = /^pay-(cash|upi|card|bank|gateway)$/.test(String(m.id));
    const value = isBuiltin
      ? m.type === 'Cash'
        ? 'Cash'
        : m.type === 'UPI'
        ? 'UPI'
        : m.type === 'Card'
        ? 'Card'
        : m.type === 'Bank'
        ? 'Bank Transfer'
        : 'Online'
      : String(m.name || '').trim();
    if (!value || seen.has(value)) continue;
    seen.add(value);
    options.push({
      value,
      label: isBuiltin ? BUILTIN_LABELS[variant][value] || value : String(m.name).trim(),
      mode: m,
      isCustom: !isBuiltin,
    });
  }
  return { configured: options.length > 0, options, hybridAllowed };
}

/** Payment tender list for chips: hotel-configured modes, else the default 4. */
export function getPaymentChoices(hotel: any, variant: PaymentVariant = 'checkin') {
  const cfg = buildPaymentOptions(readHotelPaymentModes(hotel), variant);
  if (cfg.configured) {
    return {
      choices: cfg.options.map((o) => ({ value: o.value, label: o.label })),
      hybridAllowed: cfg.hybridAllowed,
    };
  }
  return {
    choices: DEFAULT_OPTIONS.map((v) => ({ value: v, label: BUILTIN_LABELS[variant][v] || v })),
    hybridAllowed: true,
  };
}

interface Props {
  hotel: any;
  value: string;
  amount?: number;
  variant?: PaymentVariant;
  compact?: boolean;
}

export const PaymentModeDetailsCard: React.FC<Props> = ({ hotel, value, amount = 0, variant = 'checkin', compact = false }) => {
  const [qrIdx, setQrIdx] = useState(0);
  const modes = readHotelPaymentModes(hotel);
  const { options } = buildPaymentOptions(modes, variant);
  const opt = options.find((o) => o.value === value);
  if (!opt) return null;
  const m = opt.mode;
  const amt = Number(amount) || 0;
  const amtLabel = `\u20b9${amt.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

  // ---------- UPI: live scannable QR ----------
  if (m.type === 'UPI' || (m.upiId && m.type !== 'Bank')) {
    const vpa = String(m.upiId || '').trim();
    if (!vpa) {
      return (
        <View style={styles.card}>
          <Text style={styles.warnTxt}>
            UPI ID is not set for "{m.name}" — add it in Settings → Payment Mode.
          </Text>
        </View>
      );
    }
    const payee = String(m.merchantName || m.name || hotel?.name || 'Hotel').trim();
    const link =
      `upi://pay?pa=${encodeURIComponent(vpa)}&pn=${encodeURIComponent(payee)}` +
      (amt > 0 ? `&am=${amt.toFixed(2)}` : '') +
      `&cu=INR&tn=${encodeURIComponent('Hotel stay payment')}`;
    const qrUrls = [
      `https://api.qrserver.com/v1/create-qr-code/?size=240x240&margin=8&format=png&data=${encodeURIComponent(link)}`,
      `https://quickchart.io/qr?size=240&margin=2&text=${encodeURIComponent(link)}`,
    ];
    const qrSize = compact ? 104 : 132;
    return (
      <View style={styles.card}>
        <View style={styles.hdr}>
          <QrCode size={14} color={COLORS.goldDark} />
          <Text style={styles.hdrTxt} numberOfLines={1}>
            {m.name} — Scan &amp; Pay
          </Text>
        </View>
        <View style={styles.row}>
          <View style={styles.qrBox}>
            <Image
              source={{ uri: qrUrls[Math.min(qrIdx, qrUrls.length - 1)] }}
              style={{ width: qrSize, height: qrSize }}
              resizeMode="contain"
              onError={() => {
                if (qrIdx < qrUrls.length - 1) setQrIdx(qrIdx + 1);
              }}
            />
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
            <View>
              <Text style={styles.lbl}>UPI ID</Text>
              <Text style={styles.val} selectable>
                {vpa}
              </Text>
            </View>
            <View>
              <Text style={styles.lbl}>Merchant</Text>
              <Text style={styles.val}>{payee}</Text>
            </View>
            {amt > 0 ? <Text style={styles.amt}>Amount: {amtLabel}</Text> : null}
            {Platform.OS !== 'web' ? (
              <TouchableOpacity
                onPress={async () => {
                  try {
                    await Linking.openURL(link);
                  } catch {
                    toast.warning('No UPI app found on this device. Ask guest to scan the QR.', 'UPI App');
                  }
                }}
                style={styles.openBtn}
              >
                <ExternalLink size={12} color={COLORS.espresso} />
                <Text style={styles.openTxt}>Open UPI App</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      </View>
    );
  }

  // ---------- Bank ----------
  if (m.type === 'Bank' || m.bankName || m.accountNumber) {
    const rows = [
      { k: 'Bank Name', v: m.bankName },
      { k: 'IFSC Code', v: m.ifscCode },
      { k: 'Account Number', v: m.accountNumber },
    ];
    return (
      <View style={styles.card}>
        <View style={styles.hdr}>
          <Building2 size={14} color={COLORS.goldDark} />
          <Text style={styles.hdrTxt} numberOfLines={1}>
            {m.name} — Bank Account Details
          </Text>
        </View>
        {rows.map((r) => (
          <View key={r.k} style={styles.kvRow}>
            <Text style={styles.lbl}>{r.k}</Text>
            <Text style={styles.val} selectable>
              {r.v || '—'}
            </Text>
          </View>
        ))}
        {amt > 0 ? <Text style={styles.amt}>Amount to transfer: {amtLabel}</Text> : null}
      </View>
    );
  }

  // ---------- Card ----------
  if (m.type === 'Card') {
    return (
      <View style={styles.card}>
        <View style={styles.hdr}>
          <CreditCard size={14} color={COLORS.goldDark} />
          <Text style={styles.hdrTxt}>{m.name} — EDC Swipe</Text>
        </View>
        <View style={styles.kvRow}>
          <Text style={styles.lbl}>Terminal ID</Text>
          <Text style={styles.val}>{m.terminalId || '—'}</Text>
        </View>
        <View style={styles.kvRow}>
          <Text style={styles.lbl}>Card Surcharge</Text>
          <Text style={styles.val}>{Number(m.surchargePercent || 0)}%</Text>
        </View>
      </View>
    );
  }

  // ---------- Gateway ----------
  if (m.type === 'Gateway') {
    return (
      <View style={styles.card}>
        <View style={styles.hdr}>
          <Globe size={14} color={COLORS.goldDark} />
          <Text style={styles.hdrTxt}>{m.name}</Text>
        </View>
        <Text style={styles.note}>
          Collect the guest's online payment and enter the transaction reference.
        </Text>
      </View>
    );
  }
  return null;
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
    borderRadius: 12,
    padding: 10,
    gap: 8,
    marginBottom: 8,
  },
  hdr: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  hdrTxt: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.5, color: COLORS.goldDark, flex: 1, textTransform: 'uppercase' },
  row: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  qrBox: { padding: 5, borderRadius: 10, borderWidth: 1, borderColor: COLORS.goldBorder, backgroundColor: '#FFFFFF' },
  lbl: { fontSize: 10, fontWeight: '700', color: COLORS.textSecondary, textTransform: 'uppercase', letterSpacing: 0.4 },
  val: { fontSize: 12.5, fontWeight: '800', color: COLORS.textPrimary },
  amt: { fontSize: 12.5, fontWeight: '900', color: COLORS.emerald },
  kvRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  warnTxt: { fontSize: 11.5, fontWeight: '700', color: COLORS.amber },
  note: { fontSize: 11, color: COLORS.textSecondary },
  openBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: COLORS.gold,
  },
  openTxt: { fontSize: 11, fontWeight: '800', color: COLORS.espresso },
});
