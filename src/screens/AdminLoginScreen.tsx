import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import {
  Mail,
  Eye,
  EyeOff,
  ShieldCheck,
  AlertTriangle,
  ArrowLeft,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { COLORS, RADII } from '../theme/colors';
import {
  LIVE_API_BASE_URL,
  loginHotelAdminApi,
  requestForgotPasswordOtpApi,
  verifyForgotPasswordOtpApi,
} from '../api/directStayApi';
import { AdminSession } from '../types/pms';
import { openWhatsAppSafe } from '../utils/iosPlatformHelpers';

interface AdminLoginScreenProps {
  onLoginSuccess: (session: AdminSession) => void;
}

export const AdminLoginScreen: React.FC<AdminLoginScreenProps> = ({ onLoginSuccess }) => {
  const insets = useSafeAreaInsets();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [focusedField, setFocusedField] = useState<'user' | 'pass' | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [blockInfo, setBlockInfo] = useState<{ type: string; hotelName?: string } | null>(null);

  // Forgot Password via 6-Digit Email OTP
  const [forgotMode, setForgotMode] = useState(false);
  const [forgotStep, setForgotStep] = useState<'request' | 'verify'>('request');
  const [fpIdentifier, setFpIdentifier] = useState('');
  const [fpMaskedEmail, setFpMaskedEmail] = useState('');
  const [fpOtp, setFpOtp] = useState('');
  const [fpNewPass, setFpNewPass] = useState('');
  const [fpConfirmPass, setFpConfirmPass] = useState('');
  const [fpLoading, setFpLoading] = useState(false);
  const [fpFeedback, setFpFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleRequestOtp = async () => {
    setFpFeedback(null);
    if (!fpIdentifier.trim()) {
      setFpFeedback({ ok: false, text: 'Enter your Hotel Admin or Staff Login Username.' });
      return;
    }
    setFpLoading(true);
    const res = await requestForgotPasswordOtpApi(fpIdentifier, LIVE_API_BASE_URL);
    setFpLoading(false);
    if (!res.ok) {
      setFpFeedback({ ok: false, text: res.error || 'Could not send OTP.' });
      return;
    }
    setFpMaskedEmail(res.maskedEmail || '');
    setFpOtp('');
    setForgotStep('verify');
    setFpFeedback({
      ok: true,
      text: res.message || `6-digit OTP sent to ${res.maskedEmail}. Check Inbox or Spam.`,
    });
  };

  const handleVerifyReset = async () => {
    setFpFeedback(null);
    if (fpOtp.trim().length !== 6) {
      setFpFeedback({ ok: false, text: 'Enter the 6-digit OTP from your email.' });
      return;
    }
    if (fpNewPass.trim().length < 6) {
      setFpFeedback({ ok: false, text: 'New password must be at least 6 characters.' });
      return;
    }
    if (fpNewPass.trim() !== fpConfirmPass.trim()) {
      setFpFeedback({ ok: false, text: 'New passwords do not match.' });
      return;
    }
    setFpLoading(true);
    const res = await verifyForgotPasswordOtpApi(fpIdentifier, fpOtp, fpNewPass, LIVE_API_BASE_URL);
    setFpLoading(false);
    if (!res.ok) {
      setFpFeedback({ ok: false, text: res.error || 'OTP verification failed.' });
      return;
    }
    setFpFeedback({ ok: true, text: res.message || 'Password updated! Sign in with your new password.' });
    setUsername(fpIdentifier.trim());
    setPassword('');
    setFpOtp('');
    setFpNewPass('');
    setFpConfirmPass('');
    setForgotStep('request');
    setForgotMode(false);
  };

  const handleSignIn = async () => {
    setErrorMsg(null);
    setBlockInfo(null);
    setLoading(true);
    const res = await loginHotelAdminApi(username, password, LIVE_API_BASE_URL);
    setLoading(false);

    if (res.blockType) {
      setBlockInfo({
        type: res.blockType,
        hotelName: res.blockedHotel?.name || 'Your Property',
      });
      return;
    }

    if (!res.ok || !res.session) {
      setErrorMsg(res.error || 'Authentication failed.');
      return;
    }

    onLoginSuccess(res.session);
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          {
            paddingTop: Math.max(insets.top + 8, 24),
            paddingBottom: Math.max(insets.bottom + 24, 32),
          },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
      >
        {/* Top App Brand Header (Exact match to 002 – Sign in) */}
        <View style={styles.topHeader}>
          <View style={styles.dLogoSm}>
            <Text style={styles.dLogoSmText}>D</Text>
          </View>
          <View>
            <Text style={styles.brandTitle}>DirectStay</Text>
            <Text style={styles.brandSub}>{forgotMode ? 'Account recovery' : 'Sign in'}</Text>
          </View>
        </View>

        {/* Page Heading */}
        <View style={styles.headBlock}>
          {forgotMode ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <TouchableOpacity
                onPress={() => {
                  if (forgotStep === 'verify') {
                    setForgotStep('request');
                    setFpOtp('');
                    setFpFeedback(null);
                  } else {
                    setForgotMode(false);
                    setFpFeedback(null);
                  }
                }}
                style={styles.backBtn}
              >
                <ArrowLeft size={18} color={COLORS.textPrimary} />
              </TouchableOpacity>
              <View style={{ flex: 1 }}>
                <Text style={styles.locCaps}>
                  {forgotStep === 'request'
                    ? 'STEP 1 OF 2 · IDENTIFY ACCOUNT'
                    : 'STEP 2 OF 2 · VERIFY OTP'}
                </Text>
                <Text style={styles.pageTitle}>
                  {forgotStep === 'request' ? 'Reset password' : 'Enter verification code'}
                </Text>
              </View>
            </View>
          ) : (
            <>
              <Text style={styles.locCaps}>DIRECTSTAY · HOSPITALITY PMS</Text>
              <Text style={styles.pageTitle}>Welcome back</Text>
            </>
          )}
        </View>

        {/* Center Monogram (Sign in mode only) */}
        {!forgotMode && !blockInfo ? (
          <View style={styles.centerCrest}>
            <View style={styles.dLogoLg}>
              <Text style={styles.dLogoLgText}>D</Text>
            </View>
            <Text style={styles.centerCaption}>Sign in to your DirectStay hotel account</Text>
          </View>
        ) : null}

        {/* Progress Bar (Forgot mode) */}
        {forgotMode ? (
          <View style={styles.stepBar}>
            <View style={[styles.stepSeg, styles.stepSegDone]} />
            <View style={[styles.stepSeg, forgotStep === 'verify' && styles.stepSegDone]} />
          </View>
        ) : null}

        {/* White Card */}
        <View style={styles.card}>
          {blockInfo ? (
            <View style={styles.blockedBox}>
              <View style={styles.warnIco}>
                <AlertTriangle size={24} color={COLORS.amber} />
              </View>
              <Text style={styles.blockedTitle}>
                Account {blockInfo.type}: {blockInfo.hotelName}
              </Text>
              <Text style={styles.blockedSub}>
                Your hotel data is safely preserved. Renew or activate your membership on directstay.online or contact our WhatsApp billing desk (+91 79785 63771).
              </Text>
              <TouchableOpacity
                onPress={() =>
                  openWhatsAppSafe(
                    '917978563771',
                    `Hello DirectStay Billing Team, my property "${blockInfo.hotelName}" is showing "${blockInfo.type}". Please help with renewal.`
                  )
                }
                style={[styles.primaryBtn, { width: '100%' }]}
              >
                <Text style={styles.primaryBtnText}>WhatsApp Billing Support</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setBlockInfo(null)}
                style={[styles.secondaryBtn, { width: '100%' }]}
              >
                <Text style={styles.secondaryBtnText}>Back to sign in</Text>
              </TouchableOpacity>
            </View>
          ) : forgotMode ? (
            <View style={{ gap: 14 }}>
              <View>
                <Text style={styles.cardHead}>
                  {forgotStep === 'request' ? 'Forgot password' : 'Check your registered email'}
                </Text>
                <Text style={styles.cardSub}>
                  {forgotStep === 'request'
                    ? 'Enter your username. A 6-digit OTP will be sent strictly to the registered email on your account.'
                    : `Enter the 6-digit OTP sent to ${fpMaskedEmail || 'your registered email'} and set a new password.`}
                </Text>
              </View>

              {fpFeedback ? (
                <View
                  style={[
                    styles.banner,
                    fpFeedback.ok && {
                      backgroundColor: COLORS.emeraldSoft,
                      borderColor: COLORS.emeraldBorder,
                    },
                  ]}
                >
                  <Text style={[styles.bannerText, fpFeedback.ok && { color: COLORS.emerald }]}>
                    {fpFeedback.text}
                  </Text>
                </View>
              ) : null}

              <View style={styles.field}>
                <Text style={styles.label}>LOGIN USERNAME</Text>
                <View style={styles.inputRow}>
                  <TextInput
                    value={fpIdentifier}
                    onChangeText={setFpIdentifier}
                    editable={forgotStep === 'request'}
                    placeholder="Hotel Admin or Staff username"
                    placeholderTextColor="#ABA397"
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={[styles.input, forgotStep === 'verify' && { opacity: 0.65 }]}
                  />
                  <Mail size={16} color={COLORS.textSecondary} />
                </View>
              </View>

              {forgotStep === 'verify' ? (
                <>
                  <View style={styles.field}>
                    <View style={styles.labelRow}>
                      <Text style={styles.label}>6-DIGIT OTP CODE</Text>
                      <TouchableOpacity disabled={fpLoading} onPress={handleRequestOtp}>
                        <Text style={styles.goldLink}>Resend code</Text>
                      </TouchableOpacity>
                    </View>
                    <View style={[styles.inputRow, styles.inputRowFocused]}>
                      <TextInput
                        value={fpOtp}
                        onChangeText={(t) => setFpOtp(t.replace(/\D/g, '').slice(0, 6))}
                        keyboardType="number-pad"
                        maxLength={6}
                        placeholder="000000"
                        placeholderTextColor="#ABA397"
                        style={[styles.input, { letterSpacing: 8, fontWeight: '700', fontSize: 17 }]}
                      />
                    </View>
                  </View>

                  <View style={styles.field}>
                    <Text style={styles.label}>NEW PASSWORD (MIN 6 CHARS)</Text>
                    <View style={styles.inputRow}>
                      <TextInput
                        value={fpNewPass}
                        onChangeText={setFpNewPass}
                        secureTextEntry
                        placeholder="Enter new password"
                        placeholderTextColor="#ABA397"
                        autoCapitalize="none"
                        style={styles.input}
                      />
                    </View>
                  </View>

                  <View style={styles.field}>
                    <Text style={styles.label}>CONFIRM NEW PASSWORD</Text>
                    <View style={styles.inputRow}>
                      <TextInput
                        value={fpConfirmPass}
                        onChangeText={setFpConfirmPass}
                        secureTextEntry
                        placeholder="Repeat new password"
                        placeholderTextColor="#ABA397"
                        autoCapitalize="none"
                        style={styles.input}
                      />
                    </View>
                  </View>
                </>
              ) : null}

              <TouchableOpacity
                activeOpacity={0.85}
                disabled={fpLoading}
                onPress={forgotStep === 'request' ? handleRequestOtp : handleVerifyReset}
                style={[styles.primaryBtn, fpLoading && { opacity: 0.7 }]}
              >
                {fpLoading ? (
                  <ActivityIndicator color={COLORS.espresso} />
                ) : (
                  <Text style={styles.primaryBtnText}>
                    {forgotStep === 'request' ? 'Send verification code' : 'Verify and update password'}
                  </Text>
                )}
              </TouchableOpacity>

              <View style={styles.securityNote}>
                <ShieldCheck size={16} color={COLORS.goldDark} />
                <Text style={styles.securityText}>
                  OTP is sent only to your registered account email for security.
                </Text>
              </View>
            </View>
          ) : (
            <View style={{ gap: 14 }}>
              {errorMsg ? (
                <View style={styles.banner}>
                  <Text style={styles.bannerText}>{errorMsg}</Text>
                </View>
              ) : null}

              <View style={styles.field}>
                <Text style={styles.label}>EMAIL OR USERNAME</Text>
                <View
                  style={[
                    styles.inputRow,
                    focusedField === 'user' && styles.inputRowFocused,
                  ]}
                >
                  <TextInput
                    value={username}
                    onChangeText={setUsername}
                    onFocus={() => setFocusedField('user')}
                    onBlur={() => setFocusedField(null)}
                    placeholder="you@hotel.com or username"
                    placeholderTextColor="#ABA397"
                    autoCapitalize="none"
                    autoCorrect={false}
                    textContentType="username"
                    autoComplete="username"
                    returnKeyType="next"
                    style={styles.input}
                  />
                  <Mail size={16} color={COLORS.textSecondary} />
                </View>
              </View>

              <View style={styles.field}>
                <View style={styles.labelRow}>
                  <Text style={styles.label}>PASSWORD</Text>
                  <TouchableOpacity
                    onPress={() => {
                      setForgotMode(true);
                      setForgotStep('request');
                      setFpIdentifier(username.trim());
                      setFpFeedback(null);
                      setErrorMsg(null);
                    }}
                  >
                    <Text style={styles.goldLink}>Forgot password?</Text>
                  </TouchableOpacity>
                </View>
                <View
                  style={[
                    styles.inputRow,
                    focusedField === 'pass' && styles.inputRowFocused,
                  ]}
                >
                  <TextInput
                    value={password}
                    onChangeText={setPassword}
                    onFocus={() => setFocusedField('pass')}
                    onBlur={() => setFocusedField(null)}
                    placeholder="Enter your password"
                    placeholderTextColor="#ABA397"
                    secureTextEntry={!showPass}
                    autoCapitalize="none"
                    textContentType="password"
                    autoComplete="password"
                    returnKeyType="done"
                    onSubmitEditing={handleSignIn}
                    style={styles.input}
                  />
                  <TouchableOpacity onPress={() => setShowPass((p) => !p)} hitSlop={8}>
                    {showPass ? (
                      <EyeOff size={17} color={COLORS.textSecondary} />
                    ) : (
                      <Eye size={17} color={COLORS.textSecondary} />
                    )}
                  </TouchableOpacity>
                </View>
              </View>

              <TouchableOpacity
                activeOpacity={0.85}
                disabled={loading}
                onPress={handleSignIn}
                style={[styles.primaryBtn, loading && { opacity: 0.7 }]}
              >
                {loading ? (
                  <ActivityIndicator color={COLORS.espresso} />
                ) : (
                  <Text style={styles.primaryBtnText}>Sign in</Text>
                )}
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* Bottom Support Footer */}
        <TouchableOpacity
          activeOpacity={0.78}
          onPress={() =>
            openWhatsAppSafe(
              '917978563771',
              'Hello DirectStay Support, I need help signing in to the DirectStay Mobile App.'
            )
          }
          style={styles.footerWrap}
        >
          <Text style={styles.footerText}>
            Need help signing in?{' '}
            <Text style={styles.goldLink}>Contact DirectStay support</Text>
          </Text>
          <Text style={styles.liveSub}>DirectStay Cloud v2 · directstay.online</Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: 16,
  },
  topHeader: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dLogoSm: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: COLORS.activePillBg,
    borderWidth: 1,
    borderColor: COLORS.goldBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dLogoSmText: {
    color: COLORS.goldDark,
    fontSize: 17,
    fontWeight: '800',
  },
  brandTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  brandSub: {
    fontSize: 11,
    color: COLORS.textSecondary,
  },
  headBlock: {
    marginTop: 6,
    marginBottom: 14,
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
  },
  pageTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.textPrimary,
    letterSpacing: -0.4,
    marginTop: 2,
  },
  centerCrest: {
    alignItems: 'center',
    gap: 10,
    marginVertical: 14,
  },
  dLogoLg: {
    width: 60,
    height: 60,
    borderRadius: 16,
    backgroundColor: COLORS.activePillBg,
    borderWidth: 1.5,
    borderColor: COLORS.goldBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dLogoLgText: {
    color: COLORS.goldDark,
    fontSize: 28,
    fontWeight: '800',
  },
  centerCaption: {
    fontSize: 13,
    color: COLORS.textSecondary,
  },
  stepBar: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 14,
  },
  stepSeg: {
    flex: 1,
    height: 3.5,
    borderRadius: 99,
    backgroundColor: '#EAE4D8',
  },
  stepSegDone: {
    backgroundColor: COLORS.gold,
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: RADII.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 18,
  },
  cardHead: {
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.textPrimary,
  },
  cardSub: {
    fontSize: 12.5,
    color: COLORS.textSecondary,
    marginTop: 4,
    lineHeight: 18,
  },
  banner: {
    backgroundColor: COLORS.roseSoft,
    borderColor: COLORS.roseBorder,
    borderWidth: 1,
    padding: 12,
    borderRadius: 12,
  },
  bannerText: {
    color: COLORS.rose,
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 17,
  },
  field: {
    gap: 6,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: {
    fontSize: 10.5,
    fontWeight: '600',
    color: COLORS.textSecondary,
    letterSpacing: 0.5,
  },
  goldLink: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.goldDark,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surfaceWarm,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: RADII.input,
    paddingHorizontal: 13,
    height: 46,
    gap: 8,
  },
  inputRowFocused: {
    borderColor: COLORS.gold,
    backgroundColor: COLORS.card,
  },
  input: {
    flex: 1,
    color: COLORS.textPrimary,
    fontSize: 13.5,
    fontWeight: '500',
    paddingVertical: 0,
  },
  primaryBtn: {
    backgroundColor: COLORS.gold,
    height: 48,
    borderRadius: RADII.button,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryBtnText: {
    color: COLORS.espresso,
    fontSize: 14,
    fontWeight: '700',
  },
  secondaryBtn: {
    height: 46,
    borderRadius: RADII.button,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    color: COLORS.textPrimary,
    fontWeight: '600',
    fontSize: 13.5,
  },
  securityNote: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: COLORS.cream,
    borderWidth: 1,
    borderColor: COLORS.amberBorder,
    borderRadius: 12,
    padding: 11,
  },
  securityText: {
    flex: 1,
    fontSize: 11.5,
    color: '#75571A',
    lineHeight: 16,
  },
  blockedBox: {
    alignItems: 'center',
    paddingVertical: 8,
    gap: 10,
  },
  warnIco: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: COLORS.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },
  blockedTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: COLORS.textPrimary,
    textAlign: 'center',
  },
  blockedSub: {
    fontSize: 12.5,
    color: COLORS.textSecondary,
    textAlign: 'center',
    lineHeight: 18,
  },
  footerWrap: {
    marginTop: 'auto',
    paddingTop: 28,
    alignItems: 'center',
    gap: 4,
  },
  footerText: {
    fontSize: 12.5,
    color: COLORS.textSecondary,
  },
  liveSub: {
    fontSize: 10.5,
    color: '#ABA397',
  },
});
