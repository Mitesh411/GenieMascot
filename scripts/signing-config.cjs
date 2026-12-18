'use strict';

/**
 * Windows Authenticode signing configuration resolver (R-07 / SEC-06).
 *
 * Supports two official Authenticode routes in electron-builder 26+:
 *   1. Azure Trusted Signing (recommended — lowest cost, instant SmartScreen reputation)
 *      Required env vars:
 *        - AZURE_SIGNING_ENDPOINT
 *        - AZURE_SIGNING_ACCOUNT_NAME
 *        - AZURE_SIGNING_CERT_PROFILE_NAME
 *        - AZURE_SIGNING_PUBLISHER_NAME
 *      Auth via DefaultAzureCredential / EnvironmentCredential:
 *        AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET (or GitHub OIDC / az login)
 *
 *   2. EV / OV Authenticode Certificate via signtool.exe
 *      Option A (PFX file or base64): WIN_CSC_LINK (or CSC_LINK) + WIN_CSC_KEY_PASSWORD (or CSC_KEY_PASSWORD)
 *      Option B (USB/HSM EV token in Windows cert store): WIN_CERT_SHA1 or WIN_CERT_SUBJECT_NAME
 *      Optional: WIN_CERT_PUBLISHER_NAME, WIN_RFC3161_TIMESTAMP_SERVER
 *
 * Local unsigned developer builds:
 *   When neither provider is configured and REQUIRE_CODE_SIGNING is not set,
 *   `signAndEditExecutable` stays `true` (so resedit embeds icon & PE metadata)
 *   while `signExecutable` is set to `false`.
 */

const DEFAULT_AZURE_TIMESTAMP_URL = 'http://timestamp.acs.microsoft.com';
const DEFAULT_SIGNTOOL_TIMESTAMP_URL = 'http://timestamp.digicert.com';

function trimEnv(env, key) {
  const value = env[key];
  if (typeof value !== 'string') return '';
  return value.trim();
}

function isTruthy(value) {
  return /^(1|true|yes)$/i.test(String(value ?? '').trim());
}

/**
 * Detects the active Windows Authenticode signing mode from environment variables.
 * Throws if configuration is partial or if signing is required but unconfigured.
 */
