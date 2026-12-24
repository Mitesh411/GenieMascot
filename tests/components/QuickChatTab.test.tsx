// @vitest-environment jsdom
import React from 'react';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QuickChatTab } from '@renderer/dashboard/components/QuickChatTab';
import type { ChatMessage, ConversationSummary } from '@shared/types';
import { installGenieApi, makeConfigs, renderWithI18n, type GenieApiMock } from './genieApiMock';

/** N-17: QuickChatTab (conversations, streaming, search, rename, delete, export). */
const conv = (id: number, title: string, over: Partial<ConversationSummary> = {}): ConversationSummary => ({
  id,
  providerId: 'claude',
  title,
  origin: 'chat',
  createdAt: '2026-12-20T10:00:00.000Z',
  updatedAt: '2026-12-20T10:00:00.000Z',
  messageCount: 2,
  ...over,
});
const msg = (id: number, role: 'user' | 'assistant', content: string, conversationId = 1): ChatMessage => ({
  id,
  providerId: 'claude',
  conversationId,
  role,
  content,
  tokensUsed: 0,
  modelName: role === 'assistant' ? 'claude-sonnet-4-5' : null,
  createdAt: '2026-12-20T10:00:00.000Z',
});

describe('QuickChatTab', () => {
  let api: GenieApiMock;
  let conversations: ConversationSummary[];
  let messages: Record<number, ChatMessage[]>;
  const configs = makeConfigs({ claude: { hasApiKey: true, status: 'connected' } });

  beforeEach(() => {
    Element.prototype.scrollIntoView = () => undefined;
    conversations = [conv(1, 'Trip planning'), conv(2, 'Recipes')];
    messages = { 1: [msg(1, 'user', 'Where to go?'), msg(2, 'assistant', 'Try Lisbon.')], 2: [] };
    api = installGenieApi({
      listConversations: async () => conversations,
      getConversationMessages: async (id: number) => messages[id] ?? [],
      searchConversations: async () => [
        { conversationId: 2, providerId: 'claude', title: 'Recipes', snippet: '…sourdough starter…', matchedAt: '2026-12-21T00:00:00.000Z' },
      ],
      renameConversation: async (id: number, title: string) => {
        conversations = conversations.map((c) => (c.id === id ? { ...c, title } : c));
        return conversations.find((c) => c.id === id);
      },
      deleteConversation: async (id: number) => {
        conversations = conversations.filter((c) => c.id !== id);
        return true;
      },
      exportConversationMarkdown: async () => ({ success: true, filePath: 'C:\\Users\\me\\Trip planning.md' }),
    });
  });
  afterEach(cleanup);

  it('opens the most recent conversation of the selected provider', async () => {
    renderWithI18n(<QuickChatTab configs={configs} isDark onNavigate={() => undefined} />);
    const log = await screen.findByRole('log');
    await waitFor(() => expect(within(log).getByText('Try Lisbon.')).toBeInTheDocument());
    expect(api.listConversations).toHaveBeenCalledWith('claude');
    expect(api.getConversationMessages).toHaveBeenCalledWith(1);
    expect(screen.getByText('Recipes')).toBeInTheDocument();
  });

  it('streams the reply into the open conversation and sends its id with a request id', async () => {
    const user = userEvent.setup();
    let resolveSend: (v: unknown) => void = () => undefined;
    api.sendChatMessage.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSend = resolve;
        })
    );
    renderWithI18n(<QuickChatTab configs={configs} isDark onNavigate={() => undefined} />);
    await screen.findByText('Try Lisbon.');

    await user.type(screen.getByLabelText('Message'), 'And in winter?{Enter}');
    await waitFor(() => expect(api.sendChatMessage).toHaveBeenCalledTimes(1));
    const [provider, prompt, options] = api.sendChatMessage.mock.calls[0];
    expect(provider).toBe('claude');
    expect(prompt).toBe('And in winter?');
    expect(options.conversationId).toBe(1);
    expect(options.requestId).toMatch(/^[A-Za-z0-9_-]{1,64}$/);

    // Deltas for this request appear live; deltas for another request are ignored.
    act(() => {
      api.emit('onChatDelta', { requestId: options.requestId, delta: 'Winter in ' });
      api.emit('onChatDelta', { requestId: 'someone-else', delta: 'IGNORED' });
      api.emit('onChatDelta', { requestId: options.requestId, delta: 'Seville is mild.' });
    });
    expect(await screen.findByText('Winter in Seville is mild.')).toBeInTheDocument();
    expect(screen.queryByText(/IGNORED/)).toBeNull();

    messages[1] = [...messages[1], msg(3, 'user', 'And in winter?'), msg(4, 'assistant', 'Winter in Seville is mild.')];
    await act(async () => {
      resolveSend({ success: true, conversationId: 1, streamed: true });
    });
    await waitFor(() => expect(api.getConversationMessages).toHaveBeenLastCalledWith(1));
  });

  it('searches across conversations after a short debounce and opens a hit', async () => {
    const user = userEvent.setup();
    renderWithI18n(<QuickChatTab configs={configs} isDark onNavigate={() => undefined} />);
    await screen.findByText('Try Lisbon.');
    await user.type(screen.getByLabelText('Search conversations'), 'sourdough');
    const results = await screen.findByRole('list', { name: 'Search results' }, { timeout: 2000 });
    expect(api.searchConversations).toHaveBeenCalledWith('sourdough');
    await user.click(within(results).getByText(/sourdough starter/));
    await waitFor(() => expect(api.getConversationMessages).toHaveBeenLastCalledWith(2));
  });

  it('renames, exports and deletes (with confirmation) the open conversation', async () => {
    const user = userEvent.setup();
    renderWithI18n(<QuickChatTab configs={configs} isDark onNavigate={() => undefined} />);
    await screen.findByText('Try Lisbon.');

    await user.click(screen.getByRole('button', { name: 'Rename conversation' }));
    const titleInput = screen.getByLabelText('Conversation title');
    await user.clear(titleInput);
    await user.type(titleInput, 'Portugal trip{Enter}');
    await waitFor(() => expect(api.renameConversation).toHaveBeenCalledWith(1, 'Portugal trip'));

    await user.click(screen.getByRole('button', { name: 'Export as Markdown' }));
    expect(await screen.findByText(/Saved to C:\\Users\\me\\Trip planning\.md/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete conversation' }));
    expect(api.deleteConversation).not.toHaveBeenCalled();
    expect(screen.getByText('Delete this conversation?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(api.deleteConversation).toHaveBeenCalledWith(1));
    await waitFor(() => expect(api.getConversationMessages).toHaveBeenLastCalledWith(2));
  });

  it('asks to connect the provider instead of offering a send box when no key is stored', async () => {
    const user = userEvent.setup();
    const navigated: string[] = [];
    conversations = [];
    renderWithI18n(<QuickChatTab configs={makeConfigs()} isDark onNavigate={(t) => navigated.push(t)} />);
    await user.click(await screen.findByRole('button', { name: 'Configure Claude Connection' }));
    expect(navigated).toEqual(['connections']);
  });
});
