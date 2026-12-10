import React, { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  Pressable,
  StyleSheet,
  ScrollView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Calendar, ChevronLeft, ChevronRight, Clock, X } from 'lucide-react-native';
import { COLORS, RADII } from '../theme/colors';
import { addDaysIst, getTodayIst } from '../utils/reportingDates';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toYmd(y: number, m0: number, d: number): string {
  return `${y}-${pad2(m0 + 1)}-${pad2(d)}`;
}

export function formatDdmmyyyy(ymd?: string): string {
  const s = String(ymd || '').slice(0, 10);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return s || '--/--/----';
  return `${m[3]}-${m[2]}-${m[1]}`;
}

export function getIstNow12h(): { clock: string; meridiem: 'AM' | 'PM' } {
  const now = new Date();
  const istMs = now.getTime() + 5.5 * 3600 * 1000;
  const ist = new Date(istMs);
  const h24 = ist.getUTCHours();
  const min = Math.floor(ist.getUTCMinutes() / 5) * 5;
  const meridiem: 'AM' | 'PM' = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return { clock: `${pad2(h12)}:${pad2(min)}`, meridiem };
}

interface SingleDateCalendarModalProps {
  visible: boolean;
  title?: string;
  value: string;
  minDate?: string;
  onClose: () => void;
  onSelectDate: (ymd: string) => void;
}

