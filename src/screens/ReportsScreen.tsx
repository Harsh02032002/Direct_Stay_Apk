import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Modal,
  Alert,
  Share,
} from 'react-native';
import { registerBackHandler } from '../utils/backStack';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  ArrowLeft,
  BarChart3,
  Calendar,
  CheckCircle2,
  Download,
  Droplets,
  FileBarChart2,
  Moon,
  Printer,
  Search,
  ShieldAlert,
  Sparkles,
  Star,
  Wallet,
  X,
} from 'lucide-react-native';
import { usePms } from '../context/PmsContext';
import { COLORS } from '../theme/colors';
import { AdminModuleId } from '../types/pms';
import {
  formatDdmmyyyy,
  getPresetDateRange,
  getTodayIst,
  ReportDatePreset,
} from '../utils/reportingDates';
import {
  buildReportCsv,
  buildReportPrintHtml,
  computeReportsBundle,
  formatMoney as formatMoneyRaw,
  REPORT_CATEGORIES,
  REPORT_TABS,
  ReportCatalogEntry,
  ReportCategory,
  REPORTS_CATALOG,
  ReportViewId,
} from '../utils/reportsEngine';
const formatMoney = (n: number | undefined | null): string => `₹${formatMoneyRaw(Number(n) || 0)}`;
import { mobilePrint } from '../utils/mobilePrint';
import type { FrontSubMode } from './FrontDeskScreen';

export interface ReportsScreenProps {
  initialReportId?: ReportViewId | null;
  initialNavTick?: number;
  onNavigateModule: (mod: AdminModuleId, frontSubMode?: FrontSubMode) => void;
}

type HubCategoryFilter = 'All' | 'Favourites' | ReportCategory;

