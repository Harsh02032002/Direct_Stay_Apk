import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import type { AdminSession } from '../types/pms';

// Firebase Cloud Messaging for the DirectStay app.
// The server (/api/push/register) sends every in-app notification of this
// hotel/role to the device token saved here. Without google-services.json
// in the build, Android cannot create a token, so this silently does nothing.

const TOKEN_KEY = 'directstay_push_token_v1';
const CHANNEL_ID = 'directstay-alerts';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

function headers(session: AdminSession): Record<string, string> {
  return {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'x-session-token': session.token,
    'x-user-role': session.rawRole || session.role || 'Admin',
    'x-hotel-id': session.hotelId,
    'x-target-hotel-id': session.hotelId,
    'x-user-name': session.username || 'Admin',
  };
}

export async function registerDevicePush(session: AdminSession, apiBaseUrl: string): Promise<boolean> {
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
        name: 'DirectStay alerts',
        importance: Notifications.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 150, 250],
        sound: 'default',
      });
    }
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') {
      status = (await Notifications.requestPermissionsAsync()).status;
    }
    if (status !== 'granted') return false;
    const device = await Notifications.getDevicePushTokenAsync();
    const token = typeof device?.data === 'string' ? device.data : '';
    if (!token) return false;
    const res = await fetch(`${apiBaseUrl}/api/push/register`, {
      method: 'POST',
      headers: headers(session),
      body: JSON.stringify({ token, platform: Platform.OS === 'ios' ? 'ios' : 'android' }),
    });
    if (!res.ok) return false;
    await AsyncStorage.setItem(TOKEN_KEY, token);
    return true;
  } catch {
    // No Firebase config in this build, or no network: push stays off.
    return false;
  }
}

export async function unregisterDevicePush(session: AdminSession | null, apiBaseUrl: string): Promise<void> {
  try {
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (!token) return;
    await AsyncStorage.removeItem(TOKEN_KEY);
    if (!session?.token) return;
    await fetch(`${apiBaseUrl}/api/push/unregister`, {
      method: 'POST',
      headers: headers(session),
      body: JSON.stringify({ token }),
    });
  } catch {
    // ignore
  }
}

/** Calls onOpen with the notification's linkPath (e.g. /admin/reports) when the user taps it. */
export function listenForNotificationTaps(onOpen: (linkPath: string) => void): () => void {
  const read = (resp: Notifications.NotificationResponse | null) => {
    const data = (resp?.notification?.request?.content?.data || {}) as Record<string, unknown>;
    const link = String(data.linkPath || data.link || '');
    if (link) onOpen(link);
  };
  Notifications.getLastNotificationResponseAsync().then(read).catch(() => {});
  const sub = Notifications.addNotificationResponseReceivedListener(read);
  return () => sub.remove();
}
