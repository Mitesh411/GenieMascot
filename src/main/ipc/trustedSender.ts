import path from 'path';
import { fileURLToPath } from 'url';

/**
 * SEC-04: IPC sender verification.
 *
 * Every privileged IPC handler must only answer the app's own renderer pages:
 * - packaged builds: `file://…/dist/mascot.html` or `file://…/dist/dashboard.html`
 * - development: the Vite dev server origin (default http://localhost:5173)
 *
 * Kept free of Electron imports so it can be unit-tested in plain Node.
 */

export const RENDERER_PAGES = ['mascot.html', 'dashboard.html', 'bubble.html'] as const;

export interface TrustedSenderOptions {
  isPackaged: boolean;
  /** Absolute path of the folder holding the built renderer HTML (dist/). */
  rendererDir: string;
  /** Dev server base URL; only honoured when not packaged. */
  devServerUrl?: string;
  platform?: NodeJS.Platform;
}

const DEFAULT_DEV_SERVER_URL = 'http://localhost:5173';

function normalizeFsPath(p: string, platform: NodeJS.Platform): string {
  const resolved = path.resolve(p);
  return platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function isTrustedSenderUrl(
  rawUrl: string | null | undefined,
  options: TrustedSenderOptions
): boolean {
  if (!rawUrl) return false;

  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return false;
  }

  const platform = options.platform ?? process.platform;

  if (url.protocol === 'file:') {
    // file:// with a host (e.g. a UNC share) is never our own bundle
    if (url.host) return false;
    let filePath: string;
    try {
      filePath = fileURLToPath(url);
    } catch {
      return false;
    }
    const pageName = path.basename(filePath).toLowerCase();
    if (!RENDERER_PAGES.includes(pageName as (typeof RENDERER_PAGES)[number])) {
      return false;
    }
    const expectedDir = normalizeFsPath(options.rendererDir, platform);
    const actualDir = normalizeFsPath(path.dirname(filePath), platform);
    return actualDir === expectedDir;
  }

  if (options.isPackaged) {
    // Packaged builds only ever load renderer pages from disk.
    return false;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return false;
  }

  let devOrigin: string;
  try {
    devOrigin = new URL(options.devServerUrl || DEFAULT_DEV_SERVER_URL).origin;
  } catch {
    return false;
  }
  return url.origin === devOrigin;
}

export class UntrustedSenderError extends Error {
  constructor(channel: string) {
    super(`Rejected IPC call on "${channel}" from an untrusted sender.`);
    this.name = 'UntrustedSenderError';
  }
}
