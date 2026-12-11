import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Bot, Headset, Send, X } from 'lucide-react-native';
import { platformApi, type SupportChat } from '../api/platformApi';
import type { AdminSession } from '../types/pms';
import { COLORS } from '../theme/colors';

interface Line {
  id: string;
  from: 'me' | 'bot' | 'agent' | 'system';
  text: string;
  name?: string;
}

const HELLO: Line = { id: 'hello', from: 'bot', text: 'Namaste! I am the DirectStay help bot. Ask how to do something, or talk to a live agent.' };

/** Help chat: answers from the help bot; "Talk to a live agent" sends the chat to the DirectStay team. */
export function SupportChatModal({
  visible,
  onClose,
  session,
  hotelName,
}: {
  visible: boolean;
  onClose: () => void;
  session: AdminSession | null;
  hotelName?: string;
}) {
  const [botLines, setBotLines] = useState<Line[]>([HELLO]);
  const [suggestions, setSuggestions] = useState<string[]>(['How to check in a guest?', 'How to take a payment?', 'Where do I add the GST number?']);
  const [chat, setChat] = useState<SupportChat | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const scrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    if (!visible || !session) return;
    const load = () =>
      platformApi
        .myChat(session)
        .then((r) =>
          setChat((prev) => {
            if (prev && !r.chat) {
              setBotLines((l) => [...l, { id: `closed${Date.now()}`, from: 'system', text: 'Support closed the live chat. The help bot is back.' }]);
            }
            return r.chat;
          }),
        )
        .catch(() => {});
    load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [visible, session]);

  const lines: Line[] = chat
    ? [
        ...botLines,
        ...chat.messages.map((m) => ({
          id: m.id,
          from: (m.from === 'hotel' ? 'me' : m.from === 'agent' ? 'agent' : 'system') as Line['from'],
          text: m.text,
          name: m.name,
        })),
      ]
    : botLines;

  const ask = async (q: string) => {
    const question = q.trim();
    if (!question || busy || !session) return;
    setText('');
    setError('');
    setBusy(true);
    try {
      if (chat) {
        const r = await platformApi.send(session, chat.id, question);
        setChat(r.chat);
      } else {
        setBotLines((l) => [...l, { id: `q${Date.now()}`, from: 'me', text: question }]);
        const r = await platformApi.askBot(session, question);
        setBotLines((l) => [...l, { id: `a${Date.now()}`, from: 'bot', text: r.answer }]);
        setSuggestions(r.suggestions || []);
      }
    } catch (e: any) {
      setError(e?.message || 'Could not send.');
    } finally {
      setBusy(false);
    }
  };

  const callAgent = async () => {
    if (!session) return;
    setBusy(true);
    setError('');
    try {
      const last = [...botLines].reverse().find((l) => l.from === 'me')?.text;
      const r = await platformApi.startChat(session, last || 'I need help from a live agent.', hotelName || '');
      setChat(r.chat);
    } catch (e: any) {
      setError(e?.message || 'Could not reach support.');
    } finally {
      setBusy(false);
    }
  };

  const endChat = async () => {
    if (!session || !chat) return;
    await platformApi.close(session, chat.id).catch(() => {});
    setChat(null);
    setBotLines((l) => [...l, { id: `end${Date.now()}`, from: 'system', text: 'Live chat ended. The help bot is back.' }]);
  };

  const status = chat?.status === 'waiting' ? 'Waiting for an agent…' : chat?.status === 'active' ? `Chatting with ${chat.assignedTo}` : 'Help bot';

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} transparent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={styles.avatar}>{chat ? <Headset size={18} color={COLORS.goldDark} /> : <Bot size={18} color={COLORS.goldDark} />}</View>
            <View style={{ flex: 1 }}>
              <Text style={styles.headerTitle}>DirectStay Support</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                <View style={[styles.statusDot, { backgroundColor: chat?.status === 'waiting' ? COLORS.amber : COLORS.emerald }]} />
                <Text style={styles.headerSub}>{status}</Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={10} style={styles.closeBtn}>
              <X size={18} color={COLORS.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            ref={scrollRef}
            style={styles.body}
            contentContainerStyle={{ padding: 14, gap: 10 }}
            onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
          >
            {lines.map((l) =>
              l.from === 'system' ? (
                <View key={l.id} style={styles.systemPill}>
                  <Text style={styles.systemText}>{l.text}</Text>
                </View>
              ) : (
                <View key={l.id} style={[styles.bubble, l.from === 'me' ? styles.mine : styles.theirs]}>
                  {l.from === 'agent' ? <Text style={styles.agentName}>{l.name} · Support</Text> : null}
                  <Text style={[styles.bubbleText, l.from === 'me' && { color: COLORS.activePillText }]}>{l.text}</Text>
                </View>
              ),
            )}
            {!chat && suggestions.length > 0 ? (
              <View style={styles.chips}>
                {suggestions.map((s) => (
                  <TouchableOpacity key={s} onPress={() => ask(s)} style={styles.chip}>
                    <Text style={styles.chipText}>{s}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            ) : null}
          </ScrollView>

          {error ? <Text style={styles.error}>{error}</Text> : null}
          {!chat ? (
            <TouchableOpacity onPress={callAgent} disabled={busy} style={styles.agentBtn}>
              <Headset size={15} color={COLORS.goldDark} />
              <Text style={styles.agentBtnText}>Talk to a live agent</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity onPress={endChat} style={{ alignSelf: 'center', paddingTop: 8 }}>
              <Text style={styles.endText}>End live chat</Text>
            </TouchableOpacity>
          )}
          <View style={styles.inputRow}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={chat ? 'Message the agent…' : 'Ask a question…'}
              placeholderTextColor={COLORS.textMuted}
              style={styles.input}
              maxLength={2000}
              onSubmitEditing={() => ask(text)}
              returnKeyType="send"
            />
            <TouchableOpacity onPress={() => ask(text)} disabled={busy} style={styles.sendBtn}>
              {busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Send size={17} color="#FFFFFF" />}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.25)', justifyContent: 'flex-end' },
  sheet: { height: '88%', backgroundColor: COLORS.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: 'hidden', paddingBottom: 10 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.divider },
  avatar: { width: 36, height: 36, borderRadius: 18, backgroundColor: COLORS.goldSoft, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 15, fontWeight: '700', color: COLORS.textPrimary },
  headerSub: { fontSize: 11.5, color: COLORS.textSecondary },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  closeBtn: { padding: 6, borderRadius: 16 },
  body: { flex: 1, backgroundColor: COLORS.bg },
  bubble: { maxWidth: '85%', borderRadius: 18, paddingHorizontal: 13, paddingVertical: 9 },
  mine: { alignSelf: 'flex-end', backgroundColor: COLORS.activePillBg, borderBottomRightRadius: 6 },
  theirs: { alignSelf: 'flex-start', backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.borderLight, borderBottomLeftRadius: 6 },
  bubbleText: { fontSize: 13.5, lineHeight: 19, color: COLORS.textPrimary },
  agentName: { fontSize: 10.5, fontWeight: '700', color: COLORS.goldDark, marginBottom: 2 },
  systemPill: { alignSelf: 'center', backgroundColor: COLORS.neutralSoft, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 },
  systemText: { fontSize: 11, color: COLORS.neutral },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderWidth: 1, borderColor: COLORS.goldBorder, backgroundColor: COLORS.card, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  chipText: { fontSize: 12, color: COLORS.activePillText },
  error: { color: COLORS.rose, fontSize: 12, paddingHorizontal: 16, paddingTop: 6 },
  agentBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginHorizontal: 14, marginTop: 10, paddingVertical: 10, borderRadius: 14, borderWidth: 1, borderColor: COLORS.goldBorder, backgroundColor: COLORS.goldSoft },
  agentBtnText: { fontSize: 14, fontWeight: '700', color: COLORS.goldDark },
  endText: { fontSize: 12, color: COLORS.textSecondary, textDecorationLine: 'underline' },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingTop: 10 },
  input: { flex: 1, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.bg, borderRadius: 999, paddingHorizontal: 16, paddingVertical: Platform.OS === 'ios' ? 11 : 8, fontSize: 14, color: COLORS.textPrimary },
  sendBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: COLORS.gold, alignItems: 'center', justifyContent: 'center' },
});
