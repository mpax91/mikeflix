import { Hono } from 'hono';

/** MikeFlix API — a small public, read-mostly Worker in front of the
 * Plex mirror MikeOS keeps in D1. What it exposes on purpose:
 *   titles, years, genres, summaries, ratings, runtimes, posters, episodes.
 * What it never exposes: file paths, watch history, the Plex token, or
 * any MikeOS table other than plex_libraries / plex_items. */

export interface Env {
  DB: D1Database;
  POSTERS?: R2Bucket;
  APP_NAME: string;
  ALLOWED_ORIGINS: string;
  HIDDEN_LIBRARIES: string;
  NOTIFY_EMAIL: string;
  FROM_EMAIL: string;
  APP_URL: string;
  PLEX_SERVER_URL?: string;
  PLEX_TOKEN?: string;
  RESEND_API_KEY?: string;
  ADMIN_KEY?: string;
  TMDB_API_KEY?: string;
}

type C = { Bindings: Env };
const app = new Hono<C>();

// ---------- CORS ----------
app.use('*', async (c, next) => {
  const origin = c.req.header('origin') ?? '';
  const allowed = (c.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const ok = allowed.includes(origin) || /^https:\/\/[a-z0-9-]+\.mikeflix\.pages\.dev$/.test(origin);
  if (c.req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: ok
        ? { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS', 'access-control-allow-headers': 'content-type,x-admin-key,x-plex-user-token', 'access-control-max-age': '86400' }
        : {},
    });
  }
  await next();
  if (ok) {
    c.res.headers.set('access-control-allow-origin', origin);
    c.res.headers.append('vary', 'origin');
  }
});

// ---------- helpers ----------
const now = () => new Date().toISOString();
const uid = () => crypto.randomUUID();

async function sha(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function clean(s: unknown, max: number): string {
  return String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);
}

/** Libraries guests may see: movie + show sections, minus HIDDEN_LIBRARIES. */
async function visibleLibraryIds(env: Env): Promise<string[]> {
  const hidden = new Set((env.HIDDEN_LIBRARIES ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
  const { results } = await env.DB.prepare(`SELECT id, title FROM plex_libraries WHERE library_type IN ('movie','show')`).all<{ id: string; title: string }>();
  return (results ?? []).filter((l) => !hidden.has(l.id.toLowerCase()) && !hidden.has(l.title.toLowerCase())).map((l) => l.id);
}

function inList(ids: string[]): string {
  return ids.length ? ids.map(() => '?').join(',') : "''";
}

/** True when the caller is still under `limit` hits for this action this hour. */
async function rateOk(c: { env: Env; req: { header: (n: string) => string | undefined } }, action: string, limit: number): Promise<{ ok: boolean; ipHash: string }> {
  const ip = c.req.header('cf-connecting-ip') ?? 'local';
  const ipHash = await sha(ip + ':fam');
  const hour = Math.floor(Date.now() / 3600000);
  const bucket = `${action}:${ipHash}:${hour}`;
  const row = await c.env.DB.prepare(
    `INSERT INTO fam_rate (bucket, hits, expires_at) VALUES (?, 1, ?)
     ON CONFLICT(bucket) DO UPDATE SET hits = hits + 1 RETURNING hits`,
  )
    .bind(bucket, (hour + 2) * 3600)
    .first<{ hits: number }>();
  return { ok: (row?.hits ?? 1) <= limit, ipHash };
}

function isAdmin(c: { env: Env; req: { header: (n: string) => string | undefined } }): boolean {
  const k = c.req.header('x-admin-key');
  return !!c.env.ADMIN_KEY && !!k && k === c.env.ADMIN_KEY;
}

async function sendEmail(env: Env, subject: string, html: string): Promise<void> {
  if (!env.RESEND_API_KEY || !env.NOTIFY_EMAIL) return;
  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: env.FROM_EMAIL, to: env.NOTIFY_EMAIL.split(',').map((s) => s.trim()), subject, html }),
    });
  } catch {
    /* email is best-effort; the row is already saved */
  }
}

// ---------- MikeOS tasks ----------
/** Drop a task into MikeOS's task list (same database). Best-effort: if the
 * MikeOS schema ever changes, the request still saves and this just no-ops. */
async function addMikeOSTask(env: Env, title: string, description: string): Promise<string | null> {
  try {
    const id = uid();
    const ts = now();
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const pos = await env.DB.prepare(`SELECT COALESCE(MAX(position), -1) + 1 AS n FROM entities WHERE parent_id IS NULL AND type = 'task'`).first<{ n: number }>();
    await env.DB.prepare(
      `INSERT INTO entities (id, type, title, content, parent_id, is_top_level, status, position, due_date, last_touched, created_at, updated_at, search_text, realm)
       VALUES (?, 'task', ?, ?, NULL, 1, 'open', ?, ?, ?, ?, ?, ?, 'personal')`,
    )
      .bind(id, title, JSON.stringify({ description }), pos?.n ?? 0, today, ts, ts, ts, title)
      .run();
    return id;
  } catch (e) {
    console.log('MikeOS task not created', String(e));
    return null;
  }
}

/** Mark a MikeOS task done (if it's still open) and log the completion. */
async function completeMikeOSTask(env: Env, taskId: string | null | undefined) {
  if (!taskId) return;
  try {
    const t = await env.DB.prepare(`SELECT title, status FROM entities WHERE id = ? AND type = 'task'`).bind(taskId).first<{ title: string; status: string }>();
    if (!t || t.status === 'done') return;
    const ts = now();
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    await env.DB.batch([
      env.DB.prepare(`UPDATE entities SET status = 'done', updated_at = ? WHERE id = ?`).bind(ts, taskId),
      env.DB.prepare('INSERT INTO task_completions (id, entity_id, title, completed_at, completed_date) VALUES (?, ?, ?, ?, ?)').bind(uid(), taskId, t.title, ts, today),
    ]);
  } catch (e) {
    console.log('MikeOS task not completed', String(e));
  }
}

let machineIdCache: string | null = null;
async function machineId(env: Env): Promise<string | null> {
  if (machineIdCache) return machineIdCache;
  try {
    const r = await env.DB.prepare('SELECT machine_id FROM tonight_settings WHERE id = 1').first<{ machine_id: string | null }>();
    if (r?.machine_id) return (machineIdCache = r.machine_id);
  } catch {
    /* MikeOS table missing (local dev) */
  }
  if (!env.PLEX_SERVER_URL || !env.PLEX_TOKEN) return null;
  try {
    const u = new URL('/identity', env.PLEX_SERVER_URL);
    u.searchParams.set('X-Plex-Token', env.PLEX_TOKEN);
    const res = await fetch(u.toString(), { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(5000) });
    const j = (await res.json()) as { MediaContainer?: { machineIdentifier?: string } };
    return (machineIdCache = j.MediaContainer?.machineIdentifier ?? null);
  } catch {
    return null;
  }
}

/** Edge cache with stale-while-revalidate: anything cached is served
 * instantly; once it is older than `ttl` seconds it is rebuilt in the
 * background, so nobody waits on the slow path after the first build. */
