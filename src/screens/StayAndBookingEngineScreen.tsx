import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  Share,
  Alert,
} from 'react-native';
import {
  CalendarDays,
  Globe,
  Share2,
  MessageCircle,
  BedDouble,
  Plus,
  CheckCircle2,
  Clock,
} from 'lucide-react-native';
import { usePms } from '../context/PmsContext';
import { COLORS } from '../theme/colors';
import { AdminModuleId } from '../types/pms';
import { SubTabStrip } from '../components/SubTabStrip';
import { DateFilterBar, QuickDateFilter, matchesQuickDateFilter } from '../components/DateFilterBar';
import { openWhatsAppSafe } from '../utils/iosPlatformHelpers';
import type { FrontSubMode, FrontDeskPrefill } from './FrontDeskScreen';

interface StayAndBookingEngineScreenProps {
  moduleId: 'stayOverview' | 'bookingEngine';
  onNavigateModule: (
    mod: AdminModuleId,
    frontSubMode?: FrontSubMode,
    prefill?: FrontDeskPrefill
  ) => void;
}

import { addDaysIst, getTodayIst } from '../utils/reportingDates';

function addDaysIso(baseIso: string, delta: number): string {
  return addDaysIst(baseIso, delta);
}

function shortDayLabel(iso: string): { day: string; date: string } {
  const dt = new Date(`${iso}T00:00:00`);
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return {
    day: days[dt.getDay()] || '',
    date: `${dt.getDate()} ${months[dt.getMonth()] || ''}`,
  };
}

