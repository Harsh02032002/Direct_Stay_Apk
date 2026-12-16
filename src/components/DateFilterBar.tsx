import React, { useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, ScrollView, StyleSheet } from 'react-native';
import { Search, Calendar, X } from 'lucide-react-native';
import { COLORS, RADII } from '../theme/colors';
import { addDaysIst, getTodayIst } from '../utils/reportingDates';
import { CustomDateRangeModal } from './CustomDateRangeModal';

export type QuickDateFilter = 'all' | 'today' | 'tomorrow' | 'next7' | 'yesterday' | '7days' | 'upcoming' | 'month' | 'custom';

interface DateFilterBarProps {
  activeFilter: QuickDateFilter;
  onChangeFilter: (f: QuickDateFilter) => void;
  fromDate?: string;
  toDate?: string;
  onChangeFromDate?: (d: string) => void;
  onChangeToDate?: (d: string) => void;
  searchQuery?: string;
  onChangeSearch?: (q: string) => void;
  searchPlaceholder?: string;
  showUpcoming?: boolean;
  /** Adds Tomorrow and Next 7 days chips (arrivals / departures). */
  showForward?: boolean;
  /** Hides the All chip (e.g. a board that always works on a date). */
  hideAll?: boolean;
  /** Inside a card: no side padding / background. */
  embedded?: boolean;
  /** Only the search box, no date chips. */
  searchOnly?: boolean;
}

function toLocalIsoDate(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function normalizeFilterDate(raw?: string): string {
  if (!raw) return '';
  const s = String(raw).trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (dmy) {
    return `${dmy[3]}-${String(dmy[2]).padStart(2, '0')}-${String(dmy[1]).padStart(2, '0')}`;
  }
  const parsed = new Date(s);
  if (!isNaN(parsed.getTime())) return toLocalIsoDate(parsed);
  return s.slice(0, 10);
}

export function matchesQuickDateFilter(
  dateStr: string | undefined,
  filter: QuickDateFilter,
  fromDate?: string,
  toDate?: string
): boolean {
  if (filter === 'all') return true;
  if (!dateStr) return false;
  const clean = normalizeFilterDate(dateStr);
  if (!clean) return false;

  const todayStr = getTodayIst();
  const yesterdayStr = addDaysIst(todayStr, -1);
  const weekStartStr = addDaysIst(todayStr, -6);

  if (filter === 'today') return clean === todayStr;
  if (filter === 'tomorrow') return clean === addDaysIst(todayStr, 1);
  if (filter === 'next7') return clean >= todayStr && clean <= addDaysIst(todayStr, 6);
  if (filter === 'yesterday') return clean === yesterdayStr;
  if (filter === '7days') return clean >= weekStartStr && clean <= todayStr;
  if (filter === 'upcoming') return clean >= todayStr;
  if (filter === 'month') return clean.slice(0, 7) === todayStr.slice(0, 7);
  if (filter === 'custom') {
    const f = normalizeFilterDate(fromDate);
    const t = normalizeFilterDate(toDate);
    if (f && clean < f) return false;
    if (t && clean > t) return false;
    return true;
  }
  return true;
}

export const DateFilterBar: React.FC<DateFilterBarProps> = ({
  activeFilter,
  onChangeFilter,
  fromDate,
  toDate,
  onChangeFromDate,
  onChangeToDate,
  searchQuery,
  onChangeSearch,
  searchPlaceholder = 'Search guest, room, ID...',
  showUpcoming = false,
  showForward = false,
  hideAll = false,
  embedded = false,
  searchOnly = false,
}) => {
  const [calendarOpen, setCalendarOpen] = useState(false);
  const supportsCustomRange = Boolean(onChangeFromDate || onChangeToDate);
  const todayStr = getTodayIst();

  const options: Array<{ id: QuickDateFilter; label: string }> = [
    ...(hideAll ? [] : [{ id: 'all' as QuickDateFilter, label: 'All' }]),
    { id: 'today', label: 'Today' },
    ...(showForward
      ? [
          { id: 'tomorrow' as QuickDateFilter, label: 'Tomorrow' },
          { id: 'next7' as QuickDateFilter, label: 'Next 7 days' },
        ]
      : []),
    { id: 'yesterday', label: 'Yesterday' },
    { id: '7days', label: '7 days' },
    ...(showUpcoming ? [{ id: 'upcoming' as QuickDateFilter, label: 'Upcoming' }] : []),
    { id: 'month', label: 'This month' },
    ...(supportsCustomRange
      ? [
          {
            id: 'custom' as QuickDateFilter,
            label:
              activeFilter === 'custom' && fromDate
                ? toDate && toDate !== fromDate
                  ? `${fromDate.slice(5)} → ${toDate.slice(5)}`
                  : fromDate.slice(5)
                : 'Custom',
          },
        ]
      : []),
  ];

  return (
    <View style={[styles.wrap, embedded && { paddingHorizontal: 0, backgroundColor: 'transparent', paddingTop: 4 }]}>
      {onChangeSearch ? (
        <View style={styles.searchBox}>
          <Search size={15} color={COLORS.textSecondary} />
          <TextInput
            value={searchQuery || ''}
            onChangeText={onChangeSearch}
            placeholder={searchPlaceholder}
            placeholderTextColor="#ABA397"
            style={styles.searchInput}
          />
          {searchQuery && searchQuery.length > 0 ? (
            <TouchableOpacity onPress={() => onChangeSearch('')}>
              <X size={14} color={COLORS.textSecondary} />
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {searchOnly ? null : (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chipsRow}
      >
        {options.map((opt) => {
          const active = activeFilter === opt.id;
          return (
            <TouchableOpacity
              key={opt.id}
              activeOpacity={0.8}
              onPress={() => {
                if (opt.id === 'custom' && supportsCustomRange) {
                  setCalendarOpen(true);
                } else {
                  onChangeFilter(opt.id);
                }
              }}
              style={[styles.chip, active && styles.chipActive]}
            >
              {opt.id === 'custom' ? (
                <Calendar
                  size={12}
                  color={active ? '#FFFFFF' : COLORS.textSecondary}
                  strokeWidth={1.85}
                />
              ) : null}
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{opt.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      )}

      {supportsCustomRange ? (
        <CustomDateRangeModal
          visible={calendarOpen}
          initialFrom={fromDate || todayStr}
          initialTo={toDate || fromDate || todayStr}
          onApply={(f, t) => {
            onChangeFromDate?.(f);
            onChangeToDate?.(t);
            onChangeFilter('custom');
          }}
          onClose={() => setCalendarOpen(false)}
        />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    backgroundColor: COLORS.bg,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 8,
    gap: 9,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 42,
    paddingHorizontal: 12,
    borderRadius: RADII.input,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: COLORS.textPrimary,
    paddingVertical: 0,
  },
  chipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  chip: {
    height: 30,
    paddingHorizontal: 11,
    borderRadius: 999,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  chipActive: {
    backgroundColor: COLORS.activePillBg,
    borderColor: COLORS.activePillBorder,
  },
  chipText: {
    fontSize: 11.5,
    fontWeight: '500',
    color: COLORS.textSecondary,
  },
  chipTextActive: {
    color: COLORS.activePillText,
    fontWeight: '700',
  },
});
