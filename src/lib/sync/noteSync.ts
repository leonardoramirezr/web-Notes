import { PINNED_TAG, withTag } from '../core/systemTags.ts';
import type { Connection, ConnectionEvents } from './connection.ts';
import type { Persistence } from './database.ts';
import { applyDiff, diffObjects, equals, mergeObjects } from './jsondiff.ts';
import type { Ghost, IncomingChange, LocalState, NoteData, OutgoingChange } from './types.ts';

/** The production Simperium app of Simplenote. */
export const SIMPLENOTE_APP_ID = 'chalk-bump-f49';
const BUCKET_NAME = 'note';
const INDEX_PAGE_SIZE = 100;

/** Edits are sent when typing stops, and regularly while it does not, like the official apps do. */
const SEND_DELAY = 2_000;
const MAXIMUM_SEND_DELAY = 21_000;
/** How long to wait for an answer that the server normally sends at once. */
const REPLY_TIMEOUT = 8_000;
const RETRY_DELAY = 5_000;

/** Error codes of rejected changes. */
const ChangeError = {
  notFound: 404,
  invalidVersion: 405,
  duplicate: 409,
  empty: 412,
  invalidDiff: 440,
} as const;

export type NoteChangeOrigin = 'local' | 'remote';

export interface NoteSyncEvents {
  onNotesChanged(ids: string[], origin: NoteChangeOrigin): void;
  /** The connection, the download or the number of pending changes changed. */
  onStatusChanged(): void;
  /** The server accepted the token of this account. */
  onAuthenticated(account: string): void;
  /** The server rejected the token; the user has to log in again. */
  onUnauthorized(): void;
}

export interface NoteSyncOptions {
  state: LocalState;
  persistence: Persistence;
  token: string;
  connect(events: ConnectionEvents): Pick<Connection, 'start' | 'stop' | 'send' | 'retry'>;
  events: NoteSyncEvents;
}

interface IndexPage {
  index: { id: string; v: number; d: Record<string, unknown> }[];
  current?: string;
  mark?: string;
}

/**
 * Keeps the notes on this device and the Simplenote server equal, using Simperium's protocol.
 *
 * Every note has a ghost: the last version that the server confirmed. Local edits are sent as the difference
 * from it, one change per note at a time. Changes from other devices are merged with edits that were not
 * confirmed yet. Everything happens in memory and in order; `persistence` stores it afterwards.
 */
export class NoteSync {
  private readonly state: LocalState;
  private readonly persistence: Persistence;
  private readonly events: NoteSyncEvents;
  private readonly connection: ReturnType<NoteSyncOptions['connect']>;
  private readonly clientId = `web-${crypto.randomUUID()}`;
  private readonly token: string;

  private connected = false;
  /** Whether changes can be sent: the server's own changes were received first. */
  private ready = false;
  private index: { seen: Set<string>; changeVersion: string | null; pages: number } | null = null;
  /** Changes received while the notes are being downloaded. */
  private heldChanges: IncomingChange[] = [];
  private justIndexed = false;
  /** Whole versions requested because a difference could not be applied, and whether they include a sent change. */
  private readonly requested = new Map<string, boolean>();
  /** The newest change version seen; stored once nothing is missing. */
  private newestChangeVersion: string | null = null;

