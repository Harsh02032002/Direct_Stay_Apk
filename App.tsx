import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  BackHandler,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Search, RefreshCw } from 'lucide-react-native';
import { PmsProvider, usePms } from './src/context/PmsContext';
import { AdminLoginScreen } from './src/screens/AdminLoginScreen';
import { DashboardScreen, PosRoomServiceTarget } from './src/screens/DashboardScreen';
import { FrontDeskScreen, FrontSubMode, FrontDeskPrefill } from './src/screens/FrontDeskScreen';
import { RoomsScreen } from './src/screens/RoomsScreen';
import { MembershipScreen } from './src/screens/MembershipScreen';
import { InvoicesScreen } from './src/screens/InvoicesScreen';
import { PosScreen } from './src/screens/PosScreen';
import { ReportsScreen } from './src/screens/ReportsScreen';
import { ServiceStoreModulesScreen } from './src/screens/ServiceStoreModulesScreen';
import { FinanceGovernanceModulesScreen } from './src/screens/FinanceGovernanceModulesScreen';
import { StayAndBookingEngineScreen } from './src/screens/StayAndBookingEngineScreen';
import type { ReportViewId } from './src/utils/reportsEngine';
import {
  BottomTabBar,
  resolveRoleDisplayLabel,
  resolveRoleGroup,
} from './src/components/BottomTabBar';
import { DirectStayBrandHeader } from './src/components/DesignSystemUI';
import { MoreModulesScreen } from './src/components/MoreModulesScreen';
import { PropertySwitchModal } from './src/components/PropertySwitchModal';
import { GlobalSearchModal } from './src/components/GlobalSearchModal';
import { ToastOverlay } from './src/components/ToastOverlay';
import { showToast } from './src/utils/toast';
import { AdminModuleId } from './src/types/pms';
import { resolveAllowedTabs, canOpenModule, firstAllowedModule } from './src/utils/appRbac';
import { COLORS } from './src/theme/colors';
import { registerDevicePush, listenForNotificationTaps } from './src/utils/pushNotifications';
import { LIVE_API_BASE_URL, buildAuthHeaders } from './src/api/directStayApi';
import { runScreenBackHandlers } from './src/utils/backStack';

// Ensure EVERY Alert.alert across all 17 modules visibly surfaces as a Toast (especially on Web where RNW Alert is a no-op)
const originalAlert = Alert.alert.bind(Alert);
Alert.alert = ((title?: string, message?: string, buttons?: any, options?: any) => {
  const combined = `${title || ''} ${message || ''}`.toLowerCase();
  const severity =
    combined.includes('error') ||
    combined.includes('fail') ||
    combined.includes('invalid') ||
    combined.includes('missing') ||
    combined.includes('required') ||
    combined.includes('blocked') ||
    combined.includes('denied') ||
    combined.includes('cannot')
      ? 'error'
      : combined.includes('warn') || combined.includes('pending') || combined.includes('select')
      ? 'warning'
      : 'success';
  showToast(message || title || 'Done', severity, title || undefined);
  if (Platform.OS !== 'web' && Array.isArray(buttons) && buttons.length > 0) {
    originalAlert(title || '', message, buttons, options);
  }
}) as typeof Alert.alert;

const RECENT_MODS_KEY = 'directstay_recent_modules_v1';

