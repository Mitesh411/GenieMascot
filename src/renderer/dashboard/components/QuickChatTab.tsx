import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Send,
  Trash2,
  Sparkles,
  Loader2,
  Plug,
  Plus,
  Search,
  Pencil,
  Download,
  Check,
  X,
  MessageSquare,
} from 'lucide-react';
import type {
  ChatMessage,
  ConversationSearchHit,
  ConversationSummary,
  DashboardTab,
  ProviderConnectionConfig,
  ProviderId,
} from '@shared/types';
import type { MessageKey } from '@shared/i18n';
import { useI18n } from '@renderer/shared/i18n';
import { PROVIDER_IDS } from '@shared/providerRegistry';
import { useChatStream } from '@renderer/shared/useChatStream';

interface Props {
  configs: Record<ProviderId, ProviderConnectionConfig> | null;
  isDark: boolean;
  onNavigate: (tab: DashboardTab) => void;
}

const PROVIDERS = PROVIDER_IDS;

/** N-07: multiple conversations per provider, with streaming replies (N-06). */
export const QuickChatTab: React.FC<Props> = ({ configs, isDark, onNavigate }) => {
  const { t, locale } = useI18n();
  const [provider, setProvider] = useState<ProviderId>('claude');
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<ConversationSearchHit[] | null>(null);
  const [renaming, setRenaming] = useState<{ id: number; title: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const stream = useChatStream();

  const providerName = t(`provider.${provider}` as MessageKey);
  const isConnected = configs?.[provider]?.hasApiKey ?? false;
  const active = useMemo(() => conversations.find((c) => c.id === activeId) ?? null, [conversations, activeId]);

  const refreshConversations = useCallback(async (id: ProviderId) => {
    const list = await window.genieAPI.listConversations(id);
    setConversations(list);
    return list;
  }, []);

  const openConversation = useCallback(async (convId: number | null) => {
    setActiveId(convId);
    setError(null);
    setConfirmDelete(null);
    setMessages(convId === null ? [] : await window.genieAPI.getConversationMessages(convId));
  }, []);

  // Provider switch: load its conversations and open the most recent one.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const list = await refreshConversations(provider);
      if (cancelled) return;
      await openConversation(list[0]?.id ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, [provider, refreshConversations, openConversation]);

  // Debounced search across all providers' conversations (decrypted in the main process).
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setHits(null);
      return;
    }
    const timer = setTimeout(() => {
      void window.genieAPI.searchConversations(q).then(setHits);
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [messages, stream.text]);

  const handleNew = async () => {
    stream.finish();
    setQuery('');
    await openConversation(null);
    inputRef.current?.focus();
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const prompt = input.trim();
    if (!prompt || sending) return;
    setError(null);
    setInput('');
    setSending(true);

    // Optimistic local bubble
    const tempUser: ChatMessage = {
      id: -Date.now(),
      providerId: provider,
      role: 'user',
      content: prompt,
      tokensUsed: 0,
      modelName: configs?.[provider]?.model ?? null,
      createdAt: new Date().toISOString(),
      conversationId: activeId,
    };
    setMessages((prev) => [...prev, tempUser]);
    const requestId = stream.begin();

    try {
      const res = await window.genieAPI.sendChatMessage(provider, prompt, {
        conversationId: activeId,
        requestId,
      });
      if (!res.success) setError(res.error ?? t('chat.sendFailed'));
      const convId = res.conversationId ?? activeId;
      await refreshConversations(provider);
      if (convId !== null && convId !== undefined) {
        setActiveId(convId);
        setMessages(await window.genieAPI.getConversationMessages(convId));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('chat.genericError'));
    } finally {
      stream.finish();
      setSending(false);
    }
  };

  const handleRename = async () => {
    if (!renaming) return;
    const title = renaming.title.trim();
    if (title) {
      await window.genieAPI.renameConversation(renaming.id, title);
      await refreshConversations(provider);
    }
    setRenaming(null);
  };

  const handleDelete = async (id: number) => {
    await window.genieAPI.deleteConversation(id);
    setConfirmDelete(null);
    const list = await refreshConversations(provider);
    if (id === activeId) await openConversation(list[0]?.id ?? null);
    if (hits) setHits(hits.filter((h) => h.conversationId !== id));
  };

  const handleExport = async (id: number) => {
    const res = await window.genieAPI.exportConversationMarkdown(id);
    if (res.success && res.filePath) setNotice(t('chat.exported', { path: res.filePath }));
    else if (res.error) setError(res.error);
  };

  const openHit = async (hit: ConversationSearchHit) => {
    if (hit.providerId !== provider) {
      setProvider(hit.providerId);
      // The provider effect opens the latest; then switch to the hit.
      setTimeout(() => void openConversation(hit.conversationId), 50);
    } else {
      await openConversation(hit.conversationId);
    }
  };

  const cardBg = isDark ? 'bg-slate-900/75 border-slate-700/60' : 'bg-white/90 border-slate-200 shadow-sm';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';
  const fieldCls = `rounded-xl border px-3 py-1.5 text-xs focus:outline-none focus:border-cyan-400 ${
    isDark ? 'bg-slate-950 border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-900'
  }`;
  const formatWhen = (iso: string) =>
    new Date(iso).toLocaleString(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  return (
    <div className={`rounded-2xl border flex h-[calc(100vh-145px)] min-h-[440px] overflow-hidden ${cardBg}`}>
      {/* Conversation sidebar */}
      <aside
        aria-label={t('chat.conversations')}
        className={`w-60 shrink-0 border-r flex flex-col ${isDark ? 'border-slate-700/50' : 'border-slate-200'}`}
      >
        <div className="p-3 space-y-2 border-b border-slate-700/35">
          <div role="radiogroup" aria-label={t('chat.provider')} className="flex rounded-xl p-0.5 bg-slate-800/50 border border-slate-700/50">
            {PROVIDERS.map((id) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={provider === id}
                onClick={() => setProvider(id)}
                className={`flex-1 px-2 py-1 rounded-lg text-xs font-semibold transition ${
                  provider === id ? 'bg-cyan-500 text-slate-950' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t(`provider.${id}` as MessageKey)}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void handleNew()}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500/15 text-cyan-400 border border-cyan-500/35 hover:bg-cyan-500/25 transition"
          >
            <Plus aria-hidden="true" className="w-3.5 h-3.5" /> {t('chat.new')}
          </button>
          <label className="relative block">
            <span className="sr-only">{t('chat.search')}</span>
            <Search aria-hidden="true" className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('chat.searchPlaceholder')}
              className={`${fieldCls} w-full pl-8`}
            />
          </label>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {hits !== null ? (
            hits.length === 0 ? (
              <p className={`text-xs px-2 py-3 ${mutedText}`}>{t('chat.noResults')}</p>
            ) : (
              <ul aria-label={t('chat.searchResults')} className="space-y-1">
                {hits.map((hit, i) => (
                  <li key={`${hit.conversationId}-${i}`}>
                    <button
                      type="button"
                      onClick={() => void openHit(hit)}
                      className={`w-full text-left rounded-lg px-2.5 py-2 text-xs transition ${
                        isDark ? 'hover:bg-slate-800/70' : 'hover:bg-slate-100'
                      }`}
                    >
                      <div className="font-semibold truncate">{hit.title}</div>
                      <div className={`text-[10px] ${mutedText}`}>
                        {t(`provider.${hit.providerId}` as MessageKey)} · {formatWhen(hit.matchedAt)}
                      </div>
                      <div className={`text-[11px] mt-0.5 line-clamp-2 ${mutedText}`}>{hit.snippet}</div>
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : conversations.length === 0 ? (
            <p className={`text-xs px-2 py-3 ${mutedText}`}>{t('chat.noConversations')}</p>
          ) : (
            <ul className="space-y-1">
              {conversations.map((c) => {
                const selected = c.id === activeId;
                return (
                  <li key={c.id}>
                    {renaming?.id === c.id ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleRename();
                        }}
                        className="flex items-center gap-1 px-1"
                      >
                        <label className="sr-only" htmlFor={`rename-${c.id}`}>
                          {t('chat.renameLabel')}
                        </label>
                        <input
                          id={`rename-${c.id}`}
                          autoFocus
                          maxLength={80}
                          value={renaming.title}
                          onChange={(e) => setRenaming({ id: c.id, title: e.target.value })}
                          onKeyDown={(e) => e.key === 'Escape' && setRenaming(null)}
                          className={`${fieldCls} flex-1 min-w-0`}
                        />
                        <button type="submit" aria-label={t('common.save')} className="p-1 rounded text-emerald-400 hover:bg-emerald-500/15">
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" aria-label={t('common.cancel')} onClick={() => setRenaming(null)} className="p-1 rounded text-slate-400 hover:bg-slate-500/15">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        aria-current={selected ? 'true' : undefined}
                        onClick={() => void openConversation(c.id)}
                        className={`w-full text-left rounded-lg px-2.5 py-2 text-xs transition ${
                          selected
                            ? 'bg-cyan-500/15 border border-cyan-500/35'
                            : isDark
                              ? 'hover:bg-slate-800/70 border border-transparent'
                              : 'hover:bg-slate-100 border border-transparent'
                        }`}
                      >
                        <div className="font-semibold truncate">{c.title}</div>
                        <div className={`text-[10px] ${mutedText}`}>
                          {t('chat.messageCount', { count: c.messageCount })} · {formatWhen(c.updatedAt)}
                        </div>
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      {/* Conversation pane */}
      <section aria-label={active?.title ?? t('chat.new')} className="flex-1 min-w-0 flex flex-col">
        <div className="px-4 py-3 border-b border-slate-700/35 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles aria-hidden="true" className="w-4 h-4 text-cyan-400 shrink-0" />
            <h2 className="text-sm font-semibold truncate">{active?.title ?? t('chat.title')}</h2>
            <span className={`text-[11px] hidden lg:inline ${mutedText}`}>{t('chat.tokensNote')}</span>
          </div>
          {active && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setRenaming({ id: active.id, title: active.title })}
                title={t('chat.rename')}
                aria-label={t('chat.rename')}
                className="p-1.5 rounded-lg text-slate-400 hover:text-cyan-400 hover:bg-cyan-500/10 transition"
              >
                <Pencil className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => void handleExport(active.id)}
                title={t('chat.export')}
                aria-label={t('chat.export')}
                className="p-1.5 rounded-lg text-slate-400 hover:text-cyan-400 hover:bg-cyan-500/10 transition"
              >
                <Download className="w-4 h-4" />
              </button>
              {confirmDelete === active.id ? (
                <span className="inline-flex items-center gap-1 text-xs">
                  <span>{t('chat.confirmDelete')}</span>
                  <button
                    type="button"
                    onClick={() => void handleDelete(active.id)}
                    className="px-2 py-1 rounded-lg bg-rose-500 text-white font-semibold hover:bg-rose-400"
                  >
                    {t('common.delete')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(null)}
                    className="px-2 py-1 rounded-lg text-slate-400 hover:bg-slate-500/15"
                  >
                    {t('common.cancel')}
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(active.id)}
                  title={t('chat.delete')}
                  aria-label={t('chat.delete')}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Messages Area */}
        <div
          role="log"
          aria-live="polite"
          aria-busy={sending}
          aria-label={t('chat.messages')}
          className="flex-1 overflow-y-auto p-4 space-y-3"
        >
          {!isConnected ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-sm mx-auto space-y-3">
              <div aria-hidden="true" className="w-12 h-12 rounded-2xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center">
                <Plug className="w-6 h-6 text-cyan-400" />
              </div>
              <h3 className="text-sm font-semibold">{t('chat.connectTitle', { provider: providerName })}</h3>
              <p className={`text-xs ${mutedText}`}>{t('chat.connectBody', { provider: providerName })}</p>
              <button
                type="button"
                onClick={() => onNavigate('connections')}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition"
              >
                {t('chat.connectButton', { provider: providerName })}
              </button>
            </div>
          ) : messages.length === 0 && !stream.active ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-sm mx-auto space-y-2">
              <MessageSquare aria-hidden="true" className="w-8 h-8 text-cyan-400/80" />
              <p className="text-sm font-medium">{t('chat.empty')}</p>
              <p className={`text-xs ${mutedText}`}>
                {t('chat.connectedModel')} <strong>{configs?.[provider]?.model}</strong>
              </p>
            </div>
          ) : (
            <>
              {messages.map((m) => (
                <MessageBubble key={m.id} message={m} isDark={isDark} />
              ))}
              {stream.active && (
                <div className="flex justify-start">
                  <div
                    className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                      isDark ? 'bg-slate-800/90 text-slate-100 border border-slate-700/60' : 'bg-slate-100 text-slate-900 border border-slate-200'
                    }`}
                  >
                    {stream.text || (
                      <span className="inline-flex items-center gap-1.5 text-slate-400">
                        <Loader2 aria-hidden="true" className="w-3.5 h-3.5 animate-spin" /> {t('chat.thinking')}
                      </span>
                    )}
                    {stream.text && <span aria-hidden="true" className="inline-block w-1.5 h-3 ml-0.5 bg-cyan-400 animate-pulse align-middle" />}
                  </div>
                </div>
              )}
            </>
          )}
          <div ref={bottomRef} />
        </div>

        {(error || notice) && (
          <div
            role={error ? 'alert' : 'status'}
            className={`mx-4 mb-2 rounded-xl px-3 py-2 text-xs border flex items-start justify-between gap-2 ${
              error ? 'bg-rose-500/15 text-rose-300 border-rose-500/30' : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
            }`}
          >
            <span className="break-all">{error ?? notice}</span>
            <button
              type="button"
              aria-label={t('common.dismiss')}
              onClick={() => {
                setError(null);
                setNotice(null);
              }}
              className="shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Composer */}
        <form onSubmit={handleSend} className="p-3 border-t border-slate-700/35 flex items-end gap-2">
          <label htmlFor="chat-input" className="sr-only">
            {t('chat.inputLabel')}
          </label>
          <textarea
            id="chat-input"
            ref={inputRef}
            rows={1}
            disabled={!isConnected || sending}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder={
              isConnected
                ? t('chat.placeholder', { provider: providerName })
                : t('chat.placeholderDisconnected', { provider: providerName })
            }
            className={`flex-1 resize-none max-h-32 rounded-xl border px-3.5 py-2 text-xs focus:outline-none focus:border-cyan-400 ${
              isDark ? 'bg-slate-950 border-slate-700 text-slate-100' : 'bg-white border-slate-300 text-slate-900'
            }`}
          />
          <button
            type="submit"
            disabled={!isConnected || sending || !input.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 transition"
          >
            {sending ? <Loader2 aria-hidden="true" className="w-3.5 h-3.5 animate-spin" /> : <Send aria-hidden="true" className="w-3.5 h-3.5" />}
            {t('chat.send')}
          </button>
        </form>
      </section>
    </div>
  );
};

export const MessageBubble: React.FC<{ message: ChatMessage; isDark: boolean; compact?: boolean }> = ({
  message: m,
  isDark,
  compact,
}) => {
  const { t, locale } = useI18n();
  return (
    <div className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
      <div
        className={`${compact ? 'max-w-[88%]' : 'max-w-[78%]'} rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words ${
          m.role === 'user'
            ? 'bg-gradient-to-r from-cyan-500 to-blue-600 text-white'
            : isDark
              ? 'bg-slate-800/90 text-slate-100 border border-slate-700/60'
              : 'bg-slate-100 text-slate-900 border border-slate-200'
        }`}
      >
        <span className="sr-only">{m.role === 'user' ? t('chat.you') : t('chat.genie')}: </span>
        {m.content}
        {m.role === 'assistant' && m.tokensUsed > 0 && (
          <div className="mt-1.5 pt-1 border-t border-white/10 text-[10px] opacity-70">
            {t('chat.tokensRecorded', { model: m.modelName ?? '', tokens: m.tokensUsed.toLocaleString(locale) })}
          </div>
        )}
      </div>
    </div>
  );
};
