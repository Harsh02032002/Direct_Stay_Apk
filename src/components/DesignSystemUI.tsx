import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ViewStyle,
} from 'react-native';
import { ArrowLeft, Bell, Calendar, ChevronRight, Inbox } from 'lucide-react-native';
import { COLORS, RADII } from '../theme/colors';

export type PillTone = 'success' | 'warning' | 'danger' | 'neutral' | 'info';

export function formatInr(amount: number, showSign = false): string {
  const num = Number(amount || 0);
  const abs = Math.round(Math.abs(num)).toLocaleString('en-IN');
  if (num < 0) return `-₹${abs}`;
  if (showSign && num > 0) return `+₹${abs}`;
  return `₹${abs}`;
}

export function getInitials(name?: string, fallback = 'DS'): string {
  const clean = String(name || '').trim();
  if (!clean) return fallback;
  const words = clean.match(/[A-Za-z0-9]+/g) || [];
  if (words.length === 0) return fallback;
  const w0 = words[0] || '';
  if (words.length === 1) return w0.slice(0, 2).toUpperCase() || fallback;
  const w1 = words[1] || '';
  return (w0.charAt(0) + w1.charAt(0)).toUpperCase() || fallback;
}

export const StatusPill: React.FC<{ label: string; tone?: PillTone; style?: ViewStyle }> = ({
  label,
  tone = 'warning',
  style,
}) => {
  const palette =
    tone === 'success'
      ? { bg: COLORS.emeraldSoft, fg: COLORS.emerald }
      : tone === 'danger'
      ? { bg: COLORS.roseSoft, fg: COLORS.rose }
      : tone === 'info'
      ? { bg: COLORS.blueSoft, fg: COLORS.blue }
      : tone === 'neutral'
      ? { bg: COLORS.neutralSoft, fg: COLORS.neutral }
      : { bg: COLORS.cream, fg: COLORS.goldDark };

  return (
    <View style={[dsStyles.pill, { backgroundColor: palette.bg }, style]}>
      <Text style={[dsStyles.pillText, { color: palette.fg }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
};

export const InitialsAvatar: React.FC<{
  initials: string;
  tone?: 'cream' | 'dark' | 'success' | 'danger' | 'neutral';
  size?: number;
  unreadDot?: boolean;
}> = ({ initials, tone = 'cream', size = 38, unreadDot = false }) => {
  const palette =
    tone === 'dark'
      ? { bg: '#F2E7CF', fg: COLORS.goldDark }
      : tone === 'success'
      ? { bg: COLORS.emeraldSoft, fg: COLORS.emerald }
      : tone === 'danger'
      ? { bg: COLORS.roseSoft, fg: COLORS.rose }
      : tone === 'neutral'
      ? { bg: COLORS.neutralSoft, fg: COLORS.neutral }
      : { bg: COLORS.cream, fg: COLORS.goldDark };

  return (
    <View
      style={[
        dsStyles.avatar,
        {
          width: size,
          height: size,
          borderRadius: Math.round(size * 0.27),
          backgroundColor: palette.bg,
        },
      ]}
    >
      <Text style={[dsStyles.avatarText, { color: palette.fg, fontSize: size >= 42 ? 13 : 12 }]}>
        {initials.slice(0, 3).toUpperCase()}
      </Text>
      {unreadDot ? <View style={dsStyles.unreadDot} /> : null}
    </View>
  );
};

export const PageTitleBar: React.FC<{
  location: string;
  title: string;
  showBack?: boolean;
  onBack?: () => void;
  rightSlot?: React.ReactNode;
}> = ({ location, title, showBack = false, onBack, rightSlot }) => (
  <View style={dsStyles.pageHead}>
    <View style={dsStyles.pageHeadLeft}>
      {showBack && onBack ? (
        <TouchableOpacity activeOpacity={0.78} onPress={onBack} style={dsStyles.backBtn}>
          <ArrowLeft size={18} color={COLORS.textPrimary} strokeWidth={1.9} />
        </TouchableOpacity>
      ) : null}
      <View style={{ flex: 1 }}>
        <Text style={dsStyles.locCaps} numberOfLines={1}>
          {location.toUpperCase()}
        </Text>
        <Text style={dsStyles.pageTitle} numberOfLines={1}>
          {title}
        </Text>
      </View>
    </View>
    {rightSlot}
  </View>
);

export type DatePresetId = 'today' | 'yesterday' | '7days' | 'month' | 'custom';

export const DatePresetChips: React.FC<{
  active: DatePresetId;
  customLabel?: string;
  onSelect: (preset: DatePresetId) => void;
}> = ({ active, customLabel, onSelect }) => {
  const items: Array<{ id: DatePresetId; label: string }> = [
    { id: 'today', label: 'Today' },
    { id: 'yesterday', label: 'Yesterday' },
    { id: '7days', label: '7 days' },
    { id: 'month', label: 'This month' },
    { id: 'custom', label: active === 'custom' && customLabel ? customLabel : 'Custom' },
  ];

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={dsStyles.dateChipsRow}
    >
      {items.map((item) => {
        const isAct = active === item.id;
        return (
          <TouchableOpacity
            key={item.id}
            activeOpacity={0.82}
            onPress={() => onSelect(item.id)}
            style={[dsStyles.dateChip, isAct && dsStyles.dateChipActive]}
          >
            {item.id === 'custom' ? (
              <Calendar
                size={13}
                color={isAct ? '#FFFFFF' : COLORS.textSecondary}
                strokeWidth={1.85}
              />
            ) : null}
            <Text style={[dsStyles.dateChipText, isAct && dsStyles.dateChipTextActive]}>
              {item.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
};

export interface KpiCardItem {
  id: string;
  label: string;
  value: string;
  sub: string;
  tone?: 'success' | 'danger' | 'gold' | 'neutral';
  onPress?: () => void;
}

export const KpiSwipeRow: React.FC<{
  items: KpiCardItem[];
}> = ({ items }) => {
  const [activePage, setActivePage] = React.useState(0);
  const CARD_WIDTH = 154;
  const GAP = 10;
  const dotCount = Math.max(1, Math.ceil(items.length / 2));

  return (
    <View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        decelerationRate="fast"
        snapToInterval={CARD_WIDTH + GAP}
        contentContainerStyle={dsStyles.kpiTrack}
        onScroll={(e) => {
          const x = e.nativeEvent.contentOffset.x;
          const idx = Math.min(
            dotCount - 1,
            Math.max(0, Math.round(x / ((CARD_WIDTH + GAP) * 2)))
          );
          if (idx !== activePage) setActivePage(idx);
        }}
        scrollEventThrottle={32}
      >
        {items.map((card) => {
          const subColor =
            card.tone === 'success'
              ? COLORS.emerald
              : card.tone === 'danger'
              ? COLORS.rose
              : card.tone === 'gold'
              ? COLORS.goldDark
              : COLORS.textSecondary;

          return (
            <TouchableOpacity
              key={card.id}
              activeOpacity={card.onPress ? 0.82 : 1}
              onPress={card.onPress}
              style={[dsStyles.kpiCard, { width: CARD_WIDTH }]}
            >
              <Text style={dsStyles.kpiLabel} numberOfLines={1}>
                {card.label}
              </Text>
              <Text style={dsStyles.kpiValue} numberOfLines={1}>
                {card.value}
              </Text>
              <Text style={[dsStyles.kpiSub, { color: subColor }]} numberOfLines={1}>
                {card.sub}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      {dotCount > 1 ? (
        <View style={dsStyles.dotsRow}>
          {Array.from({ length: dotCount }).map((_, idx) => (
            <View
              key={idx}
              style={[dsStyles.dot, idx === activePage && dsStyles.dotActive]}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
};

export const EditorialListRow: React.FC<{
  initials: string;
  avatarTone?: 'cream' | 'dark' | 'success' | 'danger' | 'neutral';
  title: string;
  subtitle: string;
  pillText?: string;
  pillTone?: PillTone;
  amount?: string;
  amountTone?: 'default' | 'success' | 'danger';
  unreadDot?: boolean;
  showChevron?: boolean;
  isFirst?: boolean;
  onPress?: () => void;
}> = ({
  initials,
  avatarTone = 'cream',
  title,
  subtitle,
  pillText,
  pillTone = 'warning',
  amount,
  amountTone = 'default',
  unreadDot = false,
  showChevron = false,
  isFirst = false,
  onPress,
}) => {
  const Wrapper: any = onPress ? TouchableOpacity : View;
  const amtColor =
    amountTone === 'success'
      ? COLORS.emerald
      : amountTone === 'danger'
      ? COLORS.rose
      : COLORS.textPrimary;

  return (
    <Wrapper
      activeOpacity={0.78}
      onPress={onPress}
      style={[dsStyles.listRow, isFirst && dsStyles.listRowFirst]}
    >
      <InitialsAvatar initials={initials} tone={avatarTone} unreadDot={unreadDot} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={dsStyles.rowTitle} numberOfLines={1}>
          {title}
        </Text>
        <Text style={dsStyles.rowSub} numberOfLines={1}>
          {subtitle}
        </Text>
      </View>
      <View style={dsStyles.rowRight}>
        {amount ? (
          <Text style={[dsStyles.rowAmt, { color: amtColor }]} numberOfLines={1}>
            {amount}
          </Text>
        ) : null}
        {pillText ? <StatusPill label={pillText} tone={pillTone} /> : null}
        {showChevron ? <ChevronRight size={16} color={COLORS.textSecondary} /> : null}
      </View>
    </Wrapper>
  );
};

export const EmptyStateCard: React.FC<{
  title: string;
  subtitle: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ title, subtitle, actionLabel, onAction }) => (
  <View style={dsStyles.emptyBox}>
    <View style={dsStyles.emptyIco}>
      <Inbox size={18} color={COLORS.goldDark} strokeWidth={1.8} />
    </View>
    <Text style={dsStyles.emptyTitle}>{title}</Text>
    <Text style={dsStyles.emptySub}>{subtitle}</Text>
    {actionLabel && onAction ? (
      <TouchableOpacity activeOpacity={0.82} onPress={onAction} style={dsStyles.emptyBtn}>
        <Text style={dsStyles.emptyBtnText}>{actionLabel}</Text>
      </TouchableOpacity>
    ) : null}
  </View>
);

export const DirectStayBrandHeader: React.FC<{
  roleLabel: string;
  hotelName?: string;
  unreadCount?: number;
  onPressBell?: () => void;
  onPressBrand?: () => void;
  rightExtra?: React.ReactNode;
}> = ({ roleLabel, hotelName, unreadCount = 0, onPressBell, onPressBrand, rightExtra }) => (
  <View style={dsStyles.appHeader}>
    <TouchableOpacity
      activeOpacity={onPressBrand ? 0.78 : 1}
      onPress={onPressBrand}
      style={dsStyles.brandLeft}
    >
      <View style={dsStyles.dLogo}>
        <Text style={dsStyles.dLogoText}>{(String(hotelName || '').trim().charAt(0) || 'D').toUpperCase()}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={dsStyles.brandName} numberOfLines={1}>
          {String(hotelName || '').trim() || 'DirectStay'}
        </Text>
        <Text style={dsStyles.brandRole} numberOfLines={1}>
          {String(hotelName || '').trim() ? `DirectStay · ${roleLabel}` : roleLabel}
        </Text>
      </View>
    </TouchableOpacity>
    <View style={dsStyles.hdrRight}>
      {rightExtra}
      {onPressBell ? (
        <TouchableOpacity activeOpacity={0.78} onPress={onPressBell} style={dsStyles.hdrIconBtn}>
          <Bell size={19} color={COLORS.textPrimary} strokeWidth={1.8} />
          {unreadCount > 0 ? <View style={dsStyles.bellDot} /> : null}
        </TouchableOpacity>
      ) : null}
    </View>
  </View>
);

const dsStyles = StyleSheet.create({
  appHeader: {
    height: 56,
    paddingHorizontal: 16,
    backgroundColor: COLORS.bg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brandLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginRight: 8,
  },
  dLogo: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: COLORS.activePillBg,
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dLogoText: {
    color: COLORS.goldDark,
    fontSize: 17,
    fontWeight: '800',
  },
  brandName: {
    fontSize: 14.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
    lineHeight: 18,
  },
  brandRole: {
    fontSize: 11,
    fontWeight: '500',
    color: COLORS.textSecondary,
    lineHeight: 14,
  },
  hdrRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  hdrIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  bellDot: {
    position: 'absolute',
    top: 9,
    right: 10,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: COLORS.rose,
    borderWidth: 1.5,
    borderColor: COLORS.card,
  },
  pageHead: {
    paddingHorizontal: 16,
    paddingTop: 2,
    paddingBottom: 6,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 10,
  },
  pageHeadLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locCaps: {
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 0.7,
    color: COLORS.textSecondary,
    marginBottom: 1,
  },
  pageTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.textPrimary,
    letterSpacing: -0.4,
    lineHeight: 28,
  },
  dateChipsRow: {
    paddingHorizontal: 16,
    gap: 6,
    alignItems: 'center',
  },
  dateChip: {
    height: 32,
    paddingHorizontal: 11,
    borderRadius: 999,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  dateChipActive: {
    backgroundColor: COLORS.activePillBg,
    borderColor: COLORS.activePillBorder,
  },
  dateChipText: {
    fontSize: 11.5,
    fontWeight: '500',
    color: COLORS.textSecondary,
  },
  dateChipTextActive: {
    color: COLORS.activePillText,
    fontWeight: '700',
  },
  kpiTrack: {
    paddingHorizontal: 16,
    gap: 10,
  },
  kpiCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.card,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  kpiLabel: {
    fontSize: 11.5,
    fontWeight: '500',
    color: COLORS.textSecondary,
  },
  kpiValue: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  kpiSub: {
    fontSize: 11,
    fontWeight: '500',
    marginTop: 2,
  },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 5,
    marginTop: 8,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#DDD5C7',
  },
  dotActive: {
    width: 16,
    backgroundColor: COLORS.gold,
  },
  pill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  avatar: {
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  avatarText: {
    fontWeight: '700',
  },
  unreadDot: {
    position: 'absolute',
    top: -2,
    right: -2,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.gold,
    borderWidth: 1.5,
    borderColor: COLORS.card,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.divider,
  },
  listRowFirst: {
    borderTopWidth: 0,
    paddingTop: 2,
  },
  rowTitle: {
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  rowSub: {
    fontSize: 11.5,
    color: COLORS.textSecondary,
    marginTop: 1,
  },
  rowRight: {
    alignItems: 'flex-end',
    gap: 3,
  },
  rowAmt: {
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  emptyBox: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: '#DFD7C8',
    borderStyle: 'dashed',
    borderRadius: RADII.card,
    paddingVertical: 20,
    paddingHorizontal: 16,
    alignItems: 'center',
    gap: 6,
  },
  emptyIco: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: COLORS.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  emptySub: {
    fontSize: 11.5,
    color: COLORS.textSecondary,
    textAlign: 'center',
  },
  emptyBtn: {
    marginTop: 6,
    backgroundColor: COLORS.gold,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 10,
  },
  emptyBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.espresso,
  },
});
