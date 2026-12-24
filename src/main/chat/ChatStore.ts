import type {
  ChatMessage,
  ConversationOrigin,
  ConversationSearchHit,
  ConversationSummary,
  ProviderId,
} from '@shared/types';
import type { DatabaseService, PruneResult, StoredChatRow, StoredConversationRow } from '@main/database/DatabaseService';
import { CredentialVault, VaultUnavailableError } from '@main/security/CredentialVault';

/**
 * N-07 / N-10: conversations and messages, with optional encryption at rest.
 *
 * When chat encryption is on, message text and conversation titles are sealed with the same
 * OS-backed CredentialVault (Windows DPAPI) used for API keys before they reach SQLite. Only
 * this class ever sees plaintext; renderers receive decrypted copies over IPC, never ciphertext.
 */

export const NEW_CONVERSATION_TITLE = 'New chat';
export const UNREADABLE_PLACEHOLDER = '[Encrypted on another Windows account or device — cannot be decrypted here]';
const TITLE_MAX = 80;
const SEARCH_MAX_HITS = 50;
const SNIPPET_RADIUS = 60;

/** Days kept in usage analytics even when chat retention is shorter (monthly roll-up needs them). */
export const MIN_USAGE_RETENTION_DAYS = 62;
export const NOTIFICATIONS_KEPT = 500;

export function computeRetentionCutoffs(
  retentionDays: number | null,
  now: Date = new Date()
): { chatBeforeIso: string | null; usageBeforeIso: string | null; keepNotifications: number } {
  if (retentionDays === null || !Number.isFinite(retentionDays) || retentionDays <= 0) {
    return { chatBeforeIso: null, usageBeforeIso: null, keepNotifications: NOTIFICATIONS_KEPT };
  }
  const dayMs = 24 * 60 * 60 * 1000;
  const usageDays = Math.max(retentionDays, MIN_USAGE_RETENTION_DAYS);
  return {
    chatBeforeIso: new Date(now.getTime() - retentionDays * dayMs).toISOString(),
    usageBeforeIso: new Date(now.getTime() - usageDays * dayMs).toISOString(),
    keepNotifications: NOTIFICATIONS_KEPT,
  };
}

/** Title from the first prompt: first line, collapsed whitespace, at most 80 characters. */
export function deriveConversationTitle(prompt: string): string {
  const firstLine = prompt.trim().split(/\r?\n/)[0] ?? '';
  const collapsed = firstLine.replace(/\s+/g, ' ').trim();
  if (!collapsed) return NEW_CONVERSATION_TITLE;
  return collapsed.length > TITLE_MAX ? `${collapsed.slice(0, TITLE_MAX - 1)}…` : collapsed;
}

