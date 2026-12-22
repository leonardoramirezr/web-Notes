import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { WebSocketServer } from 'ws';
import { createLoginHandler } from '../../functions/loginHandler.ts';
import { FakeSimperium } from '../fakeSimperium.ts';

/*
 * Serves the built site at / and at /web-Notes/, like the two addresses of GitHub Pages, together with the login
 * function and a sync server. Every test has its own account, so they can run at the same time.
 *
 * Accounts are `<name>@example.com`; the login code is always ABC123.
 */

const PORT = Number(process.env.PORT);
const SITE = join(import.meta.dirname, '../../test-results-site');
const TYPES: Record<string, string> = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};

const accounts = new Map<string, FakeSimperium>();

function account(name: string): FakeSimperium {
  let server = accounts.get(name);
  if (!server) {
    server = new FakeSimperium(`token-${name}`, name);
    accounts.set(name, server);
  }
  return server;
}

const login = createLoginHandler({
  allowedEmails: Array.from({ length: 40 }, (_, index) => `user${index}@example.com`).join(','),
  allowedOrigins: `http://localhost:${PORT}`,
  // Stands for app.simplenote.com.
  fetch: async (url, init) => {
    const { username, auth_code: code } = JSON.parse(String(init!.body)) as Record<string, string>;
    if (String(url).endsWith('/request-login')) {
      return new Response('');
    }
    if (code !== 'ABC123') {
      return Response.json({ error: 'invalid-code' }, { status: 400 });
    }
    const token = `token-${username}`;
    account(username!).token = token;
    return Response.json({ username, sync_token: token });
  },
});

/** Lets the tests act as another device: `POST /control` with `{name, method, args}`. */
function control(body: string): string {
  const { name, method, args } = JSON.parse(body) as { name: string; method: string; args: never[] };
  const server = account(name) as unknown as Record<string, unknown>;
  const member = server[method];
  const result = typeof member === 'function' ? (member as (...values: never[]) => unknown).apply(server, args) : member;
  return JSON.stringify(result ?? null);
}

const http = createServer(async (request, response) => {
  const url = new URL(request.url!, `http://localhost:${PORT}`);
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }
  const body = Buffer.concat(chunks).toString();
  if (url.pathname === '/control') {
    response.end(control(body));
    return;
  }
  if (url.pathname.startsWith('/login/')) {
    const reply = await login(
      new Request(url.href.replace('/login/', '/'), {
        method: request.method!,
        headers: request.headers as Record<string, string>,
        ...(body && { body }),
      }),
    );
    response.writeHead(reply.status, Object.fromEntries(reply.headers));
    response.end(await reply.text());
    return;
  }
  const path = normalize(url.pathname.replace(/^\/web-Notes\//, '/')).replace(/\/$/, '/index.html');
  try {
    const file = await readFile(join(SITE, path));
    response.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream' });
    response.end(file);
  } catch {
    response.writeHead(404).end();
  }
});

new WebSocketServer({ server: http, path: '/sync' }).on('connection', (socket) => {
  const client = { receive: (message: string) => socket.send(message), close: () => socket.close() };
  let server: FakeSimperium | undefined;
  socket.on('message', (data) => {
    const message = String(data);
    if (message.startsWith('0:init:')) {
      const { token } = JSON.parse(message.slice('0:init:'.length)) as { token: string };
      server = account(token.replace('token-', ''));
    }
    (server ?? account('nobody')).handle(client, message);
  });
  socket.on('close', () => server?.clients.delete(client));
});

http.listen(PORT);
