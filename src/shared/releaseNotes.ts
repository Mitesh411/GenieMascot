export interface RawReleaseNoteEntry {
  version?: string | null;
  note?: string | null;
}

export const BUILT_IN_RELEASE_NOTES: Record<string, string[]> = {
  '1.0.0': [
    'Floating 3D-style AI Genie mascot with 4 magical themes, 13 animations, and radial quick menu.',
    'Official multi-provider tracking for Anthropic Claude, Google Gemini, and OpenAI Codex with honest provenance badges.',
    'Windows Authenticode signing support (Azure Trusted Signing & EV certificates) and signed auto-update channels (Stable & Beta).',
    'Hardened production Content-Security-Policy, debounced async SQLite persistence, and multi-monitor positioning.',
  ],
};

function stripHtml(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:li|p|div|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

/**
 * Normalizes electron-updater release notes (markdown, HTML, string, or ReleaseNoteInfo[])
 * into clean plain-text bullet strings for the Genie "What's new" panel.
 */
export function normalizeReleaseNotes(
  raw: string | Array<RawReleaseNoteEntry> | null | undefined
): string[] {
  if (!raw) return [];

  const combined =
    typeof raw === 'string'
      ? raw
      : raw
          .map((entry) => {
            const note = entry?.note ? String(entry.note) : '';
            if (!note.trim()) return '';
            return entry.version ? `v${entry.version}: ${note}` : note;
          })
          .filter(Boolean)
          .join('\n');

  return stripHtml(combined)
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*[-*•]\s*/, '').replace(/^#+\s*/, '').trim())
    .filter((line) => line.length > 0)
    .slice(0, 12);
}

export function getBuiltInReleaseNotes(version: string): string[] {
  return (
    BUILT_IN_RELEASE_NOTES[version] ?? [
      `Upgraded to AI Genie Mascot v${version} with the latest security and reliability improvements.`,
    ]
  );
}
