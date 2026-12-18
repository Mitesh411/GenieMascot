export interface AuthenticodeInspection {
  Status: string;
  StatusMessage?: string;
  SignerSubject?: string;
  TimeStamperSubject?: string;
  HashAlgorithm?: string;
}

export function validateSignatureResult(
  filePath: string,
  sig: AuthenticodeInspection,
  expectedPublisher?: string
): { valid: boolean; errors: string[] };