async function edgeCached(c: { req: { url: string }; executionCtx: { waitUntil(p: Promise<unknown>): void } }, ttl: number, make: () => Promise<Response>): Promise<Response> {
  const cache = (globalThis as unknown as { caches?: { default: Cache } }).caches?.default;
  const key = new Request(c.req.url, { method: 'GET' });
  // Bodies are read to text once and copied, never tee'd: cloning a large
  // streamed body into cache.put stalled the response for ~30s.
  const build = async (): Promise<{ body: string; status: number; type: string }> => {
    const res = await make();
    return { body: await res.text(), status: res.status, type: res.headers.get('content-type') ?? 'application/json' };
  };
  const store = async (b: { body: string; status: number; type: string }) => {
    if (b.status !== 200 || !cache) return;
    await cache.put(key, new Response(b.body, { headers: { 'content-type': b.type, 'cache-control': 'public, max-age=604800', 'x-built-at': String(Date.now()) } }));
  };
  const hit = cache ? await cache.match(key) : undefined;
  if (hit) {
    const age = (Date.now() - Number(hit.headers.get('x-built-at') ?? 0)) / 1000;
    if (age > ttl) {
      const refresh = build().then(store).catch(() => {});
      try {
        c.executionCtx.waitUntil(refresh);
      } catch {
        /* local dev */
      }
    }
    const out = new Response(hit.body, hit);
    out.headers.set('cache-control', 'public, max-age=60');
    return out;
  }
  const b = await build();
  try {
    c.executionCtx.waitUntil(store(b));
  } catch {
    await store(b);
  }
  return new Response(b.body, { status: b.status, headers: { 'content-type': b.type, 'cache-control': 'public, max-age=60' } });
}

// ---------- config ----------
app.get('/api/config', async (c) => {
  return c.json({ appName: c.env.APP_NAME, tmdb: !!c.env.TMDB_API_KEY, machineId: await machineId(c.env) });
});

// ---------- catalogue ----------
/** The whole browsable catalogue in one compact payload, so search, rows
 * and the picker all run instantly on the phone. Edge-cached 20 minutes. */
app.get('/api/catalog', (c) =>
  edgeCached(c, 1200, async () => {
    const libs = await visibleLibraryIds(c.env);
    // Shows and their episode stats are fetched separately and merged here:
    // one pass over episodes (type index + primary-key join) instead of a
    // three-way join per show, which was far too slow on a big library.
    const [movies, showRows, epStats] = await c.env.DB.batch([
      c.env.DB.prepare(
        `SELECT p.id, p.title, p.year, p.genres, p.summary, p.duration_ms, p.content_rating, p.audience_rating, p.thumb_key, p.added_at, p.studio,
                m.cast_json, m.directors, m.collections, m.imdb_rating, m.rt_critic, m.rt_audience
         FROM plex_items p LEFT JOIN fam_meta m ON m.id = p.id
         WHERE p.type = 'movie' AND p.library_id IN (${inList(libs)})`,
      ).bind(...libs),
      c.env.DB.prepare(
        `SELECT p.id, p.title, p.year, p.genres, p.summary, p.content_rating, p.audience_rating, p.thumb_key, p.studio, p.added_at,
                m.cast_json, m.directors, m.collections, m.imdb_rating, m.rt_critic, m.rt_audience
         FROM plex_items p LEFT JOIN fam_meta m ON m.id = p.id
         WHERE p.type = 'show' AND p.library_id IN (${inList(libs)})`,
      ).bind(...libs),
      c.env.DB.prepare(
        `SELECT se.parent_id AS sid, COUNT(*) AS eps, AVG(e.duration_ms) AS avg_ms,
                COUNT(DISTINCT e.parent_id) AS seasons, MAX(e.added_at) AS last_added
         FROM plex_items e JOIN plex_items se ON se.id = e.parent_id
         WHERE e.type = 'episode'
         GROUP BY se.parent_id`,
      ),
    ]);
    const stats = new Map<string, Record<string, unknown>>();
    for (const r of (epStats.results ?? []) as Record<string, unknown>[]) stats.set(String(r.sid), r);
    const shows = {
      results: ((showRows.results ?? []) as Record<string, unknown>[]).map((sh) => {
        const st = stats.get(String(sh.id)) ?? {};
        const last = String(st.last_added ?? '');
        return { ...sh, eps: st.eps ?? 0, avg_ms: st.avg_ms ?? 0, seasons: st.seasons ?? 0, added_at: last > String(sh.added_at ?? '') ? last : sh.added_at };
      }),
    };
    type Row = Record<string, unknown>;
    const extra = (r: Row) => {
      let cast: { n: string }[] = [];
      try {
        cast = JSON.parse(String(r.cast_json ?? '[]'));
      } catch {
        /* ignore */
      }
      const o: Record<string, unknown> = {};
      if (cast.length) o.c = cast.slice(0, 10).map((x) => x.n);
      if (r.directors) o.d = String(r.directors).split(',').filter(Boolean);
      if (r.collections) o.col = String(r.collections).split(',').filter(Boolean);
      if (r.imdb_rating != null) o.ir = r.imdb_rating;
      if (r.rt_critic != null) o.rc = r.rt_critic;
      if (r.rt_audience != null) o.ra = r.rt_audience;
      return o;
    };
    const short = (s: unknown) => {
      const t = String(s ?? '').replace(/\s+/g, ' ').trim();
      return t.length > 260 ? t.slice(0, 250).replace(/\s\S*$/, '') + '…' : t;
    };
    const items = [
      ...((movies.results ?? []) as Row[]).map((m) => ({
        id: m.id,
        k: 'm',
        t: m.title,
        y: m.year,
        g: String(m.genres ?? '').split(',').map((x) => x.trim()).filter(Boolean),
        s: short(m.summary),
        r: m.audience_rating,
        cr: m.content_rating,
        min: Math.round(Number(m.duration_ms ?? 0) / 60000),
        a: m.added_at,
        p: m.thumb_key ? 1 : 0,
        st: m.studio,
        ...extra(m),
      })),
      ...((shows.results ?? []) as Row[]).map((s) => ({
        id: s.id,
        k: 's',
        t: s.title,
        y: s.year,
        g: String(s.genres ?? '').split(',').map((x) => x.trim()).filter(Boolean),
        s: short(s.summary),
        r: s.audience_rating,
        cr: s.content_rating,
        min: Math.round(Number(s.avg_ms ?? 0) / 60000),
        eps: s.eps,
        ss: s.seasons,
        a: s.added_at,
        p: s.thumb_key ? 1 : 0,
        st: s.studio,
        ...extra(s),
      })),
    ];
    return c.json({ generatedAt: now(), items });
  }),
);

