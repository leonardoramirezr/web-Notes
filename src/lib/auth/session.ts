import type { Session } from './loginClient.ts';

const KEY = 'web-notes.session';

/** The Simplenote session of this browser: the account and its sync token. */
export const sessionStore = {
  load(): Session | null {
    try {
      const session = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Session> | null;
      return session?.token ? { username: session.username ?? '', token: session.token } : null;
    } catch {
      return null;
    }
  },

  save(session: Session): void {
    localStorage.setItem(KEY, JSON.stringify(session));
  },

  clear(): void {
    localStorage.removeItem(KEY);
  },
};
