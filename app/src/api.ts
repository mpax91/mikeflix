export const API = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? 'http://localhost:8787';

export interface Item {
  id: string;
  k: 'm' | 's';
  t: string;
  y: number | null;
  g: string[];
  s: string;
  r: number | null;
  cr: string | null;
  min: number; // movie runtime, or average episode for shows
  eps?: number;
  ss?: number;
  a: string | null;
  p: 0 | 1;
  st?: string | null;
  c?: string[]; // top-billed cast
  d?: string[]; // directors
  col?: string[]; // collections
  ir?: number; // IMDb rating
  rc?: number; // Rotten Tomatoes critics %
  ra?: number; // Rotten Tomatoes audience %
}

export interface Episode {
  id: string;
  n: number | null;
  t: string;
  min: number;
  s: string;
  p: 0 | 1;
}
export interface Detail extends Omit<Item, 's' | 'a' | 'eps' | 'ss' | 'c' | 'd' | 'col'> {
  summary: string | null;
  cast: { n: string; r?: string }[];
  directors: string[];
  writers: string[];
  collections: string[];
  seasons: { n: number; episodes: Episode[] }[];
}

export interface Req {
  id: string;
  createdAt: string;
  title: string;
  year: number | null;
  type: string;
  poster: string | null;
  overview: string | null;
  by: string;
  note: string | null;
  votes: number;
  voters: string[];
  status: 'requested' | 'working' | 'added' | 'declined' | 'removed';
  statusNote: string | null;
  addedItemId: string | null;
  merged?: boolean;
}

export interface LookupResult {
  tmdbId: number;
  type: 'movie' | 'show';
  title: string;
  year: number | null;
  poster: string | null;
  overview: string;
}

export interface Config {
  appName: string;
  tmdb: boolean;
  machineId: string | null;
}

async function j<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(API + path, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error ?? `Something went wrong (${res.status})`);
  return body as T;
}

export const api = {
  config: () => j<Config>('/api/config'),
  catalog: () => j<{ generatedAt: string; items: Item[] }>('/api/catalog?v=3'),
  item: (id: string) => j<Detail>(`/api/item/${id}`),
  requests: () => j<Req[]>('/api/requests'),
  request: (b: Record<string, unknown>) => j<Req>('/api/requests', { method: 'POST', body: JSON.stringify(b) }),
  vote: (id: string, name: string) => j<Req>(`/api/requests/${id}/vote`, { method: 'POST', body: JSON.stringify({ name }) }),
  lookup: (q: string) => j<{ results: LookupResult[] }>(`/api/lookup?q=${encodeURIComponent(q)}`),
  report: (b: Record<string, unknown>) => j<{ ok: true }>('/api/reports', { method: 'POST', body: JSON.stringify(b) }),
  manage: (key: string) => j<{ requests: Req[]; reports: ManageReport[]; access: ManageAccess[] }>('/api/manage', { headers: { 'x-admin-key': key } }),
  setRequest: (key: string, id: string, status: string, note?: string) =>
    j(`/api/manage/requests/${id}`, { method: 'PATCH', headers: { 'x-admin-key': key }, body: JSON.stringify({ status, note }) }),
  setReport: (key: string, id: string, status: string) => j(`/api/manage/reports/${id}`, { method: 'PATCH', headers: { 'x-admin-key': key }, body: JSON.stringify({ status }) }),
  warm: (key: string, cursor: string) => j<{ next: string | null; stored: number; checked: number }>(`/api/manage/warm?cursor=${encodeURIComponent(cursor)}`, { method: 'POST', headers: { 'x-admin-key': key } }),
  trending: () => j<{ ok: boolean; items: { id: string; people: number }[] }>('/api/trending'),
  me: (userToken: string) =>
    j<{ hasAccess: boolean; watched?: Record<string, number>; continue?: { id: string; ep: { id: string; s: number; e: number; t: string } | null; pct: number }[]; stats?: { minutes: number; titles: number } }>('/api/me', {
      headers: { 'x-plex-user-token': userToken },
    }),
  watchlist: (userToken: string) => j<{ ids: string[] }>('/api/me/watchlist', { headers: { 'x-plex-user-token': userToken } }),
  setWatchlist: (userToken: string, id: string, add: boolean) =>
    j<{ ok: boolean }>('/api/me/watchlist', { method: 'POST', headers: { 'x-plex-user-token': userToken }, body: JSON.stringify({ id, add }) }),
  setSeen: (userToken: string, id: string, seen: boolean) =>
    j<{ ok: boolean }>('/api/me/seen', { method: 'POST', headers: { 'x-plex-user-token': userToken }, body: JSON.stringify({ id, seen }) }),
  access: (b: { name: string; plexUser: string; note?: string }, userToken?: string) =>
    j<{ ok: boolean; already?: boolean }>('/api/access', { method: 'POST', headers: userToken ? { 'x-plex-user-token': userToken } : {}, body: JSON.stringify(b) }),
  setAccess: (key: string, id: string, status: string) => j(`/api/manage/access/${id}`, { method: 'PATCH', headers: { 'x-admin-key': key }, body: JSON.stringify({ status }) }),
  checkArrivals: (key: string) => j<{ added: number }>('/api/manage/check-arrivals', { method: 'POST', headers: { 'x-admin-key': key } }),
};

export interface ManageAccess {
  id: string;
  created_at: string;
  name: string;
  plex_user: string;
  verified: number;
  note: string | null;
  status: string;
}

export interface ManageReport {
  id: string;
  createdAt: string;
  itemId: string;
  label: string;
  category: string;
  note: string | null;
  by: string;
  status: string;
}

export const thumb = (id: string, w = 360) => `${API}/api/thumb/${id}?w=${w}`;

export function plexLink(machineId: string | null, id: string): string {
  if (!machineId) return 'https://app.plex.tv/desktop';
  return `https://app.plex.tv/desktop/#!/server/${machineId}/details?key=${encodeURIComponent('/library/metadata/' + id)}`;
}

// ---------- tiny local store ----------
export const local = {
  get<T>(k: string, d: T): T {
    try {
      const v = localStorage.getItem('fam:' + k);
      return v == null ? d : (JSON.parse(v) as T);
    } catch {
      return d;
    }
  },
  set(k: string, v: unknown) {
    try {
      localStorage.setItem('fam:' + k, JSON.stringify(v));
    } catch {
      /* private mode */
    }
  },
};