function detectSigningMode(env = process.env) {
  const azureFields = {
    endpoint: trimEnv(env, 'AZURE_SIGNING_ENDPOINT'),
    codeSigningAccountName: trimEnv(env, 'AZURE_SIGNING_ACCOUNT_NAME'),
    certificateProfileName: trimEnv(env, 'AZURE_SIGNING_CERT_PROFILE_NAME'),
    publisherName: trimEnv(env, 'AZURE_SIGNING_PUBLISHER_NAME'),
  };

  const setAzureKeys = Object.entries(azureFields)
    .filter(([, val]) => val.length > 0)
    .map(([k]) => k);

  if (setAzureKeys.length > 0) {
    const missing = Object.entries(azureFields)
      .filter(([, val]) => val.length === 0)
      .map(([k]) => k);
    if (missing.length > 0) {
      throw new Error(
        `[CodeSigning] Incomplete Azure Trusted Signing configuration. Missing: ${missing.join(', ')}. ` +
          'Set AZURE_SIGNING_ENDPOINT, AZURE_SIGNING_ACCOUNT_NAME, AZURE_SIGNING_CERT_PROFILE_NAME, and AZURE_SIGNING_PUBLISHER_NAME.'
      );
    }
    return {
      mode: 'azure_trusted_signing',
      azureSignOptions: {
        publisherName: azureFields.publisherName,
        endpoint: azureFields.endpoint,
        codeSigningAccountName: azureFields.codeSigningAccountName,
        certificateProfileName: azureFields.certificateProfileName,
        fileDigest: trimEnv(env, 'AZURE_SIGNING_FILE_DIGEST') || 'SHA256',
        timestampRfc3161: trimEnv(env, 'AZURE_SIGNING_TIMESTAMP_URL') || DEFAULT_AZURE_TIMESTAMP_URL,
        timestampDigest: trimEnv(env, 'AZURE_SIGNING_TIMESTAMP_DIGEST') || 'SHA256',
      },
    };
  }

  const cscLink = trimEnv(env, 'WIN_CSC_LINK') || trimEnv(env, 'CSC_LINK');
  const certSha1 = trimEnv(env, 'WIN_CERT_SHA1');
  const certSubjectName = trimEnv(env, 'WIN_CERT_SUBJECT_NAME');
  const publisherName = trimEnv(env, 'WIN_CERT_PUBLISHER_NAME');
  const timestampServer =
    trimEnv(env, 'WIN_RFC3161_TIMESTAMP_SERVER') || DEFAULT_SIGNTOOL_TIMESTAMP_URL;

  if (cscLink || certSha1 || certSubjectName) {
    const signtoolOptions = {
      signingHashAlgorithms: ['sha256'],
      rfc3161TimeStampServer: timestampServer,
      timeStampServer: timestampServer,
    };
    if (certSha1) {
      signtoolOptions.certificateSha1 = certSha1;
    }
    if (certSubjectName) {
      signtoolOptions.certificateSubjectName = certSubjectName;
    }
    if (publisherName) {
      signtoolOptions.publisherName = [publisherName];
    }
    return {
      mode: 'signtool_ev',
      signtoolOptions,
    };
  }

  if (isTruthy(env.REQUIRE_CODE_SIGNING)) {
    throw new Error(
      '[CodeSigning] REQUIRE_CODE_SIGNING is enabled, but no Windows Authenticode credentials were found. ' +
        'Configure Azure Trusted Signing (AZURE_SIGNING_ENDPOINT, AZURE_SIGNING_ACCOUNT_NAME, ' +
        'AZURE_SIGNING_CERT_PROFILE_NAME, AZURE_SIGNING_PUBLISHER_NAME) or EV/PFX signing ' +
        '(WIN_CSC_LINK + WIN_CSC_KEY_PASSWORD, or WIN_CERT_SHA1 / WIN_CERT_SUBJECT_NAME).'
    );
  }

  return { mode: 'unsigned_dev' };
}

/**
 * Merges the base `package.json` `build` object with environment-driven Authenticode signing.
 * Always keeps `win.signAndEditExecutable: true` so PE icon and version metadata are embedded.
 */
function resolveElectronBuilderConfig(baseBuild, env = process.env) {
  const signing = detectSigningMode(env);
  const baseWin = { ...(baseBuild.win || {}) };

  // Never pass both azureSignOptions and signtoolOptions simultaneously (electron-builder conflict).
  delete baseWin.azureSignOptions;
  delete baseWin.signtoolOptions;

  if (signing.mode === 'azure_trusted_signing') {
    return {
      ...baseBuild,
      forceCodeSigning: true,
      win: {
        ...baseWin,
        signAndEditExecutable: true,
        signExecutable: true,
        verifyUpdateCodeSignature: true,
        azureSignOptions: signing.azureSignOptions,
      },
    };
  }

  if (signing.mode === 'signtool_ev') {
    return {
      ...baseBuild,
      forceCodeSigning: true,
      win: {
        ...baseWin,
        signAndEditExecutable: true,
        signExecutable: true,
        verifyUpdateCodeSignature: true,
        signtoolOptions: signing.signtoolOptions,
      },
    };
  }

  // Unsigned local dev build: keep resedit icon/metadata editing ON, skip signing only.
  return {
    ...baseBuild,
    forceCodeSigning: false,
    win: {
      ...baseWin,
      signAndEditExecutable: true,
      signExecutable: false,
      verifyUpdateCodeSignature: true,
    },
  };
}

module.exports = {
  DEFAULT_AZURE_TIMESTAMP_URL,
  DEFAULT_SIGNTOOL_TIMESTAMP_URL,
  detectSigningMode,
  resolveElectronBuilderConfig,
};