export const SingleDateCalendarModal: React.FC<SingleDateCalendarModalProps> = ({
  visible,
  title = 'Select date',
  value,
  minDate,
  onClose,
  onSelectDate,
}) => {
  const insets = useSafeAreaInsets();
  const today = getTodayIst();
  const baseYmd = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : today;

  const [viewYear, setViewYear] = useState(Number(baseYmd.slice(0, 4)));
  const [viewMonth, setViewMonth] = useState(Number(baseYmd.slice(5, 7)) - 1);

  useEffect(() => {
    if (visible) {
      const target = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : today;
      setViewYear(Number(target.slice(0, 4)));
      setViewMonth(Number(target.slice(5, 7)) - 1);
    }
  }, [visible, value, today]);

  const cells = useMemo(() => {
    const first = new Date(Date.UTC(viewYear, viewMonth, 1));
    const startOffset = (first.getUTCDay() + 6) % 7;
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
    const out: Array<{ ymd: string | null; day: number | null }> = [];
    for (let i = 0; i < startOffset; i++) out.push({ ymd: null, day: null });
    for (let d = 1; d <= daysInMonth; d++) out.push({ ymd: toYmd(viewYear, viewMonth, d), day: d });
    while (out.length % 7 !== 0) out.push({ ymd: null, day: null });
    return out;
  }, [viewYear, viewMonth]);

  const stepMonth = (delta: number) => {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 0) {
      m = 11;
      y -= 1;
    } else if (m > 11) {
      m = 0;
      y += 1;
    }
    setViewYear(y);
    setViewMonth(m);
  };

  const pick = (ymd: string) => {
    onSelectDate(ymd);
    onClose();
  };

  const quickPresets = [
    { label: 'Today', ymd: today },
    { label: 'Tomorrow', ymd: addDaysIst(today, 1) },
    { label: '+2 Days', ymd: addDaysIst(today, 2) },
    { label: '+7 Days', ymd: addDaysIst(today, 7) },
  ];

  return (
    <Modal visible={visible} transparent statusBarTranslucent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={{ flex: 1 }} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom + 14, 20) }]}>
          <View style={styles.handle} />
          <View style={styles.hdr}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Calendar size={17} color={COLORS.goldDark} />
              <Text style={styles.title}>{title}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <X size={16} color={COLORS.textPrimary} />
            </TouchableOpacity>
          </View>

          <View style={styles.quickRow}>
            {quickPresets.map((p) => {
              const disabled = Boolean(minDate && p.ymd < minDate);
              const active = value === p.ymd;
              return (
                <TouchableOpacity
                  key={p.label}
                  disabled={disabled}
                  onPress={() => pick(p.ymd)}
                  style={[
                    styles.quickChip,
                    active && styles.quickChipActive,
                    disabled && { opacity: 0.4 },
                  ]}
                >
                  <Text style={[styles.quickChipText, active && styles.quickChipTextActive]}>
                    {p.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.monthBar}>
            <TouchableOpacity onPress={() => stepMonth(-1)} style={styles.navBtn}>
              <ChevronLeft size={16} color={COLORS.textPrimary} />
            </TouchableOpacity>
            <Text style={styles.monthLabel}>
              {MONTHS[viewMonth]} {viewYear}
            </Text>
            <TouchableOpacity onPress={() => stepMonth(1)} style={styles.navBtn}>
              <ChevronRight size={16} color={COLORS.textPrimary} />
            </TouchableOpacity>
          </View>

          <View style={styles.weekRow}>
            {WEEKDAYS.map((w) => (
              <Text key={w} style={styles.weekCell}>
                {w}
              </Text>
            ))}
          </View>

          <View style={styles.grid}>
            {cells.map((c, idx) => {
              if (!c.ymd || !c.day) return <View key={`e-${idx}`} style={styles.dayCell} />;
              const isSelected = c.ymd === value;
              const isToday = c.ymd === today;
              const isDisabled = Boolean(minDate && c.ymd < minDate);
              return (
                <TouchableOpacity
                  key={c.ymd}
                  disabled={isDisabled}
                  onPress={() => pick(c.ymd!)}
                  style={styles.dayCell}
                >
                  <View
                    style={[
                      styles.dayCircle,
                      isToday && !isSelected && styles.dayToday,
                      isSelected && styles.daySelected,
                      isDisabled && { opacity: 0.3 },
                    ]}
                  >
                    <Text
                      style={[
                        styles.dayText,
                        isSelected && styles.dayTextSelected,
                        isToday && !isSelected && { color: COLORS.goldDark, fontWeight: '800' },
                      ]}
                    >
                      {c.day}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </View>
    </Modal>
  );
};

interface TimeClockModalProps {
  visible: boolean;
  title?: string;
  clock: string; // e.g. '12:00'
  meridiem: 'AM' | 'PM';
  onClose: () => void;
  onConfirm: (clock: string, meridiem: 'AM' | 'PM') => void;
}

const HOURS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'];
const MINUTES = ['00', '05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55'];

export const TimeClockModal: React.FC<TimeClockModalProps> = ({
  visible,
  title = 'Select time (12-hour)',
  clock,
  meridiem,
  onClose,
  onConfirm,
}) => {
  const insets = useSafeAreaInsets();
  const [selH, setSelH] = useState('12');
  const [selM, setSelM] = useState('00');
  const [selMer, setSelMer] = useState<'AM' | 'PM'>('PM');

  useEffect(() => {
    if (visible) {
      const m = String(clock || '12:00').match(/^(\d{1,2}):(\d{2})$/);
      const hh = m ? pad2(Math.min(12, Math.max(1, Number(m[1]) || 12))) : '12';
      const rawMin = m ? Number(m[2]) || 0 : 0;
      const snappedMin = pad2(Math.min(55, Math.round(rawMin / 5) * 5));
      setSelH(hh);
      setSelM(snappedMin);
      setSelMer(meridiem === 'AM' ? 'AM' : 'PM');
    }
  }, [visible, clock, meridiem]);

  const applyTime = (h: string, m: string, mer: 'AM' | 'PM') => {
    onConfirm(`${h}:${m}`, mer);
    onClose();
  };

  const quickTimes: Array<{ label: string; h: string; m: string; mer: 'AM' | 'PM' }> = [
    { label: '09:00 AM', h: '09', m: '00', mer: 'AM' },
    { label: '11:00 AM', h: '11', m: '00', mer: 'AM' },
    { label: '12:00 PM', h: '12', m: '00', mer: 'PM' },
    { label: '02:00 PM', h: '02', m: '00', mer: 'PM' },
    { label: '06:00 PM', h: '06', m: '00', mer: 'PM' },
  ];

  return (
    <Modal visible={visible} transparent statusBarTranslucent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={{ flex: 1 }} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom + 14, 20) }]}>
          <View style={styles.handle} />
          <View style={styles.hdr}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Clock size={17} color={COLORS.goldDark} />
              <Text style={styles.title}>{title}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <X size={16} color={COLORS.textPrimary} />
            </TouchableOpacity>
          </View>

          {/* Digital Clock Display + AM/PM Switch */}
          <View style={styles.clockHero}>
            <Text style={styles.clockReadout}>
              {selH}:{selM}
            </Text>
            <View style={styles.merToggle}>
              {(['AM', 'PM'] as const).map((m) => (
                <TouchableOpacity
                  key={m}
                  onPress={() => setSelMer(m)}
                  style={[styles.merPill, selMer === m && styles.merPillActive]}
                >
                  <Text style={[styles.merText, selMer === m && styles.merTextActive]}>{m}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {/* Quick Reception Presets + Now */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 4 }}>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <TouchableOpacity
                onPress={() => {
                  const now = getIstNow12h();
                  const [h, m] = now.clock.split(':');
                  setSelH(h);
                  setSelM(m);
                  setSelMer(now.meridiem);
                }}
                style={[styles.quickChip, { backgroundColor: COLORS.cream, borderColor: COLORS.gold }]}
              >
                <Text style={[styles.quickChipText, { color: COLORS.goldDark }]}>Now (IST)</Text>
              </TouchableOpacity>
              {quickTimes.map((qt) => (
                <TouchableOpacity
                  key={qt.label}
                  onPress={() => {
                    setSelH(qt.h);
                    setSelM(qt.m);
                    setSelMer(qt.mer);
                  }}
                  style={styles.quickChip}
                >
                  <Text style={styles.quickChipText}>{qt.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>

          <Text style={styles.secLbl}>HOUR</Text>
          <View style={styles.numGrid}>
            {HOURS.map((h) => {
              const active = selH === h;
              return (
                <TouchableOpacity
                  key={h}
                  onPress={() => setSelH(h)}
                  style={[styles.numCell, active && styles.numCellActive]}
                >
                  <Text style={[styles.numCellText, active && styles.numCellTextActive]}>{h}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={styles.secLbl}>MINUTES</Text>
          <View style={styles.numGrid}>
            {MINUTES.map((m) => {
              const active = selM === m;
              return (
                <TouchableOpacity
                  key={m}
                  onPress={() => setSelM(m)}
                  style={[styles.numCell, active && styles.numCellActive]}
                >
                  <Text style={[styles.numCellText, active && styles.numCellTextActive]}>:{m}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => applyTime(selH, selM, selMer)}
            style={styles.applyBtn}
          >
            <Text style={styles.applyBtnText}>
              Set Time · {selH}:{selM} {selMer}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(18, 15, 11, 0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 10,
    gap: 10,
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#DDD6C7',
    alignSelf: 'center',
    marginBottom: 4,
  },
  hdr: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 16.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  quickChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  quickChipActive: {
    backgroundColor: COLORS.activePillBg,
    borderColor: COLORS.activePillBorder,
  },
  quickChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  quickChipTextActive: {
    color: COLORS.activePillText,
    fontWeight: '700',
  },
  monthBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
  },
  navBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthLabel: {
    fontSize: 14.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  weekRow: {
    flexDirection: 'row',
  },
  weekCell: {
    width: '14.285%',
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.textSecondary,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.285%',
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayToday: {
    borderWidth: 1.5,
    borderColor: COLORS.gold,
    backgroundColor: COLORS.cream,
  },
  daySelected: {
    backgroundColor: COLORS.activePillBg,
    borderWidth: 1.5,
    borderColor: COLORS.activePillBorder,
  },
  dayText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  dayTextSelected: {
    color: COLORS.activePillText,
    fontWeight: '800',
  },
  clockHero: {
    backgroundColor: COLORS.cream,
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
    borderRadius: RADII.card,
    paddingHorizontal: 16,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  clockReadout: {
    fontSize: 32,
    fontWeight: '800',
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
    letterSpacing: 1,
  },
  merToggle: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    padding: 3,
    gap: 4,
  },
  merPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  merPillActive: {
    backgroundColor: COLORS.activePillBg,
    borderWidth: 1,
    borderColor: COLORS.activePillBorder,
  },
  merText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textSecondary,
  },
  merTextActive: {
    color: COLORS.activePillText,
    fontWeight: '800',
  },
  secLbl: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  numGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  numCell: {
    width: '15%',
    minWidth: 48,
    flexGrow: 1,
    height: 38,
    borderRadius: 10,
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  numCellActive: {
    backgroundColor: COLORS.activePillBg,
    borderColor: COLORS.activePillBorder,
  },
  numCellText: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  numCellTextActive: {
    color: COLORS.activePillText,
    fontWeight: '800',
  },
  applyBtn: {
    height: 48,
    borderRadius: RADII.button,
    backgroundColor: COLORS.gold,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  applyBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: COLORS.espresso,
  },
});
