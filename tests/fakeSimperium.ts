import { applyDiff, diffObjects, mergeObjects } from '../src/lib/sync/jsondiff.ts';
import type { ObjectDiff } from '../src/lib/sync/types.ts';

type Data = Record<string, unknown>;

interface Client {
  receive(message: string): void;
  close(): void;
}

interface ReceivedChange {
  id: string;
  ccid: string;
  o: 'M' | '-';
  v?: ObjectDiff;
  sv?: number;
  d?: Data;
}

/** An in-memory Simperium bucket that speaks the same protocol as the real server. */
export class FakeSimperium {
  readonly clients = new Set<Client>();
  /** Every version of every note; the last one is the current one. */
  readonly versions = new Map<string, Data[]>();
  readonly changes: Record<string, unknown>[] = [];
  readonly received: string[] = [];
  /** Errors to answer the next changes with. */
  readonly errors: number[] = [];
  /** Forget old change versions, so clients have to download everything again. */
  forgetsChanges = false;
  /** Stop answering changes: they are applied, but the confirmation is lost. */
  losesConfirmations = false;
  token: string;
  private readonly account: string;
  private readonly pageSize: number;
  private readonly applied = new Set<string>();

  constructor(token = 'token', account = 'someone@example.com', pageSize = 100) {
    this.token = token;
    this.account = account;
    this.pageSize = pageSize;
  }

  note(id: string): Data | undefined {
    return this.versions.get(id)?.at(-1);
  }

  get contents(): unknown[] {
    return [...this.versions.values()].map((versions) => versions.at(-1)!.content);
  }

  /** A change made on another device. */
  edit(id: string, members: Data): void {
    const current = this.note(id) ?? {};
    this.commit(id, { ...current, ...members }, ['another-device']);
  }

  remove(id: string): void {
    this.versions.delete(id);
    this.broadcast({ id, o: '-', cv: this.nextChangeVersion(), ccids: ['another-device'], clientid: 'other' });
  }

  /** Makes every session of the account invalid. */
  revokeSessions(): void {
    this.token = 'revoked';
    this.disconnect();
  }

  /** Handles a message from a client. The prefix is `h` or the channel number. */
  handle(client: Client, raw: string): void {
    this.received.push(raw);
    const [prefix, rest] = split(raw);
    if (prefix === 'h') {
      client.receive(`h:${Number(rest) + 1}`);
      return;
    }
    const reply = (message: string) => client.receive(`${prefix}:${message}`);
    const [command, data] = split(rest);
    switch (command) {
      case 'init': {
        if ((JSON.parse(data) as { token: string }).token !== this.token) {
          reply('auth:{"msg": "Token invalid", "code": 401}');
          return;
        }
        this.clients.add(client);
        reply(`auth:${this.account}`);
        break;
      }
      case 'i':
        this.sendIndex(reply, data);
        break;
      case 'cv':
        if (this.forgetsChanges) {
          this.forgetsChanges = false;
          reply('cv:?');
        } else {
          reply(`c:${JSON.stringify(this.changes.slice(Number(data)))}`);
        }
        break;
      case 'e': {
        const marker = data.lastIndexOf('.');
        const version = this.versions.get(data.slice(0, marker))?.[Number(data.slice(marker + 1)) - 1];
        reply(`e:${data}\n${version ? JSON.stringify({ data: version }) : '?'}`);
        break;
      }
      case 'c':
        this.receiveChange(reply, JSON.parse(data) as ReceivedChange);
        break;
    }
  }

  disconnect(): void {
    for (const client of [...this.clients]) {
      this.clients.delete(client);
      client.close();
    }
  }

  private sendIndex(reply: (message: string) => void, data: string): void {
    const start = Number(data.split(':')[1] || 0);
    const ids = [...this.versions.keys()];
    const page = ids.slice(start, start + this.pageSize);
    const next = start + this.pageSize;
    reply(
      `i:${JSON.stringify({
        index: page.map((id) => ({ id, v: this.versions.get(id)!.length, d: this.note(id) })),
        current: String(this.changes.length),
        ...(next < ids.length && { mark: String(next) }),
      })}`,
    );
  }

  private receiveChange(reply: (message: string) => void, change: ReceivedChange): void {
    const reject = (error: number) =>
      reply(`c:${JSON.stringify([{ error, id: change.id, ccids: [change.ccid], clientid: 'x' }])}`);
    const error = this.errors.shift();
    if (error !== undefined) {
      reject(error);
      return;
    }
    if (this.applied.has(change.ccid)) {
      reject(409);
      return;
    }
    const versions = this.versions.get(change.id) ?? [];
    const current = versions.at(-1) ?? {};
    let next: Data;
    if (change.d) {
      next = change.d;
    } else {
      const base = change.sv ? versions[change.sv - 1] : {};
      if (!base) {
        reject(405);
        return;
      }
      next = mergeObjects(base, applyDiff(base, change.v ?? {}), current);
    }
    this.applied.add(change.ccid);
    this.commit(change.id, next, [change.ccid]);
  }

  private commit(id: string, data: Data, ccids: string[]): void {
    const versions = this.versions.get(id) ?? [];
    const change = {
      id,
      o: 'M',
      v: diffObjects(versions.at(-1) ?? {}, data),
      ...(versions.length > 0 && { sv: versions.length }),
      ev: versions.length + 1,
      cv: this.nextChangeVersion(),
      ccids,
      clientid: 'x',
    };
    this.versions.set(id, [...versions, data]);
    this.broadcast(change);
  }

  private nextChangeVersion(): string {
    return String(this.changes.length + 1);
  }

  private broadcast(change: Record<string, unknown>): void {
    this.changes.push(change);
    if (!this.losesConfirmations) {
      for (const client of this.clients) {
        client.receive(`0:c:${JSON.stringify([change])}`);
      }
    }
  }
}

function split(message: string): [string, string] {
  const marker = message.indexOf(':');
  return [message.slice(0, marker), message.slice(marker + 1)];
}