/** Full detail for one title; shows include their seasons and episodes. */
app.get('/api/item/:id', async (c) => {
  const libs = await visibleLibraryIds(c.env);
  const id = c.req.param('id');
  const item = await c.env.DB.prepare(
    `SELECT id, type, title, year, genres, summary, duration_ms, content_rating, audience_rating, studio, thumb_key, library_id
     FROM plex_items WHERE id = ? AND type IN ('movie','show')`,
  )
    .bind(id)
    .first<Record<string, unknown>>();
  if (!item || !libs.includes(String(item.library_id))) return c.json({ error: 'not found' }, 404);
  let seasons: unknown[] = [];
  if (item.type === 'show') {
    const { results } = await c.env.DB.prepare(
      `SELECT e.id, e.title, e.season_number AS s, e.episode_number AS e, e.duration_ms, e.summary, e.thumb_key
       FROM plex_items se JOIN plex_items e ON e.parent_id = se.id AND e.type = 'episode'
       WHERE se.parent_id = ? AND se.type = 'season'
       ORDER BY e.season_number, e.episode_number`,
    )
      .bind(id)
      .all<Record<string, unknown>>();
    const by = new Map<number, unknown[]>();
    for (const r of results ?? []) {
      const s = Number(r.s ?? 0);
      if (!by.has(s)) by.set(s, []);
      by.get(s)!.push({
        id: r.id,
        n: r.e,
        t: r.title,
        min: Math.round(Number(r.duration_ms ?? 0) / 60000),
        s: String(r.summary ?? '').slice(0, 300),
        p: r.thumb_key ? 1 : 0,
      });
    }
    seasons = [...by.entries()].sort((a, b) => (a[0] === 0 ? 999 : a[0]) - (b[0] === 0 ? 999 : b[0])).map(([n, episodes]) => ({ n, episodes }));
  }
  const meta = await c.env.DB.prepare('SELECT * FROM fam_meta WHERE id = ?').bind(id).first<Record<string, unknown>>();
  let cast: unknown[] = [];
  try {
    cast = JSON.parse(String(meta?.cast_json ?? '[]'));
  } catch {
    /* ignore */
  }
  return c.json({
    cast,
    directors: String(meta?.directors ?? '').split(',').filter(Boolean),
    writers: String(meta?.writers ?? '').split(',').filter(Boolean),
    collections: String(meta?.collections ?? '').split(',').filter(Boolean),
    ir: meta?.imdb_rating ?? null,
    rc: meta?.rt_critic ?? null,
    ra: meta?.rt_audience ?? null,
    id: item.id,
    k: item.type === 'movie' ? 'm' : 's',
    t: item.title,
    y: item.year,
    g: String(item.genres ?? '').split(',').map((x) => x.trim()).filter(Boolean),
    summary: item.summary,
    r: item.audience_rating,
    cr: item.content_rating,
    min: Math.round(Number(item.duration_ms ?? 0) / 60000),
    st: item.studio,
    p: item.thumb_key ? 1 : 0,
    seasons,
  });
});

/** Posters. Order: Cloudflare edge cache → R2 (permanent) → the NAS.
 * Sizes snap to three widths. The R2 key includes a hash of Plex's
 * thumb path, so a changed poster in Plex gets fetched fresh. */
const SIZES = [180, 360, 720];
const snap = (want: number) => SIZES.reduce((best, s) => (Math.abs(s - want) < Math.abs(best - want) ? s : best), 360);
const IMG_HEADERS = { 'cache-control': 'public, max-age=2592000, immutable' };

async function posterKey(id: string, thumbKey: string, w: number) {
  return `p/${id}/${w}-${await sha(thumbKey)}.jpg`;
}

async function fetchFromNas(env: Env, thumbKey: string, w: number): Promise<ArrayBuffer | null> {
  if (!env.PLEX_SERVER_URL || !env.PLEX_TOKEN) return null;
  const base = env.PLEX_SERVER_URL.replace(/\/$/, '') + '/';
  const src = new URL(thumbKey, base);
  src.searchParams.set('X-Plex-Token', env.PLEX_TOKEN);
  const t = new URL('/photo/:/transcode', base);
  t.searchParams.set('width', String(w));
  t.searchParams.set('height', String(Math.round(w * 1.5)));
  t.searchParams.set('minSize', '1');
  t.searchParams.set('quality', '80');
  t.searchParams.set('url', src.pathname + src.search);
  t.searchParams.set('X-Plex-Token', env.PLEX_TOKEN);
  try {
    const res = await fetch(t.toString(), { signal: AbortSignal.timeout(15000) });
    if (!res.ok) return null;
    return await res.arrayBuffer();
  } catch {
    return null;
  }
}

app.get('/api/thumb/:id', async (c) => {
  const w = snap(Number(c.req.query('w') ?? 360));
  const id = c.req.param('id');
  const url = new URL(c.req.url);
  url.search = `?w=${w}`;
  const cache = (globalThis as unknown as { caches?: { default: Cache } }).caches?.default;
  const ckey = new Request(url.toString(), { method: 'GET' });
  const hit = cache ? await cache.match(ckey) : undefined;
  if (hit) {
    const r = new Response(hit.body, hit);
    r.headers.set('x-poster-src', 'edge');
    return r;
  }

  const row = await c.env.DB.prepare('SELECT thumb_key, library_id FROM plex_items WHERE id = ?').bind(id).first<{ thumb_key: string | null; library_id: string }>();
  if (!row?.thumb_key) return c.notFound();
  const libs = await visibleLibraryIds(c.env);
  if (!libs.includes(row.library_id)) return c.notFound();

  const rkey = await posterKey(id, row.thumb_key, w);
  let bytes: ArrayBuffer | null = null;
  const stored = c.env.POSTERS ? await c.env.POSTERS.get(rkey) : null;
  if (stored) bytes = await stored.arrayBuffer();
  else {
    bytes = await fetchFromNas(c.env, row.thumb_key, w);
    if (!bytes) return c.notFound();
    if (c.env.POSTERS) c.executionCtx.waitUntil(c.env.POSTERS.put(rkey, bytes, { httpMetadata: { contentType: 'image/jpeg' } }));
  }
  const headers = { 'content-type': 'image/jpeg', ...IMG_HEADERS };
  if (cache) c.executionCtx.waitUntil(cache.put(ckey, new Response(bytes, { headers })));
  return new Response(bytes, { headers: { ...headers, 'x-poster-src': stored ? 'r2' : 'nas' } });
});

/** Store missing posters in R2: titles (180 + 360 wide) in id order from
 * `cursor`. Returns the next cursor, or null when the library is done. */
export async function warmPosters(env: Env, cursor: string, limit: number): Promise<{ next: string | null; stored: number; checked: number }> {
  if (!env.POSTERS) return { next: null, stored: 0, checked: 0 };
  const libs = await visibleLibraryIds(env);
  const { results } = await env.DB.prepare(
    `SELECT id, thumb_key FROM plex_items
     WHERE type IN ('movie','show') AND thumb_key IS NOT NULL AND library_id IN (${inList(libs)}) AND id > ?
     ORDER BY id LIMIT ?`,
  )
    .bind(...libs, cursor, limit)
    .all<{ id: string; thumb_key: string }>();
  const rows = results ?? [];
  let stored = 0;
  // A few at a time so the NAS isn't hammered.
  for (let i = 0; i < rows.length; i += 6) {
    await Promise.all(
      rows.slice(i, i + 6).flatMap((r) =>
        [180, 360].map(async (w) => {
          const key = await posterKey(r.id, r.thumb_key, w);
          if (await env.POSTERS!.head(key)) return;
          const bytes = await fetchFromNas(env, r.thumb_key, w);
          if (bytes) {
            await env.POSTERS!.put(key, bytes, { httpMetadata: { contentType: 'image/jpeg' } });
            stored++;
          }
        }),
      ),
    );
  }
  return { next: rows.length === limit ? rows[rows.length - 1].id : null, stored, checked: rows.length };
}