const AdminMobileShell: React.FC = () => {
  const insets = useSafeAreaInsets();
  const {
    session,
    bootstrapping,
    syncing,
    hotelProfile,
    state,
    setAuthenticatedSession,
    refreshLiveState,
    logout,
  } = usePms();
  // Same module permissions as /admin (HRM Roles & RBAC + staff Assigned Modules).
  const allowedTabs = useMemo(
    () =>
      resolveAllowedTabs({
        role: session?.rawRole || session?.role,
        username: session?.username,
        staff: state.staff as any[],
        rolePermissions: (state as any).rolePermissions || [],
      }),
    [session?.rawRole, session?.role, session?.username, state.staff, (state as any).rolePermissions]
  );
  const canOpen = useMemo(() => (mod: AdminModuleId) => canOpenModule(allowedTabs, mod), [allowedTabs]);

  const [activeModule, setActiveModule] = useState<AdminModuleId>('dashboard');
  const [recentModules, setRecentModules] = useState<AdminModuleId[]>([
    'stayOverview',
    'finance',
    'reports',
    'pos',
  ]);
  const [frontSubMode, setFrontSubMode] = useState<FrontSubMode>('board');
  const [frontPrefill, setFrontPrefill] = useState<FrontDeskPrefill | undefined>(undefined);
  const [frontNavTick, setFrontNavTick] = useState(0);
  const [moduleSubTab, setModuleSubTab] = useState<string | undefined>(undefined);
  const [moduleNavTick, setModuleNavTick] = useState(0);
  const [posTarget, setPosTarget] = useState<PosRoomServiceTarget | undefined>(undefined);
  const [reportTarget, setReportTarget] = useState<ReportViewId | null>(null);
  const [reportNavTick, setReportNavTick] = useState(0);
  const [propertyModalOpen, setPropertyModalOpen] = useState(false);
  const [searchModalOpen, setSearchModalOpen] = useState(false);

  // Android Back button. Open popups close themselves (Modal onRequestClose).
  // Then: the screen's own step back (e.g. Front Desk sub screen -> board),
  // then the previous module, then Dashboard, and on Dashboard ask before closing.
  const moduleHistoryRef = useRef<AdminModuleId[]>([]);
  const prevModuleRef = useRef<AdminModuleId>(activeModule);
  const goingBackRef = useRef(false);
  useEffect(() => {
    const prev = prevModuleRef.current;
    if (prev === activeModule) return;
    if (goingBackRef.current) {
      goingBackRef.current = false;
    } else {
      moduleHistoryRef.current = [...moduleHistoryRef.current.filter((m) => m !== prev && m !== activeModule), prev].slice(-15);
    }
    prevModuleRef.current = activeModule;
  }, [activeModule]);
  const backStateRef = useRef({ activeModule, allowedTabs, signedIn: false });
  backStateRef.current = { activeModule, allowedTabs, signedIn: Boolean(session) };
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      const cur = backStateRef.current;
      if (!cur.signedIn) return false;
      if (runScreenBackHandlers()) return true;
      const hist = moduleHistoryRef.current;
      while (hist.length > 0) {
        const prev = hist.pop() as AdminModuleId;
        if (prev !== cur.activeModule && canOpenModule(cur.allowedTabs, prev)) {
          goingBackRef.current = true;
          setActiveModule(prev);
          return true;
        }
      }
      const home: AdminModuleId = canOpenModule(cur.allowedTabs, 'dashboard') ? 'dashboard' : firstAllowedModule(cur.allowedTabs);
      if (cur.activeModule !== home) {
        goingBackRef.current = true;
        setActiveModule(home);
        return true;
      }
      originalAlert('Close DirectStay?', 'Do you want to close the app?', [
        { text: 'Stay', style: 'cancel' },
        { text: 'Close', style: 'destructive', onPress: () => BackHandler.exitApp() },
      ]);
      return true;
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    AsyncStorage.getItem(RECENT_MODS_KEY)
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          setRecentModules(parsed.slice(0, 6));
        }
      })
      .catch(() => {});
  }, []);

  // Push notifications: register this phone for the logged-in hotel/role.
  useEffect(() => {
    if (!session?.token) return;
    void registerDevicePush(session, LIVE_API_BASE_URL);
  }, [session?.token, session?.hotelId]);

  // Tapping a notification opens the matching module (linkPath like /admin/reports).
  useEffect(() => {
    if (!session?.token) return;
    const known: AdminModuleId[] = ['dashboard', 'stayOverview', 'frontDesk', 'invoice', 'rooms', 'housekeeping', 'bookingEngine', 'staff', 'userList', 'pos', 'inventory', 'otaManager', 'finance', 'reports', 'auditLogs', 'notifications', 'profile', 'more'];
    return listenForNotificationTaps((link) => {
      const seg = link.replace(/^https?:\/\/[^/]+/, '').split('?')[0].split('/').filter(Boolean);
      const mod = (seg[0] === 'admin' ? seg[1] : seg[0]) as AdminModuleId;
      const target = known.includes(mod) ? mod : 'dashboard';
      setActiveModule(canOpenModule(allowedTabs, target) ? target : firstAllowedModule(allowedTabs));
    });
  }, [session?.token, allowedTabs]);

  // A restricted user (e.g. Housekeeping) never stays on a module they may not open.
  useEffect(() => {
    if (!canOpenModule(allowedTabs, activeModule)) setActiveModule(firstAllowedModule(allowedTabs));
  }, [allowedTabs, activeModule]);

  const navigateModule = (
    mod: AdminModuleId,
    nextSub?: FrontSubMode | string,
    prefill?: FrontDeskPrefill
  ) => {
    if (!canOpenModule(allowedTabs, mod)) {
      showToast('You do not have access to this module. Ask your admin to assign it.', 'error');
      return;
    }
    if (mod === 'frontDesk') {
      if (nextSub) setFrontSubMode(nextSub as FrontSubMode);
      if (prefill) setFrontPrefill(prefill);
      setFrontNavTick((t) => t + 1);
    } else if (nextSub) {
      setModuleSubTab(String(nextSub));
      setModuleNavTick((t) => t + 1);
    } else {
      setModuleSubTab(undefined);
    }
    if (mod === 'reports') {
      setReportTarget(null);
      setReportNavTick((t) => t + 1);
    }
    setActiveModule(mod);
    if (mod !== 'dashboard' && mod !== 'more') {
      setRecentModules((prev) => {
        const next = [mod, ...prev.filter((m) => m !== mod)].slice(0, 6);
        void AsyncStorage.setItem(RECENT_MODS_KEY, JSON.stringify(next)).catch(() => {});
        return next;
      });
    }
  };

  const handleOpenPosRoomService = (target: PosRoomServiceTarget) => {
    setPosTarget(target);
    navigateModule('pos');
  };

  const handleOpenReport = (reportId: ReportViewId) => {
    setReportTarget(reportId);
    setReportNavTick((t) => t + 1);
    setActiveModule('reports');
  };

  // Screen 001 – Splash (Approved warm editorial splash)
  if (bootstrapping) {
    return (
      <View style={styles.splash}>
        <View style={styles.splashLogo}>
          <Text style={styles.splashLogoText}>D</Text>
        </View>
        <Text style={styles.splashBrand}>DirectStay</Text>
        <Text style={styles.splashSub}>Hospitality operations, billing &amp; team management</Text>
        <View style={styles.splashTrack}>
          <View style={styles.splashFill} />
        </View>
        <Text style={styles.splashHint}>Syncing property workspace...</Text>
      </View>
    );
  }

  if (!session) {
    return <AdminLoginScreen onLoginSuccess={setAuthenticatedSession} />;
  }

  const roleGroup = resolveRoleGroup(session.rawRole || session.role);
  const roleLabel = resolveRoleDisplayLabel(session.rawRole || session.role);
  const dirtyRoomsCount = state.rooms.filter((r) => r.status === 'Dirty').length;
  const unpaidInvoicesCount = state.invoices.filter((i) => !i.isPaid).length;
  const unreadNotifCount = state.notifications.filter((n) => !n.read).length;
  const totalBellAlerts = unreadNotifCount + dirtyRoomsCount;

  const moduleBadges: Partial<Record<AdminModuleId, number>> = {
    rooms: dirtyRoomsCount,
    housekeeping: dirtyRoomsCount,
    invoice: unpaidInvoicesCount,
    notifications: totalBellAlerts,
    frontDesk: state.bookings.filter(
      (b) => !b.isCheckedIn && !b.isCompleted && b.status !== 'Cancelled'
    ).length,
  };

  const hotelCity = (() => {
    const addr = String(hotelProfile?.address || '').trim();
    if (!addr) return `${state.rooms.length} ROOMS`;
    const parts = addr
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return parts.length >= 2 ? parts[parts.length - 2] : parts[0];
  })();
  const hotelLocation = `${hotelProfile?.name || 'DirectStay Property'} · ${hotelCity}`;

  return (
    <View style={[styles.safeRoot, { paddingTop: insets.top }]}>
      {/* Approved DirectStay Header: Square black "D" logo + DirectStay + role + Search + Bell */}
      <DirectStayBrandHeader
        roleLabel={`${roleLabel}${syncing ? ' · Syncing…' : ''}`}
        hotelName={hotelProfile?.name}
        unreadCount={totalBellAlerts}
        onPressBrand={() => setPropertyModalOpen(true)}
        onPressBell={() => navigateModule('notifications')}
        rightExtra={
          <>
            <TouchableOpacity
              activeOpacity={0.78}
              onPress={() => setSearchModalOpen(true)}
              style={styles.hdrBtn}
            >
              <Search size={18} color={COLORS.textPrimary} strokeWidth={1.8} />
            </TouchableOpacity>
            <TouchableOpacity
              activeOpacity={0.78}
              onPress={refreshLiveState}
              style={styles.hdrBtn}
            >
              <RefreshCw
                size={17}
                color={syncing ? COLORS.goldDark : COLORS.textSecondary}
                strokeWidth={1.8}
              />
            </TouchableOpacity>
          </>
        }
      />

      {/* Active Screen Content */}
      <KeyboardAvoidingView
        style={styles.body}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {activeModule === 'dashboard' && (
          <DashboardScreen
            onNavigateModule={navigateModule}
            onOpenPosRoomService={handleOpenPosRoomService}
            onOpenReport={handleOpenReport}
            onOpenGlobalSearch={() => setSearchModalOpen(true)}
            onOpenPropertySwitch={() => setPropertyModalOpen(true)}
          />
        )}
        {activeModule === 'more' && (
          <MoreModulesScreen
            hotelLocation={hotelLocation}
            recentModules={recentModules}
            badges={moduleBadges}
            canOpen={canOpen}
            onSelectModule={(m, sub) => navigateModule(m, sub)}
            onOpenPropertySwitch={() => setPropertyModalOpen(true)}
            onLogout={logout}
            onRequestAccountDeletion={async () => {
              if (!session?.token) throw new Error('Please sign in again.');
              const res = await fetch(`${LIVE_API_BASE_URL}/api/public/account-deletion-request`, {
                method: 'POST',
                headers: buildAuthHeaders(session),
                body: JSON.stringify({ scope: 'hotel', reason: 'Requested from the mobile app' }),
              });
              const data = await res.json().catch(() => ({}));
              if (!res.ok || !data?.success) throw new Error(data?.error || `Request failed (${res.status})`);
              return String(data.requestId || '');
            }}
          />
        )}
        {(activeModule === 'stayOverview' || activeModule === 'bookingEngine') && (
          <StayAndBookingEngineScreen
            moduleId={activeModule}
            onNavigateModule={navigateModule}
          />
        )}
        {activeModule === 'frontDesk' && (
          <FrontDeskScreen
            initialSubMode={frontSubMode}
            initialNavTick={frontNavTick}
            prefillBooking={frontPrefill}
          />
        )}
        {activeModule === 'rooms' && (
          <RoomsScreen initialSubTab={moduleSubTab} initialNavTick={moduleNavTick} />
        )}
        {activeModule === 'invoice' && <InvoicesScreen />}
        {activeModule === 'membership' && <MembershipScreen hotelLocation={hotelLocation} />}
        {activeModule === 'pos' && (
          <PosScreen roomServiceTarget={posTarget} initialSubTab={moduleSubTab} initialNavTick={moduleNavTick} />
        )}
        {activeModule === 'reports' && (
          <ReportsScreen
            initialReportId={reportTarget}
            initialNavTick={reportNavTick}
            onNavigateModule={navigateModule}
          />
        )}
        {(activeModule === 'housekeeping' ||
          activeModule === 'inventory' ||
          activeModule === 'otaManager') && (
          <ServiceStoreModulesScreen moduleId={activeModule} initialSubTab={moduleSubTab} initialNavTick={moduleNavTick} />
        )}
        {(activeModule === 'staff' ||
          activeModule === 'userList' ||
          activeModule === 'finance' ||
          activeModule === 'auditLogs' ||
          activeModule === 'notifications' ||
          activeModule === 'profile') && (
          <FinanceGovernanceModulesScreen
            moduleId={activeModule}
            initialSubTab={moduleSubTab}
            initialNavTick={moduleNavTick}
          />
        )}
      </KeyboardAvoidingView>

      {/* Clean White 4-Tab Role-Based Bottom Bar (Gold Active) */}
      <BottomTabBar
        activeModule={activeModule}
        roleGroup={roleGroup}
        canOpen={canOpen}
        onSelectModule={(m) => navigateModule(m, m === 'frontDesk' ? 'board' : undefined)}
        badges={moduleBadges}
        dirtyCount={dirtyRoomsCount}
        unpaidCount={unpaidInvoicesCount}
        alertCount={totalBellAlerts}
      />

      {/* Live Multi-Property Switcher, Settings & Administration Hub (004 & 005) */}
      <PropertySwitchModal
        visible={propertyModalOpen}
        onClose={() => setPropertyModalOpen(false)}
        onNavigateModule={(mod, sub) => navigateModule(mod, sub)}
      />

      {/* Global Search Modal (011) */}
      <GlobalSearchModal
        visible={searchModalOpen}
        onClose={() => setSearchModalOpen(false)}
        onNavigateModule={(mod, sub) => navigateModule(mod, sub)}
      />
    </View>
  );
};

export default function App() {
  return (
    <SafeAreaProvider>
      <PmsProvider>
        <StatusBar style="dark" backgroundColor={COLORS.bg} />
        <AdminMobileShell />
        <ToastOverlay />
      </PmsProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  splash: {
    flex: 1,
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  splashLogo: {
    width: 72,
    height: 72,
    borderRadius: 20,
    backgroundColor: COLORS.activePillBg,
    borderWidth: 1.5,
    borderColor: COLORS.goldBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  splashLogoText: {
    color: COLORS.goldDark,
    fontSize: 34,
    fontWeight: '800',
  },
  splashBrand: {
    fontSize: 25,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginTop: 18,
    letterSpacing: -0.5,
  },
  splashSub: {
    fontSize: 13,
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 19,
  },
  splashTrack: {
    width: 128,
    height: 3.5,
    borderRadius: 99,
    backgroundColor: '#EAE4D8',
    marginTop: 28,
    overflow: 'hidden',
  },
  splashFill: {
    width: '55%',
    height: '100%',
    backgroundColor: COLORS.gold,
    borderRadius: 99,
  },
  splashHint: {
    fontSize: 11.5,
    color: COLORS.textSecondary,
    marginTop: 10,
  },
  safeRoot: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  hdrBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
});
