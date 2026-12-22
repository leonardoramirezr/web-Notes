import type { LoginError } from '../../../functions/loginHandler.ts';

const LOGIN_URL: string = (import.meta.env.VITE_LOGIN_URL ?? '').trim().replace(/\/$/, '');
const EMAIL_PATTERN = /^.+@([A-Za-z0-9-]+\.)+[A-Za-z]{2,}$/;
export const CODE_LENGTH = 6;

/** Whether this build knows the address of the login function. */
export const isLoginConfigured = LOGIN_URL !== '';

export interface Session {
  username: string;
  token: string;
}

export class LoginClientError extends Error {
  constructor(
    readonly code: LoginError,
    /** The HTTP status that Simplenote answered with, when it rejected the request. */
    readonly status?: number,
  ) {
    super(code);
  }
}

export function isValidEmail(email: string): boolean {
  return EMAIL_PATTERN.test(email.trim());
}

/** The code as the server expects it: letters and digits only, uppercased. */
export function normalizeCode(code: string): string {
  return code.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

/** Asks Simplenote to email a login code. */
export async function requestLoginCode(email: string): Promise<void> {
  await post('request-code', { email: email.trim() });
}

/** Exchanges the emailed code for a sync token. */
export async function completeLogin(email: string, code: string): Promise<Session> {
  const { username, token } = await post('complete-login', { email: email.trim(), code: normalizeCode(code) });
  if (typeof username !== 'string' || typeof token !== 'string') {
    throw new LoginClientError('invalid-response');
  }
  return { username, token };
}

async function post(path: string, body: Record<string, string>): Promise<Record<string, unknown>> {
  if (!isLoginConfigured) {
    throw new LoginClientError('not-configured');
  }
  let response: Response;
  try {
    response = await fetch(`${LOGIN_URL}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new LoginClientError('network');
  }
  const result = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (response.ok && result) {
    return result;
  }
  const code = typeof result?.error === 'string' ? (result.error as LoginError) : 'invalid-response';
  throw new LoginClientError(code, typeof result?.status === 'number' ? result.status : undefined);
}