app.get('/api/poster-count', async (c) => {
  if (!c.env.POSTERS) return c.json({ r2: false });
  let n = 0;
  let cursor: string | undefined;
  do {
    const page = await c.env.POSTERS.list({ prefix: 'p/', cursor, limit: 1000 });
    n += page.objects.length;
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return c.json({ r2: true, stored: n });
});

app.post('/api/manage/warm', async (c) => {
  if (!isAdmin(c)) return c.json({ error: 'nope' }, 401);
  return c.json(await warmPosters(c.env, c.req.query('cursor') ?? '', 60));
});

// ---------- Plex server helpers ----------
async function plexGet(env: Env, path: string, token = env.PLEX_TOKEN, timeout = 20000): Promise<Record<string, any> | null> {
  if (!env.PLEX_SERVER_URL || !token) return null;
  const u = new URL(path, env.PLEX_SERVER_URL.replace(/\/$/, '') + '/');
  u.searchParams.set('X-Plex-Token', token);
  try {
    const res = await fetch(u.toString(), { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(timeout) });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, any>;
  } catch {
    return null;
  }
}

const tags = (arr: unknown, max = 99) =>
  Array.isArray(arr) ? (arr as { tag?: string }[]).map((t) => String(t.tag ?? '').replace(/,/g, ' ').trim()).filter(Boolean).slice(0, max) : [];

/** Pull cast/crew/ratings for up to `limit` titles that have no fam_meta row
 * yet (or whose poster/metadata changed), 40 ids per Plex request. */
export async function enrich(env: Env, limit: number): Promise<{ done: number; remaining: number }> {
  const libs = await visibleLibraryIds(env);
  const { results } = await env.DB.prepare(
    `SELECT p.id, p.thumb_key FROM plex_items p LEFT JOIN fam_meta m ON m.id = p.id
     WHERE p.type IN ('movie','show') AND p.library_id IN (${inList(libs)})
       AND (m.id IS NULL OR COALESCE(m.thumb_key,'') != COALESCE(p.thumb_key,''))
     ORDER BY p.added_at DESC LIMIT ?`,
  )
    .bind(...libs, limit)
    .all<{ id: string; thumb_key: string | null }>();
  const rows = results ?? [];
  let done = 0;
  for (let i = 0; i < rows.length; i += 40) {
    const chunk = rows.slice(i, i + 40);
    const j = await plexGet(env, `/library/metadata/${chunk.map((r) => r.id).join(',')}`, env.PLEX_TOKEN, 30000);
    const md: any[] = j?.MediaContainer?.Metadata ?? [];
    if (!md.length) continue;
    const byId = new Map(md.map((m) => [String(m.ratingKey), m]));
    const stmts: D1PreparedStatement[] = [];
    for (const r of chunk) {
      const m = byId.get(r.id);
      if (!m) continue;
      const cast = (Array.isArray(m.Role) ? m.Role : []).slice(0, 15).map((x: any) => ({ n: String(x.tag ?? ''), r: x.role ? String(x.role) : undefined })).filter((x: any) => x.n);
      let imdb: number | null = null;
      let rtc: number | null = null;
      let rta: number | null = null;
      let tmdb: number | null = null;
      for (const rt of Array.isArray(m.Rating) ? m.Rating : []) {
        const img = String(rt.image ?? '');
        const v = Number(rt.value);
        if (!Number.isFinite(v)) continue;
        if (img.startsWith('imdb://')) imdb = v;
        else if (img.startsWith('rottentomatoes://') && rt.type === 'critic') rtc = Math.round(v * 10);
        else if (img.startsWith('rottentomatoes://') && rt.type === 'audience') rta = Math.round(v * 10);
        else if (img.startsWith('themoviedb://')) tmdb = v;
      }
      // Older Plex agents only expose the top-level fields.
      if (imdb == null && String(m.audienceRatingImage ?? '').startsWith('imdb://') && m.audienceRating != null) imdb = Number(m.audienceRating);
      if (rtc == null && String(m.ratingImage ?? '').startsWith('rottentomatoes://') && m.rating != null) rtc = Math.round(Number(m.rating) * 10);
      if (rta == null && String(m.audienceRatingImage ?? '').startsWith('rottentomatoes://') && m.audienceRating != null) rta = Math.round(Number(m.audienceRating) * 10);
      const imdbId = (Array.isArray(m.Guid) ? m.Guid : []).map((g: any) => String(g.id ?? '')).find((g: string) => g.startsWith('imdb://'))?.slice(7) ?? null;
      stmts.push(
        env.DB.prepare(
          `INSERT INTO fam_meta (id, thumb_key, cast_json, directors, writers, collections, countries, imdb_rating, rt_critic, rt_audience, tmdb_rating, imdb_id, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET thumb_key=excluded.thumb_key, cast_json=excluded.cast_json, directors=excluded.directors, writers=excluded.writers,
             collections=excluded.collections, countries=excluded.countries, imdb_rating=excluded.imdb_rating, rt_critic=excluded.rt_critic,
             rt_audience=excluded.rt_audience, tmdb_rating=excluded.tmdb_rating, imdb_id=excluded.imdb_id, updated_at=excluded.updated_at`,
        ).bind(
          r.id,
          r.thumb_key,
          JSON.stringify(cast),
          tags(m.Director, 4).join(','),
          tags(m.Writer, 4).join(','),
          tags(m.Collection, 8).join(','),
          tags(m.Country, 4).join(','),
          imdb,
          rtc,
          rta,
          tmdb,
          imdbId,
          now(),
        ),
      );
      done++;
    }
    if (stmts.length) await env.DB.batch(stmts);
  }
  const left = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM plex_items p LEFT JOIN fam_meta m ON m.id = p.id
     WHERE p.type IN ('movie','show') AND p.library_id IN (${inList(libs)}) AND (m.id IS NULL OR COALESCE(m.thumb_key,'') != COALESCE(p.thumb_key,''))`,
  )
    .bind(...libs)
    .first<{ n: number }>();
  return { done, remaining: left?.n ?? 0 };
}

app.post('/api/manage/enrich', async (c) => {
  if (!isAdmin(c)) return c.json({ error: 'nope' }, 401);
  return c.json(await enrich(c.env, 400));
});

/** What other people are playing on the server. The owner's own plays
 * (account 1) are left out entirely, so Mike's viewing never shows up. */
app.get('/api/trending', (c) =>
  edgeCached(c, 3600, async () => {
    const since = Math.floor(Date.now() / 1000) - 90 * 86400;
    const j = await plexGet(c.env, `/status/sessions/history/all?sort=viewedAt:desc&viewedAt>=${since}&X-Plex-Container-Start=0&X-Plex-Container-Size=5000`, c.env.PLEX_TOKEN, 25000);
    const rows: any[] = j?.MediaContainer?.Metadata ?? [];
    const score = new Map<string, { plays: number; people: Set<string> }>();
    for (const r of rows) {
      const acct = String(r.accountID ?? '');
      if (!acct || acct === '1') continue;
      const id = r.type === 'episode' ? String(r.grandparentRatingKey ?? '') : String(r.ratingKey ?? '');
      if (!id) continue;
      const e = score.get(id) ?? { plays: 0, people: new Set<string>() };
      e.plays++;
      e.people.add(acct);
      score.set(id, e);
    }
    // Rank by how many different people watched, then by plays.
    const ranked = [...score.entries()]
      .sort((a, b) => b[1].people.size - a[1].people.size || b[1].plays - a[1].plays)
      .slice(0, 20)
      .map(([id, e]) => ({ id, people: e.people.size }));
    return c.json({ ok: !!j, items: ranked });
  }),
);

// ---------- signed-in viewers (optional "Sign in with Plex") ----------
/** Turn a viewer's plex.tv token into the token this server accepts for
 * them. The viewer's token is never stored; it's used for this request only. */
async function viewerServerToken(env: Env, userToken: string): Promise<string | null> {
  const mid = await machineId(env);
  try {
    const res = await fetch('https://clients.plex.tv/api/v2/resources?includeHttps=1', {
      headers: { accept: 'application/json', 'X-Plex-Token': userToken, 'X-Plex-Client-Identifier': 'mikeflix-api', 'X-Plex-Product': 'MikeFlix' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const list = (await res.json()) as { clientIdentifier: string; accessToken?: string; provides: string }[];
    const srv = list.find((r) => r.clientIdentifier === mid);
    return srv?.accessToken ?? null;
  } catch {
    return null;
  }
}

app.get('/api/me', async (c) => {
  const ut = c.req.header('x-plex-user-token');
  if (!ut) return c.json({ error: 'not signed in' }, 401);
  const tok = await viewerServerToken(c.env, ut);
  if (!tok) return c.json({ hasAccess: false });
  const libs = await visibleLibraryIds(c.env);
  const watched: Record<string, 1 | number> = {}; // movie id → 1; show id → fraction watched
  let minutes = 0;
  let titles = 0;
  await Promise.all(
    libs.map(async (sec) => {
      const j = await plexGet(c.env, `/library/sections/${sec}/all?includeGuids=0`, tok, 25000);
      for (const m of (j?.MediaContainer?.Metadata ?? []) as any[]) {
        if (m.type === 'movie' && Number(m.viewCount) > 0) {
          watched[m.ratingKey] = 1;
          minutes += Math.round(Number(m.duration ?? 0) / 60000) * Math.min(3, Number(m.viewCount));
          titles++;
        } else if (m.type === 'show' && Number(m.viewedLeafCount) > 0) {
          const frac = Number(m.viewedLeafCount) / Math.max(1, Number(m.leafCount));
          watched[m.ratingKey] = Math.round(frac * 100) / 100;
          minutes += Number(m.viewedLeafCount) * Math.round(Number(m.duration ?? 0) / 60000);
          titles++;
        }
      }
    }),
  );
  const deck = await plexGet(c.env, '/library/onDeck', tok);
  const cont = ((deck?.MediaContainer?.Metadata ?? []) as any[])
    .map((m) => ({
      id: String(m.type === 'episode' ? m.grandparentRatingKey : m.ratingKey),
      ep: m.type === 'episode' ? { id: String(m.ratingKey), s: m.parentIndex, e: m.index, t: m.title } : null,
      pct: m.viewOffset && m.duration ? Math.round((Number(m.viewOffset) / Number(m.duration)) * 100) : 0,
    }))
    .slice(0, 20);
  return c.json({ hasAccess: true, watched, continue: cont, stats: { minutes, titles } });
});

/** Plex Watchlist (plex.tv's, the one in every Plex app) for a signed-in
 * viewer. Titles are matched by Plex's global guid (plex://movie/<key>). */
const DISCOVER = 'https://discover.provider.plex.tv';
const plexHeaders = (token: string) => ({ accept: 'application/json', 'X-Plex-Token': token, 'X-Plex-Client-Identifier': 'mikeflix-api', 'X-Plex-Product': 'MikeFlix' });

/** Mark a title watched / unwatched in Plex for the signed-in viewer. */
app.post('/api/me/seen', async (c) => {
  const ut = c.req.header('x-plex-user-token');
  if (!ut) return c.json({ error: 'not signed in' }, 401);
  const b = (await c.req.json().catch(() => ({}))) as { id?: string; seen?: boolean };
  const id = String(b.id ?? '');
  if (!/^\d+$/.test(id)) return c.json({ error: 'bad id' }, 400);
  const tok = await viewerServerToken(c.env, ut);
  if (!tok || !c.env.PLEX_SERVER_URL) return c.json({ error: 'no access' }, 403);
  const u = new URL(`/:/${b.seen === false ? 'unscrobble' : 'scrobble'}`, c.env.PLEX_SERVER_URL.replace(/\/$/, '') + '/');
  u.searchParams.set('identifier', 'com.plexapp.plugins.library');
  u.searchParams.set('key', id);
  u.searchParams.set('X-Plex-Token', tok);
  try {
    const res = await fetch(u.toString(), { signal: AbortSignal.timeout(10000) });
    return c.json({ ok: res.ok }, res.ok ? 200 : 502);
  } catch {
    return c.json({ ok: false }, 502);
  }
});

app.get('/api/me/watchlist', async (c) => {
  const ut = c.req.header('x-plex-user-token');
  if (!ut) return c.json({ error: 'not signed in' }, 401);
  const keys: string[] = [];
  for (let start = 0; start < 1000; start += 100) {
    const res = await fetch(`${DISCOVER}/library/sections/watchlist/all?X-Plex-Container-Start=${start}&X-Plex-Container-Size=100`, { headers: plexHeaders(ut) });
    if (!res.ok) break;
    const j = (await res.json()) as { MediaContainer?: { Metadata?: { guid?: string; ratingKey?: string }[]; totalSize?: number } };
    const md = j.MediaContainer?.Metadata ?? [];
    for (const m of md) if (m.guid) keys.push(m.guid);
    if (md.length < 100) break;
  }
  if (!keys.length) return c.json({ ids: [] });
  const ids: string[] = [];
  for (let i = 0; i < keys.length; i += 90) {
    const chunk = keys.slice(i, i + 90);
    const { results } = await c.env.DB.prepare(`SELECT id FROM plex_items WHERE type IN ('movie','show') AND guid IN (${chunk.map(() => '?').join(',')})`)
      .bind(...chunk)
      .all<{ id: string }>();
    for (const r of results ?? []) ids.push(r.id);
  }
  return c.json({ ids });
});

app.post('/api/me/watchlist', async (c) => {
  const ut = c.req.header('x-plex-user-token');
  if (!ut) return c.json({ error: 'not signed in' }, 401);
  const b = (await c.req.json().catch(() => ({}))) as { id?: string; add?: boolean };
  const row = await c.env.DB.prepare('SELECT guid FROM plex_items WHERE id = ?').bind(String(b.id ?? '')).first<{ guid: string | null }>();
  const key = row?.guid?.startsWith('plex://') ? row.guid.split('/').pop() : null;
  if (!key) return c.json({ error: "This title can't be added to a Plex Watchlist." }, 400);
  const res = await fetch(`${DISCOVER}/actions/${b.add === false ? 'removeFromWatchlist' : 'addToWatchlist'}?ratingKey=${encodeURIComponent(key)}`, { method: 'PUT', headers: plexHeaders(ut) });
  return c.json({ ok: res.ok }, res.ok ? 200 : 502);
});

// ---------- TMDB lookup (optional) ----------
app.get('/api/lookup', async (c) => {
  const q = clean(c.req.query('q'), 80);
  if (!q || !c.env.TMDB_API_KEY) return c.json({ results: [] });
  return edgeCached(c, 86400, async () => {
    const u = new URL('https://api.themoviedb.org/3/search/multi');
    u.searchParams.set('query', q);
    u.searchParams.set('include_adult', 'false');
    const key = c.env.TMDB_API_KEY!;
    const headers: Record<string, string> = { accept: 'application/json' };
    if (key.length > 40) headers.authorization = `Bearer ${key}`;
    else u.searchParams.set('api_key', key);
    const res = await fetch(u.toString(), { headers });
    if (!res.ok) return c.json({ results: [] });
    const j = (await res.json()) as { results?: Record<string, unknown>[] };
    const results = (j.results ?? [])
      .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
      .slice(0, 12)
      .map((r) => {
        const date = String(r.release_date ?? r.first_air_date ?? '');
        return {
          tmdbId: r.id,
          type: r.media_type === 'tv' ? 'show' : 'movie',
          title: r.title ?? r.name,
          year: date ? Number(date.slice(0, 4)) : null,
          poster: r.poster_path ? `https://image.tmdb.org/t/p/w342${r.poster_path}` : null,
          overview: String(r.overview ?? '').slice(0, 300),
        };
      });
    return c.json({ results });
  });
});

