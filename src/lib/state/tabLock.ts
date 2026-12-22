const NAME = 'web-notes';
const TAKE_OVER = 'take-over';
/** How long another tab has to save its notes before it loses them. */
const RELEASE_TIMEOUT = 3_000;

/**
 * Lets only one tab use the local database at a time: two tabs sending the same pending changes would repeat
 * them. Another tab can ask for it, and the current one saves and lets go.
 */
export class TabLock {
  private readonly channel = new BroadcastChannel(NAME);
  private release: (() => void) | null = null;
  private waiting: AbortController | null = null;
  private acquired: (() => void) | null = null;

  /** `onRequested` must stop using the database; the lock is released when it finishes. */
  constructor(private readonly onRequested: () => Promise<void>) {
    this.channel.onmessage = async (event) => {
      if (event.data === TAKE_OVER && this.release) {
        const release = this.release;
        this.release = null;
        await this.onRequested().finally(release);
      }
    };
  }

  /** Resolves when this tab has the lock. `onBusy` is called when another tab has it. */
  async acquire(onBusy: () => void): Promise<void> {
    if (await this.request({ ifAvailable: true })) {
      return;
    }
    onBusy();
    await new Promise<void>((resolve) => {
      this.acquired = resolve;
      this.waiting = new AbortController();
      void this.request({ signal: this.waiting.signal }).then((acquired) => acquired && resolve());
    });
  }

  /** Asks the other tab for the lock, and takes it if it does not answer. */
  takeOver(): void {
    this.channel.postMessage(TAKE_OVER);
    setTimeout(() => {
      if (!this.release) {
        this.waiting?.abort();
        void this.request({ steal: true }).then(() => this.acquired?.());
      }
    }, RELEASE_TIMEOUT);
  }

  /** Resolves with whether the lock was granted, and keeps it until `release` is called. */
  private request(options: LockOptions): Promise<boolean> {
    return new Promise((resolve) => {
      navigator.locks
        .request(NAME, options, (lock) => {
          resolve(lock !== null);
          return lock && new Promise<void>((release) => (this.release = release));
        })
        .catch(() => {
          resolve(false);
          if (this.release) {
            // Another tab stole the lock.
            this.release = null;
            void this.onRequested();
          }
        });
    });
  }
}
