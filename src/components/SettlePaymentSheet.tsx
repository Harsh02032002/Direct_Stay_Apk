import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Pressable,
  ActivityIndicator,
  StyleSheet,
  Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, X } from 'lucide-react-native';
import { COLORS, RADII } from '../theme/colors';
import { formatInr } from './DesignSystemUI';
import { openWhatsAppSafe } from '../utils/iosPlatformHelpers';
import { usePms } from '../context/PmsContext';
import { PaymentModeDetailsCard, getPaymentChoices } from './PaymentModeDetailsCard';

interface SettlePaymentSheetProps {
  visible: boolean;
  guestName: string;
  guestMobile?: string;
  roomNumber?: string;
  bookingId: string;
  balanceDue: number;
  hotelName?: string;
  onSubmit: (payload: {
    bookingId: string;
    amount: number;
    paymentMethod: string;
    notes?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}


export const SettlePaymentSheet: React.FC<SettlePaymentSheetProps> = ({
  visible,
  guestName,
  guestMobile,
  roomNumber,
  bookingId,
  balanceDue,
  hotelName = 'DirectStay Hotel',
  onSubmit,
  onClose,
}) => {
  const insets = useSafeAreaInsets();
  const { hotelProfile } = usePms();
  const MODES = getPaymentChoices(hotelProfile, 'checkout').choices.map((c) => c.value);
  const [amountStr, setAmountStr] = useState('');
  const [mode, setMode] = useState('UPI');
  const [reference, setReference] = useState('');
  const [sendWhatsApp, setSendWhatsApp] = useState(Boolean(guestMobile));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (visible) {
      setAmountStr(balanceDue > 0 ? String(Math.round(balanceDue)) : '');
      setMode('UPI');
      setReference('');
      setSendWhatsApp(Boolean(guestMobile));
    }
  }, [visible, balanceDue, guestMobile]);

  const parsedAmount = Number(amountStr) || 0;

