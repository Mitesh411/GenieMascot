import React, { useEffect, useRef, useState } from 'react';
import { Send, Trash2, Sparkles, Loader2, Plug } from 'lucide-react';
import type { ChatMessage, DashboardTab, ProviderConnectionConfig, ProviderId } from '@shared/types';

interface Props {
  configs: Record<ProviderId, ProviderConnectionConfig> | null;
  isDark: boolean;
  onNavigate: (tab: DashboardTab) => void;
}

export const QuickChatTab: React.FC<Props> = ({ configs, isDark, onNavigate }) => {
  const [provider, setProvider] = useState<ProviderId>('claude');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const isConnected = configs?.[provider]?.hasApiKey ?? false;

  const loadHistory = async (id: ProviderId) => {
    const list = await window.genieAPI.getChatHistory(id);
    setMessages(list);
  };

  useEffect(() => {
    void loadHistory(provider);
    setError(null);
  }, [provider]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const prompt = input.trim();
    if (!prompt || sending) return;
    setError(null);
    setInput('');
    setSending(true);

    // Optimistic local bubble
    const tempUser: ChatMessage = {
      id: Date.now(),
      providerId: provider,
      role: 'user',
      content: prompt,
      tokensUsed: 0,
      modelName: configs?.[provider]?.model ?? null,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, tempUser]);

    try {
      const res = await window.genieAPI.sendChatMessage(provider, prompt);
      if (!res.success) {
        setError(res.error ?? 'Unable to send message.');
      }
      await loadHistory(provider);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chat error.');
    } finally {
      setSending(false);
    }
  };

  const handleClear = async () => {
    await window.genieAPI.clearChatHistory(provider);
    setMessages([]);
  };

  const cardBg = isDark
    ? 'bg-slate-900/75 border-slate-700/60'
    : 'bg-white/90 border-slate-200 shadow-sm';
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';

  return (
    <div className={`rounded-2xl border flex flex-col h-[calc(100vh-145px)] min-h-[440px] ${cardBg}`}>
      {/* Chat Header */}
      <div className="px-4 py-3 border-b border-slate-700/35 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-cyan-400" />
          <span className="text-sm font-semibold">Quick AI Chat with Genie</span>
          <span className={`text-[11px] ${mutedText}`}>
            (Tokens automatically recorded into your usage analytics)
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex rounded-xl p-0.5 bg-slate-800/50 border border-slate-700/50">
            {(['claude', 'gemini', 'codex'] as ProviderId[]).map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setProvider(id)}
                className={`px-2.5 py-1 rounded-lg text-xs font-semibold capitalize transition ${
                  provider === id
                    ? 'bg-cyan-500 text-slate-950'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {id}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={handleClear}
            title="Clear chat history"
            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-3">
        {!isConnected ? (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-sm mx-auto space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center">
              <Plug className="w-6 h-6 text-cyan-400" />
            </div>
            <h4 className="text-sm font-semibold capitalize">
              Connect {provider} to Start Chatting
            </h4>
            <p className={`text-xs ${mutedText}`}>
              Add your official {provider} API key in AI Connections. Every response will animate your desktop Genie and track real token usage locally.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('connections')}
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition"
            >
              Configure {provider} Connection
            </button>
          </div>
        ) : messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-sm mx-auto space-y-2">
            <Sparkles className="w-8 h-8 text-cyan-400/80" />
            <p className="text-sm font-medium">Ask your Genie anything!</p>
            <p className={`text-xs ${mutedText}`}>
              Connected model: <strong>{configs?.[provider]?.model}</strong>
            </p>
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[78%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                  m.role === 'user'
                    ? 'bg-gradient-to-r from-cyan-500 to-blue-600 text-white'
                    : isDark
                      ? 'bg-slate-800/90 text-slate-100 border border-slate-700/60'
                      : 'bg-slate-100 text-slate-900 border border-slate-200'
                }`}
              >
                {m.content}
                {m.role === 'assistant' && m.tokensUsed > 0 && (
                  <div className="mt-1.5 pt-1 border-t border-white/10 text-[10px] opacity-70">
                    {m.modelName} · {m.tokensUsed.toLocaleString()} tokens recorded
                  </div>
                )}
              </div>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {error && (
        <div className="mx-4 mb-2 rounded-xl px-3 py-2 text-xs bg-rose-500/15 text-rose-300 border border-rose-500/30">
          {error}
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={handleSend}
        className="p-3 border-t border-slate-700/35 flex items-center gap-2"
      >
        <input
          type="text"
          disabled={!isConnected || sending}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            isConnected
              ? `Ask ${provider} anything...`
              : `Connect ${provider} in AI Connections first`
          }
          className={`flex-1 rounded-xl border px-3.5 py-2 text-xs focus:outline-none focus:border-cyan-400 ${
            isDark
              ? 'bg-slate-950 border-slate-700 text-slate-100'
              : 'bg-white border-slate-300 text-slate-900'
          }`}
        />
        <button
          type="submit"
          disabled={!isConnected || sending || !input.trim()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 transition"
        >
          {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
          Send
        </button>
      </form>
    </div>
  );
};
