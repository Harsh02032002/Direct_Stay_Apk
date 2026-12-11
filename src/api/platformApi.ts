// Promo banners, hotel theme and support chat (bot + live agent) — served by the v2 API.
import type { AdminSession } from '../types/pms';
import { LIVE_API_BASE_URL, buildAuthHeaders } from './directStayApi';

export interface PromoBanner {
  id: string;
  title: string;
  subtitle?: string;
  ctaLabel?: string;
  linkUrl?: string;
  imageUrl?: string;
  backgroundColor?: string;
}

export interface ChatMessage {
  id: string;
  from: 'hotel' | 'agent' | 'system';
  name: string;
  text: string;
  at: string;
}

export interface SupportChat {
  id: string;
  status: 'waiting' | 'active' | 'closed';
  assignedTo: string;
  messages: ChatMessage[];
}

export interface HotelTheme {
  preset: string;
  primary: string;
  accent: string;
}

async function call<T>(session: AdminSession, method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${LIVE_API_BASE_URL}${path}`, {
    method,
    headers: buildAuthHeaders(session),
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok || json?.success === false) throw new Error(json?.error || `Request failed (${res.status})`);
  return json as T;
}

export const platformApi = {
  banners: (s: AdminSession) => call<{ banners: PromoBanner[] }>(s, 'GET', '/api/platform/banners?audience=app'),
  theme: (s: AdminSession) => call<{ theme: HotelTheme }>(s, 'GET', '/api/hotels/theme'),
  askBot: (s: AdminSession, message: string) =>
    call<{ answer: string; matched: boolean; suggestions: string[] }>(s, 'POST', '/api/support/bot', { message }),
  myChat: (s: AdminSession) => call<{ chat: SupportChat | null }>(s, 'GET', '/api/support/chat'),
  startChat: (s: AdminSession, message: string, hotelName: string) =>
    call<{ chat: SupportChat }>(s, 'POST', '/api/support/chat', { message, hotelName, userName: s.username }),
  send: (s: AdminSession, id: string, message: string) =>
    call<{ chat: SupportChat }>(s, 'POST', `/api/support/chat/${encodeURIComponent(id)}/messages`, { message, userName: s.username }),
  close: (s: AdminSession, id: string) => call(s, 'POST', `/api/support/chat/${encodeURIComponent(id)}/close`),
};
