import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { validateSignatureResult } from '../scripts/verify-signature.mjs';

const require = createRequire(import.meta.url);
const {
  DEFAULT_AZURE_TIMESTAMP_URL,
  DEFAULT_SIGNTOOL_TIMESTAMP_URL,
  detectSigningMode,
  resolveElectronBuilderConfig,
} = require('../scripts/signing-config.cjs');

const rootDir = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));

describe('R-07 / SEC-06: Windows Authenticode Signing & Resource Editing', () => {
  it('enables signAndEditExecutable and verifyUpdateCodeSignature in package.json', () => {
    expect(pkg.build.win.signAndEditExecutable).toBe(true);
    expect(pkg.build.win.verifyUpdateCodeSignature).toBe(true);
    expect(pkg.scripts['package:win:signed']).toContain('run-signed-package.mjs');
    expect(pkg.scripts['verify:signature']).toContain('verify-signature.mjs');
  });

  it('resolves Azure Trusted Signing when all required AZURE_SIGNING_* vars are set', () => {
    const resolved = resolveElectronBuilderConfig(pkg.build, {
      AZURE_SIGNING_ENDPOINT: 'https://eus.codesigning.azure.net/',
      AZURE_SIGNING_ACCOUNT_NAME: 'genie-signing',
      AZURE_SIGNING_CERT_PROFILE_NAME: 'genie-public-trust',
      AZURE_SIGNING_PUBLISHER_NAME: 'AI Genie Desktop Inc.',
    });

    expect(resolved.forceCodeSigning).toBe(true);
    expect(resolved.win.signAndEditExecutable).toBe(true);
    expect(resolved.win.signExecutable).toBe(true);
    expect(resolved.win.signtoolOptions).toBeUndefined();
    expect(resolved.win.azureSignOptions).toEqual({
      endpoint: 'https://eus.codesigning.azure.net/',
      codeSigningAccountName: 'genie-signing',
      certificateProfileName: 'genie-public-trust',
      publisherName: 'AI Genie Desktop Inc.',
      fileDigest: 'SHA256',
      timestampRfc3161: DEFAULT_AZURE_TIMESTAMP_URL,
      timestampDigest: 'SHA256',
    });
  });

  it('fails closed when Azure Trusted Signing config is partially set', () => {
    expect(() =>
      detectSigningMode({
        AZURE_SIGNING_ENDPOINT: 'https://eus.codesigning.azure.net/',
        AZURE_SIGNING_ACCOUNT_NAME: 'genie-signing',
      })
    ).toThrow(/Incomplete Azure Trusted Signing configuration/);
  });

  it('resolves EV/PFX signtoolOptions with SHA-256 and RFC 3161 timestamping', () => {
    const resolved = resolveElectronBuilderConfig(pkg.build, {
      WIN_CSC_LINK: 'base64-pfx-data',
      WIN_CSC_KEY_PASSWORD: 'secret',
      WIN_CERT_PUBLISHER_NAME: 'AI Genie Desktop Inc.',
    });

    expect(resolved.forceCodeSigning).toBe(true);
    expect(resolved.win.signAndEditExecutable).toBe(true);
    expect(resolved.win.signExecutable).toBe(true);
    expect(resolved.win.azureSignOptions).toBeUndefined();
    expect(resolved.win.signtoolOptions).toEqual({
      signingHashAlgorithms: ['sha256'],
      rfc3161TimeStampServer: DEFAULT_SIGNTOOL_TIMESTAMP_URL,
      timeStampServer: DEFAULT_SIGNTOOL_TIMESTAMP_URL,
      publisherName: ['AI Genie Desktop Inc.'],
    });
  });

  it('supports hardware EV token selection via WIN_CERT_SHA1', () => {
    const resolved = resolveElectronBuilderConfig(pkg.build, {
      WIN_CERT_SHA1: '0123456789ABCDEF0123456789ABCDEF01234567',
    });

    expect(resolved.forceCodeSigning).toBe(true);
    expect(resolved.win.signtoolOptions.certificateSha1).toBe(
      '0123456789ABCDEF0123456789ABCDEF01234567'
    );
  });

  it('fails closed when REQUIRE_CODE_SIGNING=true and no credentials are provided', () => {
    expect(() =>
      resolveElectronBuilderConfig(pkg.build, { REQUIRE_CODE_SIGNING: 'true' })
    ).toThrow(/REQUIRE_CODE_SIGNING is enabled/);
  });

  it('keeps signAndEditExecutable=true (resedit icon/metadata) while skipping signing on unsigned local dev builds', () => {
    const resolved = resolveElectronBuilderConfig(pkg.build, {});
    expect(resolved.forceCodeSigning).toBe(false);
    expect(resolved.win.signAndEditExecutable).toBe(true);
    expect(resolved.win.signExecutable).toBe(false);
    expect(resolved.win.azureSignOptions).toBeUndefined();
    expect(resolved.win.signtoolOptions).toBeUndefined();
  });

  it('validates Authenticode signature inspection results strictly', () => {
    const validRes = validateSignatureResult(
      'AI-Genie-Mascot-1.0.0-Setup.exe',
      {
        Status: 'Valid',
        StatusMessage: 'Signature verified.',
        SignerSubject: 'CN=AI Genie Desktop Inc., O=AI Genie Desktop Inc., C=US',
        TimeStamperSubject: 'CN=Microsoft Identity Verification Root Certificate Authority 2020',
        HashAlgorithm: 'sha256RSA',
      },
      'AI Genie Desktop Inc.'
    );
    expect(validRes.valid).toBe(true);

    const unsignedRes = validateSignatureResult('AI-Genie-Mascot-1.0.0-Setup.exe', {
      Status: 'NotSigned',
      StatusMessage: 'File is not signed.',
      SignerSubject: '',
      TimeStamperSubject: '',
      HashAlgorithm: '',
    });
    expect(unsignedRes.valid).toBe(false);
    expect(unsignedRes.errors.length).toBeGreaterThanOrEqual(2);
  });
});
