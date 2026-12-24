# Windows Authenticode Code Signing Guide (`R-07` / `SEC-06`)

AI Genie Mascot enables `signAndEditExecutable: true` and `verifyUpdateCodeSignature: true` in `package.json`, with dynamic Authenticode configuration resolved by `electron-builder.config.cjs` → `scripts/signing-config.cjs`.

All packaged Windows binaries (`AI Genie Mascot.exe`, `AI-Genie-Mascot-<version>-Setup.exe`, and `AI-Genie-Mascot-<version>-Portable.exe`) receive embedded PE icons/version metadata via `resedit` and SHA-256 + RFC 3161 timestamped Authenticode signatures on release builds.

---

## Option 1: Azure Trusted Signing (Recommended)

Azure Trusted Signing provides immediate Microsoft SmartScreen reputation with short-lived certificates and no hardware token handling.

### Required Environment Variables / GitHub Repository Variables
| Variable | Example |
|---|---|
| `AZURE_SIGNING_ENDPOINT` | `https://eus.codesigning.azure.net/` |
| `AZURE_SIGNING_ACCOUNT_NAME` | `ai-genie-signing-acct` |
| `AZURE_SIGNING_CERT_PROFILE_NAME` | `ai-genie-public-trust` |
| `AZURE_SIGNING_PUBLISHER_NAME` | `AI Genie Desktop Inc.` |

### Authentication (GitHub Secrets)
- **OIDC (preferred):** `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_SUBSCRIPTION_ID` (federated credential with the *Trusted Signing Certificate Profile Signer* role).
- **Service Principal:** `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`.

### Optional Overrides
- `AZURE_SIGNING_TIMESTAMP_URL` (defaults to `http://timestamp.acs.microsoft.com`)
- `AZURE_SIGNING_FILE_DIGEST` (defaults to `SHA256`)

---

## Option 2: EV / OV Authenticode Certificate (`signtool.exe`)

### Option 2A — PFX Certificate (CI / Build Server)
| Variable | Purpose |
|---|---|
| `WIN_CSC_LINK` | Path or base64-encoded `.pfx` / `.p12` certificate |
| `WIN_CSC_KEY_PASSWORD` | Password for the `.pfx` certificate |
| `WIN_CERT_PUBLISHER_NAME` | Optional publisher CN used for signature verification |
| `WIN_RFC3161_TIMESTAMP_SERVER` | Optional RFC 3161 timestamp URL (default: `http://timestamp.digicert.com`) |

### Option 2B — Hardware EV Token / Windows Certificate Store
| Variable | Purpose |
|---|---|
| `WIN_CERT_SHA1` or `WIN_CERT_SUBJECT_NAME` | Certificate thumbprint or subject name in the local Windows cert store |
| `WIN_CERT_PUBLISHER_NAME` | Optional publisher CN used for signature verification |

---

## Commands

```powershell
# Signed production release build (fails closed if signing credentials are missing)
npm.cmd run package:win:signed

# Verify Authenticode signatures on release/*.exe and release/win-unpacked/AI Genie Mascot.exe
npm.cmd run verify:signature

# Local unsigned developer build (keeps signAndEditExecutable=true for icon/metadata via resedit,
# skips signing only via signExecutable=false when no signing credentials are set)
npm.cmd run package:win
```

## CI Workflow

Tagging a release (`git tag v1.0.0 && git push origin v1.0.0`) or running **Release Windows Signed Build** (`.github/workflows/release-win-signed.yml`) automatically:
1. Runs `npm run typecheck`, `npm test`, the translation check (`npm run i18n:check`) and the documented-test-count check (`npm run docs:metrics:check`).
2. Builds and signs both NSIS Setup and Portable `.exe` artifacts (`REQUIRE_CODE_SIGNING=true`).
3. Verifies every `.exe` with PowerShell `Get-AuthenticodeSignature` (`Status == Valid`, SHA-256+, RFC 3161 timestamp, publisher check).
4. Publishes signed binaries alongside `SHA256SUMS.txt`.
