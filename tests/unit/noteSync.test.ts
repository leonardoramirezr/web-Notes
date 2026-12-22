import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ConnectionEvents } from '../../src/lib/sync/connection.ts';
import { Database, type Persistence } from '../../src/lib/sync/database.ts';
import { NoteSync } from '../../src/lib/sync/noteSync.ts';
import type { LocalState } from '../../src/lib/sync/types.ts';
import { FakeSimperium } from '../fakeSimperium.ts';

/** Connects a client to the fake server without a network. */
class FakeConnection {
  online = true;
  private open = false;
  private readonly client = {
    receive: (raw: string) => {
      if (this.open) {
        this.events.onMessage(raw.slice(raw.indexOf(':') + 1));
      }
    },
    close: () => this.stop(),
  };

  constructor(
    private readonly server: FakeSimperium,
    private readonly events: ConnectionEvents,
  ) {}

  start() {
    if (this.online && !this.open) {
      this.open = true;
      this.events.onOpen();
    }
  }

  stop() {
    this.server.clients.delete(this.client);
    if (this.open) {
      this.open = false;
      this.events.onClose();
    }
  }

  retry() {
    this.stop();
  }

  send(message: string) {
    if (this.open) {
      this.server.handle(this.client, `0:${message}`);
    }
  }
}

function emptyState(): LocalState {
  return { notes: new Map(), ghosts: new Map(), sent: new Map(), dirty: new Set(), changeVersion: null };
}

const noPersistence: Persistence = { put() {}, delete() {}, setChangeVersion() {} };

function createDevice(server: FakeSimperium, { state = emptyState(), persistence = noPersistence, token = 'token' } = {}) {
  let connection!: FakeConnection;
  const events = {
    onNotesChanged: vi.fn(),
    onStatusChanged: vi.fn(),
    onAuthenticated: vi.fn(),
    onUnauthorized: vi.fn(),
  };
  const sync = new NoteSync({
    state,
    persistence,
    token,
    events,
    connect: (connectionEvents) => (connection = new FakeConnection(server, connectionEvents)),
  });
  const content = (id: string) => sync.notes.get(id)?.content;
  return { sync, connection, events, content, state };
}

const remoteNote = (content: string, members = {}) => ({
  // The date comes first on purpose: the merge must not depend on the order of the members.
  modificationDate: 1,
  content,
  creationDate: 1,
  deleted: false,
  publishURL: '',
  shareURL: '',
  systemTags: [],
  tags: [],
  ...members,
});

