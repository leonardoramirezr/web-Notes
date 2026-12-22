export type Route = { name: 'list' } | { name: 'new' } | { name: 'note'; id: string };

function parse(hash: string): Route {
  const [, name, id] = hash.split('/');
  if (name === 'note' && id) {
    return { name: 'note', id: decodeURIComponent(id) };
  }
  return name === 'new' ? { name: 'new' } : { name: 'list' };
}

function format(route: Route): string {
  return route.name === 'note' ? `#/note/${encodeURIComponent(route.id)}` : route.name === 'new' ? '#/new' : '#/';
}

/** The screen on display, kept in the hash so every address works on a static host. */
class Router {
  route = $state.raw<Route>(parse(location.hash));
  /** Changes when another note is opened, but not when a new note gets its identifier. */
  editorKey = $state(0);

  constructor() {
    const read = () => this.show(parse(location.hash));
    addEventListener('popstate', read);
    addEventListener('hashchange', read);
  }

  open(route: Route): void {
    // Going from note to note on a wide screen should not fill the history.
    const replaces = this.route.name !== 'list' && route.name !== 'list';
    if (replaces) {
      history.replaceState(history.state, '', format(route));
    } else {
      history.pushState({ insideApp: true }, '', format(route));
    }
    this.show(route);
  }

  /** Returns to the list without leaving the app. */
  close(): void {
    if ((history.state as { insideApp?: boolean } | null)?.insideApp) {
      history.back();
    } else {
      history.replaceState(null, '', format({ name: 'list' }));
    }
    this.show({ name: 'list' });
  }

  /** The new note on display was saved for the first time. */
  noteCreated(id: string): void {
    this.route = { name: 'note', id };
    history.replaceState(history.state, '', format(this.route));
  }

  private show(route: Route): void {
    const current = this.route;
    if (route.name === current.name && (route.name !== 'note' || route.id === (current as { id: string }).id)) {
      return;
    }
    this.route = route;
    this.editorKey += 1;
  }
}

export const router = new Router();
