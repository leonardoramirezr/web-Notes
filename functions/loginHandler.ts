/**
 * Simplenote's passwordless login for browsers: the server emails a 6-character code and exchanges it for a
 * sync token. A web page cannot call those endpoints itself, because they do not allow JSON requests from other
 * sites and expect the User-Agent of an app. Everything else goes straight from the browser to Simplenote.
 *
 * Emails, codes and tokens are never stored or logged.
 */

const SIMPLENOTE_URL = 'https://app.simplenote.com/account';
/** Same values as the iOS app. Without a "Simplenote/" User-Agent the server asks for a reCAPTCHA. */
const REQUEST_SOURCE = 'iOS';
const USER_AGENT = 'Simplenote/4.54 VoiceNotes (iOS)';
const TIMEOUT = 20_000;

const EMAIL_PATTERN = /^.+@([A-Za-z0-9-]+\.)+[A-Za-z]{2,}$/;
const CODE_LENGTH = 6;
const MAXIMUM_BODY_LENGTH = 1_000;

/** Attempts allowed per email in each window. */
const LIMIT_WINDOW = 15 * 60_000;
const LIMITS = { 'request-code': 5, 'complete-login': 10 } as const;

type Action = keyof typeof LIMITS;

export type LoginError =
  | 'not-configured'
  | 'bad-request'
  | 'origin-not-allowed'
  | 'email-not-allowed'
  | 'invalid-email'
  | 'invalid-code'
  | 'code-expired'
  | 'too-many-attempts'
  | 'rejected'
  | 'invalid-response'
  | 'network';

export interface LoginOptions {
  /** Emails that can log in, separated by commas or spaces. */
  allowedEmails: string | undefined;
  /** Origins of the web app, separated by commas or spaces. */
  allowedOrigins: string | undefined;
  fetch?: typeof fetch;
  now?: () => number;
}

class LoginFailure extends Error {
  readonly code: LoginError;
  readonly status: number;
  /** The HTTP status that Simplenote answered with. */
  readonly upstreamStatus: number | undefined;

  constructor(code: LoginError, status: number, upstreamStatus?: number) {
    super(code);
    this.code = code;
    this.status = status;
    this.upstreamStatus = upstreamStatus;
  }
}

function parseList(value: string | undefined): Set<string> {
  return new Set((value ?? '').toLowerCase().split(/[\s,]+/).filter(Boolean));
}

export function createLoginHandler(options: LoginOptions): (request: Request) => Promise<Response> {
  const allowedEmails = parseList(options.allowedEmails);
  const allowedOrigins = parseList(options.allowedOrigins);
  const send = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const attempts = new Map<string, number[]>();

  function checkLimit(action: Action, email: string): void {
    const key = `${action}:${email}`;
    const recent = (attempts.get(key) ?? []).filter((time) => now() - time < LIMIT_WINDOW);
    if (recent.length >= LIMITS[action]) {
      throw new LoginFailure('too-many-attempts', 429);
    }
    attempts.set(key, [...recent, now()]);
  }

  async function callSimplenote(path: string, body: Record<string, string>): Promise<string> {
    let status: number;
    let text: string;
    try {
      const response = await send(`${SIMPLENOTE_URL}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT),
      });
      status = response.status;
      text = await response.text();
    } catch {
      throw new LoginFailure('network', 502);
    }
    if (status >= 200 && status < 300) {
      return text;
    }
    const reason = parseObject(text)?.error;
    if (status === 429) {
      throw new LoginFailure('too-many-attempts', 429);
    }
    if (reason === 'request-not-found') {
      throw new LoginFailure('code-expired', 400);
    }
    if (reason === 'invalid-code') {
      throw new LoginFailure('invalid-code', 400);
    }
    throw new LoginFailure('rejected', 502, status);
  }

  async function run(action: Action, request: Request): Promise<object> {
    if (allowedEmails.size === 0 || allowedOrigins.size === 0) {
      throw new LoginFailure('not-configured', 500);
    }
    const text = await request.text();
    const body = text.length <= MAXIMUM_BODY_LENGTH ? parseObject(text) : null;
    if (!body) {
      throw new LoginFailure('bad-request', 400);
    }
    const email = String(body.email ?? '').trim().toLowerCase();
    if (!EMAIL_PATTERN.test(email)) {
      throw new LoginFailure('invalid-email', 400);
    }
    if (!allowedEmails.has(email)) {
      throw new LoginFailure('email-not-allowed', 403);
    }
    if (action === 'request-code') {
      checkLimit(action, email);
      await callSimplenote('request-login', { request_source: REQUEST_SOURCE, username: email });
      return {};
    }
    const code = String(body.code ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (code.length !== CODE_LENGTH) {
      throw new LoginFailure('invalid-code', 400);
    }
    checkLimit(action, email);
    const login = parseObject(await callSimplenote('complete-login', { auth_code: code, username: email }));
    if (typeof login?.sync_token !== 'string' || login.sync_token === '') {
      throw new LoginFailure('invalid-response', 502);
    }
    return { username: typeof login.username === 'string' && login.username ? login.username : email, token: login.sync_token };
  }

  return async (request) => {
    const origin = request.headers.get('origin')?.toLowerCase() ?? '';
    const headers = new Headers({ 'Cache-Control': 'no-store', Vary: 'Origin' });
    if (allowedOrigins.has(origin)) {
      headers.set('Access-Control-Allow-Origin', origin);
      headers.set('Access-Control-Allow-Headers', 'content-type');
      headers.set('Access-Control-Allow-Methods', 'POST');
      headers.set('Access-Control-Max-Age', '86400');
    }
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }
    const action = new URL(request.url).pathname.replace(/^\/|\/$/g, '');
    if (request.method !== 'POST' || !Object.hasOwn(LIMITS, action)) {
      return Response.json({ error: 'bad-request' }, { status: 404, headers });
    }
    try {
      if (allowedOrigins.size > 0 && !allowedOrigins.has(origin)) {
        throw new LoginFailure('origin-not-allowed', 403);
      }
      return Response.json(await run(action as Action, request), { headers });
    } catch (error) {
      const failure = error instanceof LoginFailure ? error : new LoginFailure('bad-request', 500);
      return Response.json(
        { error: failure.code, status: failure.upstreamStatus },
        { status: failure.status, headers },
      );
    }
  };
}

function parseObject(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
