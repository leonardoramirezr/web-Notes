import type { Session } from '../auth/loginClient.ts';
import { sessionStore } from '../auth/session.ts';
import { notePreview, noteTitle } from '../core/noteText.ts';
import { foldText, matchesWords, searchWords } from '../core/search.ts';
import { PINNED_TAG } from '../core/systemTags.ts';
import { Connection } from '../sync/connection.ts';
import { Database } from '../sync/database.ts';
import { NoteSync, SIMPLENOTE_APP_ID } from '../sync/noteSync.ts';
import type { NoteData } from '../sync/types.ts';
import { router } from './router.svelte.ts';
import { TabLock } from './tabLock.ts';

const DATABASE_NAME = 'web-notes';
const SYNC_URL: string =
  import.meta.env.VITE_SYNC_URL || `wss://api.simperium.com/sock/1/${SIMPLENOTE_APP_ID}/websocket`;
/** Short disconnections are not worth a warning. */
const OFFLINE_NOTICE_DELAY = 4_000;
const NOTICE_DURATION = 2_000;

export type Screen = 'loading' | 'loggedOut' | 'sessionExpired' | 'ready' | 'otherTab' | 'signingOut' | 'failed';

/** A note as the list shows it. */
export interface NoteItem {
  id: string;
  title: string;
  preview: string;
  isPinned: boolean;
  modificationDate: number;
}

/** What is derived from a note. Notes are never modified in place, so it is computed once for each version. */
interface Derived {
  /** The same object while the note does not change, so the list only updates the rows that did. */
  item: NoteItem;
  folded: string | null;
}

/** Application state shared by every screen: session, sync and the list of notes. */
class AppModel {
  screen = $state<Screen>('loading');
  account = $state('');
  failure = $state('');
  storageFailed = $state(false);
  isIndexing = $state(false);
  showsOffline = $state(false);
  pendingCount = $state(0);
  hasRefusedChanges = $state(false);
  search = $state('');
  items = $state.raw<NoteItem[]>([]);
  /** A short message at the bottom of the screen, such as "Copied". */
  notice = $state('');

  private readonly lock = new TabLock(() => this.leaveToOtherTab());
  private database: Database | null = null;
  private sync: NoteSync | null = null;
  private readonly derived = new WeakMap<NoteData, Derived>();
  private readonly remoteListeners = new Set<(ids: string[]) => void>();
  private refreshPlanned = false;
  private offlineTimer: ReturnType<typeof setTimeout> | undefined;
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;

  // MARK: Session

  async start(): Promise<void> {
    await this.lock.acquire(() => {
      this.screen = 'otherTab';
    });
    try {
      this.database = await Database.open(DATABASE_NAME, () => {
        this.storageFailed = true;
      });
      const session = sessionStore.load();
      if (session) {
        await this.startSync(session);
      } else {
        this.screen = 'loggedOut';
      }
    } catch (error) {
      this.failure = String(error);
      this.screen = 'failed';
    }
  }

  async didLogIn(session: Session): Promise<void> {
    const previous = sessionStore.load();
    if (previous && previous.username.toLowerCase() !== session.username.toLowerCase()) {
      // Another account logged in after the session expired: never mix its notes with the old ones.
      await this.database?.clear();
    }
    sessionStore.save(session);
    // Ask the browser not to delete the notes when space runs low.
    void navigator.storage?.persist?.().catch(() => false);
    await this.startSync(session);
  }

  async signOut(): Promise<void> {
    this.screen = 'signingOut';
    this.stopSync();
    sessionStore.clear();
    await this.database?.clear();
    this.account = '';
    this.items = [];
    this.search = '';
    if (router.route.name !== 'list') {
      router.close();
    }
    this.screen = 'loggedOut';
  }

  /** Continues in this tab; the other one shows a notice. */
  useThisTab(): void {
    this.lock.takeOver();
  }

