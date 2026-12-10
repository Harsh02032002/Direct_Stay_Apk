import React, { useMemo, useState, useEffect } from 'react';
import { Modal, View, Text, TouchableOpacity, Pressable, StyleSheet } from 'react-native';
import { ChevronLeft, ChevronRight, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, RADII } from '../theme/colors';
import { addDaysIst, getTodayIst } from '../utils/reportingDates';

interface CustomDateRangeModalProps {
  visible: boolean;
  initialFrom: string;
  initialTo: string;
  onApply: (fromDate: string, toDate: string) => void;
  onClose: () => void;
}

const DOW = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function pad2(n: number) {
  return String(n).padStart(2, '0');
}

function fmtShort(ymd: string): string {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return ymd;
  const mon = MONTHS[Number(m[2]) - 1]?.slice(0, 3) || m[2];
  return `${m[3]} ${mon} ${m[1]}`;
}

export const CustomDateRangeModal: React.FC<CustomDateRangeModalProps> = ({
  visible,
  initialFrom,
  initialTo,
  onApply,
  onClose,
}) => {
  const insets = useSafeAreaInsets();
  const today = getTodayIst();
  const [mode, setMode] = useState<'single' | 'range'>(initialFrom === initialTo ? 'single' : 'range');
  const [fromYmd, setFromYmd] = useState(initialFrom || today);
  const [toYmd, setToYmd] = useState(initialTo || initialFrom || today);

  const [viewYear, setViewYear] = useState(() => Number((initialFrom || today).slice(0, 4)));
  const [viewMonth, setViewMonth] = useState(() => Number((initialFrom || today).slice(5, 7)) - 1);

  useEffect(() => {
    if (visible) {
      const f = initialFrom || today;
      const t = initialTo || f;
      setFromYmd(f);
      setToYmd(t);
      setMode(f === t ? 'single' : 'range');
      setViewYear(Number(t.slice(0, 4)));
      setViewMonth(Number(t.slice(5, 7)) - 1);
    }
  }, [visible, initialFrom, initialTo, today]);

  const cells = useMemo(() => {
    const first = new Date(viewYear, viewMonth, 1);
    const startOffset = (first.getDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const list: Array<{ ymd: string | null; day: number | null }> = [];
    for (let i = 0; i < startOffset; i++) list.push({ ymd: null, day: null });
    for (let d = 1; d <= daysInMonth; d++) {
      list.push({
        ymd: `${viewYear}-${pad2(viewMonth + 1)}-${pad2(d)}`,
        day: d,
      });
    }
    while (list.length % 7 !== 0) list.push({ ymd: null, day: null });
    return list;
  }, [viewYear, viewMonth]);

  const shiftMonth = (delta: number) => {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 0) {
      m = 11;
      y -= 1;
    } else if (m > 11) {
      m = 0;
      y += 1;
    }
    setViewMonth(m);
    setViewYear(y);
  };

  const handleDayPress = (ymd: string) => {
    if (mode === 'single') {
      setFromYmd(ymd);
      setToYmd(ymd);
      return;
    }
    if (!fromYmd || (fromYmd && toYmd && fromYmd !== toYmd)) {
      setFromYmd(ymd);
      setToYmd(ymd);
    } else if (ymd < fromYmd) {
      setToYmd(fromYmd);
      setFromYmd(ymd);
    } else {
      setToYmd(ymd);
    }
  };

  const daySpan = useMemo(() => {
    const d1 = new Date(`${fromYmd}T00:00:00Z`).getTime();
    const d2 = new Date(`${toYmd}T00:00:00Z`).getTime();
    const diff = Math.round((d2 - d1) / 86400000) + 1;
    return Number.isFinite(diff) && diff > 0 ? diff : 1;
  }, [fromYmd, toYmd]);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={{ flex: 1 }} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom + 12, 20) }]}>
          <View style={styles.handle} />

          <View style={styles.headerRow}>
            <View>
              <Text style={styles.title}>Select date range</Text>
              <Text style={styles.sub}>IST (Asia/Kolkata) · Single day or range</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <X size={16} color={COLORS.textPrimary} />
            </TouchableOpacity>
          </View>

          {/* Segmented Control */}
          <View style={styles.segWrap}>
            <TouchableOpacity
              onPress={() => {
                setMode('single');
                setToYmd(fromYmd);
              }}
              style={[styles.segBtn, mode === 'single' && styles.segBtnActive]}
            >
              <Text style={[styles.segText, mode === 'single' && styles.segTextActive]}>
                Single date
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setMode('range')}
              style={[styles.segBtn, mode === 'range' && styles.segBtnActive]}
            >
              <Text style={[styles.segText, mode === 'range' && styles.segTextActive]}>
                Date range
              </Text>
            </TouchableOpacity>
          </View>

          {/* From / To Boxes */}
          <View style={styles.rangePair}>
            <View style={[styles.rangeBox, mode === 'single' && styles.rangeBoxActive]}>
              <Text style={styles.rangeLbl}>{mode === 'single' ? 'SELECTED DATE' : 'FROM'}</Text>
              <Text style={styles.rangeVal}>{fmtShort(fromYmd)}</Text>
            </View>
            {mode === 'range' ? (
              <View style={[styles.rangeBox, styles.rangeBoxActive]}>
                <Text style={[styles.rangeLbl, { color: COLORS.goldDark }]}>TO</Text>
                <Text style={styles.rangeVal}>{fmtShort(toYmd)}</Text>
              </View>
            ) : null}
          </View>

          {/* Month Header */}
          <View style={styles.monthRow}>
            <TouchableOpacity onPress={() => shiftMonth(-1)} style={styles.navBtn}>
              <ChevronLeft size={16} color={COLORS.textPrimary} />
            </TouchableOpacity>
            <Text style={styles.monthTitle}>
              {MONTHS[viewMonth]} {viewYear}
            </Text>
            <TouchableOpacity onPress={() => shiftMonth(1)} style={styles.navBtn}>
              <ChevronRight size={16} color={COLORS.textPrimary} />
            </TouchableOpacity>
          </View>

          {/* Calendar Grid */}
          <View style={styles.dowRow}>
            {DOW.map((d) => (
              <Text key={d} style={styles.dowText}>
                {d}
              </Text>
            ))}
          </View>
          <View style={styles.grid}>
            {cells.map((c, idx) => {
              if (!c.ymd || !c.day) {
                return <View key={`e-${idx}`} style={styles.dayCell} />;
              }
              const isStart = c.ymd === fromYmd;
              const isEnd = c.ymd === toYmd;
              const isMid = c.ymd > fromYmd && c.ymd < toYmd;
              const isEdge = isStart || isEnd;

              return (
                <TouchableOpacity
                  key={c.ymd}
                  activeOpacity={0.78}
                  onPress={() => handleDayPress(c.ymd!)}
                  style={[
                    styles.dayCell,
                    isMid && styles.dayMid,
                    isEdge && styles.dayEdge,
                    isStart && !isEnd && styles.dayStartRadius,
                    isEnd && !isStart && styles.dayEndRadius,
                    isStart && isEnd && styles.daySingleRadius,
                  ]}
                >
                  <Text
                    style={[
                      styles.dayText,
                      isMid && styles.dayTextMid,
                      isEdge && styles.dayTextEdge,
                    ]}
                  >
                    {c.day}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Quick Presets */}
          <View style={styles.presetRow}>
            {[
              { label: 'Today', f: today, t: today },
              { label: 'Yesterday', f: addDaysIst(today, -1), t: addDaysIst(today, -1) },
              { label: 'Last 7 days', f: addDaysIst(today, -6), t: today },
              { label: 'This month', f: `${today.slice(0, 7)}-01`, t: today },
            ].map((p) => {
              const active = fromYmd === p.f && toYmd === p.t;
              return (
                <TouchableOpacity
                  key={p.label}
                  onPress={() => {
                    setFromYmd(p.f);
                    setToYmd(p.t);
                    setMode(p.f === p.t ? 'single' : 'range');
                  }}
                  style={[styles.presetChip, active && styles.presetChipActive]}
                >
                  <Text style={[styles.presetText, active && styles.presetTextActive]}>
                    {p.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Actions */}
          <View style={styles.actionsRow}>
            <TouchableOpacity
              onPress={() => {
                setFromYmd(today);
                setToYmd(today);
                setMode('single');
              }}
              style={styles.resetBtn}
            >
              <Text style={styles.resetText}>Reset</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                onApply(fromYmd, mode === 'single' ? fromYmd : toYmd);
                onClose();
              }}
              style={styles.applyBtn}
            >
              <Text style={styles.applyText}>
                {mode === 'single' ? `Apply · ${fmtShort(fromYmd)}` : `Apply range · ${daySpan} days`}
              </Text>
            </TouchableOpacity>
          </View>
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
    gap: 11,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 99,
    backgroundColor: '#DFD8CC',
    alignSelf: 'center',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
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
  segWrap: {
    flexDirection: 'row',
    backgroundColor: '#EFECE5',
    padding: 3,
    borderRadius: 12,
    gap: 3,
  },
  segBtn: {
    flex: 1,
    height: 34,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segBtnActive: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  segText: {
    fontSize: 12,
    fontWeight: '500',
    color: COLORS.textSecondary,
  },
  segTextActive: {
    color: COLORS.textPrimary,
    fontWeight: '600',
  },
  rangePair: {
    flexDirection: 'row',
    gap: 8,
  },
  rangeBox: {
    flex: 1,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  rangeBoxActive: {
    backgroundColor: COLORS.card,
    borderColor: COLORS.gold,
  },
  rangeLbl: {
    fontSize: 9.5,
    fontWeight: '600',
    color: COLORS.textSecondary,
    letterSpacing: 0.5,
  },
  rangeVal: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginTop: 2,
  },
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  navBtn: {
    width: 32,
    height: 32,
    borderRadius: 9,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  dowRow: {
    flexDirection: 'row',
  },
  dowText: {
    flex: 1,
    textAlign: 'center',
    fontSize: 10.5,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.285%',
    height: 35,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 1.5,
  },
  dayMid: {
    backgroundColor: COLORS.cream,
  },
  dayEdge: {
    backgroundColor: COLORS.activePillBg,
    borderWidth: 1.5,
    borderColor: COLORS.activePillBorder,
  },
  dayStartRadius: {
    borderTopLeftRadius: 10,
    borderBottomLeftRadius: 10,
  },
  dayEndRadius: {
    borderTopRightRadius: 10,
    borderBottomRightRadius: 10,
  },
  daySingleRadius: {
    borderRadius: 10,
  },
  dayText: {
    fontSize: 12.5,
    fontWeight: '500',
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  dayTextMid: {
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  dayTextEdge: {
    fontWeight: '800',
    color: COLORS.activePillText,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  presetChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  presetChipActive: {
    backgroundColor: COLORS.cream,
    borderColor: COLORS.gold,
  },
  presetText: {
    fontSize: 11,
    fontWeight: '500',
    color: COLORS.textSecondary,
  },
  presetTextActive: {
    color: COLORS.goldDark,
    fontWeight: '600',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 2,
  },
  resetBtn: {
    flex: 0.6,
    height: 46,
    borderRadius: RADII.button,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  applyBtn: {
    flex: 1.4,
    height: 46,
    borderRadius: RADII.button,
    backgroundColor: COLORS.gold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.espresso,
  },
});