// ---------- requests ----------
function requestJson(r: Record<string, unknown>) {
  return {
    id: r.id,
    createdAt: r.created_at,
    title: r.title,
    year: r.year,
    type: r.media_type,
    poster: r.poster_url,
    overview: r.overview,
    by: r.requested_by,
    note: r.note,
    votes: r.votes,
    voters: String(r.voters ?? '').split(',').filter(Boolean),
    status: r.status,
    statusNote: r.status_note,
    addedItemId: r.added_item_id,
  };
}

app.get('/api/requests', async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT * FROM fam_requests
     WHERE status != 'removed' AND (status IN ('requested','working') OR updated_at >= ?)
     ORDER BY CASE status WHEN 'added' THEN 0 WHEN 'working' THEN 1 WHEN 'requested' THEN 2 ELSE 3 END, votes DESC, created_at DESC
     LIMIT 200`,
  )
    .bind(new Date(Date.now() - 45 * 86400000).toISOString())
    .all<Record<string, unknown>>();
  return c.json((results ?? []).map(requestJson));
});

app.post('/api/requests', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const title = clean(body.title, 160);
  const name = clean(body.name, 40);
  if (!title || !name) return c.json({ error: 'Title and your name are needed.' }, 400);
  const { ok, ipHash } = await rateOk(c, 'req', 8);
  if (!ok) return c.json({ error: "That's a lot of requests for one hour! Try again a bit later." }, 429);
  const tmdbId = Number(body.tmdbId) || null;
  const year = Number(body.year) || null;
  const type = ['movie', 'show'].includes(String(body.type)) ? String(body.type) : 'unknown';
  const poster = typeof body.poster === 'string' && body.poster.startsWith('https://image.tmdb.org/') ? body.poster : null;

  // Same title already open → count it as a +1 instead of a duplicate.
  const dup = tmdbId
    ? await c.env.DB.prepare(`SELECT * FROM fam_requests WHERE tmdb_id = ? AND status IN ('requested','working')`).bind(tmdbId).first<Record<string, unknown>>()
    : await c.env.DB.prepare(`SELECT * FROM fam_requests WHERE lower(title) = lower(?) AND status IN ('requested','working')`).bind(title).first<Record<string, unknown>>();
  if (dup) {
    const voters = String(dup.voters ?? '').split(',').filter(Boolean);
    if (dup.requested_by !== name && !voters.includes(name)) {
      voters.push(name);
      await c.env.DB.prepare(`UPDATE fam_requests SET votes = votes + 1, voters = ?, updated_at = ? WHERE id = ?`).bind(voters.join(','), now(), dup.id).run();
    }
    const fresh = await c.env.DB.prepare('SELECT * FROM fam_requests WHERE id = ?').bind(dup.id).first<Record<string, unknown>>();
    return c.json({ ...requestJson(fresh!), merged: true });
  }

  const id = uid();
  const ts = now();
  const note = clean(body.note, 400) || null;
  await c.env.DB.prepare(
    `INSERT INTO fam_requests (id, created_at, updated_at, title, year, media_type, tmdb_id, poster_url, overview, requested_by, note, ip_hash)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
  )
    .bind(id, ts, ts, title, year, type, tmdbId, poster, clean(body.overview, 400) || null, name, note, ipHash)
    .run();
  const label = `${title}${year ? ` (${year})` : ''}`;
  c.executionCtx.waitUntil(
    (async () => {
      const taskId = await addMikeOSTask(
        c.env,
        `🍿 MikeFlix request: ${label} (from ${name})`,
        [`${name} asked for ${label}${type !== 'unknown' ? ` (${type})` : ''} on MikeFlix.`, note ? `Note: “${note}”` : '', `Closes itself when it shows up in Plex. Manage: ${c.env.APP_URL}/#/manage`].filter(Boolean).join('\n'),
      );
      if (taskId) await c.env.DB.prepare('UPDATE fam_requests SET mikeos_task_id = ? WHERE id = ?').bind(taskId, id).run();
    })(),
  );
  c.executionCtx.waitUntil(
    sendEmail(
      c.env,
      `🍿 ${name} requested ${label}`,
      `<p><b>${esc(name)}</b> wants <b>${esc(label)}</b> (${esc(type)}).</p>${note ? `<p>“${esc(note)}”</p>` : ''}${poster ? `<img src="${poster}" width="160">` : ''}<p><a href="${esc(c.env.APP_URL)}/#/manage">Open the manage view</a></p>`,
    ),
  );
  const row = await c.env.DB.prepare('SELECT * FROM fam_requests WHERE id = ?').bind(id).first<Record<string, unknown>>();
  return c.json(requestJson(row!));
});

