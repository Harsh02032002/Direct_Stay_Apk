import React, { useMemo, useState } from 'react';
import {
  Modal,
  Platform,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Search, X } from 'lucide-react-native';
import { COLORS, RADII } from '../theme/colors';
import { usePms } from '../context/PmsContext';
import { AdminModuleId } from '../types/pms';
import type { FrontSubMode } from '../screens/FrontDeskScreen';
import { EditorialListRow, EmptyStateCard, formatInr, getInitials } from './DesignSystemUI';
import { withStandaloneCheckins } from '../utils/dashboardMetrics';

interface GlobalSearchModalProps {
  visible: boolean;
  onClose: () => void;
  onNavigateModule: (mod: AdminModuleId, frontSub?: FrontSubMode) => void;
}

type SearchScope = 'all' | 'guests' | 'bookings' | 'rooms' | 'invoices';

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  visible,
  onClose,
  onNavigateModule,
}) => {
  const insets = useSafeAreaInsets();
  const { state, hotelProfile } = usePms();
  // Walk-in check-ins have no booking record; include them like web /admin does.
  const allBookings = React.useMemo(() => withStandaloneCheckins(state).bookings, [state]);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<SearchScope>('all');

  const q = query.trim().toLowerCase();

  const matches = useMemo(() => {
    const bookings = allBookings
      .filter((b) => {
        if (!q) return true;
        return `${b.guestName || ''} ${b.customerName || ''} ${b.mobile || ''} ${b.roomNumber || ''} ${b.bookingNo || b.id}`
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 6);

    const rooms = state.rooms
      .filter((r) => {
        if (!q) return true;
        return `${r.number} ${r.category || ''} ${r.status || ''} ${r.floor || ''}`
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 6);

    const invoices = state.invoices
      .filter((inv) => {
        if (!q) return true;
        return `${inv.invoiceNumber || inv.id} ${inv.guestName || ''} ${inv.roomNumber || ''}`
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 6);

    // Distinct guests derived from bookings
    const seen = new Set<string>();
    const guests: Array<{ name: string; mobile: string; stays: number; lastRoom: string }> = [];
    for (const b of allBookings) {
      const name = (b.guestName || b.customerName || '').trim();
      const mob = (b.mobile || '').trim();
      const key = `${name.toLowerCase()}|${mob}`;
      if (!name || seen.has(key)) continue;
      if (q && !`${name} ${mob}`.toLowerCase().includes(q)) continue;
      seen.add(key);
      const count = allBookings.filter(
        (x) => (x.guestName || x.customerName || '').trim().toLowerCase() === name.toLowerCase()
      ).length;
      guests.push({ name, mobile: mob || 'No phone', stays: count, lastRoom: b.roomNumber || '-' });
      if (guests.length >= 6) break;
    }

    return { guests, bookings, rooms, invoices };
  }, [q, allBookings, state.rooms, state.invoices]);

  const totalCount =
    matches.guests.length +
    matches.bookings.length +
    matches.rooms.length +
    matches.invoices.length;

  const jump = (mod: AdminModuleId, frontSub?: FrontSubMode) => {
    onClose();
    onNavigateModule(mod, frontSub);
  };

  return (
    <Modal
      visible={visible}
      transparent
      statusBarTranslucent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.root,
          { paddingTop: Math.max(insets.top, 12), paddingBottom: Math.max(insets.bottom, 12) },
        ]}
      >
        <View style={styles.headRow}>
          <TouchableOpacity onPress={onClose} style={styles.backBtn}>
            <ArrowLeft size={18} color={COLORS.textPrimary} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.caps}>
              {(hotelProfile?.name || 'DIRECTSTAY').toUpperCase()} · GLOBAL SEARCH
            </Text>
            <Text style={styles.title}>Search</Text>
          </View>
        </View>

        <View style={styles.searchWrap}>
          <View style={styles.searchBox}>
            <Search size={17} color={COLORS.goldDark} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              autoFocus
              placeholder="Search guest, mobile, room, booking, invoice..."
              placeholderTextColor="#ABA397"
              style={[
                styles.searchInput,
                Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : null,
              ]}
            />
            {query.length > 0 ? (
              <TouchableOpacity onPress={() => setQuery('')} style={styles.clearBtn}>
                <X size={13} color={COLORS.neutral} />
              </TouchableOpacity>
            ) : null}
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipsRow}
          >
            {(
              [
                { id: 'all', label: `All (${totalCount})` },
                { id: 'guests', label: `Guests (${matches.guests.length})` },
                { id: 'bookings', label: `Bookings (${matches.bookings.length})` },
                { id: 'rooms', label: `Rooms (${matches.rooms.length})` },
                { id: 'invoices', label: `Invoices (${matches.invoices.length})` },
              ] as Array<{ id: SearchScope; label: string }>
            ).map((c) => {
              const active = scope === c.id;
              return (
                <TouchableOpacity
                  key={c.id}
                  onPress={() => setScope(c.id)}
                  style={[styles.chip, active && styles.chipActive]}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{c.label}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {totalCount === 0 ? (
            <EmptyStateCard
              title="No matching records"
              subtitle="Try searching by guest name, phone digits, room number, booking ID, or invoice number."
            />
          ) : (
            <>
              {(scope === 'all' || scope === 'guests') && matches.guests.length > 0 ? (
                <View style={styles.card}>
                  <View style={styles.cardHdr}>
                    <Text style={styles.secCaps}>GUEST PROFILES</Text>
                    <Text style={styles.matchCnt}>{matches.guests.length} found</Text>
                  </View>
                  {matches.guests.map((g, idx) => (
                    <EditorialListRow
                      key={`${g.name}-${idx}`}
                      initials={getInitials(g.name)}
                      title={g.name}
                      subtitle={`${g.mobile} · ${g.stays} ${g.stays === 1 ? 'stay' : 'stays'}`}
                      pillText={g.stays > 1 ? 'Repeat' : 'Guest'}
                      pillTone={g.stays > 1 ? 'warning' : 'neutral'}
                      isFirst={idx === 0}
                      onPress={() => jump('frontDesk', 'guests')}
                    />
                  ))}
                </View>
              ) : null}

              {(scope === 'all' || scope === 'bookings') && matches.bookings.length > 0 ? (
                <View style={styles.card}>
                  <View style={styles.cardHdr}>
                    <Text style={styles.secCaps}>BOOKINGS</Text>
                    <Text style={styles.matchCnt}>{matches.bookings.length} found</Text>
                  </View>
                  {matches.bookings.map((b, idx) => (
                    <EditorialListRow
                      key={b.id}
                      initials="DS"
                      avatarTone="dark"
                      title={`${b.bookingNo || b.id} · ${b.guestName || b.customerName || 'Guest'}`}
                      subtitle={`Room ${b.roomNumber || 'TBA'} · ${b.checkInDate} → ${b.checkOutDate}`}
                      pillText={b.isCheckedIn ? 'In-house' : b.status || 'Confirmed'}
                      pillTone={b.isCheckedIn ? 'success' : 'warning'}
                      isFirst={idx === 0}
                      onPress={() => jump('frontDesk', b.isCheckedIn ? 'inhouse' : 'reservations')}
                    />
                  ))}
                </View>
              ) : null}

              {(scope === 'all' || scope === 'rooms') && matches.rooms.length > 0 ? (
                <View style={styles.card}>
                  <View style={styles.cardHdr}>
                    <Text style={styles.secCaps}>ROOMS</Text>
                    <Text style={styles.matchCnt}>{matches.rooms.length} found</Text>
                  </View>
                  {matches.rooms.map((r, idx) => (
                    <EditorialListRow
                      key={r.id}
                      initials={r.number}
                      title={`Room ${r.number} · ${r.category || 'Standard'}`}
                      subtitle={`Floor ${r.floor || '1'} · ${formatInr(r.rate || 0)}/night`}
                      pillText={r.status}
                      pillTone={
                        r.status === 'Available' || r.status === 'Clean'
                          ? 'success'
                          : r.status === 'Dirty'
                          ? 'warning'
                          : r.status === 'Occupied'
                          ? 'danger'
                          : 'info'
                      }
                      isFirst={idx === 0}
                      onPress={() => jump('rooms')}
                    />
                  ))}
                </View>
              ) : null}

              {(scope === 'all' || scope === 'invoices') && matches.invoices.length > 0 ? (
                <View style={styles.card}>
                  <View style={styles.cardHdr}>
                    <Text style={styles.secCaps}>INVOICES</Text>
                    <Text style={styles.matchCnt}>{matches.invoices.length} found</Text>
                  </View>
                  {matches.invoices.map((inv, idx) => (
                    <EditorialListRow
                      key={inv.id}
                      initials="IN"
                      avatarTone={inv.isPaid ? 'success' : 'danger'}
                      title={`${inv.invoiceNumber || inv.id} · ${inv.guestName || 'Guest'}`}
                      subtitle={`Room ${inv.roomNumber || '-'} · ${inv.date || inv.checkOutDate || ''}`}
                      amount={formatInr(inv.finalAmount || inv.totalAmount || 0)}
                      pillText={inv.isPaid ? 'Paid' : 'Unpaid'}
                      pillTone={inv.isPaid ? 'success' : 'danger'}
                      isFirst={idx === 0}
                      onPress={() => jump('invoice')}
                    />
                  ))}
                </View>
              ) : null}
            </>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: COLORS.bg,
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 8,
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
  caps: {
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 0.7,
    color: COLORS.textSecondary,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  searchWrap: {
    paddingHorizontal: 16,
    gap: 10,
    paddingBottom: 6,
  },
  searchBox: {
    height: 44,
    borderRadius: RADII.input,
    backgroundColor: COLORS.card,
    borderWidth: 1.5,
    borderColor: COLORS.gold,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 13.5,
    color: COLORS.textPrimary,
    paddingVertical: 0,
  },
  clearBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: COLORS.neutralSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipsRow: {
    gap: 6,
  },
  chip: {
    height: 30,
    paddingHorizontal: 11,
    borderRadius: 999,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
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
  scroll: {
    padding: 16,
    gap: 12,
  },
  card: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.card,
    padding: 14,
  },
  cardHdr: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  secCaps: {
    fontSize: 10.5,
    fontWeight: '700',
    letterSpacing: 0.6,
    color: COLORS.textSecondary,
  },
  matchCnt: {
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.goldDark,
  },
});
