import { useSyncExternalStore } from 'react';
import { api, local, type Config, type Item } from './api';

/** One tiny global store: the catalogue, config, the person's first name
 * and their watchlist. Watchlist and name live on the phone only. */
interface State {
  items: Item[] | null;
  byId: Map<string, Item>;
  config: Config;
  error: string | null;
  name: string;
  list: string[];
  toast: string | null;
  plex: PlexUser | null;
  me: Me | null;
  trending: string[];
  drawer: boolean;
  seen: string[]; // titles marked "Seen it" on this phone
  access: null | { mode: 'gate' | 'form'; url?: string };
}

export interface PlexUser {
  token: string;
  name: string;
  thumb: string | null;
}
export interface Me {
  watched: Record<string, number>; // id → 1 (movie) or fraction (show)
  cont: { id: string; ep: { id: string; s: number; e: number; t: string } | null; pct: number }[];
  stats: { minutes: number; titles: number };
  at: number;
  noAccess?: boolean;
}

let state: State = {
  items: null,
  byId: new Map(),
  config: { appName: 'MikeFlix', tmdb: false, machineId: null },
  error: null,
  name: local.get('name', ''),
  list: local.get<string[]>('list', []),
  toast: null,
  plex: local.get<PlexUser | null>('plex', null),
  me: local.get<Me | null>('me', null),
  trending: [],
  drawer: false,
  seen: local.get<string[]>('seen', []),
  access: null,
};
const subs = new Set<() => void>();
function set(p: Partial<State>) {
  state = { ...state, ...p };
  subs.forEach((f) => f());
}
export function useStore(): State {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => state,
  );
}
export const getState = () => state;

export async function load() {
  // Show yesterday's catalogue instantly, refresh behind it.
  const cached = local.get<Item[] | null>('catalog', null);
  if (cached?.length) set({ items: cached, byId: new Map(cached.map((i) => [i.id, i])) });
  api.config().then((config) => set({ config })).catch(() => {});
  api
    .trending()
    .then((t) => set({ trending: t.items.map((x) => x.id) }))
    .catch(() => {});
  try {
    const { items } = await api.catalog();
    set({ items, byId: new Map(items.map((i) => [i.id, i])), error: null });
    local.set('catalog', items);
  } catch (e) {
    if (!cached?.length) set({ error: (e as Error).message });
  }
}

export function setPlex(plex: PlexUser | null) {
  local.set('plex', plex);
  set({ plex });
}
export function setMe(me: Me | null) {
  local.set('me', me);
  set({ me });
}
export function setAccessSheet(access: State['access']) {
  set({ access });
}

/** Play: straight to Plex for people who have access; otherwise ask first. */
export function play(url: string) {
  const knows = local.get<boolean>('hasAccess', false) || (state.me && !state.me.noAccess && state.plex);
  if (knows) window.open(url, '_blank', 'noopener');
  else set({ access: { mode: 'gate', url } });
}

export function setDrawer(drawer: boolean) {
  set({ drawer });
}

export function setName(name: string) {
  local.set('name', name);
  set({ name });
}

export function toggleList(id: string) {
  const adding = !state.list.includes(id);
  const list = adding ? [id, ...state.list] : state.list.filter((x) => x !== id);
  local.set('list', list);
  set({ list });
  if (state.plex) {
    // Signed in: My List is the viewer's real Plex Watchlist too.
    api
      .setWatchlist(state.plex.token, id, adding)
      .then(() => toast(adding ? 'Added to your Plex Watchlist' : 'Removed from your Plex Watchlist'))
      .catch(() => toast(adding ? 'Added to My List (Plex Watchlist unavailable for this one)' : 'Removed from My List'));
  } else toast(adding ? 'Added to My List' : 'Removed from My List');
}

/** Has this viewer already seen it? (Plex watch history or "Seen it".) */
export function isSeen(st: { me: Me | null; seen: string[] }, id: string): boolean {
  return st.me?.watched[id] === 1 || st.seen.includes(id);
}

/** "Seen it" toggle. Signed in: also marks it watched/unwatched in Plex. */
export function toggleSeen(id: string) {
  const nowSeen = !isSeen(state, id);
  const seen = nowSeen ? [...state.seen.filter((x) => x !== id), id] : state.seen.filter((x) => x !== id);
  local.set('seen', seen);
  let me = state.me;
  if (me && !nowSeen && me.watched[id] === 1) {
    const watched = { ...me.watched };
    delete watched[id];
    me = { ...me, watched };
    local.set('me', me);
  }
  set({ seen, me });
  if (state.plex) {
    api
      .setSeen(state.plex.token, id, nowSeen)
      .then(() => toast(nowSeen ? 'Marked as watched in Plex' : 'Marked as unwatched'))
      .catch(() => toast(nowSeen ? 'Marked as seen' : 'Unmarked'));
  } else toast(nowSeen ? "Got it, we won't suggest it again" : 'Unmarked');
}

/** Merge the viewer's Plex Watchlist into My List. */
export function mergeList(ids: string[]) {
  const list = [...state.list, ...ids.filter((i) => !state.list.includes(i))];
  local.set('list', list);
  set({ list });
}

let toastTimer = 0;
export function toast(msg: string) {
  set({ toast: msg });
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => set({ toast: null }), 2400);
}

// ---------- hash router ----------
export function useRoute(): string[] {
  const hash = useSyncExternalStore(
    (f) => {
      window.addEventListener('hashchange', f);
      return () => window.removeEventListener('hashchange', f);
    },
    () => location.hash,
  );
  return hash.split('?')[0].replace(/^#\/?/, '').split('/').filter(Boolean);
}
export const go = (path: string) => {
  location.hash = '#/' + path.replace(/^\//, '');
};

/** Detail sheet opens over whatever page you're on: ?t=<id> in the hash. */
export function openTitle(id: string) {
  const [path] = location.hash.split('?');
  location.hash = `${path || '#/'}?t=${id}`;
}
export function closeTitle() {
  const [path] = location.hash.split('?');
  if (history.length > 1 && location.hash.includes('?t=')) history.back();
  else location.hash = path || '#/';
}
export function useOpenTitle(): string | null {
  const hash = useSyncExternalStore(
    (f) => {
      window.addEventListener('hashchange', f);
      return () => window.removeEventListener('hashchange', f);
    },
    () => location.hash,
  );
  const m = hash.match(/[?&]t=([^&]+)/);
  return m ? m[1] : null;
}
