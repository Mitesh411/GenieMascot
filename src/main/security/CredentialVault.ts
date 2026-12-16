import crypto from 'crypto';
import os from 'os';

export interface SafeStorageBackend {
  isEncryptionAvailable(): boolean;
  encryptString(plainText: string): Buffer;
  decryptString(encrypted: Buffer): string;
  mechanismName: string;
}

/**
 * Fallback authenticated encryption (AES-256-GCM) used only in headless test environments
 * where Electron's safeStorage (Windows DPAPI) is unavailable.
 */
function createFallbackAesBackend(saltSeed?: string): SafeStorageBackend {
  const seed =
    saltSeed ??
    `${os.hostname()}::${os.userInfo().username}::ai-genie-mascot-local-vault-v1`;
  const key = crypto.scryptSync(seed, 'ai-genie-mascot-salt-2026', 32);

  return {
    mechanismName: 'AES-256-GCM (Local Key Derived)',
    isEncryptionAvailable: () => true,
    encryptString: (plainText: string): Buffer => {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      const encrypted = Buffer.concat([
        cipher.update(plainText, 'utf8'),
        cipher.final(),
      ]);
      const tag = cipher.getAuthTag();
      return Buffer.concat([Buffer.from('GCM1'), iv, tag, encrypted]);
    },
    decryptString: (payload: Buffer): string => {
      const prefix = payload.subarray(0, 4).toString('utf8');
      if (prefix !== 'GCM1') {
        throw new Error('Invalid encrypted payload header');
      }
      const iv = payload.subarray(4, 16);
      const tag = payload.subarray(16, 32);
      const ciphertext = payload.subarray(32);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    },
  };
}

export class CredentialVault {
  private backend: SafeStorageBackend;

  constructor(customBackend?: SafeStorageBackend) {
    if (customBackend) {
      this.backend = customBackend;
    } else {
      this.backend = this.resolveElectronSafeStorage() ?? createFallbackAesBackend();
    }
  }

  private resolveElectronSafeStorage(): SafeStorageBackend | null {
    try {
      // Dynamic require so this module can be tested in plain Node/Vitest without Electron
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const electron = require('electron') as {
        safeStorage?: {
          isEncryptionAvailable: () => boolean;
          encryptString: (plain: string) => Buffer;
          decryptString: (buf: Buffer) => string;
        };
      };
      if (electron?.safeStorage && electron.safeStorage.isEncryptionAvailable()) {
        const ss = electron.safeStorage;
        return {
          mechanismName:
            process.platform === 'win32'
              ? 'Windows DPAPI (OS Credential Protection)'
              : 'OS Keychain (Electron safeStorage)',
          isEncryptionAvailable: () => ss.isEncryptionAvailable(),
          encryptString: (plain: string) =>
            Buffer.concat([Buffer.from('DPAP'), ss.encryptString(plain)]),
          decryptString: (buf: Buffer) => {
            const prefix = buf.subarray(0, 4).toString('utf8');
            if (prefix === 'DPAP') {
              return ss.decryptString(buf.subarray(4));
            }
            return ss.decryptString(buf);
          },
        };
      }
    } catch {
      // Not running inside Electron main process
    }
    return null;
  }

  public getStatus(): { available: boolean; mechanism: string } {
    return {
      available: this.backend.isEncryptionAvailable(),
      mechanism: this.backend.mechanismName,
    };
  }

  public encrypt(secret: string): string {
    if (!secret) return '';
    const buf = this.backend.encryptString(secret);
    return buf.toString('base64');
  }

  public decrypt(encoded: string | null | undefined): string | null {
    if (!encoded) return null;
    try {
      const buf = Buffer.from(encoded, 'base64');
      return this.backend.decryptString(buf);
    } catch {
      return null;
    }
  }

  public static maskSecret(secret: string | null | undefined): string | null {
    if (!secret || secret.length < 8) return secret ? '••••' : null;
    const prefixLen = secret.startsWith('sk-ant-')
      ? 10
      : secret.startsWith('sk-proj-')
        ? 11
        : Math.min(6, Math.floor(secret.length / 4));
    const suffix = secret.slice(-4);
    return `${secret.slice(0, prefixLen)}••••${suffix}`;
  }
}
