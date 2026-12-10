import React, { useEffect, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
  Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, ChevronRight, Plus, X } from 'lucide-react-native';
import { COLORS, RADII } from '../theme/colors';
import { usePms } from '../context/PmsContext';
import {
  fetchMyPropertiesApi,
  ManagedPropertySummary,
  requestNewPropertyApi,
  switchPropertyApi,
} from '../api/directStayApi';
import { InitialsAvatar, StatusPill, getInitials } from './DesignSystemUI';
import { toast } from '../utils/toast';

interface PropertySwitchModalProps {
  visible: boolean;
  onClose: () => void;
}

export const PropertySwitchModal: React.FC<PropertySwitchModalProps> = ({ visible, onClose }) => {
  const insets = useSafeAreaInsets();
  const { session, hotelProfile, setAuthenticatedSession, logout } = usePms();

  const [mode, setMode] = useState<'list' | 'request'>('list');
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [properties, setProperties] = useState<ManagedPropertySummary[]>([]);
  const [canManage, setCanManage] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Request new property form fields (matching directstay-v2 validatePropertyRequest)
  const [propName, setPropName] = useState('');
  const [propPhone, setPropPhone] = useState('');
  const [propAddress, setPropAddress] = useState('');
  const [propGst, setPropGst] = useState('');
  const [propEmail, setPropEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadProperties = async () => {
    if (!session) return;
    setLoading(true);
    setErrorMsg(null);
    const res = await fetchMyPropertiesApi(session);
    setLoading(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Could not load linked properties.');
      return;
    }
    setProperties(res.properties || []);
    setCanManage(Boolean(res.canManage));
  };

  useEffect(() => {
    if (visible) {
      setMode('list');
      void loadProperties();
    }
  }, [visible]);

  const handleSwitch = async (prop: ManagedPropertySummary) => {
    if (!session) return;
    if (prop.status === 'Pending') {
      toast.warning(
        `${prop.name} is waiting for SuperAdmin verification.`,
        'Pending Approval'
      );
      return;
    }
    if (prop.id === session.hotelId) {
      onClose();
      return;
    }
    setBusyId(prop.id);
    const res = await switchPropertyApi(session, prop.id);
    setBusyId(null);
    if (!res.ok || !res.session) {
      toast.error(res.error || 'Could not switch property.', 'Switch Failed');
      return;
    }
    toast.success(`Switched workspace to ${prop.name}.`, 'Hotel Switched');
    setAuthenticatedSession(res.session);
    onClose();
  };

  const handleRequestSubmit = async () => {
    if (!session) return;
    if (!propName.trim() || !propPhone.trim() || !propAddress.trim()) {
      toast.error('Please enter property name, phone number, and address.', 'Required Fields');
      return;
    }
    setSubmitting(true);
    const res = await requestNewPropertyApi(session, {
      name: propName.trim(),
      phone: propPhone.trim(),
      address: propAddress.trim(),
      gstNumber: propGst.trim() || undefined,
      email: propEmail.trim() || undefined,
      ownerName: (hotelProfile as any)?.ownerName || session.username,
    });
    setSubmitting(false);
    if (!res.ok) {
      toast.error(res.error || 'Could not submit property request.', 'Request Failed');
      return;
    }
    toast.success(
      `"${propName.trim()}" submitted and pending SuperAdmin approval.`,
      'Property Requested'
    );
    setPropName('');
    setPropPhone('');
    setPropAddress('');
    setPropGst('');
    setPropEmail('');
    setMode('list');
    void loadProperties();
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
        {/* Top Header */}
        <View style={styles.topBar}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            {mode === 'request' ? (
              <TouchableOpacity onPress={() => setMode('list')} style={styles.iconBtn}>
                <ArrowLeft size={18} color={COLORS.textPrimary} />
              </TouchableOpacity>
            ) : (
              <View style={styles.dLogo}>
                <Text style={styles.dLogoText}>D</Text>
              </View>
            )}
            <View>
              <Text style={styles.brandName}>DirectStay</Text>
              <Text style={styles.brandRole}>{session?.username || 'Hotel Admin'}</Text>
            </View>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.iconBtn}>
            <X size={18} color={COLORS.textPrimary} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {mode === 'list' ? (
            <>
              <View style={{ marginBottom: 4 }}>
                <Text style={styles.caps}>
                  {properties.length || 1} {properties.length === 1 ? 'PROPERTY' : 'PROPERTIES'} LINKED
                </Text>
                <Text style={styles.pageTitle}>Choose your hotel</Text>
                <Text style={styles.pageSub}>Select a property workspace to continue</Text>
              </View>

              {errorMsg ? (
                <View style={styles.errBox}>
                  <Text style={styles.errText}>{errorMsg}</Text>
                </View>
              ) : null}

              {loading ? (
                <View style={{ paddingVertical: 32, alignItems: 'center' }}>
                  <ActivityIndicator color={COLORS.gold} />
                </View>
              ) : (
                (properties.length > 0
                  ? properties
                  : hotelProfile
                  ? [
                      {
                        id: hotelProfile.id,
                        name: hotelProfile.name,
                        address: hotelProfile.address || '',
                        status: 'Approved',
                      },
                    ]
                  : []
                ).map((prop) => {
                  const isCurrent = prop.id === session?.hotelId;
                  const isPending = prop.status === 'Pending';
                  return (
                    <TouchableOpacity
                      key={prop.id}
                      activeOpacity={0.82}
                      onPress={() => handleSwitch(prop)}
                      style={[
                        styles.propCard,
                        isCurrent && styles.propCardActive,
                        isPending && { backgroundColor: '#FCFBF8' },
                      ]}
                    >
                      <View style={styles.propTop}>
                        <InitialsAvatar
                          initials={getInitials(prop.name, 'HT')}
                          tone={isCurrent ? 'dark' : isPending ? 'neutral' : 'cream'}
                          size={44}
                        />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={styles.propName} numberOfLines={1}>
                            {prop.name}
                          </Text>
                          <Text style={styles.propAddr} numberOfLines={1}>
                            {prop.address || 'DirectStay Property'}
                          </Text>
                        </View>
                        {busyId === prop.id ? (
                          <ActivityIndicator size="small" color={COLORS.gold} />
                        ) : !isPending ? (
                          <ChevronRight size={18} color={isCurrent ? COLORS.goldDark : COLORS.textSecondary} />
                        ) : null}
                      </View>
                      <View style={styles.propFoot}>
                        <Text style={styles.propMeta} numberOfLines={1}>
                          {isPending
                            ? 'Verification in progress'
                            : isCurrent
                            ? 'Current active workspace'
                            : 'Tap to switch property'}
                        </Text>
                        <StatusPill
                          label={isPending ? 'Pending approval' : isCurrent ? 'Active' : prop.status || 'Approved'}
                          tone={isPending ? 'warning' : 'success'}
                        />
                      </View>
                    </TouchableOpacity>
                  );
                })
              )}

              {canManage ? (
                <TouchableOpacity
                  activeOpacity={0.82}
                  onPress={() => setMode('request')}
                  style={styles.secondaryBtn}
                >
                  <Plus size={17} color={COLORS.textPrimary} />
                  <Text style={styles.secondaryBtnText}>Request a new property</Text>
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity
                onPress={() => {
                  onClose();
                  void logout();
                }}
                style={{ alignItems: 'center', paddingVertical: 10 }}
              >
                <Text style={styles.signOutLink}>
                  Signed in as {session?.username} ·{' '}
                  <Text style={{ color: COLORS.goldDark, fontWeight: '700' }}>Sign out</Text>
                </Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <View style={{ marginBottom: 4 }}>
                <Text style={styles.caps}>NEW PROPERTY REQUEST</Text>
                <Text style={styles.pageTitle}>Request a new property</Text>
                <Text style={styles.pageSub}>
                  Linked under your account — activated once SuperAdmin approves
                </Text>
              </View>

              <View style={styles.formCard}>
                <View style={styles.field}>
                  <Text style={styles.fieldLbl}>PROPERTY NAME *</Text>
                  <TextInput
                    value={propName}
                    onChangeText={setPropName}
                    placeholder="e.g. Konark Heritage Inn"
                    placeholderTextColor="#ABA397"
                    style={styles.input}
                  />
                </View>

                <View style={styles.field}>
                  <Text style={styles.fieldLbl}>PRIMARY PHONE *</Text>
                  <TextInput
                    value={propPhone}
                    onChangeText={setPropPhone}
                    keyboardType="phone-pad"
                    placeholder="+91 98765 43210"
                    placeholderTextColor="#ABA397"
                    style={styles.input}
                  />
                </View>

                <View style={styles.field}>
                  <Text style={styles.fieldLbl}>PROPERTY ADDRESS *</Text>
                  <TextInput
                    value={propAddress}
                    onChangeText={setPropAddress}
                    placeholder="Street, City, State, PIN"
                    placeholderTextColor="#ABA397"
                    style={styles.input}
                  />
                </View>

                <View style={styles.field}>
                  <Text style={styles.fieldLbl}>EMAIL (OPTIONAL)</Text>
                  <TextInput
                    value={propEmail}
                    onChangeText={setPropEmail}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    placeholder="desk@hotel.com"
                    placeholderTextColor="#ABA397"
                    style={styles.input}
                  />
                </View>

                <View style={styles.field}>
                  <Text style={styles.fieldLbl}>GSTIN (OPTIONAL)</Text>
                  <TextInput
                    value={propGst}
                    onChangeText={setPropGst}
                    autoCapitalize="characters"
                    placeholder="21AAACG1234F1Z5"
                    placeholderTextColor="#ABA397"
                    style={styles.input}
                  />
                </View>

                <TouchableOpacity
                  activeOpacity={0.85}
                  disabled={submitting}
                  onPress={handleRequestSubmit}
                  style={[styles.primaryBtn, submitting && { opacity: 0.7 }]}
                >
                  {submitting ? (
                    <ActivityIndicator color={COLORS.espresso} />
                  ) : (
                    <Text style={styles.primaryBtnText}>Submit property request</Text>
                  )}
                </TouchableOpacity>
              </View>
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
  topBar: {
    height: 56,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dLogo: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: COLORS.espresso,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dLogoText: {
    color: COLORS.gold,
    fontSize: 17,
    fontWeight: '800',
  },
  brandName: {
    fontSize: 14.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  brandRole: {
    fontSize: 11,
    color: COLORS.textSecondary,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    padding: 16,
    gap: 12,
  },
  caps: {
    fontSize: 10,
    fontWeight: '600',
    letterSpacing: 0.7,
    color: COLORS.textSecondary,
  },
  pageTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.textPrimary,
    marginTop: 2,
  },
  pageSub: {
    fontSize: 13,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  errBox: {
    backgroundColor: COLORS.roseSoft,
    borderWidth: 1,
    borderColor: COLORS.roseBorder,
    borderRadius: 12,
    padding: 12,
  },
  errText: {
    fontSize: 12,
    color: COLORS.rose,
    fontWeight: '600',
  },
  propCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.card,
    padding: 14,
    gap: 10,
  },
  propCardActive: {
    borderColor: COLORS.gold,
    borderWidth: 1.5,
  },
  propTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  propName: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  propAddr: {
    fontSize: 12,
    color: COLORS.textSecondary,
    marginTop: 2,
  },
  propFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: COLORS.divider,
    gap: 8,
  },
  propMeta: {
    fontSize: 11.5,
    color: COLORS.textSecondary,
    flex: 1,
  },
  secondaryBtn: {
    height: 48,
    borderRadius: RADII.button,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 6,
  },
  secondaryBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.textPrimary,
  },
  signOutLink: {
    fontSize: 12,
    color: COLORS.textSecondary,
  },
  formCard: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.card,
    padding: 16,
    gap: 13,
  },
  field: {
    gap: 5,
  },
  fieldLbl: {
    fontSize: 10.5,
    fontWeight: '600',
    color: COLORS.textSecondary,
    letterSpacing: 0.5,
  },
  input: {
    height: 44,
    borderRadius: RADII.input,
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    fontSize: 13.5,
    fontWeight: '500',
    color: COLORS.textPrimary,
  },
  primaryBtn: {
    height: 48,
    borderRadius: RADII.button,
    backgroundColor: COLORS.gold,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.espresso,
  },
});