app.post('/api/requests/:id/vote', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const name = clean(body.name, 40);
  if (!name) return c.json({ error: 'Name needed' }, 400);
  const { ok } = await rateOk(c, 'vote', 40);
  if (!ok) return c.json({ error: 'Slow down a little!' }, 429);
  const r = await c.env.DB.prepare('SELECT * FROM fam_requests WHERE id = ?').bind(c.req.param('id')).first<Record<string, unknown>>();
  if (!r) return c.json({ error: 'not found' }, 404);
  const voters = String(r.voters ?? '').split(',').filter(Boolean);
  if (r.requested_by !== name && !voters.includes(name)) {
    voters.push(name);
    await c.env.DB.prepare(`UPDATE fam_requests SET votes = votes + 1, voters = ?, updated_at = ? WHERE id = ?`).bind(voters.join(','), now(), r.id).run();
  }
  const fresh = await c.env.DB.prepare('SELECT * FROM fam_requests WHERE id = ?').bind(r.id).first<Record<string, unknown>>();
  return c.json(requestJson(fresh!));
});

// ---------- problem reports ----------
const CATEGORIES: Record<string, string> = {
  wrong_episode: "Wrong episode / doesn't match",
  quality: 'Poor video quality',
  audio_sync: 'Audio out of sync',
  audio: 'Audio problem (missing, wrong language)',
  subtitles: 'Subtitles missing or wrong',
  wont_play: "Won't play / keeps buffering",
  wrong_info: 'Wrong title, poster or info',
  missing: 'Missing episodes or seasons',
  app: "Something in the app isn't working",
  idea: 'Idea or suggestion',
  other: 'Something else',
};