  /** Notes whose edits wait for a pause in typing. */
  private readonly waiting = new Map<string, { timer: ReturnType<typeof setTimeout>; deadline: number }>();
  /** Notes that the server refused; they are tried again after the next edit or connection. */
  private readonly refused = new Set<string>();
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();
  private readyTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: NoteSyncOptions) {
    this.state = options.state;
    this.persistence = options.persistence;
    this.events = options.events;
    this.token = options.token;
    this.connection = options.connect({
      onOpen: () => this.authenticate(),
      onClose: () => this.disconnected(),
      onMessage: (message) => this.receive(message),
    });
  }

  start(): void {
    this.connection.start();
  }

  stop(): void {
    this.connection.stop();
    for (const { timer } of this.waiting.values()) {
      clearTimeout(timer);
    }
    for (const timer of this.timers) {
      clearTimeout(timer);
    }
    this.waiting.clear();
    this.timers.clear();
    clearTimeout(this.readyTimer);
  }

  // MARK: Reading

  get notes(): ReadonlyMap<string, NoteData> {
    return this.state.notes;
  }

  /** Whether this device receives and sends changes right now. */
  get isOnline(): boolean {
    return this.connected && (this.ready || this.index !== null);
  }

  /** Whether all the notes are being downloaded. */
  get isIndexing(): boolean {
    return this.index !== null;
  }

  /** Notes with changes that the server has not confirmed. */
  get pendingCount(): number {
    return this.state.dirty.size;
  }

  get hasRefusedChanges(): boolean {
    return this.refused.size > 0;
  }

  // MARK: Local changes

  createNote(content: string): string {
    const id = crypto.randomUUID();
    const now = Date.now() / 1000;
    this.edit(id, {
      content,
      creationDate: now,
      modificationDate: now,
      deleted: false,
      publishURL: '',
      shareURL: '',
      systemTags: [],
      tags: [],
    });
    this.sendAfterPause(id);
    return id;
  }

  updateContent(id: string, content: string): void {
    const note = this.state.notes.get(id);
    if (note && note.content !== content) {
      this.edit(id, { ...note, content, modificationDate: Date.now() / 1000 });
      this.sendAfterPause(id);
    }
  }

  setPinned(id: string, pinned: boolean): void {
    const note = this.state.notes.get(id);
    if (note) {
      const systemTags = withTag(note.systemTags ?? [], PINNED_TAG, pinned);
      this.edit(id, { ...note, systemTags, modificationDate: Date.now() / 1000 });
      this.push(id);
    }
  }

  setTrashed(id: string, trashed: boolean): void {
    const note = this.state.notes.get(id);
    if (note) {
      this.edit(id, { ...note, deleted: trashed, modificationDate: Date.now() / 1000 });
      this.push(id);
    }
  }

  /** Sends edits without waiting for a pause, for example when the note is closed. */
  sendPendingEdits(): void {
    for (const id of [...this.waiting.keys()]) {
      this.push(id);
    }
  }

  private edit(id: string, note: NoteData): void {
    this.setNote(id, note);
    this.setDirty(id, true);
    this.refused.delete(id);
    this.events.onNotesChanged([id], 'local');
    this.events.onStatusChanged();
  }

  private sendAfterPause(id: string): void {
    const previous = this.waiting.get(id);
    clearTimeout(previous?.timer);
    const now = Date.now();
    const deadline = previous?.deadline ?? now + MAXIMUM_SEND_DELAY;
    const timer = setTimeout(() => this.push(id), Math.max(0, Math.min(SEND_DELAY, deadline - now)));
    this.waiting.set(id, { timer, deadline });
  }

  // MARK: Sending

  /** Sends what changed in the note since its ghost. One change per note travels at a time. */
  private push(id: string): void {
    clearTimeout(this.waiting.get(id)?.timer);
    this.waiting.delete(id);
    if (!this.ready || this.state.sent.has(id)) {
      return; // `becomeReady` or `settle` sends it later.
    }
    const note = this.state.notes.get(id);
    if (!note) {
      this.setDirty(id, false);
      return;
    }
    const ghost = this.state.ghosts.get(id);
    const difference = diffObjects(ghost?.data ?? {}, note);
    if (Object.keys(difference).length === 0) {
      this.setDirty(id, false);
      this.events.onStatusChanged();
      return;
    }
    const change: OutgoingChange = { o: 'M', id, ccid: crypto.randomUUID(), v: difference };
    if (ghost) {
      change.sv = ghost.version;
    }
    this.transmit(change);
  }

  private transmit(change: OutgoingChange): void {
    this.state.sent.set(change.id, change);
    this.persistence.put('sent', change.id, change);
    this.connection.send(`c:${JSON.stringify(change)}`);
  }

  /** After the server answered: the note is up to date, or has newer edits to send. */
  private settle(id: string): void {
    const note = this.state.notes.get(id);
    const ghost = this.state.ghosts.get(id);
    if (!note || (ghost && equals(note, ghost.data))) {
      clearTimeout(this.waiting.get(id)?.timer);
      this.waiting.delete(id);
      this.setDirty(id, false);
    } else if (this.state.dirty.has(id) && !this.waiting.has(id) && !this.refused.has(id)) {
      this.push(id);
    }
    this.events.onStatusChanged();
  }

  // MARK: Connection

  private authenticate(): void {
    this.connected = true;
    const init = {
      name: BUCKET_NAME,
      clientid: this.clientId,
      api: '1.1',
      token: this.token,
      app_id: SIMPLENOTE_APP_ID,
      library: 'node-simperium',
      version: '0.0.1',
    };
    this.connection.send(`init:${JSON.stringify(init)}`);
  }

  private disconnected(): void {
    this.connected = false;
    this.ready = false;
    this.index = null;
    this.heldChanges = [];
    this.justIndexed = false;
    // Versions that did not arrive are requested again: the stored change version still precedes them.
    this.requested.clear();
    this.newestChangeVersion = null;
    clearTimeout(this.readyTimer);
    this.events.onStatusChanged();
  }

  private receive(message: string): void {
    const marker = message.indexOf(':');
    const data = message.slice(marker + 1);
    switch (message.slice(0, marker)) {
      case 'auth':
        this.receiveAuthentication(data);
        break;
      case 'i':
        this.receiveIndexPage(JSON.parse(data) as IndexPage);
        break;
      case 'c':
        this.receiveChanges(JSON.parse(data) as IncomingChange[]);
        break;
      case 'e':
        this.receiveVersion(data);
        break;
      case 'cv':
        this.receiveUnknownChangeVersion();
        break;
    }
  }

  private receiveAuthentication(data: string): void {
    if (data.startsWith('{')) {
      const { code } = JSON.parse(data) as { code?: number };
      if (code !== undefined && code >= 500) {
        this.connection.retry();
      } else {
        this.connection.stop();
        this.events.onUnauthorized();
      }
      return;
    }
    this.events.onAuthenticated(data);
    if (this.state.changeVersion === null) {
      this.startIndexing();
    } else {
      this.requestChanges(this.state.changeVersion);
    }
    this.events.onStatusChanged();
  }

  /** Asks for everything that happened after `changeVersion`. */
  private requestChanges(changeVersion: string): void {
    this.connection.send(`cv:${changeVersion}`);
    clearTimeout(this.readyTimer);
    this.readyTimer = setTimeout(() => this.becomeReady(), REPLY_TIMEOUT);
  }

  private receiveUnknownChangeVersion(): void {
    if (this.justIndexed) {
      this.becomeReady();
    } else {
      this.startIndexing();
    }
  }

  private becomeReady(): void {
    clearTimeout(this.readyTimer);
    if (this.ready || !this.connected) {
      return;
    }
    this.ready = true;
    this.justIndexed = false;
    this.refused.clear();
    // The server ignores the ones it already has, because their `ccid` does not change.
    for (const change of this.state.sent.values()) {
      this.connection.send(`c:${JSON.stringify(change)}`);
    }
    for (const id of [...this.state.dirty]) {
      if (!this.waiting.has(id)) {
        this.push(id);
      }
    }
    this.events.onStatusChanged();
  }

  // MARK: Downloading everything

  private startIndexing(): void {
    this.ready = false;
    clearTimeout(this.readyTimer);
    this.requested.clear();
    this.index = { seen: new Set(), changeVersion: null, pages: 0 };
    this.requestIndexPage('');
    this.events.onStatusChanged();
  }

  private requestIndexPage(mark: string): void {
    this.connection.send(`i:1:${mark}::${INDEX_PAGE_SIZE}`);
  }

  private receiveIndexPage(page: IndexPage): void {
    if (!this.index) {
      return;
    }
    this.index.pages += 1;
    // Changes made during the download are requested afterwards, so the first page's version is the safe one.
    this.index.changeVersion ??= page.current ?? null;
    const changed: string[] = [];
    for (const { id, v: version, d: data } of page.index) {
      this.index.seen.add(id);
      if (this.state.ghosts.get(id)?.version !== version && this.mergeRemoteVersion(id, version, data)) {
        changed.push(id);
      }
    }
    if (changed.length > 0) {
      this.events.onNotesChanged(changed, 'remote');
    }
    if (page.mark) {
      this.requestIndexPage(page.mark);
    } else {
      this.finishIndexing(this.index);
    }
  }

  private finishIndexing(index: NonNullable<NoteSync['index']>): void {
    this.index = null;
    this.justIndexed = true;
    const missing = [...this.state.ghosts.keys()].filter((id) => !index.seen.has(id));
    for (const id of missing) {
      if (this.state.dirty.has(id)) {
        // Deleted elsewhere but edited here: without its ghost it is created again.
        this.setGhost(id, null);
        this.clearSent(id);
      } else {
        this.forget(id);
      }
    }
    if (missing.length > 0) {
      this.events.onNotesChanged(missing, 'remote');
    }
    this.newestChangeVersion = index.changeVersion;
    this.storeChangeVersion();
    const held = this.heldChanges;
    this.heldChanges = [];
    this.applyChanges(held);
    if (index.pages > 1 && index.changeVersion !== null) {
      this.requestChanges(index.changeVersion);
    } else {
      this.becomeReady();
    }
    this.events.onStatusChanged();
  }

  // MARK: Receiving changes

  private receiveChanges(changes: IncomingChange[]): void {
    if (this.index) {
      this.heldChanges.push(...changes);
      return;
    }
    this.applyChanges(changes);
    this.becomeReady();
  }

  private applyChanges(changes: IncomingChange[]): void {
    const changed = changes.filter((change) => this.applyChange(change)).map((change) => change.id);
    if (changed.length > 0) {
      this.events.onNotesChanged([...new Set(changed)], 'remote');
    }
    this.storeChangeVersion();
  }

  /** Returns whether the note on this device changed. */
  private applyChange(change: IncomingChange): boolean {
    const { id } = change;
    const sent = this.state.sent.get(id);
    const own = sent !== undefined && (change.ccids ?? []).includes(sent.ccid);
    if (change.error !== undefined) {
      if (own) {
        this.receiveError(change.error, sent);
      }
      return false;
    }
    this.newestChangeVersion = change.cv ?? this.newestChangeVersion;
    if (change.o === '-') {
      return this.forget(id);
    }
    const ghost = this.state.ghosts.get(id);
    const version = change.ev ?? 0;
    if (ghost && version <= ghost.version) {
      if (own) {
        this.clearSent(id);
        this.settle(id);
      }
      return false;
    }
    if ((change.sv ?? 0) === (ghost?.version ?? 0)) {
      try {
        const data = applyDiff(ghost?.data ?? {}, change.v ?? {});
        return this.acceptVersion(id, version, data, own);
      } catch {
        // The difference does not fit the ghost: get the whole version instead.
      }
    }
    this.requested.set(`${id}.${version}`, own);
    this.connection.send(`e:${id}.${version}`);
    return false;
  }

  /** A whole version of a note, requested by `applyChange`. */
  private receiveVersion(message: string): void {
    const lineEnd = message.indexOf('\n');
    const key = message.slice(0, lineEnd);
    const payload = message.slice(lineEnd + 1);
    const own = this.requested.get(key);
    if (own === undefined) {
      return;
    }
    this.requested.delete(key);
    if (payload === '?') {
      this.startIndexing();
      return;
    }
    const separator = key.lastIndexOf('.');
    const id = key.slice(0, separator);
    const version = Number(key.slice(separator + 1));
    if (version > (this.state.ghosts.get(id)?.version ?? 0)) {
      const { data } = JSON.parse(payload) as { data: Record<string, unknown> };
      const changed = this.mergeRemoteVersion(id, version, data, own);
      if (own) {
        this.clearSent(id);
      }
      if (changed) {
        this.events.onNotesChanged([id], 'remote');
      }
      this.settle(id);
    }
    this.storeChangeVersion();
  }

  private acceptVersion(id: string, version: number, data: Record<string, unknown>, own: boolean): boolean {
    let changed = false;
    if (own) {
      // The note already has these edits, and maybe newer ones.
      this.clearSent(id);
      this.setGhost(id, { version, data });
    } else {
      changed = this.mergeRemoteVersion(id, version, data);
    }
    this.settle(id);
    return changed;
  }

  /** Takes a version made elsewhere, keeping the local edits that are not in it. */
  private mergeRemoteVersion(
    id: string,
    version: number,
    data: Record<string, unknown>,
    includesSent = false,
  ): boolean {
    const note = this.state.notes.get(id);
    const withSent = this.ghostWithSentChange(id);
    // When this version already has the change that was sent, only newer edits are still missing in it.
    const base =
      withSent && (includesSent || withSent.content === data.content)
        ? withSent
        : (this.state.ghosts.get(id)?.data ?? {});
    this.setGhost(id, { version, data });
    const merged = note && this.state.dirty.has(id) ? mergeObjects(base, note, data) : data;
    if (note && equals(note, merged)) {
      return false;
    }
    this.setNote(id, merged as NoteData);
    return true;
  }

  /** The ghost after the change that waits for its confirmation, or null when there is none or it does not fit. */
  private ghostWithSentChange(id: string): Record<string, unknown> | null {
    const sent = this.state.sent.get(id);
    if (!sent) {
      return null;
    }
    try {
      return applyDiff(this.state.ghosts.get(id)?.data ?? {}, sent.v);
    } catch {
      return null;
    }
  }

  // MARK: Rejected changes

  private receiveError(code: number, sent: OutgoingChange): void {
    const { id } = sent;
    if (code === ChangeError.duplicate) {
      // The server already has it, so its confirmation must be among the latest changes.
      if (this.state.changeVersion !== null) {
        this.connection.send(`cv:${this.state.changeVersion}`);
      }
      this.later(REPLY_TIMEOUT, () => {
        if (this.state.sent.get(id) === sent) {
          this.clearSent(id);
          this.settle(id);
        }
      });
    } else if (code === ChangeError.empty) {
      const withSent = this.ghostWithSentChange(id);
      this.clearSent(id);
      if (withSent && equals(this.state.notes.get(id), withSent)) {
        this.setDirty(id, false);
      }
      this.settle(id);
    } else if ((code === ChangeError.invalidVersion || code === ChangeError.invalidDiff) && !sent.d) {
      const note = this.state.notes.get(id);
      if (note) {
        this.transmit({ ...sent, d: note });
      }
    } else if (code === ChangeError.notFound && this.state.ghosts.has(id)) {
      // Deleted elsewhere but edited here: create it again.
      this.clearSent(id);
      this.setGhost(id, null);
      this.settle(id);
    } else if (code >= 500) {
      this.later(RETRY_DELAY, () => {
        if (this.ready && this.state.sent.get(id) === sent) {
          this.transmit(sent);
        }
      });
    } else {
      this.refused.add(id);
      this.clearSent(id);
      this.events.onStatusChanged();
    }
  }

  private later(delay: number, action: () => void): void {
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      action();
    }, delay);
    this.timers.add(timer);
  }

  // MARK: State

  private setNote(id: string, note: NoteData): void {
    this.state.notes.set(id, note);
    this.persistence.put('notes', id, note);
  }

  private setGhost(id: string, ghost: Ghost | null): void {
    if (ghost) {
      this.state.ghosts.set(id, ghost);
      this.persistence.put('ghosts', id, ghost);
    } else if (this.state.ghosts.delete(id)) {
      this.persistence.delete('ghosts', id);
    }
  }

  private clearSent(id: string): void {
    if (this.state.sent.delete(id)) {
      this.persistence.delete('sent', id);
    }
  }

  private setDirty(id: string, dirty: boolean): void {
    if (dirty && !this.state.dirty.has(id)) {
      this.state.dirty.add(id);
      this.persistence.put('dirty', id, true);
    } else if (!dirty && this.state.dirty.delete(id)) {
      this.persistence.delete('dirty', id);
    }
  }

  /** Removes a note that no longer exists on the server. Returns whether it was on this device. */
  private forget(id: string): boolean {
    clearTimeout(this.waiting.get(id)?.timer);
    this.waiting.delete(id);
    this.setGhost(id, null);
    this.clearSent(id);
    this.setDirty(id, false);
    if (!this.state.notes.delete(id)) {
      return false;
    }
    this.persistence.delete('notes', id);
    return true;
  }

  private storeChangeVersion(): void {
    if (this.requested.size === 0 && this.newestChangeVersion !== null) {
      this.state.changeVersion = this.newestChangeVersion;
      this.persistence.setChangeVersion(this.newestChangeVersion);
    }
  }
}
