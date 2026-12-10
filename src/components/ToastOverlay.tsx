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
              bg: '#102A1E',
              border: '#2E8B57',
              bar: '#34D399',
              iconBg: 'rgba(46,139,87,0.22)',
              accent: '#6EE7A8',
              label: t.title || 'SUCCESS',
            }
          : isError
          ? {
              bg: '#2E1114',
              border: '#C0392B',
              bar: '#F87171',
              iconBg: 'rgba(192,57,43,0.25)',
              accent: '#FCA5A5',
              label: t.title || 'ACTION BLOCKED',
            }
          : isWarning
          ? {
              bg: '#2B1F0B',
              border: '#D4A84B',
              bar: '#FBBF24',
              iconBg: 'rgba(212,168,75,0.22)',
              accent: '#FDE68A',
              label: t.title || 'ATTENTION',
            }
          : {
              bg: COLORS.espresso,
              border: '#4A3F32',
              bar: COLORS.gold,
              iconBg: 'rgba(212,168,75,0.18)',
              accent: COLORS.gold,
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
                <X size={15} color="#D8D2C8" />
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
    color: 'rgba(255,255,255,0.45)',
  },
  message: {
    fontSize: 12.5,
    fontWeight: '500',
    color: '#FBF7EE',
    lineHeight: 18,
  },
  closeBtn: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
});