app.post('/api/reports', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const itemId = clean(body.itemId, 40);
  const category = CATEGORIES[String(body.category)] ? String(body.category) : 'other';
  const name = clean(body.name, 40);
  if (!itemId || !name) return c.json({ error: 'Missing info' }, 400);
  const { ok, ipHash } = await rateOk(c, 'rep', 12);
  if (!ok) return c.json({ error: 'Too many reports this hour. Thank you though!' }, 429);

  // Build a readable label (and grab the file path for Mike's email only).
  const item =
    itemId === 'app'
      ? { id: 'app', type: 'app', title: 'MikeFlix app', season_number: null, episode_number: null, parent_id: null, file_path: null, library_id: '' }
      : await c.env.DB.prepare(`SELECT id, type, title, season_number, episode_number, parent_id, file_path, library_id FROM plex_items WHERE id = ?`)
          .bind(itemId)
          .first<{ id: string; type: string; title: string; season_number: number | null; episode_number: number | null; parent_id: string | null; file_path: string | null; library_id: string }>();
  if (!item) return c.json({ error: 'not found' }, 404);
  let label = item.title;
  if (item.type === 'episode' && item.parent_id) {
    const show = await c.env.DB.prepare(`SELECT sh.title FROM plex_items se JOIN plex_items sh ON sh.id = se.parent_id WHERE se.id = ?`).bind(item.parent_id).first<{ title: string }>();
    label = `${show?.title ?? 'Show'} · S${item.season_number ?? '?'}E${item.episode_number ?? '?'} · ${item.title}`;
  }
  const note = clean(body.note, 600) || null;
  const id = uid();
  await c.env.DB.prepare(`INSERT INTO fam_reports (id, created_at, item_id, item_label, category, note, reported_by, ip_hash) VALUES (?,?,?,?,?,?,?,?)`)
    .bind(id, now(), itemId, label, category, note, name, ipHash)
    .run();
  c.executionCtx.waitUntil(
    (async () => {
      const taskId = await addMikeOSTask(
        c.env,
        `🛠️ MikeFlix problem: ${label} · ${CATEGORIES[category]} (from ${name})`,
        [`${name} reported “${CATEGORIES[category]}” on ${label}.`, note ? `Note: “${note}”` : '', item.file_path ? `File: ${item.file_path}` : '', `Manage: ${c.env.APP_URL}/#/manage`].filter(Boolean).join('\n'),
      );
      if (taskId) await c.env.DB.prepare('UPDATE fam_reports SET mikeos_task_id = ? WHERE id = ?').bind(taskId, id).run();
    })(),
  );
  c.executionCtx.waitUntil(
    sendEmail(
      c.env,
      `🛠️ ${name} reported: ${label}`,
      `<p><b>${esc(name)}</b> reported a problem with <b>${esc(label)}</b>:</p><p><b>${esc(CATEGORIES[category])}</b></p>${note ? `<p>“${esc(note)}”</p>` : ''}${item.file_path ? `<p style="color:#666;font-size:12px">File: ${esc(item.file_path)}</p>` : ''}<p><a href="${esc(c.env.APP_URL)}/#/manage">Open the manage view</a></p>`,
    ),
  );
  return c.json({ ok: true, id });
});

// ---------- access requests ----------
/** A friend asks for the Plex library to be shared with them. If they're
 * signed in with Plex we read their username/email from plex.tv directly. */
app.post('/api/access', async (c) => {
  const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const name = clean(b.name, 40);
  let plexUser = clean(b.plexUser, 120);
  let verified = 0;
  const ut = c.req.header('x-plex-user-token');
  if (ut) {
    try {
      const r = await fetch('https://plex.tv/api/v2/user', { headers: plexHeaders(ut), signal: AbortSignal.timeout(6000) });
      if (r.ok) {
        const u = (await r.json()) as { username?: string; email?: string };
        plexUser = [u.username, u.email].filter(Boolean).join(' / ') || plexUser;
        verified = 1;
      }
    } catch {
      /* fall back to what they typed */
    }
  }
  if (!name || !plexUser) return c.json({ error: 'Your name and Plex username or email are needed.' }, 400);
  const { ok, ipHash } = await rateOk(c, 'access', 4);
  if (!ok) return c.json({ error: 'Already got it, thanks! Mike will share it soon.' }, 429);
  const dup = await c.env.DB.prepare(`SELECT id FROM fam_access WHERE lower(plex_user) = lower(?) AND status = 'open'`).bind(plexUser).first();
  if (dup) return c.json({ ok: true, already: true });
  const id = uid();
  const note = clean(b.note, 300) || null;
  await c.env.DB.prepare('INSERT INTO fam_access (id, created_at, name, plex_user, verified, note, ip_hash) VALUES (?,?,?,?,?,?,?)').bind(id, now(), name, plexUser, verified, note, ipHash).run();
  c.executionCtx.waitUntil(
    (async () => {
      const taskId = await addMikeOSTask(
        c.env,
        `🔑 Share Plex with ${name} (${plexUser.split(' / ')[0]})`,
        [
          `${name} wants access to MikeFlix so Play works for them.`,
          `Plex account: ${plexUser}${verified ? ' (verified from their Plex sign-in)' : ' (typed by them)'}`,
          note ? `Note: “${note}”` : '',
          'To share: Plex → Settings → Manage Library Access → Grant Library Access → enter the username/email above → pick Movies + TV Shows.',
          `Then mark it done on ${c.env.APP_URL}/#/manage`,
        ]
          .filter(Boolean)
          .join('\n'),
      );
      if (taskId) await c.env.DB.prepare('UPDATE fam_access SET mikeos_task_id = ? WHERE id = ?').bind(taskId, id).run();
    })(),
  );
  return c.json({ ok: true });
});