describe('NoteSync', () => {
  let server: FakeSimperium;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    server = new FakeSimperium();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('downloads every page of notes', () => {
    server = new FakeSimperium('token', 'someone@example.com', 2);
    for (let index = 0; index < 5; index += 1) {
      server.edit(`n${index}`, remoteNote(`Note ${index}`));
    }
    const { sync, events } = createDevice(server);
    sync.start();
    expect([...sync.notes.values()].map((note) => note.content)).toEqual([0, 1, 2, 3, 4].map((n) => `Note ${n}`));
    expect(events.onAuthenticated).toHaveBeenCalledWith('someone@example.com');
    expect(sync.isIndexing).toBe(false);
    expect(sync.isOnline).toBe(true);
  });

  it('works with an account without notes', () => {
    const { sync, content } = createDevice(server);
    sync.start();
    server.edit('n1', remoteNote('First'));
    expect(content('n1')).toBe('First');
  });

  it('reports a rejected token', () => {
    const { sync, events } = createDevice(server, { token: 'old' });
    sync.start();
    expect(events.onUnauthorized).toHaveBeenCalledOnce();
  });

  it('sends a new note after a pause and with every member', () => {
    const { sync } = createDevice(server);
    sync.start();
    const id = sync.createNote('Hello');
    expect(server.note(id)).toBeUndefined();
    expect(sync.pendingCount).toBe(1);
    vi.advanceTimersByTime(2_000);
    expect(server.note(id)).toMatchObject({
      content: 'Hello', deleted: false, publishURL: '', shareURL: '', systemTags: [], tags: [],
    });
    expect(sync.pendingCount).toBe(0);
  });

  it('sends regularly while typing does not stop', () => {
    const { sync } = createDevice(server);
    sync.start();
    const id = sync.createNote('0');
    for (let second = 1; second <= 21; second += 1) {
      vi.advanceTimersByTime(1_000);
      sync.updateContent(id, String(second));
    }
    vi.advanceTimersByTime(0);
    expect(server.note(id)?.content).toBeDefined();
  });

  it('pins and trashes at once, keeping other tags and unknown members', () => {
    server.edit('n1', remoteNote('Note', { systemTags: ['markdown'], future: { a: 1 } }));
    const { sync } = createDevice(server);
    sync.start();
    sync.setPinned('n1', true);
    expect(server.note('n1')).toMatchObject({ systemTags: ['markdown', 'pinned'], future: { a: 1 } });
    sync.setPinned('n1', false);
    sync.setTrashed('n1', true);
    expect(server.note('n1')).toMatchObject({ systemTags: ['markdown'], deleted: true, content: 'Note' });
  });

  it('merges a remote change with text that was not sent yet', () => {
    server.edit('n1', remoteNote('one two'));
    const { sync, content } = createDevice(server);
    sync.start();
    sync.updateContent('n1', 'one two LOCAL');
    server.edit('n1', { content: 'REMOTE one two', modificationDate: 5 });
    expect(content('n1')).toBe('REMOTE one two LOCAL');
    vi.advanceTimersByTime(2_000);
    expect(server.note('n1')?.content).toBe('REMOTE one two LOCAL');
    expect(sync.pendingCount).toBe(0);
  });

  it('keeps two devices equal after both edit offline', () => {
    server.edit('n1', remoteNote('one two three'));
    const a = createDevice(server);
    const b = createDevice(server);
    a.sync.start();
    b.sync.start();
    a.connection.stop();
    b.connection.stop();
    a.sync.updateContent('n1', 'A one two three');
    b.sync.updateContent('n1', 'one two three B');
    b.sync.setPinned('n1', true);
    vi.advanceTimersByTime(3_000);
    a.connection.start();
    b.connection.start();
    vi.advanceTimersByTime(10_000);
    expect(server.note('n1')).toMatchObject({ content: 'A one two three B', systemTags: ['pinned'] });
    expect(a.content('n1')).toBe('A one two three B');
    expect(b.content('n1')).toBe('A one two three B');
    expect(a.sync.pendingCount + b.sync.pendingCount).toBe(0);
  });

  it('does not repeat text when a confirmation is lost', () => {
    server.edit('n1', remoteNote('one'));
    const { sync, connection, content } = createDevice(server);
    sync.start();
    server.losesConfirmations = true;
    sync.updateContent('n1', 'one two');
    vi.advanceTimersByTime(2_000);
    connection.stop();
    server.losesConfirmations = false;
    server.edit('n1', { content: 'zero one two' });
    sync.updateContent('n1', 'one two three');
    connection.start();
    vi.advanceTimersByTime(10_000);
    expect(content('n1')).toBe('zero one two three');
    expect(server.note('n1')?.content).toBe('zero one two three');
    expect(sync.pendingCount).toBe(0);
  });

  it('does not repeat text when the confirmation is lost and everything is downloaded again', () => {
    server.edit('n1', remoteNote('one'));
    const { sync, connection, content } = createDevice(server);
    sync.start();
    server.losesConfirmations = true;
    sync.updateContent('n1', 'one two');
    vi.advanceTimersByTime(2_000);
    connection.stop();
    server.losesConfirmations = false;
    server.forgetsChanges = true;
    sync.updateContent('n1', 'one two three');
    connection.start();
    vi.advanceTimersByTime(20_000);
    expect(content('n1')).toBe('one two three');
    expect(server.note('n1')?.content).toBe('one two three');
    expect(sync.pendingCount).toBe(0);
  });

  it('requests the whole version when a difference does not fit', () => {
    server.edit('n1', remoteNote('one'));
    const { sync, content, state } = createDevice(server);
    sync.start();
    state.ghosts.set('n1', { version: 1, data: { content: 'something else entirely' } });
    server.edit('n1', { content: 'one two' });
    expect(server.received).toContain('0:e:n1.2');
    expect(content('n1')).toBe('one two');
  });

  it('removes notes that were deleted elsewhere', () => {
    server.edit('n1', remoteNote('one'));
    server.edit('n2', remoteNote('two'));
    const { sync, connection, events } = createDevice(server);
    sync.start();
    server.remove('n1');
    expect(sync.notes.has('n1')).toBe(false);
    expect(events.onNotesChanged).toHaveBeenLastCalledWith(['n1'], 'remote');
    connection.stop();
    server.remove('n2');
    server.forgetsChanges = true;
    connection.start();
    expect(sync.notes.size).toBe(0);
  });

  it.each([405, 440])('sends the whole note after error %i', (code) => {
    server.edit('n1', remoteNote('one'));
    const { sync } = createDevice(server);
    sync.start();
    server.errors.push(code);
    sync.updateContent('n1', 'one two');
    vi.advanceTimersByTime(2_000);
    const last = JSON.parse(server.received.at(-1)!.slice('0:c:'.length));
    expect(last.d).toMatchObject({ content: 'one two', creationDate: 1 });
    expect(server.note('n1')).toMatchObject({ content: 'one two', creationDate: 1 });
    expect(sync.pendingCount).toBe(0);
  });

  it('retries after a server error and keeps refused notes pending', () => {
    server.edit('n1', remoteNote('one'));
    const { sync } = createDevice(server);
    sync.start();
    server.errors.push(503);
    sync.updateContent('n1', 'one two');
    vi.advanceTimersByTime(2_000);
    expect(server.note('n1')?.content).toBe('one');
    vi.advanceTimersByTime(5_000);
    expect(server.note('n1')?.content).toBe('one two');

    server.errors.push(413);
    sync.updateContent('n1', 'too big');
    vi.advanceTimersByTime(60_000);
    expect(sync.hasRefusedChanges).toBe(true);
    expect(sync.pendingCount).toBe(1);
    sync.updateContent('n1', 'smaller');
    vi.advanceTimersByTime(2_000);
    expect(server.note('n1')?.content).toBe('smaller');
    expect(sync.hasRefusedChanges).toBe(false);
  });

  it('gives up on a change that has no effect', () => {
    server.edit('n1', remoteNote('one'));
    const { sync } = createDevice(server);
    sync.start();
    server.errors.push(412);
    sync.updateContent('n1', 'one two');
    vi.advanceTimersByTime(60_000);
    expect(sync.pendingCount).toBe(0);
  });

  describe('with a database', () => {
    let number = 0;

    beforeEach(() => {
      vi.useRealTimers();
    });

    it('continues after a reload with edits made offline and changes without confirmation', async () => {
      const name = `reload-${(number += 1)}`;
      const onError = vi.fn();
      server.edit('n1', remoteNote('one'));
      server.edit('n2', remoteNote('uno'));

      const database = await Database.open(name, onError);
      const before = createDevice(server, { state: await database.load(), persistence: database });
      before.sync.start();
      server.losesConfirmations = true;
      before.sync.updateContent('n1', 'one two');
      before.sync.sendPendingEdits();
      expect(server.note('n1')?.content).toBe('one two');
      before.connection.stop();
      server.losesConfirmations = false;
      before.sync.updateContent('n1', 'one two three');
      before.sync.updateContent('n2', 'uno dos');
      const created = before.sync.createNote('created offline');
      before.sync.stop();
      await database.flush();
      database.close();

      const reopened = await Database.open(name, onError);
      const state = await reopened.load();
      expect(state.dirty).toEqual(new Set(['n1', 'n2', created]));
      expect(state.sent.has('n1')).toBe(true);
      const after = createDevice(server, { state, persistence: reopened });
      const received = server.received.length;
      after.sync.start();
      expect(server.received.slice(received).some((message) => message.startsWith('0:i:'))).toBe(false);
      expect(server.note('n1')?.content).toBe('one two three');
      expect(server.note('n2')?.content).toBe('uno dos');
      expect(server.note(created)?.content).toBe('created offline');
      expect(after.sync.pendingCount).toBe(0);

      await reopened.clear();
      expect(await reopened.load()).toEqual(emptyState());
      reopened.close();
      expect(onError).not.toHaveBeenCalled();
    });
  });

  it('converges after random edits, disconnections and lost confirmations', () => {
    let seed = 7;
    const random = (limit: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % limit;
    };
    for (let round = 0; round < 60; round += 1) {
      server = new FakeSimperium();
      server.edit('n1', remoteNote('alpha\nbeta\ngamma\ndelta'));
      const devices = [createDevice(server), createDevice(server), createDevice(server)];
      devices.forEach(({ sync }) => sync.start());
      const words: string[] = [];
      for (let step = 0; step < 25; step += 1) {
        const device = devices[random(3)]!;
        switch (random(7)) {
          case 0:
            device.connection.stop();
            break;
          case 1:
            device.connection.start();
            break;
          case 2:
            server.losesConfirmations = !server.losesConfirmations;
            if (!server.losesConfirmations) {
              devices.forEach(({ connection }) => connection.stop());
            }
            break;
          case 3:
            device.sync.setPinned('n1', random(2) === 0);
            break;
          default: {
            const word = `<${round}-${step}>`;
            const lines = String(device.content('n1')).split('\n');
            const line = random(lines.length);
            lines[line] += word;
            words.push(word);
            device.sync.updateContent('n1', lines.join('\n'));
          }
        }
        vi.advanceTimersByTime(random(4_000));
      }
      server.losesConfirmations = false;
      devices.forEach(({ connection }) => connection.stop());
      for (let pass = 0; pass < 2; pass += 1) {
        devices.forEach(({ connection }) => connection.start());
        vi.advanceTimersByTime(60_000);
      }
      const final = String(server.note('n1')?.content);
      for (const device of devices) {
        expect(device.content('n1')).toBe(final);
        expect(device.sync.pendingCount).toBe(0);
      }
      for (const word of words) {
        expect(final.split(word), `round ${round}, ${word}`).toHaveLength(2);
      }
    }
  });
});
