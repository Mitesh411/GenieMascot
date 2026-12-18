import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

/**
 * Evaluates a PowerShell Get-AuthenticodeSignature JSON payload.
 * Exported for unit testing.
 */
export function validateSignatureResult(filePath, sig, expectedPublisher = '') {
  const errors = [];
  if (!sig || typeof sig !== 'object') {
    return { valid: false, errors: [`${filePath}: empty signature inspection result`] };
  }

  if (sig.Status !== 'Valid') {
    errors.push(`${filePath}: Authenticode status is "${sig.Status}" (${sig.StatusMessage || 'no details'})`);
  }

  const hashAlg = String(sig.HashAlgorithm || '').toUpperCase();
  if (hashAlg && !hashAlg.includes('SHA256') && !hashAlg.includes('SHA384') && !hashAlg.includes('SHA512')) {
    errors.push(`${filePath}: weak signature digest "${sig.HashAlgorithm}" (expected SHA256+)`);
  }

  if (!sig.TimeStamperSubject) {
    errors.push(`${filePath}: missing RFC 3161 timestamp counter-signature`);
  }

  if (expectedPublisher) {
    const subject = String(sig.SignerSubject || '');
    if (!subject.toLowerCase().includes(expectedPublisher.toLowerCase())) {
      errors.push(
        `${filePath}: signer subject "${subject}" does not match expected publisher "${expectedPublisher}"`
      );
    }
  }

  return { valid: errors.length === 0, errors };
}

function collectExecutables(releaseDir) {
  const targets = [];
  if (!fs.existsSync(releaseDir)) {
    return targets;
  }

  for (const entry of fs.readdirSync(releaseDir)) {
    if (entry.toLowerCase().endsWith('.exe')) {
      targets.push(path.join(releaseDir, entry));
    }
  }

  const unpackedExe = path.join(releaseDir, 'win-unpacked', 'AI Genie Mascot.exe');
  if (fs.existsSync(unpackedExe)) {
    targets.push(unpackedExe);
  }

  return targets;
}

function inspectSignature(exePath) {
  const escaped = exePath.replace(/'/g, "''");
  const psScript = [
    `$sig = Get-AuthenticodeSignature -LiteralPath '${escaped}'`,
    '[PSCustomObject]@{',
    '  Status = [string]$sig.Status',
    '  StatusMessage = [string]$sig.StatusMessage',
    '  SignerSubject = if ($sig.SignerCertificate) { [string]$sig.SignerCertificate.Subject } else { "" }',
    '  TimeStamperSubject = if ($sig.TimeStamperCertificate) { [string]$sig.TimeStamperCertificate.Subject } else { "" }',
    '  HashAlgorithm = if ($sig.SignerCertificate) { [string]$sig.SignerCertificate.SignatureAlgorithm.FriendlyName } else { "" }',
    '} | ConvertTo-Json -Compress',
  ].join('; ');

  const res = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
    encoding: 'utf8',
  });

  if (res.status !== 0) {
    throw new Error(`PowerShell Get-AuthenticodeSignature failed for ${exePath}: ${res.stderr}`);
  }

  return JSON.parse(res.stdout.trim());
}

function main() {
  if (process.platform !== 'win32') {
    console.error('[verify-signature] Windows Authenticode verification requires Windows (win32).');
    process.exit(1);
  }

  const releaseDir = path.resolve(rootDir, process.argv[2] || 'release');
  const expectedPublisher =
    (process.env.EXPECTED_PUBLISHER_NAME ||
      process.env.AZURE_SIGNING_PUBLISHER_NAME ||
      process.env.WIN_CERT_PUBLISHER_NAME ||
      '').trim();

  const targets = collectExecutables(releaseDir);
  if (targets.length === 0) {
    console.error(`[verify-signature] No .exe artifacts found in ${releaseDir}`);
    process.exit(1);
  }

  let hasFailures = false;
  for (const exePath of targets) {
    const sig = inspectSignature(exePath);
    const check = validateSignatureResult(path.basename(exePath), sig, expectedPublisher);
    if (check.valid) {
      console.log(
        `[verify-signature] PASS ${path.basename(exePath)} | Signer: ${sig.SignerSubject} | Timestamped: yes`
      );
    } else {
      hasFailures = true;
      for (const err of check.errors) {
        console.error(`[verify-signature] FAIL ${err}`);
      }
    }
  }

  if (hasFailures) {
    process.exit(1);
  }
  console.log(`[verify-signature] Verified ${targets.length} signed executable(s) successfully.`);
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main();
}