function snippetAround(text: string, index: number, length: number): string {
  const start = Math.max(0, index - SNIPPET_RADIUS);
  const end = Math.min(text.length, index + length + SNIPPET_RADIUS);
  const body = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${body}${end < text.length ? '…' : ''}`;
}

export class ChatStore {
  constructor(
    private db: DatabaseService,
    private vault: CredentialVault,
    private isEncryptionEnabled: () => boolean = () => false
  ) {}

  private seal(text: string): { value: string; encrypted: boolean } {
    if (!this.isEncryptionEnabled()) return { value: text, encrypted: false };
    return { value: this.vault.encrypt(text), encrypted: true };
  }

  private open(value: string, encrypted: boolean): string {
    if (!encrypted) return value;
    return this.vault.decrypt(value) ?? UNREADABLE_PLACEHOLDER;
  }

  private toSummary(row: StoredConversationRow): ConversationSummary {
    return {
      id: row.id,
      providerId: row.providerId,
      title: this.open(row.title, row.titleEncrypted),
      origin: row.origin,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      messageCount: row.messageCount,
    };
  }

  private toMessage(row: StoredChatRow): ChatMessage {
    return {
      id: row.id,
      providerId: row.providerId,
      conversationId: row.conversationId,
      role: row.role,
      content: this.open(row.content, row.encrypted),
      tokensUsed: row.tokensUsed,
      modelName: row.modelName,
      createdAt: row.createdAt,
    };
  }

  public listConversations(providerId: ProviderId): ConversationSummary[] {
    return this.db.listConversations(providerId).map((r) => this.toSummary(r));
  }

  public getConversation(id: number): ConversationSummary | null {
    const row = this.db.getConversation(id);
    return row ? this.toSummary(row) : null;
  }

  public createConversation(
    providerId: ProviderId,
    title: string = NEW_CONVERSATION_TITLE,
    origin: ConversationOrigin = 'chat'
  ): ConversationSummary {
    const sealed = this.seal(title.slice(0, TITLE_MAX));
    const row = this.db.createConversation({
      providerId,
      title: sealed.value,
      titleEncrypted: sealed.encrypted,
      origin,
      createdAt: new Date().toISOString(),
    });
    return this.toSummary(row);
  }

  /**
   * Returns the conversation to write to: the given one if it exists and belongs to the
   * provider, otherwise a new conversation.
   */
  public resolveConversation(
    providerId: ProviderId,
    conversationId?: number | null,
    origin: ConversationOrigin = 'chat',
    title?: string
  ): ConversationSummary {
    if (conversationId) {
      const existing = this.db.getConversation(conversationId);
      if (existing && existing.providerId === providerId) return this.toSummary(existing);
    }
    return this.createConversation(providerId, title ?? NEW_CONVERSATION_TITLE, origin);
  }

  public renameConversation(id: number, title: string): ConversationSummary | null {
    const clean = title.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX);
    if (!clean || !this.db.getConversation(id)) return null;
    const sealed = this.seal(clean);
    this.db.updateConversationTitle(id, sealed.value, sealed.encrypted);
    return this.getConversation(id);
  }

  /** Names an untitled conversation after its first prompt. */
  public autoTitle(id: number, firstPrompt: string): void {
    const conv = this.getConversation(id);
    if (!conv || conv.title !== NEW_CONVERSATION_TITLE) return;
    this.renameConversation(id, deriveConversationTitle(firstPrompt));
  }

  public deleteConversation(id: number): boolean {
    if (!this.db.getConversation(id)) return false;
    this.db.deleteConversation(id);
    return true;
  }

  public getMessages(conversationId: number, limit = 60): ChatMessage[] {
    return this.db.getConversationChatRows(conversationId, limit).map((r) => this.toMessage(r));
  }

  public appendMessage(
    conversationId: number,
    msg: Omit<ChatMessage, 'id' | 'conversationId'>
  ): ChatMessage {
    const sealed = this.seal(msg.content);
    const stored = this.db.insertChatMessage({
      ...msg,
      content: sealed.value,
      encrypted: sealed.encrypted,
      conversationId,
    });
    return { ...stored, content: msg.content };
  }

  /** Case-insensitive search over titles and message text (decrypted in memory). */
  public search(query: string, providerId?: ProviderId): ConversationSearchHit[] {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    const conversations = new Map(
      this.db.listConversations(providerId).map((r) => [r.id, this.toSummary(r)] as const)
    );
    const hits = new Map<number, ConversationSearchHit>();

    for (const conv of conversations.values()) {
      const idx = conv.title.toLowerCase().indexOf(needle);
      if (idx >= 0) {
        hits.set(conv.id, {
          conversationId: conv.id,
          providerId: conv.providerId,
          title: conv.title,
          snippet: conv.title,
          matchedAt: conv.updatedAt,
        });
      }
    }
    // Newest messages first, so each conversation shows its most recent match.
    const rows = this.db.getAllChatRows(providerId).reverse();
    for (const row of rows) {
      if (row.conversationId === null || hits.has(row.conversationId)) continue;
      const conv = conversations.get(row.conversationId);
      if (!conv) continue;
      const text = this.open(row.content, row.encrypted);
      const idx = text.toLowerCase().indexOf(needle);
      if (idx < 0) continue;
      hits.set(conv.id, {
        conversationId: conv.id,
        providerId: conv.providerId,
        title: conv.title,
        snippet: snippetAround(text, idx, needle.length),
        matchedAt: row.createdAt,
      });
      if (hits.size >= SEARCH_MAX_HITS) break;
    }
    return Array.from(hits.values())
      .sort((a, b) => b.matchedAt.localeCompare(a.matchedAt))
      .slice(0, SEARCH_MAX_HITS);
  }

  /** Markdown export of a whole conversation (all messages, oldest first). */
  public exportMarkdown(conversationId: number, providerLabel: string, now: Date = new Date()): string | null {
    const conv = this.getConversation(conversationId);
    if (!conv) return null;
    const messages = this.getMessages(conversationId, 100_000);
    const lines: string[] = [
      `# ${conv.title}`,
      '',
      `_${providerLabel} · ${messages.length} messages · exported ${now.toISOString().slice(0, 16).replace('T', ' ')} UTC from AI Genie Mascot_`,
      '',
    ];
    for (const m of messages) {
      const who = m.role === 'user' ? '**You**' : `**Genie${m.modelName ? ` (${m.modelName})` : ''}**`;
      lines.push(`${who} · ${m.createdAt.slice(0, 16).replace('T', ' ')} UTC`, '', m.content, '', '---', '');
    }
    return lines.join('\n');
  }

  /**
   * Turns encryption at rest on or off for all existing messages and titles. Fails closed:
   * enabling is refused when the OS vault is unavailable. Rows that cannot be decrypted
   * (sealed under another Windows account) are left untouched.
   */
  public setEncryption(enabled: boolean): { converted: number; unreadable: number } {
    if (enabled && !this.vault.isAvailable()) throw new VaultUnavailableError();
    let converted = 0;
    let unreadable = 0;

    for (const row of this.db.getAllChatRows()) {
      if (row.encrypted === enabled) continue;
      if (enabled) {
        this.db.updateChatMessageContent(row.id, this.vault.encrypt(row.content), true);
        converted++;
      } else {
        const plain = this.vault.decrypt(row.content);
        if (plain === null) {
          unreadable++;
          continue;
        }
        this.db.updateChatMessageContent(row.id, plain, false);
        converted++;
      }
    }
    for (const conv of this.db.listConversations()) {
      if (conv.titleEncrypted === enabled) continue;
      if (enabled) {
        this.db.updateConversationTitle(conv.id, this.vault.encrypt(conv.title), true);
      } else {
        const plain = this.vault.decrypt(conv.title);
        if (plain === null) {
          unreadable++;
          continue;
        }
        this.db.updateConversationTitle(conv.id, plain, false);
      }
    }
    // Rewrite the file so no pre-conversion bytes survive in free pages, and drop the
    // pre-migration backups, which hold an older plaintext copy of the history.
    this.db.vacuum();
    if (enabled) this.db.removeMigrationBackups();
    return { converted, unreadable };
  }

  public prune(retentionDays: number | null, now: Date = new Date()): PruneResult {
    return this.db.pruneHistory(computeRetentionCutoffs(retentionDays, now));
  }
}