export const StayAndBookingEngineScreen: React.FC<StayAndBookingEngineScreenProps> = ({
  moduleId,
  onNavigateModule,
}) => {
  const { state, hotelProfile, updateRoomStatusOrRate } = usePms();
  const [rangeDays, setRangeDays] = useState<7 | 14>(7);
  const [dbFilter, setDbFilter] = useState<QuickDateFilter>('all');
  const [dbFrom, setDbFrom] = useState('');
  const [dbTo, setDbTo] = useState('');
  const [dbQuery, setDbQuery] = useState('');
  const [startOffset, setStartOffset] = useState<number>(0);
  const [stayTab, setStayTab] = useState<'timeline' | 'forecast'>('timeline');
  const [beTab, setBeTab] = useState<'overview' | 'rooms' | 'bookings'>('overview');

  const todayIso = getTodayIst();
  const windowStartIso = addDaysIso(todayIso, startOffset);

  const dateCols = useMemo(
    () => Array.from({ length: rangeDays }, (_, i) => addDaysIso(windowStartIso, i)),
    [windowStartIso, rangeDays]
  );

  const activeBookings = useMemo(
    () =>
      state.bookings.filter(
        (b) => b.status !== 'Cancelled' && b.status !== 'No Show' && !b.isCompleted
      ),
    [state.bookings]
  );

  const totalRooms = state.rooms.length;
  const occupiedToday = state.rooms.filter((r) => r.status === 'Occupied').length;
  const availableToday = state.rooms.filter(
    (r) => r.status === 'Available' || r.status === 'Clean'
  ).length;
  const blockedToday = state.rooms.filter(
    (r) => r.status === 'Blocked' || r.status === 'Out of Service'
  ).length;
  const dueOutToday = activeBookings.filter((b) => b.checkOutDate === todayIso).length;
  const occPct = totalRooms > 0 ? Math.round((occupiedToday / totalRooms) * 100) : 0;

  // ============================================================================
  // MODULE: STAY OVERVIEW (CALENDAR TAPE CHART & OCCUPANCY FORECAST)
  // ============================================================================
  if (moduleId === 'stayOverview') {
    const forecastRows = dateCols.map((iso) => {
      const bookedRoomsSet = new Set<string>();
      activeBookings.forEach((b) => {
        if (b.checkInDate <= iso && b.checkOutDate > iso) {
          const rms = Array.isArray(b.roomNumbers) && b.roomNumbers.length > 0
            ? b.roomNumbers
            : [b.roomNumber];
          rms.forEach((r) => bookedRoomsSet.add(String(r)));
        }
      });
      const bookedCount = bookedRoomsSet.size;
      const freeCount = Math.max(0, totalRooms - bookedCount - blockedToday);
      const pct = totalRooms > 0 ? Math.round((bookedCount / totalRooms) * 100) : 0;
      const arrivals = activeBookings.filter((b) => b.checkInDate === iso).length;
      const departures = activeBookings.filter((b) => b.checkOutDate === iso).length;
      return { iso, bookedCount, freeCount, pct, arrivals, departures };
    });

    return (
      <View style={styles.root}>
        <SubTabStrip
          activeId={stayTab}
          onSelect={(id) => setStayTab(id as any)}
          tabs={[
            { id: 'timeline', label: 'Room Tape Chart', count: totalRooms, Icon: CalendarDays },
            { id: 'forecast', label: 'Occupancy Forecast', count: rangeDays },
          ]}
        />

        <ScrollView contentContainerStyle={styles.scroll}>
          {/* 1-Row Horizontally Swipeable Stay Overview KPI Strip */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.kpiRow}
          >
            {[
              { label: 'Occupancy', val: `${occPct}%`, bg: '#FAF3E0', color: COLORS.goldDark },
              { label: 'Occupied', val: String(occupiedToday), bg: COLORS.roseSoft, color: COLORS.rose },
              { label: 'Available', val: String(availableToday), bg: COLORS.emeraldSoft, color: COLORS.emerald },
              { label: 'Due Out Today', val: String(dueOutToday), bg: COLORS.amberSoft, color: COLORS.amber },
              { label: 'Blocked', val: String(blockedToday), bg: COLORS.neutralSoft, color: COLORS.neutral },
            ].map((k) => (
              <View key={k.label} style={[styles.kpiCard, { backgroundColor: k.bg }]}>
                <Text style={[styles.kpiVal, { color: k.color }]}>{k.val}</Text>
                <Text style={styles.kpiLabel} numberOfLines={1}>
                  {k.label}
                </Text>
              </View>
            ))}
          </ScrollView>

          {/* Range Selector + Prev/Today/Next + Quick New Booking */}
          <View style={styles.toolbarRow}>
            <View style={{ flexDirection: 'row', gap: 5, flexWrap: 'wrap', alignItems: 'center' }}>
              <TouchableOpacity
                onPress={() => setStartOffset((p) => p - rangeDays)}
                style={styles.rangeChip}
              >
                <Text style={styles.rangeChipText}>←</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setStartOffset(0)}
                style={[styles.rangeChip, startOffset === 0 && styles.rangeChipActive]}
              >
                <Text style={[styles.rangeChipText, startOffset === 0 && styles.rangeChipTextActive]}>
                  Today
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setStartOffset((p) => p + rangeDays)}
                style={styles.rangeChip}
              >
                <Text style={styles.rangeChipText}>→</Text>
              </TouchableOpacity>
              {([7, 14] as const).map((d) => (
                <TouchableOpacity
                  key={d}
                  onPress={() => setRangeDays(d)}
                  style={[styles.rangeChip, rangeDays === d && styles.rangeChipActive]}
                >
                  <Text
                    style={[styles.rangeChipText, rangeDays === d && styles.rangeChipTextActive]}
                  >
                    {d}D
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity
              onPress={() => onNavigateModule('frontDesk', 'checkin')}
              style={styles.goldBtn}
            >
              <Plus size={14} color={COLORS.espresso} />
              <Text style={styles.goldBtnText}>New Booking</Text>
            </TouchableOpacity>
          </View>

          {stayTab === 'timeline' ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>
                Room × Date Stay Timeline (Swipe Left/Right →)
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={true}>
                <View>
                  {/* Header Row */}
                  <View style={styles.tapeHeaderRow}>
                    <View style={styles.roomColHeader}>
                      <Text style={styles.roomColHeaderText}>Room</Text>
                    </View>
                    {dateCols.map((iso) => {
                      const lbl = shortDayLabel(iso);
                      const isToday = iso === todayIso;
                      return (
                        <View
                          key={iso}
                          style={[styles.dateColHeader, isToday && styles.dateColHeaderToday]}
                        >
                          <Text
                            style={[
                              styles.dateDayText,
                              isToday && { color: COLORS.espresso, fontWeight: '900' },
                            ]}
                          >
                            {lbl.day}
                          </Text>
                          <Text
                            style={[
                              styles.dateNumText,
                              isToday && { color: COLORS.espresso, fontWeight: '900' },
                            ]}
                          >
                            {lbl.date}
                          </Text>
                        </View>
                      );
                    })}
                  </View>

                  {/* Room Rows */}
                  {state.rooms.length === 0 ? (
                    <Text style={styles.emptyText}>No rooms configured yet.</Text>
                  ) : (
                    state.rooms.map((rm) => (
                      <View key={rm.id} style={styles.tapeRow}>
                        <TouchableOpacity
                          onPress={() => onNavigateModule('rooms')}
                          style={styles.roomColCell}
                        >
                          <Text style={styles.roomColNum}>Rm {rm.number}</Text>
                          <Text style={styles.roomColCat} numberOfLines={1}>
                            {rm.category || 'Std'}
                          </Text>
                        </TouchableOpacity>
                        {dateCols.map((iso) => {
                          const match = activeBookings.find((b) => {
                            const rms =
                              Array.isArray(b.roomNumbers) && b.roomNumbers.length > 0
                                ? b.roomNumbers
                                : [b.roomNumber];
                            return (
                              rms.map(String).includes(String(rm.number)) &&
                              b.checkInDate <= iso &&
                              b.checkOutDate > iso
                            );
                          });
                          const isBlocked =
                            iso === todayIso &&
                            (rm.status === 'Blocked' || rm.status === 'Out of Service');
                          const isDirty = iso === todayIso && rm.status === 'Dirty';

                          if (match) {
                            const isInHouse = match.isCheckedIn || match.status === 'Checked In';
                            return (
                              <TouchableOpacity
                                key={iso}
                                onPress={() =>
                                  onNavigateModule('frontDesk', isInHouse ? 'inhouse' : 'reservations')
                                }
                                style={[
                                  styles.tapeCell,
                                  {
                                    backgroundColor: isInHouse ? COLORS.roseSoft : COLORS.blueSoft,
                                    borderColor: isInHouse ? COLORS.roseBorder : COLORS.blueBorder,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.tapeGuestText,
                                    { color: isInHouse ? COLORS.rose : COLORS.blue },
                                  ]}
                                  numberOfLines={1}
                                >
                                  {match.guestName || 'Guest'}
                                </Text>
                                <Text style={styles.tapeStatusMini} numberOfLines={1}>
                                  {isInHouse ? 'In-House' : 'Booked'}
                                </Text>
                              </TouchableOpacity>
                            );
                          }

                          return (
                            <TouchableOpacity
                              key={iso}
                              onPress={() => {
                                if (isDirty) {
                                  Alert.alert(
                                    `Room ${rm.number} is Dirty`,
                                    'Mark this room Clean / Available or book anyway?',
                                    [
                                      { text: 'Cancel', style: 'cancel' },
                                      {
                                        text: 'Mark Clean',
                                        onPress: () => updateRoomStatusOrRate(rm.id, 'Available'),
                                      },
                                      {
                                        text: 'Book Room',
                                        onPress: () =>
                                          onNavigateModule('frontDesk', 'checkin', {
                                            roomNumber: rm.number,
                                            checkInDate: iso,
                                            checkOutDate: addDaysIso(iso, 1),
                                            rate: Number(rm.rate || 0),
                                            mode: iso === todayIso ? 'checkin' : 'advance',
                                          }),
                                      },
                                    ]
                                  );
                                  return;
                                }
                                if (isBlocked) {
                                  Alert.alert(
                                    `Room ${rm.number} is Blocked`,
                                    'Unblock this room so it becomes available for booking?',
                                    [
                                      { text: 'Keep Blocked', style: 'cancel' },
                                      {
                                        text: 'Unblock Room',
                                        onPress: () => updateRoomStatusOrRate(rm.id, 'Available'),
                                      },
                                    ]
                                  );
                                  return;
                                }
                                onNavigateModule('frontDesk', 'checkin', {
                                  roomNumber: rm.number,
                                  checkInDate: iso,
                                  checkOutDate: addDaysIso(iso, 1),
                                  rate: Number(rm.rate || 0),
                                  mode: iso === todayIso ? 'checkin' : 'advance',
                                });
                              }}
                              style={[
                                styles.tapeCell,
                                isBlocked
                                  ? { backgroundColor: COLORS.neutralSoft, borderColor: COLORS.border }
                                  : isDirty
                                  ? { backgroundColor: COLORS.amberSoft, borderColor: COLORS.amberBorder }
                                  : { backgroundColor: '#F8FFF9', borderColor: '#E2F2E8' },
                              ]}
                            >
                              <Text
                                style={[
                                  styles.tapeFreeText,
                                  isBlocked && { color: COLORS.textSecondary },
                                  isDirty && { color: COLORS.amber },
                                ]}
                                numberOfLines={1}
                              >
                                {isBlocked ? 'Blocked' : isDirty ? 'Dirty' : `₹${rm.rate || 0}`}
                              </Text>
                              {!isBlocked && !isDirty && (
                                <Text style={{ fontSize: 8.5, color: COLORS.emerald, textAlign: 'center', fontWeight: '700' }}>
                                  + Book
                                </Text>
                              )}
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    ))
                  )}
                </View>
              </ScrollView>
            </View>
          ) : (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>
                {rangeDays}-Day Occupancy & Arrivals Forecast
              </Text>
              {forecastRows.map((row) => {
                const lbl = shortDayLabel(row.iso);
                return (
                  <View key={row.iso} style={styles.forecastRow}>
                    <View style={{ width: 82 }}>
                      <Text style={styles.forecastDate}>
                        {lbl.day}, {lbl.date}
                      </Text>
                      <Text style={styles.forecastIso}>{row.iso}</Text>
                    </View>
                    <View style={{ flex: 1, paddingHorizontal: 8 }}>
                      <View style={styles.progressTrack}>
                        <View
                          style={[
                            styles.progressFill,
                            { width: `${Math.min(100, row.pct)}%` },
                          ]}
                        />
                      </View>
                      <Text style={styles.forecastMeta}>
                        {row.bookedCount}/{totalRooms} Booked • {row.freeCount} Free •{' '}
                        {row.arrivals} Arr / {row.departures} Dep
                      </Text>
                    </View>
                    <Text style={styles.forecastPct}>{row.pct}%</Text>
                  </View>
                );
              })}
            </View>
          )}
        </ScrollView>
      </View>
    );
  }

  // ============================================================================
  // MODULE: BOOKING ENGINE (DIRECT WEBSITE BOOKINGS, TARIFFS & SHARE LINK)
  // ============================================================================
  const directBookings = state.bookings.filter((b) =>
    ['direct', 'website', 'booking engine', 'walk-in', 'walkin'].includes(
      String(b.bookingSource || 'Direct').toLowerCase()
    )
  );
  const directRevenue = directBookings.reduce(
    (s, b) => s + (Number(b.totalPayable ?? b.bookingAmount) || 0),
    0
  );
  const bookingUrl = `https://directstay.online/book/${encodeURIComponent(
    hotelProfile?.id || 'hotel'
  )}`;

  const categories = Array.from(new Set(state.rooms.map((r) => r.category || 'Standard'))).map(
    (cat) => {
      const rms = state.rooms.filter((r) => (r.category || 'Standard') === cat);
      const avail = rms.filter((r) => r.status === 'Available' || r.status === 'Clean').length;
      const minRate = rms.length > 0 ? Math.min(...rms.map((r) => Number(r.rate) || 0)) : 0;
      return { cat, total: rms.length, avail, minRate };
    }
  );

  const shareBookingLink = async () => {
    try {
      await Share.share({
        message: `Book directly at ${hotelProfile?.name || 'our hotel'} with zero commission: ${bookingUrl}`,
      });
    } catch {
      Alert.alert('Booking Engine Link', bookingUrl);
    }
  };

  return (
    <View style={styles.root}>
      <SubTabStrip
        activeId={beTab}
        onSelect={(id) => setBeTab(id as any)}
        tabs={[
          { id: 'overview', label: 'Direct Engine', Icon: Globe },
          { id: 'rooms', label: 'Live Room Tariffs', count: categories.length, Icon: BedDouble },
          { id: 'bookings', label: 'Direct Bookings', count: directBookings.length },
        ]}
      />

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* 1-Row Swipeable Booking Engine KPI Strip */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.kpiRow}
        >
          {[
            { label: 'Direct Bookings', val: String(directBookings.length), bg: '#FAF3E0', color: COLORS.goldDark },
            {
              label: 'Direct Revenue',
              val: `₹${directRevenue.toLocaleString('en-IN')}`,
              bg: COLORS.emeraldSoft,
              color: COLORS.emerald,
            },
            { label: 'Room Types', val: String(categories.length), bg: COLORS.blueSoft, color: COLORS.blue },
            { label: 'Ready Rooms', val: String(availableToday), bg: COLORS.amberSoft, color: COLORS.amber },
          ].map((k) => (
            <View key={k.label} style={[styles.kpiCard, { backgroundColor: k.bg }]}>
              <Text style={[styles.kpiVal, { color: k.color }]} numberOfLines={1}>
                {k.val}
              </Text>
              <Text style={styles.kpiLabel} numberOfLines={1}>
                {k.label}
              </Text>
            </View>
          ))}
        </ScrollView>

        {beTab === 'overview' && (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>DirectStay Zero-Commission Booking Engine</Text>
              <Text style={styles.subText}>
                Share your live property booking link on WhatsApp, Instagram, Google Business Profile,
                and hotel website to capture 0% commission direct bookings.
              </Text>
              <View style={styles.linkBox}>
                <Text style={styles.linkText} numberOfLines={2}>
                  {bookingUrl}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                <TouchableOpacity onPress={shareBookingLink} style={[styles.goldBtn, { flex: 1 }]}>
                  <Share2 size={14} color={COLORS.espresso} />
                  <Text style={styles.goldBtnText}>Share Link</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() =>
                    openWhatsAppSafe(
                      hotelProfile?.phoneNumber || hotelProfile?.phone,
                      `Book directly at ${hotelProfile?.name || 'our hotel'}: ${bookingUrl}`
                    )
                  }
                  style={[styles.waBtn, { flex: 1 }]}
                >
                  <MessageCircle size={14} color="#FFFFFF" />
                  <Text style={styles.waBtnText}>Send on WhatsApp</Text>
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>Active Booking Policies (Live from Settings)</Text>
              <View style={styles.policyRow}>
                <Clock size={14} color={COLORS.goldDark} />
                <Text style={styles.policyText}>
                  Check-In: {hotelProfile?.checkInTime || '12:00 PM'} • Check-Out:{' '}
                  {hotelProfile?.checkOutTime || '11:00 AM'}
                </Text>
              </View>
              <View style={styles.policyRow}>
                <CheckCircle2 size={14} color={COLORS.emerald} />
                <Text style={styles.policyText}>
                  Room GST: {hotelProfile?.isGstEnabled === false ? 'Non-GST (0%)' : `${hotelProfile?.roomGstRate ?? 5}%`} •
                  Early Check-In Fee: ₹{hotelProfile?.earlyCheckInFixedRate || hotelProfile?.earlyCheckInFee || 500}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => onNavigateModule('profile')}
                style={[styles.outlineBtn, { marginTop: 10 }]}
              >
                <Text style={styles.outlineBtnText}>Edit Policies in Settings →</Text>
              </TouchableOpacity>
            </View>
          </>
        )}

        {beTab === 'rooms' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Published Room Categories & Live Inventory</Text>
            {categories.length === 0 ? (
              <Text style={styles.emptyText}>No room categories found. Add rooms first.</Text>
            ) : (
              categories.map((c) => (
                <View key={c.cat} style={styles.catRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.catTitle}>{c.cat}</Text>
                    <Text style={styles.catSub}>
                      {c.avail} Available / {c.total} Total Rooms
                    </Text>
                  </View>
                  <Text style={styles.catRate}>₹{c.minRate.toLocaleString('en-IN')}/night</Text>
                </View>
              ))
            )}
          </View>
        )}

        {beTab === 'bookings' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Direct & Walk-In Bookings ({directBookings.length})</Text>
            <DateFilterBar
              activeFilter={dbFilter}
              onChangeFilter={setDbFilter}
              fromDate={dbFrom}
              toDate={dbTo}
              onChangeFromDate={setDbFrom}
              onChangeToDate={setDbTo}
              searchQuery={dbQuery}
              onChangeSearch={setDbQuery}
              searchPlaceholder="Search guest, mobile, room..."
              showForward
              showUpcoming
              embedded
            />
            {directBookings.length === 0 ? (
              <Text style={styles.emptyText}>No direct bookings recorded yet.</Text>
            ) : (
              directBookings
                .filter((b) => matchesQuickDateFilter(b.checkInDate || b.bookingDate, dbFilter, dbFrom, dbTo))
                .filter((b) => !dbQuery.trim() || `${b.guestName} ${b.mobile || ''} ${b.roomNumber || ''}`.toLowerCase().includes(dbQuery.trim().toLowerCase()))
                .slice(0, 50)
                .map((b) => (
                <View key={b.id} style={styles.catRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.catTitle}>
                      {b.guestName} • Rm {b.roomNumber}
                    </Text>
                    <Text style={styles.catSub}>
                      {b.checkInDate} → {b.checkOutDate} • {b.bookingSource || 'Direct'} • {b.status}
                    </Text>
                  </View>
                  <Text style={styles.catRate}>
                    ₹{Number(b.totalPayable ?? b.bookingAmount ?? 0).toLocaleString('en-IN')}
                  </Text>
                </View>
              ))
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  scroll: { padding: 12, paddingBottom: 28, gap: 12 },
  kpiRow: { flexDirection: 'row', gap: 8, paddingBottom: 2 },
  kpiCard: {
    width: 126,
    borderRadius: 13,
    paddingHorizontal: 11,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: 'rgba(0,0,0,0.05)',
  },
  kpiVal: { fontSize: 16.5, fontWeight: '900' },
  kpiLabel: { fontSize: 10.5, fontWeight: '700', color: COLORS.textSecondary, marginTop: 2 },
  toolbarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  rangeChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  rangeChipActive: {
    backgroundColor: COLORS.activePillBg,
    borderColor: COLORS.activePillBorder,
  },
  rangeChipText: { fontSize: 11.5, fontWeight: '700', color: COLORS.textSecondary },
  rangeChipTextActive: { color: COLORS.activePillText, fontWeight: '800' },
  goldBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.gold,
    borderWidth: 1,
    borderColor: COLORS.goldDark,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 11,
  },
  goldBtnText: { fontSize: 12, fontWeight: '800', color: COLORS.espresso },
  waBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: COLORS.emeraldSoft,
    borderWidth: 1,
    borderColor: COLORS.emeraldBorder,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 11,
  },
  waBtnText: { fontSize: 12, fontWeight: '800', color: COLORS.emerald },
  outlineBtn: {
    paddingVertical: 10,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: COLORS.gold,
    backgroundColor: '#FDF8EE',
    alignItems: 'center',
  },
  outlineBtnText: { fontSize: 12, fontWeight: '800', color: COLORS.goldDark },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 13,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  cardTitle: { fontSize: 14, fontWeight: '800', color: COLORS.textPrimary, marginBottom: 10 },
  subText: { fontSize: 12, color: COLORS.textSecondary, lineHeight: 17, marginBottom: 10 },
  linkBox: {
    backgroundColor: '#FAF7F0',
    borderWidth: 1,
    borderColor: '#E5DAC3',
    borderRadius: 10,
    padding: 10,
  },
  linkText: { fontSize: 12, fontWeight: '700', color: COLORS.espresso },
  policyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 5,
  },
  policyText: { flex: 1, fontSize: 12, fontWeight: '600', color: COLORS.textPrimary },
  tapeHeaderRow: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: COLORS.border },
  roomColHeader: {
    width: 78,
    paddingVertical: 8,
    paddingHorizontal: 6,
    backgroundColor: COLORS.activePillBg,
    borderTopLeftRadius: 8,
    justifyContent: 'center',
  },
  roomColHeaderText: { fontSize: 11, fontWeight: '800', color: COLORS.activePillText },
  dateColHeader: {
    width: 82,
    paddingVertical: 6,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FAF7F0',
    borderLeftWidth: 1,
    borderLeftColor: COLORS.border,
  },
  dateColHeaderToday: { backgroundColor: '#F5E4B8' },
  dateDayText: { fontSize: 10, fontWeight: '700', color: COLORS.textSecondary },
  dateNumText: { fontSize: 11, fontWeight: '800', color: COLORS.textPrimary },
  tapeRow: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#F2EDE3' },
  roomColCell: {
    width: 78,
    paddingVertical: 8,
    paddingHorizontal: 6,
    backgroundColor: '#FDFBF7',
    justifyContent: 'center',
  },
  roomColNum: { fontSize: 11.5, fontWeight: '800', color: COLORS.espresso },
  roomColCat: { fontSize: 9.5, color: COLORS.textSecondary },
  tapeCell: {
    width: 82,
    minHeight: 44,
    paddingHorizontal: 5,
    paddingVertical: 5,
    borderLeftWidth: 1,
    borderWidth: 0.5,
    justifyContent: 'center',
  },
  tapeGuestText: { fontSize: 10.5, fontWeight: '800' },
  tapeStatusMini: { fontSize: 9, fontWeight: '700', color: COLORS.textSecondary },
  tapeFreeText: { fontSize: 10.5, fontWeight: '700', color: COLORS.emerald, textAlign: 'center' },
  forecastRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    borderTopWidth: 1,
    borderTopColor: '#F2EDE3',
  },
  forecastDate: { fontSize: 11.5, fontWeight: '800', color: COLORS.textPrimary },
  forecastIso: { fontSize: 9.5, color: COLORS.textMuted },
  progressTrack: {
    height: 7,
    borderRadius: 99,
    backgroundColor: '#ECE6DA',
    overflow: 'hidden',
    marginBottom: 4,
  },
  progressFill: { height: '100%', backgroundColor: COLORS.gold, borderRadius: 99 },
  forecastMeta: { fontSize: 10.5, color: COLORS.textSecondary, fontWeight: '600' },
  forecastPct: { width: 42, textAlign: 'right', fontSize: 13, fontWeight: '900', color: COLORS.espresso },
  catRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#F2EDE3',
    gap: 8,
  },
  catTitle: { fontSize: 13, fontWeight: '800', color: COLORS.textPrimary },
  catSub: { fontSize: 11, color: COLORS.textSecondary, marginTop: 2 },
  catRate: { fontSize: 13.5, fontWeight: '900', color: COLORS.goldDark },
  emptyText: { fontSize: 12, color: COLORS.textMuted, paddingVertical: 12 },
});
