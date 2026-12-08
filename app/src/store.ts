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
}

let state: State = {
  items: null,
  byId: new Map(),
  config: { appName: 'MikeFlix', tmdb: false, machineId: null },
  error: null,
  name: local.get('name', ''),
  list: local.get<string[]>('list', []),
  toast: null,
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
  try {
    const { items } = await api.catalog();
    set({ items, byId: new Map(items.map((i) => [i.id, i])), error: null });
    local.set('catalog', items);
  } catch (e) {
    if (!cached?.length) set({ error: (e as Error).message });
  }
}

export function setName(name: string) {
  local.set('name', name);
  set({ name });
}

export function toggleList(id: string) {
  const list = state.list.includes(id) ? state.list.filter((x) => x !== id) : [id, ...state.list];
  local.set('list', list);
  set({ list });
  toast(list.includes(id) ? 'Added to My List' : 'Removed from My List');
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