  showNotice(text: string): void {
    this.notice = text;
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => (this.notice = ''), NOTICE_DURATION);
  }

  /** Saves and sends pending edits, because the page may be closed without further notice. */
  saveAll(): void {
    this.sync?.sendPendingEdits();
    void this.database?.flush();
  }

  private async startSync(session: Session): Promise<void> {
    const database = this.database!;
    this.account = session.username;
    this.sync = new NoteSync({
      state: await database.load(),
      persistence: database,
      token: session.token,
      connect: (events) => new Connection(SYNC_URL, events),
      events: {
        onNotesChanged: (ids, origin) => {
          this.planRefresh();
          if (origin === 'remote') {
            this.remoteListeners.forEach((listener) => listener(ids));
          }
        },
        onStatusChanged: () => this.updateStatus(),
        onAuthenticated: (account) => {
          this.account = account;
          sessionStore.save({ ...session, username: account });
        },
        onUnauthorized: () => {
          this.stopSync();
          this.screen = 'sessionExpired';
        },
      },
    });
    this.refresh();
    this.updateStatus();
    this.screen = 'ready';
    this.sync.start();
  }

  private stopSync(): void {
    this.sync?.stop();
    this.sync = null;
    clearTimeout(this.offlineTimer);
  }

  private async leaveToOtherTab(): Promise<void> {
    this.stopSync();
    await this.database?.flush();
    this.database?.close();
    this.database = null;
    this.screen = 'otherTab';
    // Wait for the other tab to close or to give the notes back.
    setTimeout(() => void this.start(), 0);
  }

  private updateStatus(): void {
    const { sync } = this;
    if (!sync) {
      return;
    }
    this.isIndexing = sync.isIndexing;
    this.pendingCount = sync.pendingCount;
    this.hasRefusedChanges = sync.hasRefusedChanges;
    if (sync.isOnline) {
      clearTimeout(this.offlineTimer);
      this.offlineTimer = undefined;
      this.showsOffline = false;
    } else {
      this.offlineTimer ??= setTimeout(() => (this.showsOffline = true), OFFLINE_NOTICE_DELAY);
    }
  }

  // MARK: Notes

  /** The note, or undefined when it was deleted or trashed. */
  note(id: string): NoteData | undefined {
    const note = this.sync?.notes.get(id);
    return note && !note.deleted ? note : undefined;
  }

  createNote(content: string): string {
    return this.sync!.createNote(content);
  }

  updateContent(id: string, content: string): void {
    this.sync?.updateContent(id, content);
  }

  setPinned(id: string, pinned: boolean): void {
    this.sync?.setPinned(id, pinned);
  }

  moveToTrash(id: string): void {
    this.sync?.setTrashed(id, true);
  }

  /** Sends the edits of a note that was closed. */
  sendPendingEdits(): void {
    this.sync?.sendPendingEdits();
  }

  /** Reports the notes changed by other devices. Returns a function that stops doing it. */
  onRemoteChange(listener: (ids: string[]) => void): () => void {
    this.remoteListeners.add(listener);
    return () => this.remoteListeners.delete(listener);
  }

  setSearch(query: string): void {
    this.search = query;
    this.refresh();
  }

  /** Groups the changes that arrive together, such as a page of downloaded notes. */
  private planRefresh(): void {
    if (!this.refreshPlanned) {
      this.refreshPlanned = true;
      queueMicrotask(() => {
        this.refreshPlanned = false;
        this.refresh();
      });
    }
  }

  private refresh(): void {
    const words = searchWords(this.search);
    const items: NoteItem[] = [];
    for (const [id, note] of this.sync?.notes ?? []) {
      if (note.deleted) {
        continue;
      }
      const derived = this.derive(id, note);
      if (words.length > 0 && !matchesWords((derived.folded ??= foldText(note.content ?? '')), words)) {
        continue;
      }
      items.push(derived.item);
    }
    this.items = items.sort((a, b) => b.modificationDate - a.modificationDate);
  }

  private derive(id: string, note: NoteData): Derived {
    let derived = this.derived.get(note);
    if (!derived) {
      const content = note.content ?? '';
      const item = {
        id,
        title: noteTitle(content),
        preview: notePreview(content),
        isPinned: note.systemTags?.includes(PINNED_TAG) ?? false,
        modificationDate: note.modificationDate ?? 0,
      };
      derived = { item, folded: null };
      this.derived.set(note, derived);
    }
    return derived;
  }
}

export const app = new AppModel();
