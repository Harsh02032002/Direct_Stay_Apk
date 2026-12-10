import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CheckCircle2, XCircle, AlertTriangle, Info, X } from 'lucide-react-native';
import { dismissToast, subscribeToasts, ToastItem } from '../utils/toast';
import { COLORS } from '../theme/colors';

export const ToastOverlay: React.FC = () => {
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => subscribeToasts(setItems), []);

  if (items.length === 0) return null;

  return (
    <View
      pointerEvents="box-none"
      style={[
        styles.wrap,
        {
          top: Math.max(insets.top + 8, 14),
        },
      ]}
    >
      {items.map((t) => {
        const isSuccess = t.severity === 'success';
        const isError = t.severity === 'error';
        const isWarning = t.severity === 'warning';

        const palette = isSuccess
          ? {
              bg: '#F4FBF7',
              border: '#BFE0CD',
              bar: '#3A9465',
              iconBg: '#E3F3EA',
              accent: '#27724B',
              label: t.title || 'SUCCESS',
            }
          : isError
          ? {
              bg: '#FEF6F5',
              border: '#F0C7C2',
              bar: '#C95448',
              iconBg: '#FCE8E5',
              accent: '#A9382D',
              label: t.title || 'ACTION BLOCKED',
            }
          : isWarning
          ? {
              bg: '#FEFBF3',
              border: '#EAD7AB',
              bar: '#CE9733',
              iconBg: '#F9EED4',
              accent: '#9A6C18',
              label: t.title || 'ATTENTION',
            }
          : {
              bg: '#FFFFFF',
              border: '#E5DAC3',
              bar: '#CFA64F',
              iconBg: '#FBF4E3',
              accent: '#8F6519',
              label: t.title || 'DIRECTSTAY',
            };

        return (
          <View
            key={t.id}
            style={[
              styles.card,
              {
                backgroundColor: palette.bg,
                borderColor: palette.border,
              },
            ]}
          >
            <View style={[styles.topBar, { backgroundColor: palette.bar }]} />
            <View style={styles.body}>
              <View style={[styles.iconBox, { backgroundColor: palette.iconBg }]}>
                {isSuccess ? (
                  <CheckCircle2 size={18} color={palette.accent} />
                ) : isError ? (
                  <XCircle size={18} color={palette.accent} />
                ) : isWarning ? (
                  <AlertTriangle size={18} color={palette.accent} />
                ) : (
                  <Info size={18} color={palette.accent} />
                )}
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={styles.hdrRow}>
                  <Text style={[styles.eyebrow, { color: palette.accent }]} numberOfLines={1}>
                    {palette.label.toUpperCase()}
                  </Text>
                  <Text style={styles.brandTag}>DirectStay</Text>
                </View>
                <Text style={styles.message}>{t.message}</Text>
              </View>
              <TouchableOpacity
                onPress={() => dismissToast(t.id)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                style={styles.closeBtn}
              >
                <X size={15} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>
          </View>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 14,
    right: 14,
    zIndex: 99999,
    elevation: 99,
    gap: 8,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28,
    shadowRadius: 16,
    elevation: 12,
  },
  topBar: {
    height: 3,
    width: '100%',
  },
  body: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 13,
    paddingVertical: 11,
    gap: 10,
  },
  iconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  hdrRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 2,
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.9,
    flex: 1,
  },
  brandTag: {
    fontSize: 9.5,
    fontWeight: '600',
    color: COLORS.textMuted,
  },
  message: {
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.textPrimary,
    lineHeight: 18,
  },
  closeBtn: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(36,32,27,0.06)',
  },
});