  const handleRecord = async () => {
    if (parsedAmount <= 0) {
      Alert.alert('Enter Amount', 'Please enter a valid payment amount greater than ₹0.');
      return;
    }
    setBusy(true);
    const res = await onSubmit({
      bookingId,
      amount: parsedAmount,
      paymentMethod: mode,
      notes: reference.trim() || undefined,
    });
    setBusy(false);
    if (!res.ok) {
      Alert.alert('Payment Failed', res.error || 'Could not record payment on server.');
      return;
    }
    if (sendWhatsApp && guestMobile) {
      openWhatsAppSafe(
        guestMobile,
        `Payment receipt from ${hotelName}: Received ${formatInr(parsedAmount)} via ${mode} for ${guestName} (Room ${roomNumber || '-'}, Booking ${bookingId}).${reference.trim() ? ` Ref: ${reference.trim()}` : ''} Thank you!`
      );
    }
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={{ flex: 1 }} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom + 14, 22) }]}>
          <View style={styles.handle} />

          <View style={styles.hdr}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Settle payment</Text>
              <Text style={styles.sub} numberOfLines={1}>
                {guestName} · Room {roomNumber || '-'} · {bookingId}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <X size={16} color={COLORS.textPrimary} />
            </TouchableOpacity>
          </View>

          {/* Balance Due Cream Banner */}
          <View style={styles.dueBanner}>
            <View>
              <Text style={styles.dueCaps}>BALANCE DUE</Text>
              <Text style={styles.dueAmt}>{formatInr(balanceDue)}</Text>
            </View>
            {balanceDue > 0 ? (
              <TouchableOpacity
                onPress={() => setAmountStr(String(Math.round(balanceDue)))}
                style={styles.fullBtn}
              >
                <Text style={styles.fullBtnText}>Settle full due</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          <View style={styles.field}>
            <Text style={styles.fieldLbl}>AMOUNT RECEIVED *</Text>
            <View style={styles.amtInputRow}>
              <Text style={styles.rupeePrefix}>₹</Text>
              <TextInput
                value={amountStr}
                onChangeText={(t) => setAmountStr(t.replace(/[^0-9.]/g, ''))}
                keyboardType="numeric"
                placeholder="0"
                placeholderTextColor="#ABA397"
                style={styles.amtInput}
              />
              {parsedAmount >= balanceDue && balanceDue > 0 ? (
                <Text style={styles.fullHint}>Full settlement</Text>
              ) : null}
            </View>
          </View>

          <View style={styles.field}>
            <Text style={styles.fieldLbl}>PAYMENT MODE</Text>
            <View style={styles.modesRow}>
              {MODES.map((m) => {
                const active = mode === m;
                return (
                  <TouchableOpacity
                    key={m}
                    onPress={() => setMode(m)}
                    style={[styles.modeChip, active && styles.modeChipActive]}
                  >
                    <Text style={[styles.modeText, active && styles.modeTextActive]}>
                      {m === 'Bank Transfer' ? 'Bank' : m}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <PaymentModeDetailsCard hotel={hotelProfile} value={mode} amount={parsedAmount} variant="checkout" compact />
          </View>

          <View style={styles.field}>
            <Text style={styles.fieldLbl}>REFERENCE / UTR NUMBER</Text>
            <TextInput
              value={reference}
              onChangeText={setReference}
              placeholder="Optional UTR, transaction ID, or note"
              placeholderTextColor="#ABA397"
              style={styles.textInput}
            />
          </View>

          {guestMobile ? (
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => setSendWhatsApp((v) => !v)}
              style={styles.receiptRow}
            >
              <Text style={styles.receiptLbl}>Send WhatsApp payment receipt</Text>
              <View style={[styles.waPill, sendWhatsApp && styles.waPillOn]}>
                {sendWhatsApp ? <Check size={12} color={COLORS.emerald} /> : null}
                <Text style={[styles.waText, sendWhatsApp && { color: COLORS.emerald }]}>
                  WhatsApp
                </Text>
              </View>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            activeOpacity={0.85}
            disabled={busy}
            onPress={handleRecord}
            style={[styles.submitBtn, busy && { opacity: 0.7 }]}
          >
            {busy ? (
              <ActivityIndicator color={COLORS.espresso} />
            ) : (
              <Text style={styles.submitText}>
                Record payment · {formatInr(parsedAmount)}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(30, 30, 30, 0.44)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.card,
    borderTopLeftRadius: RADII.sheet,
    borderTopRightRadius: RADII.sheet,
    paddingHorizontal: 16,
    paddingTop: 10,
    gap: 12,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 99,
    backgroundColor: '#DFD8CC',
    alignSelf: 'center',
  },
  hdr: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  sub: {
    fontSize: 11.5,
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dueBanner: {
    backgroundColor: COLORS.cream,
    borderWidth: 1,
    borderColor: COLORS.amberBorder,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dueCaps: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.6,
    color: COLORS.goldDark,
  },
  dueAmt: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
    marginTop: 1,
  },
  fullBtn: {
    backgroundColor: COLORS.activePillBg,
    borderWidth: 1,
    borderColor: COLORS.activePillBorder,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  fullBtnText: {
    color: COLORS.activePillText,
    fontSize: 11.5,
    fontWeight: '700',
  },
  field: {
    gap: 6,
  },
  fieldLbl: {
    fontSize: 10.5,
    fontWeight: '600',
    letterSpacing: 0.5,
    color: COLORS.textSecondary,
  },
  amtInputRow: {
    height: 46,
    borderRadius: RADII.input,
    backgroundColor: COLORS.card,
    borderWidth: 1.5,
    borderColor: COLORS.gold,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rupeePrefix: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  amtInput: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.textPrimary,
    paddingVertical: 0,
  },
  fullHint: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.emerald,
  },
  modesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  modeChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  modeChipActive: {
    backgroundColor: COLORS.activePillBg,
    borderColor: COLORS.activePillBorder,
  },
  modeText: {
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.textSecondary,
  },
  modeTextActive: {
    color: COLORS.activePillText,
    fontWeight: '700',
  },
  textInput: {
    height: 44,
    borderRadius: RADII.input,
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    fontSize: 13,
    color: COLORS.textPrimary,
  },
  receiptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  receiptLbl: {
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.textPrimary,
  },
  waPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: COLORS.neutralSoft,
  },
  waPillOn: {
    backgroundColor: COLORS.emeraldSoft,
  },
  waText: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.neutral,
  },
  submitBtn: {
    height: 48,
    borderRadius: RADII.button,
    backgroundColor: COLORS.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.espresso,
  },
});