export const ReportsScreen: React.FC<ReportsScreenProps> = ({
  initialReportId,
  initialNavTick,
  onNavigateModule,
}) => {
  const {
    session,
    state,
    hotelProfile,
    recordStayPayment,
    markHousekeepingTaskStatus,
    saveNightAuditClosing,
  } = usePms();

  const [activeReport, setActiveReport] = useState<ReportViewId | null>(initialReportId || null);
  // Android Back: close the open report before leaving Reports.
  const activeReportRef = useRef(activeReport);
  activeReportRef.current = activeReport;
  useEffect(
    () =>
      registerBackHandler(() => {
        if (!activeReportRef.current) return false;
        setActiveReport(null);
        return true;
      }),
    []
  );
  const [hubQuery, setHubQuery] = useState('');
  const [hubCategory, setHubCategory] = useState<HubCategoryFilter>('All');
  const [favouriteIds, setFavouriteIds] = useState<string[]>([]);

  // Report Filters (IST default Today)
  const [datePreset, setDatePreset] = useState<ReportDatePreset | 'custom'>('today');
  const [fromDate, setFromDate] = useState(() => getTodayIst());
  const [toDate, setToDate] = useState(() => getTodayIst());
  const [searchQuery, setSearchQuery] = useState('');
  const [gstBillFilter, setGstBillFilter] = useState<'ALL' | 'WITH_GST' | 'WITHOUT_GST'>('ALL');
  const [cashModeFilter, setCashModeFilter] = useState<'Cash' | 'UPI' | 'Card' | 'All'>('All');

  // Pending Dues Payment Modal
  const [collectTarget, setCollectTarget] = useState<{
    bookingId: string;
    guestName: string;
    roomLabel: string;
    dueAmount: number;
  } | null>(null);
  const [collectAmt, setCollectAmt] = useState('');
  const [collectMethod, setCollectMethod] = useState<'Cash' | 'UPI' | 'Card' | 'Bank Transfer'>('UPI');
  const [collectNotes, setCollectNotes] = useState('');

  // Night Audit Modal
  const [nightModalOpen, setNightModalOpen] = useState(false);
  const [nightActualCash, setNightActualCash] = useState('');
  const [nightRemarks, setNightRemarks] = useState('');
  const [nightBanner, setNightBanner] = useState<string | null>(null);

  useEffect(() => {
    if (initialReportId) {
      setActiveReport(initialReportId);
    }
  }, [initialReportId, initialNavTick]);

  // Load persisted favourite reports
  const favStorageKey = `directstay_mobile_fav_reports_${session?.hotelId || 'default'}`;
  useEffect(() => {
    AsyncStorage.getItem(favStorageKey)
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setFavouriteIds(parsed.filter((x) => typeof x === 'string'));
      })
      .catch(() => {});
  }, [favStorageKey]);

  const toggleFavourite = (id: string) => {
    setFavouriteIds((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      AsyncStorage.setItem(favStorageKey, JSON.stringify(next)).catch(() => {});
      return next;
    });
  };

  const applyPreset = (preset: ReportDatePreset) => {
    const r = getPresetDateRange(preset);
    setFromDate(r.from);
    setToDate(r.to);
    setDatePreset(preset);
  };

  const bundle = useMemo(
    () =>
      computeReportsBundle({
        state,
        hotelProfile,
        fromDate,
        toDate,
        searchQuery,
        gstBillFilter,
      }),
    [state, hotelProfile, fromDate, toDate, searchQuery, gstBillFilter]
  );

  // Filtered Hub Entries
  const filteredCatalog = useMemo(() => {
    const q = hubQuery.trim().toLowerCase();
    const favSet = new Set(favouriteIds);
    return REPORTS_CATALOG.filter((entry) => {
      if (hubCategory === 'Favourites' && !favSet.has(entry.id)) return false;
      if (hubCategory !== 'All' && hubCategory !== 'Favourites' && entry.category !== hubCategory) {
        return false;
      }
      if (!q) return true;
      return `${entry.title} ${entry.description} ${entry.category}`.toLowerCase().includes(q);
    });
  }, [hubQuery, hubCategory, favouriteIds]);

  const groupedCatalog = useMemo(() => {
    return REPORT_CATEGORIES.map((cat) => ({
      category: cat,
      items: filteredCatalog.filter((c) => c.category === cat),
    })).filter((g) => g.items.length > 0);
  }, [filteredCatalog]);

  const handleOpenCatalogEntry = (entry: ReportCatalogEntry) => {
    if (entry.target.type === 'report') {
      setActiveReport(entry.target.reportId);
    } else {
      onNavigateModule(entry.target.moduleId, entry.target.subTab as FrontSubMode | undefined);
    }
  };

  // ---------------- EXPORT / PRINT PAYLOAD BUILDER (ALL 17 REPORTS) ----------------
  const buildCurrentExportSpec = (): {
    title: string;
    kpis: Array<{ label: string; value: string }>;
    headers: string[];
    rows: string[][];
  } => {
    const tabMeta = REPORT_TABS.find((t) => t.id === activeReport);
    const title = tabMeta?.label || 'DirectStay Report';

    switch (activeReport) {
      case 'daily_collection_sheet': {
        const dcs = bundle.dailyCollectionSheet;
        return {
          title,
          kpis: [
            { label: 'Opening Cash', value: formatMoney(dcs.openingCash) },
            { label: 'Cash Collected', value: formatMoney(dcs.totals.cash) },
            { label: 'UPI Collected', value: formatMoney(dcs.totals.upi) },
            { label: 'Bank / Card', value: formatMoney(dcs.totals.bankCard) },
            { label: 'Expected Closing Cash', value: formatMoney(dcs.expectedClosingCash) },
          ],
          headers: ['#', 'Room', 'Guest', 'Room ₹', 'Food ₹', 'Water/Lnd/Oth', 'GST ₹', 'Total', 'Cash', 'UPI', 'Bank', 'Balance'],
          rows: dcs.rows.map((r) => [
            String(r.srNo),
            r.roomNumber,
            r.guestName,
            formatMoney(r.roomTariff),
            formatMoney(r.foodAmount),
            formatMoney(r.waterAmount + r.laundryAmount + r.otherAmount),
            formatMoney(r.gstAmount),
            formatMoney(r.totalBill),
            formatMoney(r.cashPaid),
            formatMoney(r.upiPaid),
            formatMoney(r.bankCardPaid),
            r.excessPaid > 0 ? `Extra ${formatMoney(r.excessPaid)}` : formatMoney(r.balanceDue),
          ]),
        };
      }
      case 'daily_sales':
        return {
          title,
          kpis: [
            { label: 'Transactions', value: String(bundle.salesTotals.totalTransactions) },
            { label: 'Total Sales', value: formatMoney(bundle.salesTotals.totalSales) },
            { label: 'Cash', value: formatMoney(bundle.salesTotals.totalCash) },
            { label: 'Online/UPI', value: formatMoney(bundle.salesTotals.totalOnline) },
            { label: 'GST', value: formatMoney(bundle.salesTotals.totalGst) },
          ],
          headers: ['Date', 'Invoice/Ref', 'Guest', 'Room/Tbl', 'Items', 'Cash', 'Online', 'GST', 'Total'],
          rows: bundle.dailySalesRecords.map((r) => [
            formatDdmmyyyy(r.date),
            r.invoiceId,
            r.customerName,
            r.roomNumbers,
            r.itemsList,
            formatMoney(r.cashPaid),
            formatMoney(r.onlinePaid),
            formatMoney(r.gstAmount),
            formatMoney(r.totalAmount),
          ]),
        };
      case 'daily_cash':
        return {
          title,
          kpis: [
            { label: 'Total Receipts', value: String(bundle.filteredPayments.length) },
            {
              label: 'Total Amount',
              value: formatMoney(bundle.filteredPayments.reduce((s, p) => s + p.amount, 0)),
            },
          ],
          headers: ['Date', 'Ref #', 'Guest', 'Room/Mode', 'Method', 'Source', 'Amount'],
          rows: bundle.filteredPayments.map((p) => [
            formatDdmmyyyy(p.date),
            p.bookingNo,
            p.guestName,
            p.roomLabel,
            p.method,
            p.source,
            formatMoney(p.amount),
          ]),
        };
      case 'gst_tax':
        return {
          title,
          kpis: [
            { label: 'GST Invoices', value: String(bundle.gstRegisterRows.length) },
            {
              label: 'Taxable Total',
              value: formatMoney(bundle.gstRegisterRows.reduce((s, r) => s + r.taxable, 0)),
            },
            {
              label: 'Total GST Output',
              value: formatMoney(bundle.gstRegisterRows.reduce((s, r) => s + r.tax, 0)),
            },
          ],
          headers: ['Invoice #', 'Date', 'Guest / Company', 'GSTIN', 'Taxable', 'Slab', 'CGST', 'SGST', 'Total'],
          rows: bundle.gstRegisterRows.map((r) => [
            r.invoiceNumber,
            formatDdmmyyyy(r.date),
            r.customerName,
            r.gstin || 'B2C',
            formatMoney(r.taxable),
            `${r.gstRate}%`,
            formatMoney(r.cgst),
            formatMoney(r.sgst),
            formatMoney(r.total),
          ]),
        };
      case 'police_sarai':
        return {
          title,
          kpis: [{ label: 'Registered Stays', value: String(bundle.rangeBookings.length) }],
          headers: ['Booking #', 'Room', 'Guest', 'Mobile', 'Govt ID', 'Check-In', 'Check-Out', 'Address'],
          rows: bundle.rangeBookings.map((eb) => [
            eb.bookingNo,
            eb.roomLabel,
            eb.customerName,
            eb.mobile || '--',
            `${eb.idType}: ${eb.idNumber}`,
            formatDdmmyyyy(eb.checkInDate),
            formatDdmmyyyy(eb.checkOutDate),
            eb.address || '--',
          ]),
        };
      case 'ota_payments':
        return {
          title,
          kpis: [
            {
              label: 'Total OTA GMV',
              value: formatMoney(bundle.otaChannelRows.reduce((s, c) => s + c.gmv, 0)),
            },
            {
              label: 'Net Payout',
              value: formatMoney(bundle.otaChannelRows.reduce((s, c) => s + c.netPayout, 0)),
            },
          ],
          headers: ['Channel', 'Bookings', 'Gross GMV', 'Commission', '1% TDS', 'Net Receivable'],
          rows: bundle.otaChannelRows.map((c) => [
            c.name,
            String(c.bookingsCount),
            formatMoney(c.gmv),
            `${formatMoney(c.commissionAmt)} (${c.commissionPct}%)`,
            formatMoney(c.tdsAmt),
            formatMoney(c.netPayout),
          ]),
        };
      case 'water_logs':
        return {
          title,
          kpis: [
            {
              label: 'Total Bottles',
              value: String(bundle.filteredWaterLogs.reduce((s, w) => s + w.totalBottles, 0)),
            },
            {
              label: 'Chargeable Total',
              value: formatMoney(bundle.filteredWaterLogs.reduce((s, w) => s + w.amount, 0)),
            },
          ],
          headers: ['Date', 'Room', 'Guest', 'Total', 'Free', 'Paid', 'Delivered By', 'Amount'],
          rows: bundle.filteredWaterLogs.map((w) => [
            formatDdmmyyyy(w.date),
            `Rm ${w.roomNumber}`,
            w.guestName,
            String(w.totalBottles),
            String(w.freeQty),
            String(w.paidQty),
            w.deliveredBy,
            formatMoney(w.amount),
          ]),
        };
      default: {
        const list =
          activeReport === 'advance_reservations'
            ? bundle.advanceBookings
            : activeReport === 'inhouse_guests'
            ? bundle.inhouseBookings
            : activeReport === 'noshows_cancellations'
            ? bundle.cancelledOrNoShow
            : activeReport === 'advance_collections'
            ? bundle.advanceCollections
            : activeReport === 'pending_dues'
            ? bundle.pendingDuesBookings
            : activeReport === 'daily_checkouts'
            ? bundle.checkedOutBookings
            : bundle.rangeBookings;
        return {
          title,
          kpis: [
            { label: 'Records', value: String(list.length) },
            { label: 'Total Value', value: formatMoney(list.reduce((s, b) => s + b.grandTotal, 0)) },
            { label: 'Collected', value: formatMoney(list.reduce((s, b) => s + b.amountPaid, 0)) },
            { label: 'Balance Due', value: formatMoney(list.reduce((s, b) => s + b.dueAmount, 0)) },
          ],
          headers: ['Booking #', 'Guest', 'Room', 'Dates', 'Source', 'Total', 'Paid', 'Due'],
          rows: list.map((eb) => [
            eb.bookingNo,
            eb.customerName,
            eb.roomLabel,
            `${formatDdmmyyyy(eb.checkInDate)} → ${formatDdmmyyyy(eb.checkOutDate)}`,
            eb.source,
            formatMoney(eb.grandTotal),
            formatMoney(eb.amountPaid),
            formatMoney(eb.dueAmount),
          ]),
        };
      }
    }
  };

  const handlePrintPdf = async () => {
    const spec = buildCurrentExportSpec();
    const html = buildReportPrintHtml({
      hotelName: hotelProfile?.name || 'DirectStay Hotel',
      hotelAddress: hotelProfile?.address,
      hotelGst: hotelProfile?.gstNumber,
      reportTitle: spec.title,
      fromDate,
      toDate,
      kpis: spec.kpis,
      headers: spec.headers,
      rows: spec.rows,
    });
    await mobilePrint.sharePdfFromHtml(html, spec.title);
  };

  const handleExportCsv = async () => {
    const spec = buildCurrentExportSpec();
    const csv = buildReportCsv(spec.headers, spec.rows);
    await Share.share({
      title: `${spec.title} (${fromDate} to ${toDate})`,
      message: `${spec.title} (${fromDate} to ${toDate})\n\n${csv}`,
    });
  };

  // =========================================================================
  // VIEW A: REPORTS HUB LANDING (EXACT /admin ReportsHub PARITY)
  // =========================================================================
  if (!activeReport) {
    return (
      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.hubHero}>
          <View style={styles.rowBetween}>
            <View style={{ flex: 1 }}>
              <Text style={styles.hubHeroEyebrow}>MIS & STATUTORY REPORTS</Text>
              <Text style={styles.hubHeroTitle}>Reports & Analytics Hub</Text>
              <Text style={styles.hubHeroSub}>
                17 live IST-synced registers matching DirectStay Web /admin
              </Text>
            </View>
            <FileBarChart2 size={28} color={COLORS.goldDark} />
          </View>

          <View style={styles.hubSearchWrap}>
            <Search size={14} color={COLORS.textMuted} />
            <TextInput
              value={hubQuery}
              onChangeText={setHubQuery}
              placeholder="Search reports (Sales, Cash, GST, Night Audit, Police...)"
              placeholderTextColor={COLORS.textMuted}
              style={styles.hubSearchInput}
            />
            {hubQuery ? (
              <TouchableOpacity onPress={() => setHubQuery('')}>
                <X size={14} color={COLORS.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        {/* Category Filter Strip */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={styles.rowGap6}>
            {(['All', 'Favourites', ...REPORT_CATEGORIES] as HubCategoryFilter[]).map((cat) => {
              const active = hubCategory === cat;
              const label = cat === 'Favourites' ? `★ Favourites (${favouriteIds.length})` : cat;
              return (
                <TouchableOpacity
                  key={cat}
                  onPress={() => setHubCategory(cat)}
                  style={[styles.catPill, active && styles.catPillActive]}
                >
                  <Text style={[styles.catPillText, active && styles.catPillTextActive]}>
                    {label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </ScrollView>

        {/* Grouped Report Catalog Cards */}
        {groupedCatalog.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.emptyText}>No reports match your search or filter.</Text>
          </View>
        ) : (
          groupedCatalog.map((group) => (
            <View key={group.category} style={styles.groupBlock}>
              <View style={styles.groupHead}>
                <Text style={[styles.groupTitle, { marginBottom: 0 }]}>{group.category}</Text>
                <Text style={styles.groupCount}>
                  {group.items.length} report{group.items.length > 1 ? 's' : ''}{group.items.length > 1 ? ' · swipe ›' : ''}
                </Text>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 10, paddingRight: 12 }}
              >
                {group.items.map((entry) => {
                  const isFav = favouriteIds.includes(entry.id);
                  return (
                    <TouchableOpacity
                      key={entry.id}
                      activeOpacity={0.85}
                      onPress={() => handleOpenCatalogEntry(entry)}
                      style={styles.hubCard}
                    >
                      <View style={styles.rowBetween}>
                        <View style={styles.rowGap6}>
                          {entry.isNew ? (
                            <View style={styles.newBadge}>
                              <Text style={styles.newBadgeText}>NEW</Text>
                            </View>
                          ) : null}
                          <Text style={styles.hubCardCat}>{entry.category}</Text>
                        </View>
                        <TouchableOpacity
                          onPress={() => toggleFavourite(entry.id)}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
                          <Star
                            size={15}
                            color={isFav ? COLORS.gold : COLORS.textMuted}
                            fill={isFav ? COLORS.gold : 'transparent'}
                          />
                        </TouchableOpacity>
                      </View>
                      <Text style={styles.hubCardTitle}>{entry.title}</Text>
                      <Text style={styles.hubCardDesc} numberOfLines={3}>
                        {entry.description}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          ))
        )}
      </ScrollView>
    );
  }

  // =========================================================================
  // VIEW B: ACTIVE REPORT VIEW (UNIFIED HEADER + ALL 17 REPORTS)
  // =========================================================================
  const activeTabMeta = REPORT_TABS.find((t) => t.id === activeReport);
  const isFavActive = favouriteIds.includes(activeReport);

  // Daily Cash Book Mode-Filtered list
  const cashBookCash = bundle.filteredPayments.filter((p) => p.bucket === 'cash');
  const cashBookUpi = bundle.filteredPayments.filter((p) => p.bucket === 'upi');
  const cashBookBank = bundle.filteredPayments.filter((p) => p.bucket === 'bank');
  const cashBookVisible =
    cashModeFilter === 'Cash'
      ? cashBookCash
      : cashModeFilter === 'UPI'
      ? cashBookUpi
      : cashModeFilter === 'Card'
      ? cashBookBank
      : bundle.filteredPayments;

  return (
    <View style={styles.root}>
      {/* Sticky Report Header */}
      <View style={styles.reportTopBar}>
        <TouchableOpacity onPress={() => setActiveReport(null)} style={styles.backBtn}>
          <ArrowLeft size={16} color={COLORS.goldDark} />
          <Text style={styles.backBtnText}>Hub</Text>
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.reportTopTitle} numberOfLines={1}>
            {activeTabMeta?.label || 'Report'}
          </Text>
          <Text style={styles.reportTopDates}>
            IST: {formatDdmmyyyy(fromDate)} → {formatDdmmyyyy(toDate)}
          </Text>
        </View>
        <TouchableOpacity onPress={() => toggleFavourite(activeReport)} style={styles.iconPillBtn}>
          <Star
            size={15}
            color={COLORS.goldDark}
            fill={isFavActive ? COLORS.gold : 'transparent'}
          />
        </TouchableOpacity>
        <TouchableOpacity onPress={handlePrintPdf} style={styles.iconPillBtn}>
          <Printer size={15} color={COLORS.goldDark} />
        </TouchableOpacity>
        <TouchableOpacity onPress={handleExportCsv} style={styles.iconPillBtn}>
          <Download size={15} color={COLORS.goldDark} />
        </TouchableOpacity>
      </View>

      {/* Horizontal 17-Report Switcher */}
      <View style={styles.tabStripWrap}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={styles.tabStripInner}>
            {REPORT_TABS.map((t) => {
              const active = activeReport === t.id;
              return (
                <TouchableOpacity
                  key={t.id}
                  onPress={() => setActiveReport(t.id)}
                  style={[styles.tabPill, active && styles.tabPillActive]}
                >
                  <Text style={[styles.tabPillText, active && styles.tabPillTextActive]}>
                    {t.shortLabel}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </ScrollView>
      </View>

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {/* IST Date Presets + Custom From/To + Search Bar */}
        <View style={styles.filterCard}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={styles.rowGap6}>
              {(
                [
                  { id: 'today', label: 'Today' },
                  { id: 'yesterday', label: 'Yesterday' },
                  { id: 'last7days', label: 'Last 7 Days' },
                  { id: 'thisWeek', label: 'This Week' },
                  { id: 'thisMonth', label: 'This Month' },
                  { id: 'allTime', label: 'All Time' },
                ] as Array<{ id: ReportDatePreset; label: string }>
              ).map((p) => {
                const active = datePreset === p.id;
                return (
                  <TouchableOpacity
                    key={p.id}
                    onPress={() => applyPreset(p.id)}
                    style={[styles.presetChip, active && styles.presetChipActive]}
                  >
                    <Text style={[styles.presetText, active && styles.presetTextActive]}>
                      {p.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </ScrollView>

          <View style={styles.twoCol}>
            <View style={styles.dateFieldWrap}>
              <Calendar size={12} color={COLORS.textMuted} />
              <TextInput
                value={fromDate}
                onChangeText={(txt) => {
                  setFromDate(txt);
                  setDatePreset('custom');
                }}
                placeholder="From YYYY-MM-DD"
                style={styles.dateFieldInput}
              />
            </View>
            <View style={styles.dateFieldWrap}>
              <Calendar size={12} color={COLORS.textMuted} />
              <TextInput
                value={toDate}
                onChangeText={(txt) => {
                  setToDate(txt);
                  setDatePreset('custom');
                }}
                placeholder="To YYYY-MM-DD"
                style={styles.dateFieldInput}
              />
            </View>
          </View>

          <View style={styles.searchWrap}>
            <Search size={14} color={COLORS.textMuted} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Filter by guest, room #, booking #..."
              placeholderTextColor={COLORS.textMuted}
              style={styles.searchInput}
            />
            {searchQuery ? (
              <TouchableOpacity onPress={() => setSearchQuery('')}>
                <X size={14} color={COLORS.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        {/* ================================================================ */}
        {/* 1. DAILY COLLECTION SHEET (19-COLUMN FORMAT)                     */}
        {/* ================================================================ */}
        {activeReport === 'daily_collection_sheet' ? (
          <>
            <View style={styles.darkSummaryCard}>
              <Text style={styles.darkEyebrow}>CASH DRAWER & COLLECTION RECONCILIATION</Text>
              <View style={styles.kpiGrid}>
                <View style={styles.darkKpiBox}>
                  <Text style={styles.darkKpiL}>Opening Cash</Text>
                  <Text style={styles.darkKpiV}>
                    {formatMoney(bundle.dailyCollectionSheet.openingCash)}
                  </Text>
                </View>
                <View style={styles.darkKpiBox}>
                  <Text style={styles.darkKpiL}>Pure Cash (+)</Text>
                  <Text style={[styles.darkKpiV, { color: COLORS.emerald }]}>
                    {formatMoney(bundle.dailyCollectionSheet.totals.cash)}
                  </Text>
                </View>
                <View style={styles.darkKpiBox}>
                  <Text style={styles.darkKpiL}>UPI + Bank/Card</Text>
                  <Text style={[styles.darkKpiV, { color: COLORS.blue }]}>
                    {formatMoney(
                      bundle.dailyCollectionSheet.totals.upi +
                        bundle.dailyCollectionSheet.totals.bankCard
                    )}
                  </Text>
                </View>
                <View style={styles.darkKpiBox}>
                  <Text style={styles.darkKpiL}>Cash Outflows (-)</Text>
                  <Text style={[styles.darkKpiV, { color: COLORS.rose }]}>
                    {formatMoney(
                      bundle.dailyCollectionSheet.cashExpenses +
                        bundle.dailyCollectionSheet.cashHandovers +
                        bundle.dailyCollectionSheet.cashOwnerOut
                    )}
                  </Text>
                </View>
              </View>
              <View style={styles.closingCashBar}>
                <Text style={styles.closingCashLabel}>Expected Counter Closing Cash</Text>
                <Text style={styles.closingCashVal}>
                  {formatMoney(bundle.dailyCollectionSheet.expectedClosingCash)}
                </Text>
              </View>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>
                Period Charge & Collection Totals ({bundle.dailyCollectionSheet.rows.length} Entries)
              </Text>
              <View style={styles.kpiGrid}>
                <View style={styles.kpiTile}>
                  <Text style={styles.kpiL}>ROOM TARIFF</Text>
                  <Text style={styles.kpiV}>
                    {formatMoney(bundle.dailyCollectionSheet.totals.roomTariff)}
                  </Text>
                </View>
                <View style={styles.kpiTile}>
                  <Text style={styles.kpiL}>FOOD + EXTRAS</Text>
                  <Text style={styles.kpiV}>
                    {formatMoney(
                      bundle.dailyCollectionSheet.totals.food +
                        bundle.dailyCollectionSheet.totals.water +
                        bundle.dailyCollectionSheet.totals.laundry +
                        bundle.dailyCollectionSheet.totals.other
                    )}
                  </Text>
                </View>
                <View style={styles.kpiTile}>
                  <Text style={styles.kpiL}>TOTAL COLLECTED</Text>
                  <Text style={[styles.kpiV, { color: COLORS.emerald }]}>
                    {formatMoney(bundle.dailyCollectionSheet.totals.totalCollected)}
                  </Text>
                </View>
                <View style={styles.kpiTile}>
                  <Text style={styles.kpiL}>BALANCE DUE</Text>
                  <Text style={[styles.kpiV, { color: COLORS.rose }]}>
                    {formatMoney(bundle.dailyCollectionSheet.totals.balanceDue)}
                  </Text>
                </View>
                {bundle.dailyCollectionSheet.totals.excessPaid > 0 ? (
                  <View style={styles.kpiTile}>
                    <Text style={styles.kpiL}>EXTRA PAID (REFUND)</Text>
                    <Text style={[styles.kpiV, { color: COLORS.amber }]}>
                      {formatMoney(bundle.dailyCollectionSheet.totals.excessPaid)}
                    </Text>
                  </View>
                ) : null}
              </View>

              {bundle.dailyCollectionSheet.rows.length === 0 ? (
                <Text style={styles.emptyText}>No stays or POS sales recorded in this date range.</Text>
              ) : (
                bundle.dailyCollectionSheet.rows.map((r) => (
                  <View key={r.id} style={styles.rowCard}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.rowTitle}>
                        #{r.srNo} • {r.roomNumber} • {r.guestName}
                      </Text>
                      <Text style={styles.rowAmount}>{formatMoney(r.totalBill)}</Text>
                    </View>
                    <Text style={styles.rowSub}>
                      {r.sourceType} ({r.statusLabel}) • {formatDdmmyyyy(r.checkInDate)} →{' '}
                      {formatDdmmyyyy(r.checkOutDate)}
                    </Text>
                    <Text style={styles.rowSub}>
                      Room {formatMoney(r.roomTariff)} • Food {formatMoney(r.foodAmount)} • Water{' '}
                      {formatMoney(r.waterAmount)} • Lnd {formatMoney(r.laundryAmount)} • GST{' '}
                      {formatMoney(r.gstAmount)}
                    </Text>
                    <View style={styles.rowBetween}>
                      <Text style={[styles.rowSub, { color: COLORS.emerald, fontWeight: '800' }]}>
                        Cash {formatMoney(r.cashPaid)} • UPI {formatMoney(r.upiPaid)} • Bank{' '}
                        {formatMoney(r.bankCardPaid)}
                      </Text>
                      {r.excessPaid > 0 ? (
                        <Text style={[styles.rowSub, { color: COLORS.amber, fontWeight: '900' }]}>
                          Extra paid {formatMoney(r.excessPaid)} (refund)
                        </Text>
                      ) : (
                        <Text
                          style={[
                            styles.rowSub,
                            { color: r.balanceDue > 0 ? COLORS.rose : COLORS.emerald, fontWeight: '900' },
                          ]}
                        >
                          Due {formatMoney(r.balanceDue)}
                        </Text>
                      )}
                    </View>
                  </View>
                ))
              )}
            </View>
          </>
        ) : null}

        {/* ================================================================ */}
        {/* 2. DAILY SALES REPORT (GST & PAYMENTS)                           */}
        {/* ================================================================ */}
        {activeReport === 'daily_sales' ? (
          <>
            <View style={styles.kpiGrid}>
              <View style={styles.kpiTile}>
                <Text style={styles.kpiL}>TRANSACTIONS</Text>
                <Text style={styles.kpiV}>{bundle.salesTotals.totalTransactions}</Text>
              </View>
              <View style={[styles.kpiTile, { borderColor: COLORS.goldBorder, backgroundColor: '#FFFDF7' }]}>
                <Text style={styles.kpiL}>TOTAL SALES</Text>
                <Text style={styles.kpiV}>{formatMoney(bundle.salesTotals.totalSales)}</Text>
              </View>
              <View style={styles.kpiTile}>
                <Text style={styles.kpiL}>CASH ({bundle.salesTotals.cashPct}%)</Text>
                <Text style={[styles.kpiV, { color: COLORS.emerald }]}>
                  {formatMoney(bundle.salesTotals.totalCash)}
                </Text>
              </View>
              <View style={styles.kpiTile}>
                <Text style={styles.kpiL}>ONLINE / UPI ({bundle.salesTotals.onlinePct}%)</Text>
                <Text style={[styles.kpiV, { color: COLORS.blue }]}>
                  {formatMoney(bundle.salesTotals.totalOnline)}
                </Text>
              </View>
              <View style={styles.kpiTile}>
                <Text style={styles.kpiL}>TOTAL GST</Text>
                <Text style={[styles.kpiV, { color: COLORS.purple }]}>
                  {formatMoney(bundle.salesTotals.totalGst)}
                </Text>
              </View>
              <View style={styles.kpiTile}>
                <Text style={styles.kpiL}>PENDING DUE</Text>
                <Text style={[styles.kpiV, { color: COLORS.rose }]}>
                  {formatMoney(bundle.salesTotals.totalDue)}
                </Text>
              </View>
            </View>

            <View style={styles.card}>
              <View style={styles.rowGap6}>
                {(
                  [
                    { id: 'ALL', label: 'All Bills' },
                    { id: 'WITH_GST', label: 'With GST Bill' },
                    { id: 'WITHOUT_GST', label: 'Without GST Bill' },
                  ] as const
                ).map((f) => (
                  <TouchableOpacity
                    key={f.id}
                    onPress={() => setGstBillFilter(f.id)}
                    style={[styles.presetChip, gstBillFilter === f.id && styles.presetChipActive]}
                  >
                    <Text style={[styles.presetText, gstBillFilter === f.id && styles.presetTextActive]}>
                      {f.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {bundle.dailySalesRecords.length === 0 ? (
                <Text style={styles.emptyText}>No sales transactions found in this period.</Text>
              ) : (
                bundle.dailySalesRecords.map((r) => (
                  <View key={r.id} style={styles.rowCard}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.rowTitle}>
                        {r.customerName} ({r.roomNumbers})
                      </Text>
                      <Text style={styles.rowAmount}>{formatMoney(r.totalAmount)}</Text>
                    </View>
                    <Text style={styles.rowSub}>
                      {formatDdmmyyyy(r.date)} • {r.invoiceId} • {r.itemsList}
                    </Text>
                    <View style={styles.rowBetween}>
                      <Text style={styles.rowSub}>
                        Cash {formatMoney(r.cashPaid)} • Online {formatMoney(r.onlinePaid)} • GST{' '}
                        {formatMoney(r.gstAmount)}
                      </Text>
                      <View
                        style={[
                          styles.miniBadge,
                          { backgroundColor: r.hasGst ? COLORS.purpleSoft : COLORS.amberSoft },
                        ]}
                      >
                        <Text
                          style={[
                            styles.miniBadgeText,
                            { color: r.hasGst ? COLORS.purple : COLORS.amber },
                          ]}
                        >
                          {r.hasGst ? 'GST Bill' : 'Non-GST'}
                        </Text>
                      </View>
                    </View>
                  </View>
                ))
              )}
            </View>
          </>
        ) : null}

        {/* ================================================================ */}
        {/* 3. DAILY CASH BOOK                                               */}
        {/* ================================================================ */}
        {activeReport === 'daily_cash' ? (
          <View style={styles.card}>
            <View style={styles.rowBetween}>
              <View style={styles.rowGap6}>
                <Wallet size={15} color={COLORS.goldDark} />
                <Text style={styles.cardTitle}>Daily Cash Book ({cashBookVisible.length})</Text>
              </View>
              <Text style={styles.rowAmount}>
                {formatMoney(cashBookVisible.reduce((s, p) => s + p.amount, 0))}
              </Text>
            </View>

            <View style={styles.rowGap6}>
              {(
                [
                  { id: 'All', label: `All (${bundle.filteredPayments.length})` },
                  { id: 'Cash', label: `Cash (${formatMoney(cashBookCash.reduce((s, p) => s + p.amount, 0))})` },
                  { id: 'UPI', label: `UPI (${formatMoney(cashBookUpi.reduce((s, p) => s + p.amount, 0))})` },
                  { id: 'Card', label: `Bank/Card (${formatMoney(cashBookBank.reduce((s, p) => s + p.amount, 0))})` },
                ] as const
              ).map((m) => (
                <TouchableOpacity
                  key={m.id}
                  onPress={() => setCashModeFilter(m.id)}
                  style={[styles.presetChip, cashModeFilter === m.id && styles.presetChipActive]}
                >
                  <Text style={[styles.presetText, cashModeFilter === m.id && styles.presetTextActive]}>
                    {m.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            {cashBookVisible.length === 0 ? (
              <Text style={styles.emptyText}>No receipts recorded for this payment mode & period.</Text>
            ) : (
              cashBookVisible.map((p) => (
                <View key={p.id} style={styles.rowCard}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.rowTitle}>
                      {p.guestName} • {p.roomLabel}
                    </Text>
                    <Text style={[styles.rowAmount, { color: COLORS.emerald }]}>
                      +{formatMoney(p.amount)}
                    </Text>
                  </View>
                  <Text style={styles.rowSub}>
                    {formatDdmmyyyy(p.date)} • {p.method} • {p.source} ({p.bookingNo})
                    {p.notes ? ` • ${p.notes}` : ''}
                  </Text>
                </View>
              ))
            )}
          </View>
        ) : null}

        {/* ================================================================ */}
        {/* 4. ADVANCE RESERVATIONS                                          */}
        {/* ================================================================ */}
        {activeReport === 'advance_reservations' ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              Advance Reservations ({bundle.advanceBookings.length})
            </Text>
            {bundle.advanceBookings.length === 0 ? (
              <Text style={styles.emptyText}>No confirmed upcoming reservations in this period.</Text>
            ) : (
              bundle.advanceBookings.map((eb) => (
                <View key={eb.id} style={styles.rowCard}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.rowTitle}>
                      {eb.customerName} • Rm {eb.roomLabel}
                    </Text>
                    <Text style={styles.rowAmount}>{formatMoney(eb.grandTotal)}</Text>
                  </View>
                  <Text style={styles.rowSub}>
                    {eb.bookingNo} • {formatDdmmyyyy(eb.checkInDate)} → {formatDdmmyyyy(eb.checkOutDate)} ({eb.nights}N) • {eb.source}
                  </Text>
                  <Text style={styles.rowSub}>
                    Advance: {formatMoney(eb.amountPaid)} • Due: {formatMoney(eb.dueAmount)}
                  </Text>
                </View>
              ))
            )}
          </View>
        ) : null}

        {/* ================================================================ */}
        {/* 5. ARRIVALS & DEPARTURES                                         */}
        {/* ================================================================ */}
        {activeReport === 'arrivals_departures' ? (
          <>
            <View style={styles.card}>
              <Text style={styles.cardTitle}>
                Expected Arrivals ({bundle.expectedArrivals.length})
              </Text>
              {bundle.expectedArrivals.length === 0 ? (
                <Text style={styles.emptyText}>No expected arrivals in this date range.</Text>
              ) : (
                bundle.expectedArrivals.map((eb) => (
                  <View key={eb.id} style={styles.rowCard}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.rowTitle}>
                        {eb.customerName} • Rm {eb.roomLabel}
                      </Text>
                      <Text style={[styles.rowAmount, { color: COLORS.emerald }]}>
                        Adv {formatMoney(eb.amountPaid)}
                      </Text>
                    </View>
                    <Text style={styles.rowSub}>
                      {eb.bookingNo} • Arrival {formatDdmmyyyy(eb.checkInDate)} • Ph {eb.mobile || '--'}
                    </Text>
                  </View>
                ))
              )}
            </View>

            <View style={styles.card}>
              <Text style={styles.cardTitle}>
                Scheduled Departures ({bundle.scheduledDepartures.length})
              </Text>
              {bundle.scheduledDepartures.length === 0 ? (
                <Text style={styles.emptyText}>No scheduled departures in this date range.</Text>
              ) : (
                bundle.scheduledDepartures.map((eb) => (
                  <View key={eb.id} style={styles.rowCard}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.rowTitle}>
                        {eb.customerName} • Rm {eb.roomLabel}
                      </Text>
                      <Text
                        style={[
                          styles.rowAmount,
                          { color: eb.dueAmount > 0 ? COLORS.rose : COLORS.emerald },
                        ]}
                      >
                        Due {formatMoney(eb.dueAmount)}
                      </Text>
                    </View>
                    <Text style={styles.rowSub}>
                      {eb.bookingNo} • Out {formatDdmmyyyy(eb.checkOutDate)} • Bill {formatMoney(eb.grandTotal)}
                    </Text>
                  </View>
                ))
              )}
            </View>
          </>
        ) : null}

        {/* ================================================================ */}
        {/* 6. IN-HOUSE GUESTS                                               */}
        {/* ================================================================ */}
        {activeReport === 'inhouse_guests' ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              In-House Guests Register ({bundle.inhouseBookings.length})
            </Text>
            {bundle.inhouseBookings.length === 0 ? (
              <Text style={styles.emptyText}>No active in-house guests in this date range.</Text>
            ) : (
              bundle.inhouseBookings.map((eb) => (
                <View key={eb.id} style={styles.rowCard}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.rowTitle}>
                      Rm {eb.roomLabel} • {eb.customerName}
                    </Text>
                    <Text style={styles.rowAmount}>{formatMoney(eb.grandTotal)}</Text>
                  </View>
                  <Text style={styles.rowSub}>
                    {eb.adults}A {eb.children}C • Out {formatDdmmyyyy(eb.checkOutDate)} • Paid{' '}
                    {formatMoney(eb.amountPaid)} • Due {formatMoney(eb.dueAmount)}
                  </Text>
                </View>
              ))
            )}
          </View>
        ) : null}

        {/* ================================================================ */}
        {/* 7. NO-SHOWS & CANCELLATIONS                                      */}
        {/* ================================================================ */}
        {activeReport === 'noshows_cancellations' ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              No-Shows & Cancellations ({bundle.cancelledOrNoShow.length})
            </Text>
            {bundle.cancelledOrNoShow.length === 0 ? (
              <Text style={styles.emptyText}>No cancelled or no-show bookings in this period.</Text>
            ) : (
              bundle.cancelledOrNoShow.map((eb) => (
                <View key={eb.id} style={styles.rowCard}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.rowTitle}>
                      {eb.customerName} ({eb.bookingNo})
                    </Text>
                    <View style={[styles.miniBadge, { backgroundColor: COLORS.roseSoft }]}>
                      <Text style={[styles.miniBadgeText, { color: COLORS.rose }]}>{eb.status}</Text>
                    </View>
                  </View>
                  <Text style={styles.rowSub}>
                    {formatDdmmyyyy(eb.checkInDate)} → {formatDdmmyyyy(eb.checkOutDate)} • {eb.source} • Advance{' '}
                    {formatMoney(eb.amountPaid)} • Refund {formatMoney(eb.booking.refundAmount || 0)}
                  </Text>
                </View>
              ))
            )}
          </View>
        ) : null}

        {/* ================================================================ */}
        {/* 8. ADVANCE COLLECTIONS                                           */}
        {/* ================================================================ */}
        {activeReport === 'advance_collections' ? (
          <View style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>
                Advance Collections ({bundle.advanceCollections.length})
              </Text>
              <Text style={[styles.rowAmount, { color: COLORS.emerald }]}>
                {formatMoney(bundle.advanceCollections.reduce((s, b) => s + b.amountPaid, 0))}
              </Text>
            </View>
            {bundle.advanceCollections.length === 0 ? (
              <Text style={styles.emptyText}>No advance deposits recorded in this period.</Text>
            ) : (
              bundle.advanceCollections.map((eb) => (
                <View key={eb.id} style={styles.rowCard}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.rowTitle}>
                      {eb.customerName} • Rm {eb.roomLabel}
                    </Text>
                    <Text style={[styles.rowAmount, { color: COLORS.emerald }]}>
                      {formatMoney(eb.amountPaid)}
                    </Text>
                  </View>
                  <Text style={styles.rowSub}>
                    Booked {formatDdmmyyyy(eb.bookedOn)} • Stay {formatDdmmyyyy(eb.checkInDate)} • Total{' '}
                    {formatMoney(eb.grandTotal)} • Bal {formatMoney(eb.dueAmount)}
                  </Text>
                </View>
              ))
            )}
          </View>
        ) : null}

        {/* ================================================================ */}
        {/* 9. OUTSTANDING PAYMENTS / PENDING DUES (WITH COLLECT MODAL)      */}
        {/* ================================================================ */}
        {activeReport === 'pending_dues' ? (
          <View style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>
                Outstanding Payments ({bundle.pendingDuesBookings.length})
              </Text>
              <Text style={[styles.rowAmount, { color: COLORS.rose }]}>
                {formatMoney(bundle.pendingDuesBookings.reduce((s, b) => s + b.dueAmount, 0))}
              </Text>
            </View>
            {bundle.pendingDuesBookings.length === 0 ? (
              <Text style={styles.emptyText}>All active guest folios are settled! Zero pending dues.</Text>
            ) : (
              bundle.pendingDuesBookings.map((eb) => (
                <View key={eb.id} style={styles.rowCard}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.rowTitle}>
                      {eb.customerName} • Rm {eb.roomLabel}
                    </Text>
                    <Text style={[styles.rowAmount, { color: COLORS.rose }]}>
                      Due {formatMoney(eb.dueAmount)}
                    </Text>
                  </View>
                  <Text style={styles.rowSub}>
                    {eb.bookingNo} • Bill {formatMoney(eb.grandTotal)} • Paid {formatMoney(eb.amountPaid)}
                  </Text>
                  <TouchableOpacity
                    onPress={() => {
                      setCollectTarget({
                        bookingId: eb.id,
                        guestName: eb.customerName,
                        roomLabel: eb.roomLabel,
                        dueAmount: eb.dueAmount,
                      });
                      setCollectAmt(String(eb.dueAmount));
                      setCollectNotes('');
                    }}
                    style={styles.collectBtn}
                  >
                    <Text style={styles.collectBtnText}>Collect Payment</Text>
                  </TouchableOpacity>
                </View>
              ))
            )}
          </View>
        ) : null}

        {/* ================================================================ */}
        {/* 10. DAILY CHECKOUTS                                              */}
        {/* ================================================================ */}
        {activeReport === 'daily_checkouts' ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              Completed Checkouts ({bundle.checkedOutBookings.length})
            </Text>
            {bundle.checkedOutBookings.length === 0 ? (
              <Text style={styles.emptyText}>No checkouts completed in this date range.</Text>
            ) : (
              bundle.checkedOutBookings.map((eb) => (
                <View key={eb.id} style={styles.rowCard}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.rowTitle}>
                      {eb.customerName} • Rm {eb.roomLabel}
                    </Text>
                    <Text style={styles.rowAmount}>{formatMoney(eb.grandTotal)}</Text>
                  </View>
                  <Text style={styles.rowSub}>
                    {eb.invoiceNumber} • Out {formatDdmmyyyy(eb.checkOutDate)} • Paid {formatMoney(eb.amountPaid)} • Due{' '}
                    {formatMoney(eb.dueAmount)}
                  </Text>
                </View>
              ))
            )}
          </View>
        ) : null}

        {/* ================================================================ */}
        {/* 11. GUEST BILLS & REVENUE JOURNAL                                */}
        {/* ================================================================ */}
        {activeReport === 'revenue_journal' ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>
              Guest Folios & Revenue Journal ({bundle.rangeBookings.length})
            </Text>
            {bundle.rangeBookings.length === 0 ? (
              <Text style={styles.emptyText}>No guest revenue folios found in this period.</Text>
            ) : (
              bundle.rangeBookings.map((eb) => (
                <View key={eb.id} style={styles.rowCard}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.rowTitle}>
                      {eb.bookingNo} • {eb.customerName}
                    </Text>
                    <Text style={styles.rowAmount}>{formatMoney(eb.grandTotal)}</Text>
                  </View>
                  <Text style={styles.rowSub}>
                    Rm {eb.roomLabel} ({eb.source}) • Room {formatMoney(eb.roomSubtotal)} • POS/Add-ons{' '}
                    {formatMoney(eb.otherServicesTotal)} • GST {formatMoney(eb.taxAmount)}
                  </Text>
                  <Text style={[styles.rowSub, { color: COLORS.emerald, fontWeight: '800' }]}>
                    Collected: {formatMoney(eb.amountPaid)} • Balance: {formatMoney(eb.dueAmount)}
                  </Text>
                </View>
              ))
            )}
          </View>
        ) : null}

        {/* ================================================================ */}
        {/* 12. HOUSEKEEPING PENDING                                         */}
        {/* ================================================================ */}
        {activeReport === 'housekeeping_pending' ? (
          <View style={styles.card}>
            <View style={styles.rowGap6}>
              <Sparkles size={15} color={COLORS.goldDark} />
              <Text style={styles.cardTitle}>
                Open Housekeeping Tasks ({bundle.pendingHousekeeping.length})
              </Text>
            </View>
            {bundle.pendingHousekeeping.length === 0 ? (
              <Text style={styles.emptyText}>All housekeeping tasks are completed! Rooms are guest-ready.</Text>
            ) : (
              bundle.pendingHousekeeping.map((t) => (
                <View key={t.id} style={styles.rowCard}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.rowTitle}>
                      Room {t.roomNumber} • {t.cleaningType || 'Cleaning'}
                    </Text>
                    <View style={[styles.miniBadge, { backgroundColor: COLORS.amberSoft }]}>
                      <Text style={[styles.miniBadgeText, { color: COLORS.amber }]}>{t.status}</Text>
                    </View>
                  </View>
                  <Text style={styles.rowSub}>
                    Assigned: {t.assignedStaff} • {formatDdmmyyyy(t.date)}
                    {t.notes ? ` • ${t.notes}` : ''}
                  </Text>
                  <TouchableOpacity
                    onPress={() => markHousekeepingTaskStatus(t.id, 'Cleaned', t.roomNumber)}
                    style={styles.collectBtn}
                  >
                    <Text style={styles.collectBtnText}>Mark Room Cleaned</Text>
                  </TouchableOpacity>
                </View>
              ))
            )}
          </View>
        ) : null}

        {/* ================================================================ */}
        {/* 13. NIGHT AUDIT FLASH & DEVIATION REGISTER                       */}
        {/* ================================================================ */}
        {activeReport === 'night_audit' ? (
          <>
            <View style={styles.darkSummaryCard}>
              <View style={styles.rowBetween}>
                <View style={{ flex: 1 }}>
                  <View style={styles.rowGap6}>
                    <Moon size={14} color={COLORS.goldDark} />
                    <Text style={styles.darkEyebrow}>OPERATIONAL NIGHT AUDIT (IST)</Text>
                  </View>
                  <Text style={styles.hubHeroTitle}>Cash Drawer & Business Day Close</Text>
                </View>
                <TouchableOpacity
                  onPress={() => {
                    setNightActualCash(String(bundle.dailyCollectionSheet.expectedClosingCash));
                    setNightModalOpen(true);
                  }}
                  style={styles.nightCloseBtn}
                >
                  <Text style={styles.nightCloseBtnText}>Close Day</Text>
                </TouchableOpacity>
              </View>

              {nightBanner ? (
                <View style={styles.nightSuccessBox}>
                  <Text style={styles.nightSuccessText}>{nightBanner}</Text>
                </View>
              ) : null}

              <View style={styles.kpiGrid}>
                <View style={styles.darkKpiBox}>
                  <Text style={styles.darkKpiL}>1. Opening Float</Text>
                  <Text style={styles.darkKpiV}>
                    {formatMoney(bundle.dailyCollectionSheet.openingCash)}
                  </Text>
                </View>
                <View style={styles.darkKpiBox}>
                  <Text style={styles.darkKpiL}>2. Pure Cash (+)</Text>
                  <Text style={[styles.darkKpiV, { color: COLORS.emerald }]}>
                    +{formatMoney(bundle.dailyCollectionSheet.totals.cash)}
                  </Text>
                </View>
                <View style={styles.darkKpiBox}>
                  <Text style={styles.darkKpiL}>3. Digital / UPI</Text>
                  <Text style={[styles.darkKpiV, { color: COLORS.blue }]}>
                    {formatMoney(
                      bundle.dailyCollectionSheet.totals.upi +
                        bundle.dailyCollectionSheet.totals.bankCard
                    )}
                  </Text>
                </View>
                <View style={styles.darkKpiBox}>
                  <Text style={styles.darkKpiL}>4. Expected Cash</Text>
                  <Text style={[styles.darkKpiV, { color: COLORS.goldDark }]}>
                    {formatMoney(bundle.dailyCollectionSheet.expectedClosingCash)}
                  </Text>
                </View>
              </View>
            </View>

            <View style={styles.kpiGrid}>
              <View style={styles.kpiTile}>
                <Text style={styles.kpiL}>OCCUPANCY IN RANGE</Text>
                <Text style={styles.kpiV}>
                  {state.rooms.length > 0
                    ? Math.round((bundle.inhouseBookings.length / state.rooms.length) * 100)
                    : 0}
                  %
                </Text>
                <Text style={styles.rowSub}>
                  {bundle.inhouseBookings.length} / {state.rooms.length} Rooms
                </Text>
              </View>
              <View style={styles.kpiTile}>
                <Text style={styles.kpiL}>ROOM TARIFF REV</Text>
                <Text style={styles.kpiV}>
                  {formatMoney(bundle.rangeBookings.reduce((s, b) => s + b.roomSubtotal, 0))}
                </Text>
              </View>
              <View style={styles.kpiTile}>
                <Text style={styles.kpiL}>POS & ADD-ONS</Text>
                <Text style={[styles.kpiV, { color: COLORS.amber }]}>
                  {formatMoney(bundle.rangeBookings.reduce((s, b) => s + b.otherServicesTotal, 0))}
                </Text>
              </View>
              <View style={styles.kpiTile}>
                <Text style={styles.kpiL}>GST TAX LIABILITY</Text>
                <Text style={[styles.kpiV, { color: COLORS.purple }]}>
                  {formatMoney(bundle.rangeBookings.reduce((s, b) => s + b.taxAmount, 0))}
                </Text>
              </View>
            </View>

            {/* Category Inventory Flash */}
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Room Category Inventory Breakdown</Text>
              {bundle.categoryInventory.map((cat) => (
                <View key={cat.category} style={styles.rowCard}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.rowTitle}>{cat.category}</Text>
                    <Text style={styles.rowSub}>Total {cat.total}</Text>
                  </View>
                  <Text style={styles.rowSub}>
                    Occ: {cat.occupied} • Avail: {cat.available} • Dirty: {cat.dirty} • Blocked:{' '}
                    {cat.blocked}
                  </Text>
                </View>
              ))}
            </View>

            {/* Tariff & Food Price Deviations */}
            <View style={styles.card}>
              <Text style={styles.cardTitle}>
                Tariff & Food Price Deviations ({bundle.tariffDeviations.length} Room •{' '}
                {bundle.foodDeviations.length} Food)
              </Text>
              {bundle.tariffDeviations.length === 0 && bundle.foodDeviations.length === 0 ? (
                <Text style={[styles.emptyText, { color: COLORS.emerald }]}>
                  ✓ All stays and KOT items matched fixed catalog rates.
                </Text>
              ) : (
                <>
                  {bundle.tariffDeviations.map((d) => (
                    <View key={d.id} style={styles.rowCard}>
                      <Text style={styles.rowTitle}>
                        {d.guestName} (Rm {d.roomNumber}) • {d.nights}N
                      </Text>
                      <Text style={styles.rowSub}>
                        Rack {formatMoney(d.standardRate)}/N → Charged {formatMoney(d.chargedRate)}/N •
                        Disc {formatMoney(d.discountAmount)} • Net {formatMoney(d.netVariance)}
                      </Text>
                    </View>
                  ))}
                  {bundle.foodDeviations.map((f, i) => (
                    <View key={`${f.orderNumber}-${i}`} style={styles.rowCard}>
                      <Text style={styles.rowTitle}>
                        #{f.orderNumber} • {f.itemName} ×{f.qty} ({f.label})
                      </Text>
                      <Text style={styles.rowSub}>
                        Menu {formatMoney(f.menuPrice)} → KOT {formatMoney(f.chargedPrice)} • Diff{' '}
                        {formatMoney(f.lineDiff)}
                      </Text>
                    </View>
                  ))}
                </>
              )}
            </View>
          </>
        ) : null}

        {/* ================================================================ */}
        {/* 14. OTA PAYOUT RECONCILIATION                                    */}
        {/* ================================================================ */}
        {activeReport === 'ota_payments' ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>OTA Channel Commission, 1% TDS & Net Payout</Text>
            {bundle.otaChannelRows.map((ch) => (
              <View key={ch.id} style={styles.rowCard}>
                <View style={styles.rowBetween}>
                  <Text style={styles.rowTitle}>
                    {ch.name} ({ch.bookingsCount} Bookings)
                  </Text>
                  <Text style={[styles.rowAmount, { color: COLORS.emerald }]}>
                    Net {formatMoney(ch.netPayout)}
                  </Text>
                </View>
                <Text style={styles.rowSub}>
                  Gross GMV {formatMoney(ch.gmv)} • Comm -{formatMoney(ch.commissionAmt)} (
                  {ch.commissionPct}%) • 1% TDS -{formatMoney(ch.tdsAmt)}
                </Text>
              </View>
            ))}
          </View>
        ) : null}

        {/* ================================================================ */}
        {/* 15. GSTR-1 TAX REGISTER                                          */}
        {/* ================================================================ */}
        {activeReport === 'gst_tax' ? (
          <View style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>
                GSTR-1 Tax Register (SAC {hotelProfile?.roomSacCode || '996311'})
              </Text>
              <Text style={[styles.rowAmount, { color: COLORS.emerald }]}>
                GST {formatMoney(bundle.gstRegisterRows.reduce((s, r) => s + r.tax, 0))}
              </Text>
            </View>

            {bundle.gstRegisterRows.length === 0 ? (
              <Text style={styles.emptyText}>No GST tax invoices found in this period.</Text>
            ) : (
              bundle.gstRegisterRows.map((r) => (
                <View key={r.id} style={styles.rowCard}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.rowTitle}>
                      {r.invoiceNumber} • {r.customerName}
                    </Text>
                    <Text style={styles.rowAmount}>{formatMoney(r.total)}</Text>
                  </View>
                  <Text style={styles.rowSub}>
                    {formatDdmmyyyy(r.date)} • {r.gstin ? `B2B GSTIN: ${r.gstin}` : 'B2C Unregistered'} • Slab {r.gstRate}%
                  </Text>
                  <Text style={styles.rowSub}>
                    Taxable {formatMoney(r.taxable)} • CGST {formatMoney(r.cgst)} • SGST {formatMoney(r.sgst)}
                  </Text>
                </View>
              ))
            )}

            {bundle.creditNotesInRange.length > 0 ? (
              <View style={styles.cnBox}>
                <Text style={styles.cnTitle}>
                  Credit Notes Issued in Period ({bundle.creditNotesInRange.length}) — Excluded from Output Tax:
                </Text>
                {bundle.creditNotesInRange.map((cn) => (
                  <Text key={cn.id} style={styles.rowSub}>
                    {cn.invoiceNumber} (reversing {cn.originalInvoiceNumber || '--'}) •{' '}
                    {formatMoney(cn.finalAmount)}
                  </Text>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}

        {/* ================================================================ */}
        {/* 16. POLICE SARAI / FORM-C GUEST REGISTER                         */}
        {/* ================================================================ */}
        {activeReport === 'police_sarai' ? (
          <View style={styles.card}>
            <View style={styles.rowGap6}>
              <ShieldAlert size={15} color={COLORS.amber} />
              <Text style={styles.cardTitle}>
                Police Sarai & Form-C Register ({bundle.rangeBookings.length} Stays)
              </Text>
            </View>
            {bundle.rangeBookings.length === 0 ? (
              <Text style={styles.emptyText}>No guest stays recorded in this period.</Text>
            ) : (
              bundle.rangeBookings.map((eb) => (
                <View key={eb.id} style={styles.rowCard}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.rowTitle}>
                      Rm {eb.roomLabel} • {eb.customerName}
                    </Text>
                    <Text style={styles.rowSub}>{eb.bookingNo}</Text>
                  </View>
                  <Text style={styles.rowSub}>
                    ID: {eb.idType} ({eb.idNumber}) • Ph: {eb.mobile || '--'}
                  </Text>
                  <Text style={styles.rowSub}>
                    {formatDdmmyyyy(eb.checkInDate)} → {formatDdmmyyyy(eb.checkOutDate)} •{' '}
                    {eb.address || 'Address not provided'}
                  </Text>
                </View>
              ))
            )}
          </View>
        ) : null}

        {/* ================================================================ */}
        {/* 17. WATER BOTTLE LOGS                                            */}
        {/* ================================================================ */}
        {activeReport === 'water_logs' ? (
          <View style={styles.card}>
            <View style={styles.rowBetween}>
              <View style={styles.rowGap6}>
                <Droplets size={15} color={COLORS.blue} />
                <Text style={styles.cardTitle}>Water Bottle Logs ({bundle.filteredWaterLogs.length})</Text>
              </View>
              <Text style={[styles.rowAmount, { color: COLORS.blue }]}>
                {bundle.filteredWaterLogs.reduce((s, w) => s + w.totalBottles, 0)} Bottles
              </Text>
            </View>
            {bundle.filteredWaterLogs.length === 0 ? (
              <Text style={styles.emptyText}>No water bottle deliveries recorded in this period.</Text>
            ) : (
              bundle.filteredWaterLogs.map((w) => (
                <View key={w.id} style={styles.rowCard}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.rowTitle}>
                      Rm {w.roomNumber} • {w.guestName}
                    </Text>
                    <Text style={styles.rowAmount}>{formatMoney(w.amount)}</Text>
                  </View>
                  <Text style={styles.rowSub}>
                    {formatDdmmyyyy(w.date)} • {w.totalBottles} Btl ({w.freeQty} Free, {w.paidQty} Paid) • By{' '}
                    {w.deliveredBy}
                  </Text>
                </View>
              ))
            )}
          </View>
        ) : null}
      </ScrollView>

      {/* COLLECT PAYMENT MODAL (FOR OUTSTANDING PAYMENTS) */}
      <Modal
        visible={Boolean(collectTarget)}
        transparent
        animationType="slide"
        onRequestClose={() => setCollectTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>
                Collect Payment • {collectTarget?.guestName} (Rm {collectTarget?.roomLabel})
              </Text>
              <TouchableOpacity onPress={() => setCollectTarget(null)}>
                <X size={18} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>
            <TextInput
              value={collectAmt}
              onChangeText={setCollectAmt}
              keyboardType="numeric"
              placeholder="Amount Received ₹"
              style={styles.input}
            />
            <View style={styles.rowGap6}>
              {(['Cash', 'UPI', 'Card', 'Bank Transfer'] as const).map((pm) => (
                <TouchableOpacity
                  key={pm}
                  onPress={() => setCollectMethod(pm)}
                  style={[styles.presetChip, collectMethod === pm && styles.presetChipActive]}
                >
                  <Text style={[styles.presetText, collectMethod === pm && styles.presetTextActive]}>
                    {pm}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            <TextInput
              value={collectNotes}
              onChangeText={setCollectNotes}
              placeholder="Receipt note / UTR (optional)"
              style={styles.input}
            />
            <TouchableOpacity
              onPress={async () => {
                if (!collectTarget) return;
                const res = await recordStayPayment({
                  bookingId: collectTarget.bookingId,
                  amount: Number(collectAmt) || 0,
                  paymentMethod: collectMethod,
                  notes: collectNotes,
                });
                if (!res.ok) {
                  Alert.alert('Error', res.error || 'Could not record payment.');
                  return;
                }
                setCollectTarget(null);
                Alert.alert('Payment Saved', `Collected ${formatMoney(Number(collectAmt) || 0)} via ${collectMethod}.`);
              }}
              style={styles.primaryDarkBtn}
            >
              <Text style={styles.primaryDarkBtnText}>Confirm Payment Receipt</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* NIGHT AUDIT CLOSE BUSINESS DAY MODAL */}
      <Modal
        visible={nightModalOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setNightModalOpen(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Run Night Audit & Close Business Day</Text>
              <TouchableOpacity onPress={() => setNightModalOpen(false)}>
                <X size={18} color={COLORS.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.rowSub}>
              Audit Date: {formatDdmmyyyy(datePreset === 'allTime' ? getTodayIst() : toDate)} • System Expected Cash:{' '}
              {formatMoney(bundle.dailyCollectionSheet.expectedClosingCash)}
            </Text>
            <TextInput
              value={nightActualCash}
              onChangeText={setNightActualCash}
              keyboardType="numeric"
              placeholder="Actual Physical Cash in Drawer ₹"
              style={styles.input}
            />
            {(() => {
              const diff =
                (Number(nightActualCash) || 0) - bundle.dailyCollectionSheet.expectedClosingCash;
              return (
                <View
                  style={[
                    styles.varianceBox,
                    {
                      backgroundColor:
                        Math.abs(diff) < 1
                          ? COLORS.emeraldSoft
                          : diff > 0
                          ? COLORS.blueSoft
                          : COLORS.roseSoft,
                    },
                  ]}
                >
                  <Text style={styles.rowTitle}>
                    Variance:{' '}
                    {Math.abs(diff) < 1
                      ? '✓ Balanced (₹0)'
                      : diff > 0
                      ? `+${formatMoney(diff)} Excess`
                      : `-${formatMoney(Math.abs(diff))} Shortage`}
                  </Text>
                </View>
              );
            })()}
            <TextInput
              value={nightRemarks}
              onChangeText={setNightRemarks}
              placeholder="Auditor Remarks / Notes"
              style={styles.input}
            />
            <TouchableOpacity
              onPress={async () => {
                const actual = Number(nightActualCash) || 0;
                const expected = bundle.dailyCollectionSheet.expectedClosingCash;
                const auditDate = datePreset === 'allTime' ? getTodayIst() : toDate;
                const res = await saveNightAuditClosing({
                  date: auditDate,
                  actualCash: actual,
                  expectedCash: expected,
                  upiCollected: bundle.dailyCollectionSheet.totals.upi,
                  expensesTotal: bundle.dailyCollectionSheet.totalExpensesAllModes,
                  notes: nightRemarks,
                });
                if (!res.ok) {
                  Alert.alert('Night Audit Error', res.error || 'Could not save closing.');
                  return;
                }
                setNightModalOpen(false);
                setNightBanner(
                  `Closed ${formatDdmmyyyy(auditDate)} • Counted ${formatMoney(actual)} • Variance ${formatMoney(actual - expected)}`
                );
              }}
              style={styles.primaryDarkBtn}
            >
              <Text style={styles.primaryDarkBtnText}>Confirm & Close Business Day</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  container: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 12, paddingBottom: 28, gap: 12 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rowGap6: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  twoCol: { flexDirection: 'row', gap: 8 },

  hubHero: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: COLORS.goldBorder,
    borderRadius: 16,
    padding: 15,
    gap: 10,
  },
  hubHeroEyebrow: { color: COLORS.goldDark, fontSize: 10, fontWeight: '800', letterSpacing: 0.7 },
  hubHeroTitle: { color: COLORS.textPrimary, fontSize: 17, fontWeight: '800', marginTop: 2 },
  hubHeroSub: { color: COLORS.textSecondary, fontSize: 11.5, marginTop: 2 },
  hubSearchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 11,
    paddingHorizontal: 10,
    gap: 8,
  },
  hubSearchInput: { flex: 1, paddingVertical: 9, fontSize: 12.5, color: COLORS.textPrimary },

  catPill: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  catPillActive: { backgroundColor: COLORS.activePillBg, borderColor: COLORS.activePillBorder },
  catPillText: { fontSize: 11.5, fontWeight: '700', color: COLORS.textSecondary },
  catPillTextActive: { color: COLORS.activePillText, fontWeight: '800' },

  quickShortcutsRow: { flexDirection: 'row', gap: 7 },
  quickReportBtn: {
    flex: 1,
    backgroundColor: COLORS.goldSoft,
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 8,
    alignItems: 'center',
  },
  quickReportText: { fontSize: 11, fontWeight: '900', color: COLORS.espresso, textAlign: 'center' },

  groupBlock: { gap: 8 },
  groupHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  groupCount: { fontSize: 11, fontWeight: '700', color: COLORS.textMuted },
  groupTitle: {
    fontSize: 12,
    fontWeight: '900',
    color: COLORS.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  hubGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  hubCard: {
    width: 200,
    minHeight: 118,
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    gap: 5,
  },
  hubCardCat: { fontSize: 9.5, fontWeight: '800', color: COLORS.textMuted, textTransform: 'uppercase' },
  hubCardTitle: { fontSize: 13, fontWeight: '900', color: COLORS.textPrimary },
  hubCardDesc: { fontSize: 11, color: COLORS.textSecondary, lineHeight: 15 },
  newBadge: {
    backgroundColor: COLORS.emeraldSoft,
    borderWidth: 1,
    borderColor: COLORS.emeraldBorder,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 5,
  },
  newBadgeText: { color: COLORS.emerald, fontSize: 8.5, fontWeight: '900' },

  reportTopBar: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingHorizontal: 12,
    paddingVertical: 9,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  backBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: COLORS.cream,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
  },
  backBtnText: { color: COLORS.goldDark, fontSize: 11.5, fontWeight: '800' },
  reportTopTitle: { color: COLORS.textPrimary, fontSize: 13.5, fontWeight: '800' },
  reportTopDates: { color: COLORS.textSecondary, fontSize: 10.5, fontWeight: '600' },
  iconPillBtn: {
    width: 32,
    height: 32,
    borderRadius: 9,
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },

  tabStripWrap: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingVertical: 8,
  },
  tabStripInner: { flexDirection: 'row', gap: 6, paddingHorizontal: 12 },
  tabPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  tabPillActive: { backgroundColor: COLORS.activePillBg, borderColor: COLORS.activePillBorder },
  tabPillText: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary },
  tabPillTextActive: { color: COLORS.activePillText, fontWeight: '800' },

  filterCard: {
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 11,
    gap: 8,
  },
  presetChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  presetChipActive: { backgroundColor: COLORS.activePillBg, borderColor: COLORS.activePillBorder },
  presetText: { fontSize: 11, fontWeight: '700', color: COLORS.textSecondary },
  presetTextActive: { color: COLORS.activePillText, fontWeight: '800' },
  dateFieldWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 9,
    paddingHorizontal: 9,
  },
  dateFieldInput: { flex: 1, paddingVertical: 7, fontSize: 11.5, fontWeight: '700', color: COLORS.textPrimary },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 10,
  },
  searchInput: { flex: 1, paddingVertical: 7, fontSize: 12, color: COLORS.textPrimary },

  darkSummaryCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: COLORS.goldBorder,
    borderRadius: 15,
    padding: 13,
    gap: 10,
  },
  darkEyebrow: { color: COLORS.goldDark, fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  darkKpiBox: {
    width: '48.4%',
    backgroundColor: COLORS.surfaceWarm,
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  darkKpiL: { color: COLORS.textSecondary, fontSize: 10, fontWeight: '700' },
  darkKpiV: { color: COLORS.textPrimary, fontSize: 15, fontWeight: '800', marginTop: 3 },
  closingCashBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.cream,
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  closingCashLabel: { color: COLORS.textPrimary, fontSize: 12, fontWeight: '800' },
  closingCashVal: { color: COLORS.goldDark, fontSize: 16, fontWeight: '800' },

  nightCloseBtn: {
    backgroundColor: COLORS.gold,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  nightCloseBtnText: { color: COLORS.espresso, fontSize: 12, fontWeight: '800' },
  nightSuccessBox: {
    backgroundColor: COLORS.emeraldSoft,
    borderRadius: 9,
    padding: 8,
    borderWidth: 1,
    borderColor: COLORS.emeraldBorder,
  },
  nightSuccessText: { color: COLORS.emerald, fontSize: 11.5, fontWeight: '700' },

  card: {
    backgroundColor: COLORS.surface,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 13,
    gap: 9,
  },
  cardTitle: { fontSize: 14, fontWeight: '900', color: COLORS.textPrimary },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kpiTile: {
    width: '48.4%',
    backgroundColor: COLORS.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 10,
  },
  kpiL: { fontSize: 9.5, fontWeight: '800', color: COLORS.textMuted },
  kpiV: { fontSize: 15.5, fontWeight: '900', color: COLORS.textPrimary, marginTop: 3 },

  rowCard: {
    backgroundColor: COLORS.surfaceWarm,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    padding: 10,
    gap: 4,
  },
  rowTitle: { fontSize: 12.5, fontWeight: '900', color: COLORS.textPrimary, flex: 1 },
  rowAmount: { fontSize: 13.5, fontWeight: '900', color: COLORS.espresso },
  rowSub: { fontSize: 11, color: COLORS.textSecondary, fontWeight: '600' },
  miniBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 7 },
  miniBadgeText: { fontSize: 10, fontWeight: '900' },
  collectBtn: {
    marginTop: 4,
    alignSelf: 'flex-start',
    backgroundColor: COLORS.activePillBg,
    borderWidth: 1,
    borderColor: COLORS.activePillBorder,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
  },
  collectBtnText: { color: COLORS.activePillText, fontSize: 11, fontWeight: '800' },
  cnBox: {
    backgroundColor: COLORS.amberSoft,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.amberBorder,
    padding: 10,
    gap: 4,
  },
  cnTitle: { fontSize: 11.5, fontWeight: '900', color: COLORS.amber },
  emptyText: { fontSize: 12, color: COLORS.textMuted, textAlign: 'center', paddingVertical: 14 },

  modalBackdrop: { flex: 1, backgroundColor: 'rgba(15,11,8,0.65)', justifyContent: 'flex-end' },
  modalSheet: {
    backgroundColor: COLORS.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 16,
    gap: 10,
  },
  input: {
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 9,
    fontSize: 12.5,
    color: COLORS.textPrimary,
    fontWeight: '700',
  },
  varianceBox: { borderRadius: 10, padding: 10 },
  primaryDarkBtn: {
    backgroundColor: COLORS.gold,
    paddingVertical: 11,
    borderRadius: 11,
    alignItems: 'center',
  },
  primaryDarkBtnText: { color: COLORS.espresso, fontSize: 12.5, fontWeight: '800' },
});
