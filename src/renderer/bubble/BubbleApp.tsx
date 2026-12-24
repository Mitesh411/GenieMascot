import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, Loader2, Plus, Send, Sparkles, X } from 'lucide-react';
import type {
  AppSettings,
  BubbleOpenPayload,
  ChatMessage,
  ProviderConnectionConfig,
  ProviderId,
} from '@shared/types';
import type { MessageKey } from '@shared/i18n';
import { I18nProvider, useI18n } from '@renderer/shared/i18n';
import { PROVIDER_IDS } from '@shared/providerRegistry';
import { applyThemeClasses, useReducedMotion } from '@renderer/shared/accessibility';
import { useChatStream } from '@renderer/shared/useChatStream';
import { MessageBubble } from '@renderer/dashboard/components/QuickChatTab';

const PROVIDERS = PROVIDER_IDS;

/** N-08: compact chat bubble opened by the global hotkey (and N-09 clipboard quick actions). */
export const BubbleApp: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  useEffect(() => {
    void window.genieAPI.getSettings().then(setSettings);
    return window.genieAPI.onSettingsUpdated(setSettings);
  }, []);
  return (
    <I18nProvider lang={settings?.language ?? 'en'}>
      <Bubble settings={settings} />
    </I18nProvider>
  );
};

const Bubble: React.FC<{ settings: AppSettings | null }> = ({ settings }) => {
  const { t } = useI18n();
  const [configs, setConfigs] = useState<Record<ProviderId, ProviderConnectionConfig> | null>(null);
  const [provider, setProvider] = useState<ProviderId | null>(null);
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quickLabel, setQuickLabel] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const theme = settings?.theme ?? 'dark';
  const isDark = theme !== 'light';
  const reducedMotion = useReducedMotion(settings?.reduceMotion);
  useEffect(() => applyThemeClasses(theme, reducedMotion), [theme, reducedMotion]);

  const loadMessages = useCallback(async (convId: number | null) => {
    setMessages(convId === null ? [] : await window.genieAPI.getConversationMessages(convId));
  }, []);

  const stream = useChatStream((evt) => {
    // Completion of a quick action that main started for us.
    if (evt.result.conversationId) {
      setConversationId(evt.result.conversationId);
      void loadMessages(evt.result.conversationId);
    }
    if (!evt.result.success) setError(evt.result.error ?? t('chat.sendFailed'));
    setSending(false);
    setQuickLabel(null);
    stream.finish();
  });

  const connected = useCallback(
    (cfgs: Record<ProviderId, ProviderConnectionConfig> | null) =>
      PROVIDERS.filter((id) => cfgs?.[id]?.hasApiKey),
    []
  );

  const applyPayload = useCallback(
    async (payload: BubbleOpenPayload | null) => {
      const cfgs = await window.genieAPI.getProviderConfigs();
      setConfigs(cfgs);
      setError(null);
      const available = connected(cfgs);
      const nextProvider = payload?.providerId ?? provider ?? available[0] ?? 'claude';
      setProvider(nextProvider);
      if (payload?.quickAction) {
        setConversationId(payload.conversationId);
        setMessages([]);
        setQuickLabel(t(`quickAction.${payload.quickAction.action}` as MessageKey));
        setSending(true);
        stream.begin(payload.quickAction.requestId);
      } else if (payload?.conversationId) {
        setConversationId(payload.conversationId);
        await loadMessages(payload.conversationId);
      }
      setTimeout(() => inputRef.current?.focus(), 30);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [connected, loadMessages, provider, t]
  );

  useEffect(() => {
    void window.genieAPI.getBubbleState().then((state) => void applyPayload(state));
    return window.genieAPI.onBubbleOpen((payload) => void applyPayload(payload));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, stream.text]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') void window.genieAPI.closeChatBubble();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const send = async () => {
    const prompt = input.trim();
    if (!prompt || sending || !provider) return;
    setError(null);
    setInput('');
    setSending(true);
    setMessages((prev) => [
      ...prev,
      {
        id: -Date.now(),
        providerId: provider,
        role: 'user',
        content: prompt,
        tokensUsed: 0,
        modelName: configs?.[provider]?.model ?? null,
        createdAt: new Date().toISOString(),
      },
    ]);
    const requestId = stream.begin();
    try {
      const res = await window.genieAPI.sendChatMessage(provider, prompt, { conversationId, requestId });
      if (!res.success) setError(res.error ?? t('chat.sendFailed'));
      if (res.conversationId) {
        setConversationId(res.conversationId);
        await loadMessages(res.conversationId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('chat.genericError'));
    } finally {
      stream.finish();
      setSending(false);
    }
  };

  const available = connected(configs);
  const isConnected = provider ? Boolean(configs?.[provider]?.hasApiKey) : false;

  return (
    <div
      className={`h-screen w-screen flex flex-col overflow-hidden border ${
        isDark ? 'bg-[#0b132b] text-slate-100 border-cyan-500/30' : 'bg-white text-slate-900 border-slate-300'
      }`}
    >
      <header className="drag-region h-10 px-3 flex items-center justify-between border-b border-slate-700/40 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles aria-hidden="true" className="w-4 h-4 text-cyan-400 shrink-0" />
          <h1 className="text-xs font-bold truncate">{quickLabel ?? t('bubble.title')}</h1>
        </div>
        <div className="no-drag flex items-center gap-1">
          <label className="sr-only" htmlFor="bubble-provider">
            {t('chat.provider')}
          </label>
          <select
            id="bubble-provider"
            value={provider ?? ''}
            disabled={sending}
            onChange={(e) => {
              setProvider(e.target.value as ProviderId);
              setConversationId(null);
              setMessages([]);
            }}
            className={`text-[11px] rounded-lg border px-1.5 py-0.5 ${
              isDark ? 'bg-slate-950 border-slate-700' : 'bg-white border-slate-300'
            }`}
          >
            {PROVIDERS.map((id) => (
              <option key={id} value={id}>
                {t(`provider.${id}` as MessageKey)}
                {available.includes(id) ? '' : ` (${t('bubble.notConnected')})`}
              </option>
            ))}
          </select>
          <button
            type="button"
            title={t('chat.new')}
            aria-label={t('chat.new')}
            disabled={sending}
            onClick={() => {
              setConversationId(null);
              setMessages([]);
              inputRef.current?.focus();
            }}
            className="p-1 rounded-lg text-slate-400 hover:text-cyan-400 hover:bg-cyan-500/10"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title={t('bubble.openDashboard')}
            aria-label={t('bubble.openDashboard')}
            onClick={() => void window.genieAPI.openDashboard('chat')}
            className="p-1 rounded-lg text-slate-400 hover:text-cyan-400 hover:bg-cyan-500/10"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title={t('bubble.close')}
            aria-label={t('bubble.close')}
            onClick={() => void window.genieAPI.closeChatBubble()}
            className="p-1 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      <div role="log" aria-live="polite" aria-busy={sending} className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {!isConnected && !sending ? (
          <div className="h-full flex flex-col items-center justify-center text-center gap-2 px-4">
            <p className="text-xs">{t('bubble.connectFirst')}</p>
            <button
              type="button"
              onClick={() => void window.genieAPI.openDashboard('connections')}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500 text-slate-950 hover:bg-cyan-400"
            >
              {t('nav.connections')}
            </button>
          </div>
        ) : messages.length === 0 && !stream.active ? (
          <p className="text-xs text-slate-400 text-center mt-10">{t('bubble.empty')}</p>
        ) : (
          <>
            {messages.map((m) => (
              <MessageBubble key={m.id} message={m} isDark={isDark} compact />
            ))}
            {stream.active && (
              <div className="flex justify-start">
                <div
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                    isDark ? 'bg-slate-800/90 border border-slate-700/60' : 'bg-slate-100 border border-slate-200'
                  }`}
                >
                  {stream.text || (
                    <span className="inline-flex items-center gap-1.5 text-slate-400">
                      <Loader2 aria-hidden="true" className="w-3.5 h-3.5 animate-spin" /> {t('chat.thinking')}
                    </span>
                  )}
                </div>
              </div>
            )}
          </>
        )}
        <div ref={bottomRef} />
      </div>

      {error && (
        <div role="alert" className="mx-3 mb-2 rounded-lg px-2.5 py-1.5 text-[11px] bg-rose-500/15 text-rose-300 border border-rose-500/30">
          {error}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
        className="p-2.5 border-t border-slate-700/40 flex items-end gap-2"
      >
        <label htmlFor="bubble-input" className="sr-only">
          {t('chat.inputLabel')}
        </label>
        <textarea
          id="bubble-input"
          ref={inputRef}
          rows={2}
          value={input}
          disabled={!isConnected || sending}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          placeholder={t('bubble.placeholder')}
          className={`flex-1 resize-none rounded-lg border px-2.5 py-1.5 text-xs focus:outline-none focus:border-cyan-400 ${
            isDark ? 'bg-slate-950 border-slate-700' : 'bg-white border-slate-300'
          }`}
        />
        <button
          type="submit"
          aria-label={t('chat.send')}
          disabled={!isConnected || sending || !input.trim()}
          className="p-2 rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 disabled:opacity-40"
        >
          {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
        </button>
      </form>
    </div>
  );
};
