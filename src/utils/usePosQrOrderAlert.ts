// While the POS screen is open: refreshes orders now and then, and while a guest QR order waits for
// Accept / Reject it vibrates and plays the notification sound every few seconds (same as /admin's beep).
import { useEffect } from 'react';
import { AppState, Platform, Vibration } from 'react-native';
import * as Notifications from 'expo-notifications';
import { QR_ORDER_BEEP_EVERY_MS, QR_ORDER_REFRESH_EVERY_MS } from './qrOrderAlerts';

const ALERT_ID = 'directstay-qr-order-waiting';

async function ring(count: number): Promise<void> {
  Vibration.vibrate(Platform.OS === 'android' ? [0, 300, 150, 300] : 400);
  try {
    // The same id replaces the earlier alert, so the tray keeps one entry while the sound plays each time.
    await Notifications.scheduleNotificationAsync({
      identifier: ALERT_ID,
      content: {
        title: count > 1 ? `${count} new QR orders` : 'New QR order',
        body: 'A guest ordered from the QR menu. Open POS and Accept or Reject.',
        sound: true,
      },
      trigger: null,
    });
  } catch {
    // Notifications not allowed on this phone: the vibration still works.
  }
}

export function usePosQrOrderAlert(waitingIds: string[], refresh: () => Promise<void>, enabled: boolean): void {
  const key = waitingIds.slice().sort().join('|');

  useEffect(() => {
    if (!enabled) return undefined;
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void refresh();
    }, QR_ORDER_REFRESH_EVERY_MS);
    return () => clearInterval(timer);
  }, [enabled, refresh]);

  useEffect(() => {
    if (!enabled || !key) {
      void Notifications.dismissNotificationAsync(ALERT_ID).catch(() => undefined);
      return undefined;
    }
    const count = key.split('|').length;
    void ring(count);
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void ring(count);
    }, QR_ORDER_BEEP_EVERY_MS);
    return () => {
      clearInterval(timer);
      Vibration.cancel();
    };
  }, [key, enabled]);
}
