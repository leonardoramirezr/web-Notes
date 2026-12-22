import { describe, expect, it, vi } from 'vitest';
import { createLoginHandler } from '../../functions/loginHandler.ts';

const ORIGIN = 'https://notes.example.com';

function setUp(replies: (Response | Error)[] = [], options = {}) {
  const send = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => {
    const reply = replies.shift();
    if (!reply || reply instanceof Error) {
      throw reply ?? new Error('unexpected request');
    }
    return reply;
  });
  let time = 0;
  const handler = createLoginHandler({
    allowedEmails: 'Leo@Example.com, other@example.com',
    allowedOrigins: ORIGIN,
    fetch: send,
    now: () => time,
    ...options,
  });
  const post = async (path: string, body: unknown, origin = ORIGIN) => {
    const response = await handler(
      new Request(`https://function.example.com/${path}`, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
    );
    return { status: response.status, headers: response.headers, body: await response.json() };
  };
  return { handler, send, post, advance: (milliseconds: number) => (time += milliseconds) };
}

const sentRequest = (send: ReturnType<typeof setUp>['send'], index = 0) => {
  const [url, init] = send.mock.calls[index]!;
  return { url, headers: new Headers(init!.headers), body: JSON.parse(String(init!.body)) };
};

describe('login function', () => {
  it('asks Simplenote for a code like the iOS app', async () => {
    const { send, post } = setUp([new Response('')]);
    const { status, body, headers } = await post('request-code', { email: ' Leo@Example.com ' });
    expect({ status, body }).toEqual({ status: 200, body: {} });
    expect(headers.get('access-control-allow-origin')).toBe(ORIGIN);
    const request = sentRequest(send);
    expect(request.url).toBe('https://app.simplenote.com/account/request-login');
    expect(request.headers.get('user-agent')).toMatch(/^Simplenote\//);
    expect(request.headers.get('content-type')).toBe('application/json');
    expect(request.body).toEqual({ request_source: 'iOS', username: 'leo@example.com' });
  });

  it('exchanges the code for the token', async () => {
    const { send, post } = setUp([Response.json({ username: 'leo@example.com', sync_token: 'tok' })]);
    const { status, body } = await post('complete-login', { email: 'leo@example.com', code: ' ab1-c2d ' });
    expect({ status, body }).toEqual({ status: 200, body: { username: 'leo@example.com', token: 'tok' } });
    const request = sentRequest(send);
    expect(request.url).toBe('https://app.simplenote.com/account/complete-login');
    expect(request.body).toEqual({ auth_code: 'AB1C2D', username: 'leo@example.com' });
  });

  it('rejects other emails without calling Simplenote', async () => {
    const { send, post } = setUp();
    for (const path of ['request-code', 'complete-login']) {
      expect(await post(path, { email: 'stranger@example.com', code: 'ABCDEF' })).toMatchObject({
        status: 403,
        body: { error: 'email-not-allowed' },
      });
    }
    expect(send).not.toHaveBeenCalled();
  });

  it('rejects bad input without calling Simplenote', async () => {
    const { send, post } = setUp();
    expect((await post('request-code', { email: 'nope' })).body.error).toBe('invalid-email');
    expect((await post('complete-login', { email: 'leo@example.com', code: '123' })).body.error).toBe('invalid-code');
    expect((await post('request-code', 'not json')).body.error).toBe('bad-request');
    expect((await post('request-code', { email: 'leo@example.com', x: 'x'.repeat(2_000) })).status).toBe(400);
    expect((await post('constructor', {})).status).toBe(404);
    expect(send).not.toHaveBeenCalled();
  });

  it('only answers the web app', async () => {
    const { handler, send, post } = setUp();
    const other = await post('request-code', { email: 'leo@example.com' }, 'https://evil.example');
    expect(other.body.error).toBe('origin-not-allowed');
    expect(other.headers.get('access-control-allow-origin')).toBeNull();
    const preflight = await handler(
      new Request('https://function.example.com/request-code', { method: 'OPTIONS', headers: { origin: ORIGIN } }),
    );
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('access-control-allow-headers')).toBe('content-type');
    expect(send).not.toHaveBeenCalled();
  });

  it('does nothing until it is configured', async () => {
    const { send, post } = setUp([], { allowedEmails: '' });
    expect((await post('request-code', { email: 'leo@example.com' })).body.error).toBe('not-configured');
    expect(send).not.toHaveBeenCalled();
  });

  it('explains what Simplenote answered', async () => {
    const cases: [Response | Error, object][] = [
      [Response.json({ error: 'invalid-code' }, { status: 400 }), { error: 'invalid-code' }],
      [Response.json({ error: 'request-not-found' }, { status: 400 }), { error: 'code-expired' }],
      [new Response('', { status: 429 }), { error: 'too-many-attempts' }],
      [new Response('<h1>Bad Request</h1>', { status: 400 }), { error: 'rejected', status: 400 }],
      [Response.json({}), { error: 'invalid-response' }],
      [new Error('offline'), { error: 'network' }],
    ];
    for (const [reply, expected] of cases) {
      const { post } = setUp([reply]);
      expect((await post('complete-login', { email: 'leo@example.com', code: 'ABCDEF' })).body).toEqual(expected);
    }
  });

  it('limits the codes requested for each email', async () => {
    const { send, post, advance } = setUp(Array.from({ length: 7 }, () => new Response('')));
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await post('request-code', { email: 'leo@example.com' })).status).toBe(200);
    }
    expect((await post('request-code', { email: 'leo@example.com' })).body.error).toBe('too-many-attempts');
    expect((await post('request-code', { email: 'other@example.com' })).status).toBe(200);
    advance(15 * 60_000);
    expect((await post('request-code', { email: 'leo@example.com' })).status).toBe(200);
    expect(send).toHaveBeenCalledTimes(7);
  });
});
