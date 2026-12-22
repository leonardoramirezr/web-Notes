import { openDB, type IDBPDatabase } from 'idb';
import type { Ghost, LocalState, NoteData, OutgoingChange } from './types.ts';

const VERSION = 1;
const STORES = ['notes', 'ghosts', 'sent', 'dirty', 'meta'] as const;
const CHANGE_VERSION = 'changeVersion';
/** Writes are grouped for this long, so typing does not start a transaction per key press. */
const WRITE_DELAY = 50;

type StoreName = (typeof STORES)[number];

/** What sync needs to keep between visits. */
export interface Persistence {
  put(store: StoreName, key: string, value: unknown): void;
  delete(store: StoreName, key: string): void;
  setChangeVersion(version: string | null): void;
}

/**
 * The copy of the notes on this device. Sync works in memory and writes here afterwards. Writes keep their
 * order and each group is one transaction, so the database always holds a state that existed in memory.
 */
export class Database implements Persistence {
  private pending = new Map<string, { store: StoreName; key: string; value: unknown }>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private writing: Promise<void> = Promise.resolve();

  private constructor(
    private readonly db: IDBPDatabase,
    private readonly onError: (error: unknown) => void,
  ) {}

  static async open(name: string, onError: (error: unknown) => void): Promise<Database> {
    const db = await openDB(name, VERSION, {
      upgrade(upgrading) {
        for (const store of STORES) {
          upgrading.createObjectStore(store);
        }
      },
    });
    return new Database(db, onError);
  }

  async load(): Promise<LocalState> {
    await this.flush();
    const transaction = this.db.transaction(STORES);
    const entries = async <Value>(store: StoreName): Promise<Map<string, Value>> => {
      const source = transaction.objectStore(store);
      const [keys, values] = await Promise.all([source.getAllKeys(), source.getAll()]);
      return new Map(keys.map((key, index) => [String(key), values[index] as Value]));
    };
    const [notes, ghosts, sent, dirty, meta] = await Promise.all([
      entries<NoteData>('notes'),
      entries<Ghost>('ghosts'),
      entries<OutgoingChange>('sent'),
      entries<true>('dirty'),
      entries<string>('meta'),
    ]);
    return { notes, ghosts, sent, dirty: new Set(dirty.keys()), changeVersion: meta.get(CHANGE_VERSION) ?? null };
  }

  put(store: StoreName, key: string, value: unknown): void {
    this.enqueue(store, key, value);
  }

  delete(store: StoreName, key: string): void {
    this.enqueue(store, key, undefined);
  }

  setChangeVersion(version: string | null): void {
    this.enqueue('meta', CHANGE_VERSION, version ?? undefined);
  }

  /** Writes everything that is pending. */
  flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.pending.size > 0) {
      const writes = [...this.pending.values()];
      this.pending = new Map();
      this.writing = this.write(writes).catch(this.onError);
    }
    return this.writing;
  }

  /** Deletes everything stored on this device. */
  async clear(): Promise<void> {
    this.pending = new Map();
    await this.flush();
    const transaction = this.db.transaction(STORES, 'readwrite');
    await Promise.all([...STORES.map((store) => transaction.objectStore(store).clear()), transaction.done]);
  }

  close(): void {
    this.db.close();
  }

  private enqueue(store: StoreName, key: string, value: unknown): void {
    this.pending.set(`${store}/${key}`, { store, key, value });
    this.timer ??= setTimeout(() => void this.flush(), WRITE_DELAY);
  }

  /** Starts the transaction right away: IndexedDB runs overlapping transactions in the order they started. */
  private async write(writes: { store: StoreName; key: string; value: unknown }[]): Promise<void> {
    const transaction = this.db.transaction(STORES, 'readwrite');
    const requests = writes.map(({ store, key, value }) => {
      const target = transaction.objectStore(store);
      return value === undefined ? target.delete(key) : target.put(value, key);
    });
    // Without this, closing the page before the requests finish would undo them.
    transaction.commit();
    await Promise.all([...requests, transaction.done]);
  }
}
