import { Alert } from 'react-native';
export type ToastSeverity = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  severity: ToastSeverity;
  title?: string;
  message: string;
  createdAt: number;
  durationMs: number;
}

type Listener = (toasts: ToastItem[]) => void;

let currentToasts: ToastItem[] = [];
const listeners = new Set<Listener>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

function emit() {
  const snapshot = [...currentToasts];
  listeners.forEach((fn) => fn(snapshot));
}

export function subscribeToasts(listener: Listener): () => void {
  listeners.add(listener);
  listener([...currentToasts]);
  return () => {
    listeners.delete(listener);
  };
}

export function dismissToast(id: string): void {
  const existing = timers.get(id);
  if (existing) {
    clearTimeout(existing);
    timers.delete(id);
  }
  currentToasts = currentToasts.filter((t) => t.id !== id);
  emit();
}

export function showToast(
  message: string,
  severity: ToastSeverity = 'info',
  title?: string,
  durationMs?: number
): string {
  const cleanMsg = String(message || '').trim();
  if (!cleanMsg) return '';
  const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const ms = durationMs ?? (severity === 'error' ? 5500 : severity === 'warning' ? 4500 : 3800);
  const item: ToastItem = {
    id,
    severity,
    title,
    message: cleanMsg,
    createdAt: Date.now(),
    durationMs: ms,
  };
  // Keep latest 4 toasts stacked neatly
  currentToasts = [item, ...currentToasts].slice(0, 4);
  emit();
  const handle = setTimeout(() => dismissToast(id), ms);
  timers.set(id, handle);
  return id;
}

export const toast = {
  success: (message: string, title?: string) => showToast(message, 'success', title),
  // Errors and warnings use a native alert: the toast overlay sits behind open sheets/modals
  // (checkout, payment), so a blocked action there looked like a dead button.
  error: (message: string, title?: string) => {
    Alert.alert(title || 'Error', String(message || '').trim() || 'Something went wrong.');
    return '';
  },
  warning: (message: string, title?: string) => {
    Alert.alert(title || 'Please check', String(message || '').trim());
    return '';
  },
  info: (message: string, title?: string) => showToast(message, 'info', title),
};
