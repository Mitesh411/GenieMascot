import fs from 'fs';
import path from 'path';

const SECRET_PATTERNS: Array<{ regex: RegExp; replacement: string }> = [
  { regex: /sk-ant-[a-zA-Z0-9_-]{8,}/g, replacement: 'sk-ant-[REDACTED]' },
  { regex: /sk-proj-[a-zA-Z0-9_-]{8,}/g, replacement: 'sk-proj-[REDACTED]' },
  { regex: /sk-admin-[a-zA-Z0-9_-]{8,}/g, replacement: 'sk-admin-[REDACTED]' },
  { regex: /sk-[a-zA-Z0-9_-]{16,}/g, replacement: 'sk-[REDACTED]' },
  { regex: /AIza[0-9A-Za-z\-_]{20,}/g, replacement: 'AIza[REDACTED]' },
  // SEC-05: Google OAuth2 access tokens (accepted for Cloud Monitoring) even without a Bearer prefix
  { regex: /ya29\.[0-9A-Za-z\-_.]+/g, replacement: 'ya29.[REDACTED]' },
  // SEC-05: provider key headers (x-api-key, x-goog-api-key) in any "name: value" / "name=value" form
  { regex: /(x-(?:goog-)?api-key["']?\s*[:=]\s*["']?)[^\s"',}]+/gi, replacement: '$1[REDACTED]' },
  { regex: /Bearer\s+[A-Za-z0-9._~+/=-]{10,}/gi, replacement: 'Bearer [REDACTED]' },
  { regex: /("?(?:api[_-]?key|admin[_-]?key|authorization|token|password|secret)"?\s*[:=]\s*"?)[^"\s,}]+/gi, replacement: '$1[REDACTED]' },
];

export function redactSecrets(input: string): string {
  let result = input;
  for (const { regex, replacement } of SECRET_PATTERNS) {
    result = result.replace(regex, replacement);
  }
  return result;
}

export function safeSerialize(value: unknown): string {
  if (typeof value === 'string') {
    return redactSecrets(value);
  }
  if (value instanceof Error) {
    return redactSecrets(`${value.name}: ${value.message}`);
  }
  try {
    return redactSecrets(JSON.stringify(value));
  } catch {
    return '[Unserializable]';
  }
}

export class SecureLogger {
  private logFilePath: string | null = null;

  public init(logDir: string): void {
    try {
      fs.mkdirSync(logDir, { recursive: true });
      this.logFilePath = path.join(logDir, 'genie.log');
    } catch {
      this.logFilePath = null;
    }
  }

  private write(level: 'INFO' | 'WARN' | 'ERROR', scope: string, message: string, meta?: unknown): void {
    const timestamp = new Date().toISOString();
    const sanitizedMsg = redactSecrets(message);
    const sanitizedMeta = meta !== undefined ? ` | ${safeSerialize(meta)}` : '';
    const line = `[${timestamp}] [${level}] [${scope}] ${sanitizedMsg}${sanitizedMeta}`;

    if (level === 'ERROR') {
      console.error(line);
    } else if (level === 'WARN') {
      console.warn(line);
    } else {
      console.log(line);
    }

    if (this.logFilePath) {
      try {
        // Rotate if log exceeds 2MB
        if (fs.existsSync(this.logFilePath) && fs.statSync(this.logFilePath).size > 2 * 1024 * 1024) {
          fs.renameSync(this.logFilePath, `${this.logFilePath}.prev`);
        }
        fs.appendFileSync(this.logFilePath, `${line}\n`, 'utf8');
      } catch {
        // Never crash app on log write failure
      }
    }
  }

  public info(scope: string, message: string, meta?: unknown): void {
    this.write('INFO', scope, message, meta);
  }

  public warn(scope: string, message: string, meta?: unknown): void {
    this.write('WARN', scope, message, meta);
  }

  public error(scope: string, message: string, meta?: unknown): void {
    this.write('ERROR', scope, message, meta);
  }
}

export const logger = new SecureLogger();
