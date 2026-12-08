import { Hono } from 'hono';

/** MikeFlix API — a small public, read-mostly Worker in front of the
 * Plex mirror MikeOS keeps in D1. What it exposes on purpose:
 *   titles, years, genres, summaries, ratings, runtimes, posters, episodes.
 * What it never exposes: file paths, watch history, the Plex token, or
 * any MikeOS table other than plex_libraries / plex_items. */

export interface Env {
  DB: D1Database;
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
        ? { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS', 'access-control-allow-headers': 'content-type,x-admin-key', 'access-control-max-age': '86400' }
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

// Temporary: per-query timings (numbers only) to find the slow path.
app.get('/api/_timing', async (c) => {
  const out: Record<string, number> = {};
  const time = async (k: string, f: () => Promise<unknown>) => {
    const t = Date.now();
    await f();
    out[k] = Date.now() - t;
  };
  let libs: string[] = [];
  await time('libs', async () => (libs = await visibleLibraryIds(c.env)));
  await time('movies', () => c.env.DB.prepare(`SELECT id, title, year, genres, summary, duration_ms, content_rating, audience_rating, thumb_key, added_at, studio FROM plex_items WHERE type = 'movie' AND library_id IN (${inList(libs)})`).bind(...libs).all());
  await time('shows', () => c.env.DB.prepare(`SELECT id, title FROM plex_items WHERE type = 'show' AND library_id IN (${inList(libs)})`).bind(...libs).all());
  await time('epCount', () => c.env.DB.prepare(`SELECT COUNT(*) FROM plex_items WHERE type = 'episode'`).all());
  await time('epStats', () => c.env.DB.prepare(`SELECT se.parent_id AS sid, COUNT(*) AS eps, AVG(e.duration_ms) AS avg_ms, COUNT(DISTINCT e.parent_id) AS seasons, MAX(e.added_at) AS last_added FROM plex_items e JOIN plex_items se ON se.id = e.parent_id WHERE e.type = 'episode' GROUP BY se.parent_id`).all());
  const n = await c.env.DB.prepare(`SELECT type, COUNT(*) AS n FROM plex_items GROUP BY type`).all();
  return c.json({ ms: out, counts: n.results });
});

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
        `SELECT id, title, year, genres, summary, duration_ms, content_rating, audience_rating, thumb_key, added_at, studio
         FROM plex_items WHERE type = 'movie' AND library_id IN (${inList(libs)})`,
      ).bind(...libs),
      c.env.DB.prepare(
        `SELECT id, title, year, genres, summary, content_rating, audience_rating, thumb_key, studio, added_at
         FROM plex_items WHERE type = 'show' AND library_id IN (${inList(libs)})`,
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
  return c.json({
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

/** Poster proxy. Sizes snap to three widths so the edge cache stays small
 * and nobody can make the NAS resize endlessly. Cached at Cloudflare for
 * a week, so each poster costs the NAS one hit. */
const SIZES = [180, 360, 720];
app.get('/api/thumb/:id', async (c) => {
  const want = Number(c.req.query('w') ?? 360);
  const w = SIZES.reduce((best, s) => (Math.abs(s - want) < Math.abs(best - want) ? s : best), 360);
  const id = c.req.param('id');
  const url = new URL(c.req.url);
  url.search = `?w=${w}`;
  const cache = (globalThis as unknown as { caches?: { default: Cache } }).caches?.default;
  const key = new Request(url.toString(), { method: 'GET' });
  const hit = cache ? await cache.match(key) : undefined;
  if (hit) return new Response(hit.body, hit);

  const row = await c.env.DB.prepare('SELECT thumb_key, library_id, type, parent_id FROM plex_items WHERE id = ?').bind(id).first<{ thumb_key: string | null; library_id: string }>();
  if (!row?.thumb_key) return c.notFound();
  const libs = await visibleLibraryIds(c.env);
  if (!libs.includes(row.library_id)) return c.notFound();
  if (!c.env.PLEX_SERVER_URL || !c.env.PLEX_TOKEN) return c.json({ error: 'Plex not connected' }, 503);

  const base = c.env.PLEX_SERVER_URL.replace(/\/$/, '') + '/';
  const src = new URL(row.thumb_key, base);
  src.searchParams.set('X-Plex-Token', c.env.PLEX_TOKEN);
  const t = new URL('/photo/:/transcode', base);
  t.searchParams.set('width', String(w));
  t.searchParams.set('height', String(Math.round(w * 1.5)));
  t.searchParams.set('minSize', '1');
  t.searchParams.set('url', src.pathname + src.search);
  t.searchParams.set('X-Plex-Token', c.env.PLEX_TOKEN);
  let res: Response;
  try {
    res = await fetch(t.toString(), { signal: AbortSignal.timeout(10000) });
  } catch {
    return c.notFound();
  }
  if (!res.ok) return c.notFound();
  const out = new Response(res.body, {
    headers: { 'content-type': res.headers.get('content-type') ?? 'image/jpeg', 'cache-control': 'public, max-age=604800, immutable' },
  });
  if (cache) {
    const put = cache.put(key, out.clone());
    try {
      c.executionCtx.waitUntil(put);
    } catch {
      await put;
    }
  }
  return out;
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
     WHERE status IN ('requested','working') OR updated_at >= ?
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
  const item = await c.env.DB.prepare(`SELECT id, type, title, season_number, episode_number, parent_id, file_path, library_id FROM plex_items WHERE id = ?`)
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
    sendEmail(
      c.env,
      `🛠️ ${name} reported: ${label}`,
      `<p><b>${esc(name)}</b> reported a problem with <b>${esc(label)}</b>:</p><p><b>${esc(CATEGORIES[category])}</b></p>${note ? `<p>“${esc(note)}”</p>` : ''}${item.file_path ? `<p style="color:#666;font-size:12px">File: ${esc(item.file_path)}</p>` : ''}<p><a href="${esc(c.env.APP_URL)}/#/manage">Open the manage view</a></p>`,
    ),
  );
  return c.json({ ok: true, id });
});

// ---------- manage (Mike only, needs ADMIN_KEY) ----------
app.get('/api/manage', async (c) => {
  if (!isAdmin(c)) return c.json({ error: 'nope' }, 401);
  const [reqs, reps] = await c.env.DB.batch([
    c.env.DB.prepare(`SELECT * FROM fam_requests ORDER BY CASE WHEN status IN ('requested','working') THEN 0 ELSE 1 END, votes DESC, created_at DESC LIMIT 300`),
    c.env.DB.prepare(`SELECT * FROM fam_reports ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, created_at DESC LIMIT 300`),
  ]);
  return c.json({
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
  if (!['requested', 'working', 'added', 'declined'].includes(status)) return c.json({ error: 'bad status' }, 400);
  await c.env.DB.prepare(`UPDATE fam_requests SET status = ?, status_note = ?, updated_at = ? WHERE id = ?`)
    .bind(status, clean(b.note, 200) || null, now(), c.req.param('id'))
    .run();
  return c.json({ ok: true });
});

app.patch('/api/manage/reports/:id', async (c) => {
  if (!isAdmin(c)) return c.json({ error: 'nope' }, 401);
  const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const status = String(b.status);
  if (!['open', 'fixed', 'wont_fix'].includes(status)) return c.json({ error: 'bad status' }, 400);
  await c.env.DB.prepare(`UPDATE fam_reports SET status = ?, resolved_at = ? WHERE id = ?`).bind(status, status === 'open' ? null : now(), c.req.param('id')).run();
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
  const { results: open } = await env.DB.prepare(`SELECT id, title, year, media_type FROM fam_requests WHERE status IN ('requested','working')`).all<{
    id: string;
    title: string;
    year: number | null;
    media_type: string;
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

export default {
  fetch: app.fetch,
  async scheduled(_e: ScheduledEvent, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(markArrivals(env));
  },
};