app.patch('/api/manage/access/:id', async (c) => {
  if (!isAdmin(c)) return c.json({ error: 'nope' }, 401);
  const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const status = String(b.status);
  if (!['open', 'shared', 'declined'].includes(status)) return c.json({ error: 'bad status' }, 400);
  await c.env.DB.prepare('UPDATE fam_access SET status = ? WHERE id = ?').bind(status, c.req.param('id')).run();
  if (status !== 'open') {
    const r = await c.env.DB.prepare('SELECT mikeos_task_id FROM fam_access WHERE id = ?').bind(c.req.param('id')).first<{ mikeos_task_id: string | null }>();
    await completeMikeOSTask(c.env, r?.mikeos_task_id);
  }
  return c.json({ ok: true });
});

// ---------- manage (Mike only, needs ADMIN_KEY) ----------
app.get('/api/manage', async (c) => {
  if (!isAdmin(c)) return c.json({ error: 'nope' }, 401);
  const acc = await c.env.DB.prepare(`SELECT id, created_at, name, plex_user, verified, note, status FROM fam_access ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, created_at DESC LIMIT 200`).all();
  const [reqs, reps] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT * FROM fam_requests ORDER BY CASE WHEN status IN ('requested','working') THEN 0 ELSE 1 END, votes DESC, created_at DESC LIMIT 300`),
    c.env.DB.prepare(`SELECT * FROM fam_reports ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, created_at DESC LIMIT 300`),
  ]);
  return c.json({
    access: acc.results ?? [],
    requests: ((reqs.results ?? []) as Record<string, unknown>[]).map(requestJson),
    reports: ((reps.results ?? []) as Record<string, unknown>[]).map((r) => ({
      id: r.id,
      createdAt: r.created_at,
      itemId: r.item_id,
      label: r.item_label,
      category: CATEGORIES[String(r.category)] ?? r.category,
      note: r.note,
      by: r.reported_by,
      status: r.status,
    })),
  });
});

app.patch('/api/manage/requests/:id', async (c) => {
  if (!isAdmin(c)) return c.json({ error: 'nope' }, 401);
  const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const status = String(b.status);
  if (!['requested', 'working', 'added', 'declined', 'removed'].includes(status)) return c.json({ error: 'bad status' }, 400);
  await c.env.DB.prepare(`UPDATE fam_requests SET status = ?, status_note = ?, updated_at = ? WHERE id = ?`)
    .bind(status, clean(b.note, 200) || null, now(), c.req.param('id'))
    .run();
  if (status === 'added' || status === 'declined' || status === 'removed') {
    const r = await c.env.DB.prepare('SELECT mikeos_task_id FROM fam_requests WHERE id = ?').bind(c.req.param('id')).first<{ mikeos_task_id: string | null }>();
    await completeMikeOSTask(c.env, r?.mikeos_task_id);
  }
  return c.json({ ok: true });
});

app.patch('/api/manage/reports/:id', async (c) => {
  if (!isAdmin(c)) return c.json({ error: 'nope' }, 401);
  const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const status = String(b.status);
  if (!['open', 'fixed', 'wont_fix'].includes(status)) return c.json({ error: 'bad status' }, 400);
  await c.env.DB.prepare(`UPDATE fam_reports SET status = ?, resolved_at = ? WHERE id = ?`).bind(status, status === 'open' ? null : now(), c.req.param('id')).run();
  if (status !== 'open') {
    const r = await c.env.DB.prepare('SELECT mikeos_task_id FROM fam_reports WHERE id = ?').bind(c.req.param('id')).first<{ mikeos_task_id: string | null }>();
    await completeMikeOSTask(c.env, r?.mikeos_task_id);
  }
  return c.json({ ok: true });
});

app.notFound((c) => c.json({ error: 'not found' }, 404));

// ---------- nightly: requests that have landed ----------
function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/^(the|a|an)\s+/, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '');
}

export async function markArrivals(env: Env): Promise<number> {
  const { results: open } = await env.DB.prepare(`SELECT id, title, year, media_type, mikeos_task_id FROM fam_requests WHERE status IN ('requested','working')`).all<{
    id: string;
    title: string;
    year: number | null;
    media_type: string;
    mikeos_task_id: string | null;
  }>();
  if (!open?.length) return 0;
  const libs = await visibleLibraryIds(env);
  const { results: items } = await env.DB.prepare(`SELECT id, title, year, type FROM plex_items WHERE type IN ('movie','show') AND library_id IN (${inList(libs)})`)
    .bind(...libs)
    .all<{ id: string; title: string; year: number | null; type: string }>();
  const byTitle = new Map<string, { id: string; year: number | null; type: string }[]>();
  for (const it of items ?? []) {
    const k = norm(it.title);
    if (!byTitle.has(k)) byTitle.set(k, []);
    byTitle.get(k)!.push(it);
  }
  let n = 0;
  for (const r of open) {
    const hits = byTitle.get(norm(r.title)) ?? [];
    const match = hits.find((h) => (!r.year || !h.year || Math.abs(h.year - r.year) <= 1) && (r.media_type === 'unknown' || h.type === r.media_type));
    if (match) {
      await env.DB.prepare(`UPDATE fam_requests SET status = 'added', added_item_id = ?, updated_at = ? WHERE id = ?`).bind(match.id, now(), r.id).run();
      await completeMikeOSTask(env, r.mikeos_task_id);
      n++;
    }
  }
  await env.DB.prepare('DELETE FROM fam_rate WHERE expires_at < ?').bind(Math.floor(Date.now() / 1000)).run();
  return n;
}

app.post('/api/manage/check-arrivals', async (c) => {
  if (!isAdmin(c)) return c.json({ error: 'nope' }, 401);
  return c.json({ added: await markArrivals(c.env) });
});

/** Hourly: make sure the 80 most recently added titles have posters in R2. */
async function warmNewest(env: Env) {
  if (!env.POSTERS) return;
  const libs = await visibleLibraryIds(env);
  const { results } = await env.DB.prepare(
    `SELECT id, thumb_key FROM plex_items WHERE type IN ('movie','show') AND thumb_key IS NOT NULL AND library_id IN (${inList(libs)})
     ORDER BY added_at DESC LIMIT 80`,
  )
    .bind(...libs)
    .all<{ id: string; thumb_key: string }>();
  for (const r of results ?? []) {
    for (const w of [180, 360]) {
      const key = await posterKey(r.id, r.thumb_key, w);
      if (await env.POSTERS.head(key)) continue;
      const bytes = await fetchFromNas(env, r.thumb_key, w);
      if (bytes) await env.POSTERS.put(key, bytes, { httpMetadata: { contentType: 'image/jpeg' } });
    }
  }
}

export default {
  fetch: app.fetch,
  async scheduled(e: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    if (e.cron === '15 10 * * *') ctx.waitUntil(markArrivals(env));
    else ctx.waitUntil(Promise.all([warmNewest(env), enrich(env, 400)]));
  },
};
