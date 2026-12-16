import { describe, it, expect } from 'vitest';
import { CredentialVault } from '@main/security/CredentialVault';
import { redactSecrets } from '@main/security/Logger';

describe('Security: CredentialVault & Log Redaction', () => {
  it('encrypts and decrypts API keys cleanly without storing plaintext', () => {
    const vault = new CredentialVault();
    const secret = 'sk-ant-api03-very-secret-test-key-987654321';
    const encrypted = vault.encrypt(secret);

    expect(encrypted).not.toBe(secret);
    expect(encrypted).not.toContain('very-secret');
    expect(vault.decrypt(encrypted)).toBe(secret);
    expect(vault.getStatus().available).toBe(true);
  });

  it('masks secrets safely for UI display', () => {
    expect(CredentialVault.maskSecret('sk-ant-api03-abcdefgh1234')).toBe('sk-ant-api••••1234');
    expect(CredentialVault.maskSecret('AIzaSyA1234567890abcdef')).toBe('AIzaS••••cdef');
    expect(CredentialVault.maskSecret(null)).toBeNull();
  });

  it('redacts Anthropic, OpenAI, Gemini, and Bearer secrets from logs', () => {
    const raw =
      'Failed request with sk-ant-api03-SecretToken12345 and AIzaSyD89012345678901234567890 and Bearer eyJhbGciOiJIUzI1NiJ9.payload';
    const clean = redactSecrets(raw);

    expect(clean).not.toContain('SecretToken12345');
    expect(clean).not.toContain('AIzaSyD8901234567890');
    expect(clean).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(clean).toContain('sk-ant-[REDACTED]');
    expect(clean).toContain('AIza[REDACTED]');
    expect(clean).toContain('Bearer [REDACTED]');
  });
});
